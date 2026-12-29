// Static checks on the phone notifications schedule (scripts/db/schedule-push-notifications.sql). No workflow runs it;
// these checks keep its safety properties from drifting.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'

const sql = readFileSync(new URL('./db/schedule-push-notifications.sql', import.meta.url), 'utf8')
const job = sql.slice(sql.indexOf('$job$'), sql.lastIndexOf('$job$'))

test('every run reads the switch before the key or any request, and ends there while it is off', () => {
  const sw = job.indexOf("f.feature = 'push_notifications'")
  const key = job.indexOf('vault.decrypted_secrets')
  assert.ok(sw > 0 && sw < key && sw < job.indexOf('extensions.http('))
  assert.match(job.slice(sw, key), /return;/)
})

test('the key comes from Vault and is never printed or written into the file; synchronous http only', () => {
  assert.match(job, /vault\.decrypted_secrets s where s\.name = 'push_worker_key'/)
  assert.doesNotMatch(sql, /raise (notice|exception)[^;]*,\s*k\s*;/i)
  assert.doesNotMatch(sql, /x-push-worker-key', '/)
  assert.match(sql, /refused: pg_net is installed here/)
  assert.doesNotMatch(sql, /net\.http_post/)
})

test('apply and remove need their phrases, check rolls back, and the address is named and only ever ours', () => {
  assert.match(sql, /'SCHEDULE THE NOTIFICATIONS WORKER'/)
  assert.match(sql, /'UNSCHEDULE THE NOTIFICATIONS WORKER'/)
  assert.match(sql, /\\else\s+rollback;/)
  assert.doesNotMatch(sql, /\\set worker_url/)
  const projects = JSON.parse(readFileSync(new URL('../config/supabase-projects.json', import.meta.url), 'utf8'))
  assert.ok(sql.includes(`(${projects.memberProduction.ref}|${projects.staging.ref})\\.supabase\\.co`))
  const ours = [projects.memberProduction.ref, projects.staging.ref]
  for (const [ref] of JSON.stringify(projects).matchAll(/\b[a-z]{20}\b/g)) assert.ok(ours.includes(ref) || !sql.includes(ref), ref)
})

test('no workflow runs the schedule', () => {
  const dir = new URL('../.github/workflows/', import.meta.url)
  for (const f of readdirSync(dir)) assert.ok(!readFileSync(new URL(f, dir), 'utf8').includes('schedule-push-notifications'), f)
})
