// Guard tests for the SP-007 Staging switch workflow
// (.github/workflows/staging-sp007-switch.yml, scripts/db/staging-sp007-switch.sh).
// Founder authorisation, Dec 23, 2026: approved SP-007 switches may be turned on on
// Staging without individual approval; Production switches may not. So: owner only,
// staging only, one approved list kept identical in both files, recorded the way
// Control Center records a change, and no Production path anywhere.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = new URL('..', import.meta.url).pathname
const read = (p) => readFileSync(join(root, p), 'utf8')
const noComments = (t) => t.replace(/^\s*#.*$/gm, '')
const WORKFLOW = '.github/workflows/staging-sp007-switch.yml'
const SCRIPT = 'scripts/db/staging-sp007-switch.sh'
const OWNER_IF = "    if: github.ref == 'refs/heads/staging' && github.actor == github.repository_owner && github.triggering_actor == github.repository_owner"

const choice = (t, input) => {
  const block = t.split(new RegExp(`^ {6}${input}:$`, 'm'))[1].split(/^ {6}\S/m)[0]
  return [...block.matchAll(/^ {10}- '?([a-z0-9_]+)'?$/gm)].map((m) => m[1])
}
const approved = (s, name = 'APPROVED_SWITCHES') => new RegExp(`^${name}=\\(([^)]*)\\)$`, 'm').exec(s)[1].trim().split(/\s+/)

test('started by hand only, from the protected staging branch, by the owner only', () => {
  const t = read(WORKFLOW)
  assert.match(t, /^on:\n {2}workflow_dispatch:$/m)
  assert.doesNotMatch(t, /^ {2}(push|pull_request|pull_request_target|schedule|workflow_run|repository_dispatch|workflow_call):/m)
  const ifs = t.match(/^ {4}if:.*$/gm) ?? []
  assert.equal(ifs.length, 1)
  assert.equal(ifs[0], OWNER_IF)
})

test('keeps the staging safeguards and touches only the staging secret', () => {
  const t = noComments(read(WORKFLOW))
  assert.match(t, /^permissions:\n {2}contents: read$/m)
  assert.match(t, /^concurrency:\n {2}group: deploy-database-staging\n {2}cancel-in-progress: false$/m)
  assert.match(t, /^ {2}EXPECTED_PROJECT_REF: kpudeppgokpjhvaqrprn$/m)
  assert.equal((t.match(/^ {4}environment: /gm) ?? []).length, 1)
  assert.match(t, /^ {4}environment: staging$/m)
  const secrets = [...new Set([...t.matchAll(/secrets\.([A-Z_]+)/g)].map((m) => m[1]))]
  assert.deepEqual(secrets, ['STAGING_DATABASE_URL'])
  assert.doesNotMatch(t, /PRODUCTION|MEMBERS_|production|members-production|supabase (db|functions)|vercel/i)
  const gate = t.indexOf('node scripts/staging-release.mjs gate')
  const target = t.indexOf('scripts/db/verify-staging-target.sh')
  const change = t.indexOf(`run: ${SCRIPT}`)
  assert.ok(gate > 0 && gate < target && target < change, 'gate, then the target check, then the change')
})

test('the approved list is the same in the workflow and the script, and holds only SP-007 switches', () => {
  assert.deepEqual(choice(read(WORKFLOW), 'switch'), [...approved(read(SCRIPT)), ...approved(read(SCRIPT), 'APPROVED_SETTINGS')])
  const list = approved(read(SCRIPT))
  assert.deepEqual(list, ['visual_first'])
  assert.deepEqual(approved(read(SCRIPT), 'APPROVED_SETTINGS'), ['photos_audience'])
  assert.deepEqual(choice(read(WORKFLOW), 'state'), ['on', 'off', 'members', 'founder'])
  const migrations = readdirSync(join(root, 'supabase/migrations')).filter((f) => f >= '20270130000000')
  for (const s of list) assert.ok(migrations.some((f) => read(`supabase/migrations/${f}`).includes(`('${s}', false)`)), `${s} is created (off) by an SP-007 migration`)
})

test('records the change as Control Center does: switch row and append-only event, in one transaction', () => {
  const s = read(SCRIPT)
  const begin = s.indexOf('begin;')
  const commit = s.indexOf('commit;')
  assert.ok(begin > 0 && commit > begin)
  const tx = s.slice(begin, commit)
  assert.match(tx, /update ops\.feature_switches set enabled = v_enabled, updated_at = pg_catalog\.now\(\), updated_by = v_actor/)
  assert.match(tx, /insert into ops\.feature_switch_events \(feature, enabled, reason, changed_by\)/)
  assert.match(tx, /raise exception 'the switch % does not exist on staging'/)
  assert.match(s, /FULL_REASON="staging workflow: \$REASON"/)
  assert.doesNotMatch(s, /delete from|truncate|drop |alter /i)
})

const run = (env) => spawnSync('bash', [join(root, SCRIPT)], { env: { PATH: process.env.PATH, STAGING_DATABASE_URL: 'postgresql://unused.invalid/x', ...env }, encoding: 'utf8' })

test('refuses an unapproved switch, a bad state or a missing reason before touching the database', () => {
  for (const [env, msg] of [
    [{ SWITCH: 'video_posts', STATE: 'on', REASON: 'testing' }, /not an approved SP-007 switch/],
    [{ SWITCH: 'live_points', STATE: 'on', REASON: 'testing' }, /not an approved SP-007 switch/],
    [{ SWITCH: 'visual_first', STATE: 'true', REASON: 'testing' }, /state must be on or off/],
    [{ SWITCH: 'visual_first', STATE: 'members', REASON: 'testing' }, /state must be on or off/],
    [{ SWITCH: 'photos_audience', STATE: 'on', REASON: 'testing' }, /takes members or founder/],
    [{ SWITCH: 'photos_enabled', STATE: 'on', REASON: 'testing' }, /not an approved SP-007 switch/],
    [{ SWITCH: 'visual_first', STATE: 'on', REASON: ' x ' }, /reason of 3 to 282/],
    [{ SWITCH: 'visual_first', STATE: 'on', REASON: 'y'.repeat(283) }, /reason of 3 to 282/],
  ]) {
    const r = run(env)
    assert.notEqual(r.status, 0)
    assert.match(r.stdout + r.stderr, msg)
  }
})

test('the photo audience goes only through the recorded server function and never changes photos_enabled, the cap or egress', () => {
  const s = noComments(read(SCRIPT))
  const branch = s.slice(s.indexOf('if [ "$SWITCH" = photos_audience ]'), s.indexOf('exit 0'))
  assert.match(branch, /select ops\.set_photo_audience\(:'actor', :'audience', nullif\(:'confirm', ''\)\)/)
  assert.match(branch, /CONFIRM='OPEN PHOTO POSTING TO ALL MEMBERS'/)
  assert.doesNotMatch(s, /set_media_settings|update ops\.media_settings|insert into ops\.media_admin_events/)
})
