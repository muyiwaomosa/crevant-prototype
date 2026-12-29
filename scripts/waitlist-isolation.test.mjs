// Guards for the waitlist's deployable code (node --test, run by npm test).
//
// 1. Test substitutions stay under e2e/: nothing deployable (supabase/functions)
//    may contain the Turnstile stand-in, Cloudflare's always-pass test keys,
//    the test probe, or any switch that skips verification.
// 2. The deployed entry point keeps its safeguards: real Turnstile, the
//    project identity check, a required hop count, no privileged credential,
//    no way to weaken TLS.
// 3. Nothing deploys anything but join-waitlist and avatar (Build 5.2b; its
//    own safeguards are checked in scripts/avatar-function.test.mjs). The A3
//    proxy diagnostic is not part of this repository's main branch.
// 4. The staging rollback's inventory names every object the two waitlist
//    migrations create, so a rollback can never leave one behind silently.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const root = new URL('..', import.meta.url).pathname
const read = (p) => readFileSync(join(root, p), 'utf8')
const walk = (dir) =>
  readdirSync(join(root, dir)).flatMap((n) => {
    const p = join(dir, n)
    return statSync(join(root, p)).isDirectory() ? walk(p) : [p]
  })
// Code only: comments may name what the code must not do.
const code = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '')

test('supabase/functions holds only the approved functions (join-waitlist, avatar, post-media, the BL-009 waitlist-handoff and waitlist-bridge, and the SP-MVP-EXT-001 classify-posts foundations, not deployed, and the phone notifications worker, not deployed) and their shared code', () => {
  assert.deepEqual(readdirSync(join(root, 'supabase/functions')).sort(), ['_shared', 'avatar', 'classify-posts', 'join-waitlist', 'post-media', 'push-notifications', 'waitlist-bridge', 'waitlist-handoff'])
})

