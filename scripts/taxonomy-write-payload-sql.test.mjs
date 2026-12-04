// scripts/taxonomy/write-payload-sql.mjs: the payload file scripts/db/staging-config.sql
// includes (\ir) instead of a shell backtick. Its run against a staging-shaped
// database is scripts/db/staging-config-test.sh.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_DIR, main as load } from './taxonomy/load.mjs'
import { payloadSql, run } from './taxonomy/write-payload-sql.mjs'

const md5 = (s) => createHash('md5').update(s, 'utf8').digest('hex')

test('one ASCII line, dollar quoted, with its release, length and md5 as psql variables', () => {
  const json = JSON.stringify({ release: 'tx-9.9', nodes: [{ id: 'a', label: 'Résumé ’ "quoted" \\ back' }] }) + '\n'
  const s = payloadSql(json, { tag: 'payload_test', now: new Date(0) })
  assert.match(s.text, /^[\x00-\x7f]*$/, 'plain ASCII')
  assert.ok(s.payload.includes('R\\u00e9sum\\u00e9 \\u2019'))
  assert.deepEqual(JSON.parse(s.payload), JSON.parse(json), 'the same JSON value')
  assert.equal(s.md5, md5(s.payload))
  assert.equal(s.bytes, s.payload.length)
  assert.ok(s.text.includes(`\\set payload_release 'tx-9.9'\n\\set payload_md5 '${s.md5}'\n\\set payload_bytes ${s.bytes}\n`))
  assert.ok(s.text.includes(`values ($payload_test$${s.payload}$payload_test$);\n`))
  assert.ok(s.text.includes('on commit drop'))
})

test('refuses a payload it cannot quote or that has no release', () => {
  assert.throws(() => payloadSql(JSON.stringify({ release: 'tx-1', x: '$payload_t$' }), { tag: 'payload_t' }), /cannot quote/)
  assert.throws(() => payloadSql(JSON.stringify({ nodes: [] })), /no valid release/)
  assert.throws(() => payloadSql('{"release": "tx-1"'), SyntaxError)
})

test('the real seeds: the file holds the whole payload, byte for byte the loader output', { skip: !existsSync(DEFAULT_DIR) && 'docs/sp-mvp-ext-001/taxonomy is not on this branch' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'payload-sql-'))
  try {
    const out = join(dir, 'staging-config-payload.sql')
    const r = run(['--out', out])
    assert.equal(r.code, 0, r.err)
    const ref = load([]).out.replace(/\n$/, '')
    assert.ok(ref.length > 65536)
    const text = readFileSync(out, 'ascii')
    assert.ok(text.includes(ref), 'the loader output, whole')
    assert.match(r.out, new RegExp(`payload md5: +${md5(ref)}\n`))
    assert.match(r.out, new RegExp(`payload bytes: +${Buffer.byteLength(ref)}\n`))
    assert.match(r.out, new RegExp(`file sha256: +${createHash('sha256').update(text).digest('hex')}\n`))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
