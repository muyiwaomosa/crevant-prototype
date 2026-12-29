import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { bucketUrl, checkFile, readRegister } from './check-site-media.mjs'

test('reads every file of the homepage picture register', () => {
  const { version, files } = readRegister()
  assert.equal(version, 'v1')
  assert.equal(files.length, 14)
  for (const f of files) assert.match(f.sha256, /^[0-9a-f]{64}$/)
})

test('accepts only the exact approved bytes', () => {
  const buf = Buffer.from('approved picture')
  const entry = { name: 'x-480.webp', bytes: buf.length, sha256: createHash('sha256').update(buf).digest('hex') }
  assert.deepEqual(checkFile(entry, buf), [])
  assert.deepEqual(checkFile(entry, null), ['x-480.webp: missing'])
  assert.equal(checkFile(entry, Buffer.from('approved picturE')).length, 1)
  assert.equal(checkFile(entry, Buffer.from('a different picture')).length, 2)
})

test('reads only from a Supabase project public bucket', () => {
  assert.equal(
    bucketUrl('https://hmrliwoychnqrbbydorg.supabase.co', 'v1', 'a-480.webp'),
    'https://hmrliwoychnqrbbydorg.supabase.co/storage/v1/object/public/site-media/v1/a-480.webp',
  )
  assert.throws(() => bucketUrl('https://example.com', 'v1', 'a.webp'))
})
