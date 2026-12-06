import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'

import { got } from 'got'
import { create } from 'tar'

import { downloadDatabases } from '../dist/download-helpers.js'
import { GeoIpDbName } from '../dist/primitives.js'

const dbName = GeoIpDbName.Country
const filename = `${dbName}.mmdb`

async function setup(t) {
	const root = await mkdtemp(path.join(os.tmpdir(), 'geolite-download-'))
	t.after(() => rm(root, { recursive: true, force: true }))
	return { root, cache: path.join(root, 'cache') }
}

test('streams a gzip archive and installs only the selected database', async t => {
	const { root, cache } = await setup(t)
	const source = path.join(root, 'fixture')
	await mkdir(source)
	await writeFile(path.join(source, filename), 'database contents')
	await writeFile(path.join(source, 'LICENSE.txt'), 'fixture license')
	const archive = create({ cwd: root, gzip: true }, ['fixture'])
	t.mock.method(got, 'stream', () => Readable.from(archive))

	const result = await downloadDatabases([dbName], cache)

	assert.equal(result[dbName], path.join(cache, filename))
	assert.equal(await readFile(result[dbName], 'utf8'), 'database contents')
	assert.deepEqual(await readdir(cache), [filename])
	assert.deepEqual((await readdir(root)).sort(), ['cache', 'fixture'])
})

test('an interrupted download preserves the cached database and cleans up', async t => {
	const { root, cache } = await setup(t)
	await mkdir(cache)
	await writeFile(path.join(cache, filename), 'cached database')
	const failure = new Error('download interrupted')
	t.mock.method(got, 'stream', () => Readable.from((async function* () {
		yield Buffer.from([0x1f, 0x8b])
		throw failure
	})()))

	await assert.rejects(downloadDatabases([dbName], cache), /download interrupted/)
	assert.equal(await readFile(path.join(cache, filename), 'utf8'), 'cached database')
	assert.deepEqual(await readdir(root), ['cache'])
})