test('waitlist-handoff (BL-009) runs only on the waitlist project or staging, with its own restricted login on its own project, and a key', () => {
  const index = code(read('supabase/functions/waitlist-handoff/index.ts'))
  assert.match(index, /waitlistProjectAllowed\(Deno\.env\.get\('SUPABASE_URL'\) \?\? ''\)/, 'the project guard')
  assert.match(index, /checkDatabaseTarget\(env\('WAITLIST_HANDOFF_DB_URL'\), env\('SUPABASE_URL'\), HANDOFF_ROLE\)/, 'its own project, its own login')
  assert.match(index, /role: HANDOFF_ROLE/)
  assert.ok(!/SERVICE_ROLE|SUPABASE_DB_URL/.test(index), 'no privileged credential')
  assert.equal([...index.matchAll(/env\('([A-Z_]+)'\)/g)].map((m) => m[1]).filter((v, i, a) => a.indexOf(v) === i).sort().join(','),
    'SUPABASE_URL,WAITLIST_DB_CA_CERT,WAITLIST_HANDOFF_DB_URL,WAITLIST_HANDOFF_KEY', 'reads only its own settings')
  const handler = code(read('supabase/functions/waitlist-handoff/handler.ts'))
  assert.match(handler, /if \(req\.origin\) return json\(403/, 'browsers are refused')
  assert.match(handler, /sameKey\(given, deps\.key\)/, 'the key is checked')
})

test('waitlist-bridge (BL-009) runs only on member projects, holds no database URL, and lets the database decide the founder and the launch gate', () => {
  const index = code(read('supabase/functions/waitlist-bridge/index.ts'))
  assert.match(index, /'X-Content-Type-Options': 'nosniff'/, 'every response, preflights included, carries nosniff (verify.mjs checks it)')
  assert.match(index, /memberFunctionRole\(url\)/)
  assert.match(index, /bridgeTargets\(role, url\)/, 'the waitlist address comes from config, never a secret')
  assert.ok(!/DB_URL|postgres/.test(index), 'no database credential of any project')
  const handler = code(read('supabase/functions/waitlist-bridge/handler.ts'))
  assert.match(handler, /deps\.userRpc\(token, 'app_founder_waitlist_overview', \{\}\)/, 'the founder check is the database\'s')
  assert.match(handler, /if \(pending\.may_send !== true\) return r\(200, \{ status: 'closed'/, 'nothing is sent while invitations may not be')
  assert.match(code(read('supabase/functions/_shared/email.ts')), /export const EMAIL_FROM = 'Splitpost <noreply@mail\.splitpost\.ca>'/, 'the fixed sender')
})

test('no test substitution or verification bypass in deployable code', () => {
  const forbidden = [
    [/TEST ONLY/, 'a test-only file'],
    [/TEST_ORIGIN|TEST_HOSTNAME/, 'the test settings'],
    [/verdict === 'pass'|'pass:'|"pass:"/, 'the Turnstile stand-in'],
    [/[123]x0{15,}[A-Z]{2}/, "Cloudflare's always-pass or always-fail test keys"],
    [/e2e\/|tls-probe|waitlist-e2e/, 'a reference to test code'],
    [/SKIP_TURNSTILE|TURNSTILE_BYPASS|BYPASS|DISABLE_TURNSTILE|DUMMY/i, 'a bypass switch'],
    [/rejectUnauthorized:\s*false|sslmode|['"](prefer|allow|require|disable)['"]/, 'a way to weaken TLS'],
  ]
  for (const f of walk('supabase/functions').filter((p) => !p.endsWith('.test.ts'))) {
    const text = code(read(f))
    for (const [re, what] of forbidden) assert.ok(!re.test(text), `${f} contains ${what} (${re})`)
  }
})

test('the deployed entry point keeps every safeguard', () => {
  const index = code(read('supabase/functions/join-waitlist/index.ts'))
  assert.match(index, /verifyTurnstile: \(token, clientIp\) => verifyWithCloudflare\(token, clientIp, env\('TURNSTILE_SECRET_KEY'\), fetch\)/)
  assert.match(index, /env\('TURNSTILE_SECRET_KEY'\) !== ''/, 'closed without the Turnstile secret')
  assert.match(index, /checkDatabaseTarget\(env\('WAITLIST_DB_URL'\), env\('SUPABASE_URL'\)\)/, 'project identity from SUPABASE_URL')
  assert.match(index, /localPlaintext: target\.local/, 'the local exception comes only from the identity check')
  assert.match(index, /parseClientAddressMode\(env\('WAITLIST_CLIENT_ADDRESS'\), env\('WAITLIST_TRUSTED_PROXY_HOPS'\)\)/)
  assert.match(index, /clientMode !== null &&/, 'closed without an explicit client address choice')
  assert.ok(!/WAITLIST_(TRUSTED_PROXY_HOPS|CLIENT_ADDRESS)'\)\s*(\|\||\?\?)/.test(index), 'no default hop count or client address mode')
  assert.equal((index.match(/x-forwarded-for/gi) ?? []).length, 1, 'the forwarding header is read in one place only')
  assert.match(index, /clientIpFor\(clientMode, \(\) => req\.headers\.get\('x-forwarded-for'\)\)/, 'and only through clientIpFor, which never reads it in ignore mode')
  assert.ok(!/x-real-ip|cf-connecting-ip|true-client-ip|'forwarded'\)/i.test(index), 'no other client address header is read')
  assert.match(index, /rateKeysForMode\(clientMode!, email, clientIp, env\('WAITLIST_RATE_SALT'\)\)/)
  assert.ok(!/SUPABASE_DB_URL|SUPABASE_SERVICE_ROLE_KEY|SUPABASE_SECRET|service_role/.test(index), 'no privileged credential is read')
  const handler = code(read('supabase/functions/join-waitlist/handler.ts'))
  assert.match(handler, /'https:\/\/challenges\.cloudflare\.com\/turnstile\/v0\/siteverify'/)
  assert.ok(!/trustedHops = 1|trustedHops\?/.test(handler), 'clientIpFrom has no default hop count')
})

test('every e2e/edge file is marked test only', () => {
  for (const f of walk('e2e/edge')) assert.match(read(f), /^\/\/ TEST ONLY\. Never deployed/, f)
})

test('nothing deploys any function but join-waitlist, avatar and post-media', () => {
  const files = [...walk('.github'), ...walk('scripts'), ...walk('docs'), 'package.json'].filter((p) => !p.endsWith('.test.mjs'))
  for (const f of files) {
    for (const m of read(f).matchAll(/functions deploy\s+([^\s`'"]+)/g)) {
      assert.ok(['join-waitlist', 'avatar', 'post-media'].includes(m[1]), `${f} deploys ${m[1]}`)
    }
  }
})

test('the staging rollback inventory covers every object the waitlist migrations create', () => {
  const sql = read('scripts/db/staging-rollback-waitlist.sql')
  const inventory = [...sql.matchAll(/^\s*\(\s*\d+,\s*'([^']+)',\s*'([^']+)'/gm)].map((m) => [m[1], m[2]])
  const names = inventory.map(([, n]) => n)
  const migrations = ['supabase/migrations/20261110000000_waitlist.sql', 'supabase/migrations/20261111000000_waitlist_admin_tools.sql'].map(read).join('\n')
  const created = [
    ...[...migrations.matchAll(/^create (?:or replace )?function ([a-z_.]+)\(/gm)].map((m) => ['function', m[1]]),
    ...[...migrations.matchAll(/^create table ([a-z_.]+)/gm)].map((m) => ['table', m[1]]),
    ...[...migrations.matchAll(/^create view ([a-z_.]+)/gm)].map((m) => ['view', m[1]]),
    ...[...migrations.matchAll(/^create schema ([a-z_]+)/gm)].map((m) => ['schema', m[1]]),
    ...[...migrations.matchAll(/^create trigger ([a-z_]+)/gm)].map((m) => ['trigger', m[1]]),
    ...[...migrations.matchAll(/create role ([a-z_]+) login/g)].map((m) => ['role', m[1]]),
  ]
  assert.ok(created.length >= 30, `found ${created.length} created objects`)
  for (const [kind, name] of created) {
    const hit = inventory.some(([k, n]) => k === kind && (n === name || n.startsWith(`${name}(`) || n.startsWith(`${name} on `)))
    assert.ok(hit, `the rollback inventory is missing ${kind} ${name}`)
  }
  // And nothing else: every inventory function or table comes from these migrations.
  for (const [kind, name] of inventory.filter(([k]) => ['function', 'table', 'view', 'schema'].includes(k))) {
    assert.ok(created.some(([k, n]) => k === kind && name.split('(')[0] === n), `the rollback inventory names ${kind} ${name}, which these migrations did not create`)
  }
  assert.ok(names.includes('20261110000000 waitlist') && names.includes('20261111000000 waitlist_admin_tools'))
})

test('the acquisition rollback inventory covers every object the acquisition migration creates or adds', () => {
  const sql = read('scripts/db/staging-rollback-acquisition.sql')
  const inventory = [...sql.matchAll(/^\s*\(\s*\d+,\s*'([^']+)',\s*'([^']+)'/gm)].map((m) => [m[1], m[2]])
  const migration = read('supabase/migrations/20261116000000_creator_acquisition.sql')
  // It must not redefine anything the waitlist migrations own, so it can be removed on its own.
  assert.doesNotMatch(migration, /create or replace/i)
  const created = [
    ...[...migration.matchAll(/^create function ([a-z0-9_.]+)\(/gm)].map((m) => ['function', m[1]]),
    ...[...migration.matchAll(/^create table ([a-z_.]+)/gm)].map((m) => ['table', m[1]]),
    ...[...migration.matchAll(/^create trigger ([a-z_]+)/gm)].map((m) => ['trigger', m[1]]),
    ...[...migration.matchAll(/^alter table (ops\.[a-z_]+)\n((?:\s+.*\n)+?)(?=\S|\n)/gm)].flatMap((m) => [
      ...[...m[2].matchAll(/add column ([a-z_]+)/g)].map((c) => ['column', `${m[1]}.${c[1]}`]),
      ...[...m[2].matchAll(/add constraint ([a-z_]+)/g)].map((c) => ['constraint', `${c[1]} on ${m[1]}`]),
    ]),
  ]
  assert.ok(created.length >= 25, `found ${created.length} created objects`)
  for (const [kind, name] of created) {
    const hit = inventory.some(([k, n]) => k === kind && (n === name || n.startsWith(`${name}(`) || n.startsWith(`${name} on `)))
    assert.ok(hit, `the acquisition rollback inventory is missing ${kind} ${name}`)
  }
  for (const [kind, name] of inventory.filter(([k]) => ['function', 'table', 'column', 'constraint'].includes(k))) {
    assert.ok(created.some(([k, n]) => k === kind && (name.split('(')[0] === n || name === n)), `the acquisition rollback names ${kind} ${name}, which the migration did not create`)
  }
  assert.ok(inventory.some(([, n]) => n === '20261116000000 creator_acquisition'))
  assert.doesNotMatch(sql.replace(/^\s*--.*$/gm, ''), /cascade|drop owned|reassign owned/i)
})
