// node --test scripts/local-test-stack.test.mjs
// scripts/db/local-test-stack.sh: the local photo cleanup tests pick their
// stack from an explicit project id, never a default, and never a shared
// stack off a GitHub runner. A fake docker on PATH stands in for the stacks.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = new URL('..', import.meta.url).pathname
const bin = mkdtempSync(join(tmpdir(), 'local-stack-'))
// Running stacks: own-stack on 58422, crevant-prototype on 54322; stopped-stack is not running.
writeFileSync(join(bin, 'docker'), `#!/usr/bin/env bash
case "$1 $*" in
  "inspect "*supabase_db_own-stack*|"inspect "*supabase_db_crevant-prototype*) echo true ;;
  "inspect "*supabase_db_stopped-stack*) echo false ;;
  "port "*supabase_db_own-stack*) printf '0.0.0.0:58422\\n[::]:58422\\n' ;;
  "port "*supabase_db_crevant-prototype*) echo 0.0.0.0:54322 ;;
  *) exit 1 ;;
esac
`)
chmodSync(join(bin, 'docker'), 0o755)
process.on('exit', () => rmSync(bin, { recursive: true, force: true }))

function pick(env) {
  const r = spawnSync('bash', ['-c', '. scripts/db/local-test-stack.sh; local_test_stack || exit 1; echo "$DB_URL|$DB_CONTAINER|$STORAGE_CONTAINER"'], {
    cwd: root, encoding: 'utf8',
    env: { PATH: `${bin}:${process.env.PATH}`, HOME: process.env.HOME, ...env },
  })
  return { code: r.status, out: r.stdout.trim(), err: r.stderr }
}

test('no project id: refused, there is no default stack', () => {
  const r = pick({})
  assert.equal(r.code, 1)
  assert.match(r.err, /set LOCAL_TEST_PROJECT_ID/)
})

test('an explicit own stack: its database address and containers follow from the id', () => {
  const r = pick({ LOCAL_TEST_PROJECT_ID: 'own-stack' })
  assert.equal(r.code, 0, r.err)
  assert.equal(r.out, 'postgresql://postgres:postgres@127.0.0.1:58422/postgres|supabase_db_own-stack|supabase_storage_own-stack')
  assert.equal(pick({ LOCAL_TEST_PROJECT_ID: 'own-stack', DB_URL: 'postgresql://postgres:postgres@127.0.0.1:58422/postgres', DB_CONTAINER: 'supabase_db_own-stack' }).code, 0)
})

test('the shared stacks are refused off a GitHub runner, whatever else is set', () => {
  for (const id of ['crevant-prototype', 'crevant-m4', 'crevant-compat', 'splitpost-prodcompat']) {
    const r = pick({ LOCAL_TEST_PROJECT_ID: id })
    assert.equal(r.code, 1, id)
    assert.match(r.err, /is a shared local stack/, id)
  }
  // On a runner the stack is the runner's own (CI names it explicitly).
  const ci = pick({ LOCAL_TEST_PROJECT_ID: 'crevant-prototype', GITHUB_ACTIONS: 'true' })
  assert.equal(ci.code, 0, ci.err)
  assert.match(ci.out, /127\.0\.0\.1:54322\/postgres\|supabase_db_crevant-prototype\|supabase_storage_crevant-prototype$/)
})

test('a database or container of another stack is refused, so steps can never be split across stacks', () => {
  const shared = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
  let r = pick({ LOCAL_TEST_PROJECT_ID: 'own-stack', DB_URL: shared })
  assert.equal(r.code, 1); assert.match(r.err, /DB_URL is not the database of project own-stack/)
  r = pick({ LOCAL_TEST_PROJECT_ID: 'own-stack', DB_CONTAINER: 'supabase_db_crevant-prototype' })
  assert.equal(r.code, 1); assert.match(r.err, /DB_CONTAINER is not supabase_db_own-stack/)
  r = pick({ LOCAL_TEST_PROJECT_ID: 'own-stack', STORAGE_CONTAINER: 'supabase_storage_crevant-prototype' })
  assert.equal(r.code, 1); assert.match(r.err, /STORAGE_CONTAINER is not supabase_storage_own-stack/)
})

test('a stopped stack or a malformed id is refused', () => {
  assert.match(pick({ LOCAL_TEST_PROJECT_ID: 'stopped-stack' }).err, /is not running/)
  assert.match(pick({ LOCAL_TEST_PROJECT_ID: 'x; rm -rf /' }).err, /is not a project id/)
})

test('both photo cleanup tests use it and keep no default stack', () => {
  for (const f of ['scripts/db/staging-photo-cleanup-test.sh', 'scripts/db/staging-schedule-check-test.sh']) {
    const t = readFileSync(join(root, f), 'utf8')
    assert.match(t, /\n\. scripts\/db\/local-test-stack\.sh\nlocal_test_stack \|\| exit 1\n/, f)
    assert.doesNotMatch(t, /crevant-prototype|54322/, f)
  }
  // The 401 case comes from the test's own keyless copy of post-media, not the stack's Edge runtime.
  const t = readFileSync(join(root, 'scripts/db/staging-photo-cleanup-test.sh'), 'utf8')
  assert.match(t, /drain_copy "\$UNKEYED_BOX" 54398\n/)
  assert.match(t, /out=\$\(DRAIN=\$UNKEYED A apply "\$APPLY"\); code=\$\?/)
  assert.match(t, /grep -q 'FAILED: HTTP 401'/)
  // CI names its runner's stack explicitly for both steps.
  const ci = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8')
  for (const s of ['staging-schedule-check-test.sh', 'staging-photo-cleanup-test.sh']) {
    assert.match(ci, new RegExp(`env:\\n {10}LOCAL_TEST_PROJECT_ID: crevant-prototype\\n {8}run: scripts/db/${s.replaceAll('.', '\\.')}\\n`), s)
  }
})
