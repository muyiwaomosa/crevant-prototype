#!/usr/bin/env node
// MEMBER PRODUCTION: releases ONE named held migration out of order, the
// official Splitpost account (20261225000000, BL-009 / UX-004-05), and nothing
// else. docs/sp-mvp-ext-001/26-OFFICIAL-ACCOUNT-RELEASE.md is the procedure.
//
// Why it exists. Member Production already records migrations newer than
// 20261225000000 (the independent ones, 20261228000000 to 20261231920000), so
// `supabase db push` without --include-all refuses it, and the member
// Production workflow never passes --include-all (which would push EVERY
// older pending migration, not one). This applies exactly one approved file in
// one transaction and records it, as db push would, with checks before, inside
// and after.
//
//   plan      Static (no database): what the migration needs, what it creates,
//             what it replaces and which later migrations define or use the
//             same objects; the hold rules (R1 to R4) in the released state.
//   verify    plan, then the target database READ ONLY: the history, the base
//             it needs, drift of every function it replaces, objects that
//             already exist, and a report on existing data. Changes nothing.
//   apply     verify, then in ONE transaction: the approved file (a hashed
//             copy), a before/after catalog comparison (only the objects it
//             replaces may change; nothing may be dropped, and no grant may
//             change), and the history row. Needs the phrase.
//   rollback-verify / rollback
//             Removes it again, only while nothing depends on it: no official
//             account set up (no rows in its tables) and no migration that
//             needs it recorded. Restores the earlier definitions and checks
//             them against the earlier migration files. Needs its phrase.
//
// Refusals (each tested in scripts/members-out-of-order-release.test.mjs or
// scripts/db/members-out-of-order-release-test.sh): any other version; a file
// that is missing, duplicated or differs from supabase/approved-migrations.sha256;
// transaction control or psql commands in the file; a need on a held migration;
// a newer migration that redefines, creates or statically rewrites what it
// replaces, creates or rewrites (it would regress them); a newer migration
// that uses what it replaces without a reviewed, same-signature entry; the
// hold rules failing once it is released; a target that lacks a migration it
// needs or the base before it, records an unknown or another held migration,
// has nothing newer recorded (then it is not out of order: use the normal
// apply), already has any object it creates, or has a replaced function whose
// body is not the one its last migration wrote (drift); a wrong phrase.
// A second apply once it is recorded and intact is a no-op (exit 0).
//
// Input: MEMBERS_PRODUCTION_DATABASE_URL (verify, apply, rollback*), only
// after the workflow has verified the target and the identity marker.
// Exit: 0 done or nothing to do; 1 refused or failed; 2 usage.
//
// Usage: node scripts/db/members-out-of-order-release.mjs <mode> --version 20261225000000 [--confirm "<phrase>"] [--root <repository>]
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { footprint, heldGuardProblems, REVIEWED_REDEFINITION_USES, signatures, stripComments, unguardedUse } from './members-held-guard.mjs'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

// The only migrations this procedure may release out of order. Adding one is a
// reviewed change with its own founder authorization.
export const RELEASES = {
  '20261225000000': {
    name: 'official_account',
    applyPhrase: 'RELEASE 20261225000000 TO MEMBER PRODUCTION OUT OF ORDER',
    rollbackPhrase: 'REMOVE 20261225000000 FROM MEMBER PRODUCTION',
    // The tested staging rollback; its restore-and-remove section is reused verbatim.
    rollbackSource: 'scripts/db/staging-rollback-official-account.sql',
    rollbackStart: '-- The definitions from before 20261225000000, unchanged.',
    rollbackEnd: "delete from supabase_migrations.schema_migrations where version = '20261225000000';",
    // A row in any of these means the official account was set up or used: no rollback.
    dataTables: ['social.official_account', 'social.official_posts', 'social.official_deliveries', 'social.official_auto_follows', 'ops.official_actions'],
  },
}
// Hosted projects that are never member Production (staging, the waitlist project).
const NOT_MEMBER_PRODUCTION = ['kpudeppgokpjhvaqrprn', 'hmrliwoychnqrbbydorg']
const LOCK_KEY = 'splitpost-members-out-of-order-release'

const sha256 = (b) => createHash('sha256').update(b).digest('hex')
const md5 = (s) => createHash('md5').update(s).digest('hex')
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const lit = (s) => `'${String(s).replace(/'/g, "''")}'`
const arr = (xs) => `array[${xs.map(lit).join(', ')}]::text[]`
// The code that can use an object (as the hold guard reads it): no comments of either kind.
const usesCode = (sql) => stripComments(sql).toLowerCase().replace(/\bcomment\s+on\s+[^;']*?\s+is\s+'(?:[^']|'')*'\s*;/g, '')
// Top level only: comments and every dollar-quoted body removed.
const topLevel = (sql) => stripComments(sql).replace(/\$([a-z_]*)\$[\s\S]*?\$\1\$/gi, ' ')

/** The body (prosrc) of the last definition of a function in a migration, exactly as PostgreSQL stores it; null if none. */
export function functionBody(sql, name) {
  const re = new RegExp(`create\\s+(?:or\\s+replace\\s+)?function\\s+${esc(name)}\\s*\\(`, 'gi')
  let body = null
  for (const m of sql.matchAll(re)) {
    const rest = sql.slice(m.index)
    const q = rest.match(/\bas\s+\$([a-z_]*)\$/i)
    if (!q) continue
    const start = q.index + q[0].length
    const end = rest.indexOf(`$${q[1]}$`, start)
    if (end > start) body = rest.slice(start, end)
  }
  return body
}

function migrations(root) {
  const files = readdirSync(join(root, 'supabase/migrations')).filter((f) => /^\d{14}_[a-z0-9_]+\.sql$/.test(f)).sort()
  return { files, sqlOf: new Map(files.map((f) => [f.slice(0, 14), readFileSync(join(root, 'supabase/migrations', f), 'utf8')])) }
}
function listsOf(root) {
  const held = execFileSync('bash', [join(root, 'scripts/db/members-subset.sh'), 'held'], { encoding: 'utf8', cwd: root, stdio: ['ignore', 'pipe', 'pipe'] }).trim().split('\n').filter(Boolean)
  const independent = readFileSync(join(root, 'supabase/members-independent-migrations.txt'), 'utf8').split('\n')
    .filter((l) => /^[0-9]{14}\s/.test(l)).map((l) => l.slice(0, 14)).sort()
  return { held, independent }
}

/**
 * A copy of the repository's lists in which `version` is released (not held, listed as independent),
 * the migrations and scripts linked, for the hold rules. Returns the copy's root; the caller removes it.
 */
export function releasedCopy(root, version) {
  const t = mkdtempSync(join(tmpdir(), 'oor-released-'))
  mkdirSync(join(t, 'supabase'))
  symlinkSync(join(resolve(root), 'scripts'), join(t, 'scripts'))
  symlinkSync(join(resolve(root), 'supabase/migrations'), join(t, 'supabase/migrations'))
  copyFileSync(join(root, 'supabase/approved-migrations.sha256'), join(t, 'supabase/approved-migrations.sha256'))
  copyFileSync(join(root, 'supabase/config.toml'), join(t, 'supabase/config.toml'))
  if (existsSync(join(root, 'supabase/templates'))) cpSync(join(root, 'supabase/templates'), join(t, 'supabase/templates'), { recursive: true })
  const held = readFileSync(join(root, 'supabase/members-held-migrations.txt'), 'utf8').split('\n').filter((l) => !l.startsWith(`${version} `)).join('\n')
  writeFileSync(join(t, 'supabase/members-held-migrations.txt'), held)
  const ind = readFileSync(join(root, 'supabase/members-independent-migrations.txt'), 'utf8')
  writeFileSync(join(t, 'supabase/members-independent-migrations.txt'),
    ind.split('\n').some((l) => l.startsWith(`${version} `)) ? ind : `${ind.replace(/\n*$/, '\n')}${version} released out of order (docs/sp-mvp-ext-001/26-OFFICIAL-ACCOUNT-RELEASE.md)\n`)
  return t
}

/**
 * Everything the repository says about releasing `version` out of order. No database.
 * problems: refusals (empty when it may proceed). The rest describes the release.
 */
export function staticPlan(root, version) {
  const problems = []
  const rel = RELEASES[version]
  if (!rel) return { version, problems: [`refused: ${version} is not a migration this procedure releases out of order (only ${Object.keys(RELEASES).join(', ')}); anything else is pushed by the member Production workflow or needs its own reviewed procedure`] }
  const { files, sqlOf } = migrations(root)
  const mine = files.filter((f) => f.startsWith(`${version}_`))
  if (mine.length !== 1) return { version, problems: [`refused: ${version} is ${mine.length ? 'more than one' : 'not a'} migration file in supabase/migrations`] }
  const file = mine[0]
  if (file !== `${version}_${rel.name}.sql`) problems.push(`refused: ${file} is not the approved name ${version}_${rel.name}.sql`)
  const bytes = readFileSync(join(root, 'supabase/migrations', file))
  const sha = sha256(bytes)
  const approvedLine = readFileSync(join(root, 'supabase/approved-migrations.sha256'), 'utf8').split('\n').find((l) => l.endsWith(`  supabase/migrations/${file}`))
  const approved = approvedLine ? approvedLine.slice(0, 64) : null
  if (!approved) problems.push(`refused: ${file} is not in supabase/approved-migrations.sha256`)
  else if (approved !== sha) problems.push(`refused: ${file} has sha256 ${sha}, not the approved ${approved} (supabase/approved-migrations.sha256)`)
  const sql = bytes.toString('utf8')
  const top = topLevel(sql).toLowerCase()
  if (/^\s*\\/m.test(stripComments(sql))) problems.push(`refused: ${file} contains a psql command (a line starting with a backslash)`)
  if (/(^|;)\s*(begin|commit|rollback|end|abort|start\s+transaction|savepoint|release\s+savepoint)\s*(;|$|\s+(transaction|work)\b)/m.test(top)) problems.push(`refused: ${file} contains transaction control; it must run inside this procedure's single transaction`)
  if (/\bconcurrently\b|\bvacuum\b|\balter\s+system\b|\bcreate\s+database\b/.test(top)) problems.push(`refused: ${file} contains a statement that cannot run inside a transaction`)
  // A file that is not exactly the approved one is refused before anything else is read.
  if (problems.length) return { version, name: rel.name, file, sha256: sha, approved, problems }

  let lists
  try { lists = listsOf(root) } catch (e) { return { version, problems: [...problems, `refused: the member Production hold lists are invalid: ${String(e.stderr || e.message).trim()}`] } }
  const { held, independent } = lists
  const state = held.includes(version) ? 'held' : independent.includes(version) ? 'released' : 'other'
  if (state === 'other') problems.push(`refused: ${version} is neither held (supabase/members-held-migrations.txt) nor listed as released (supabase/members-independent-migrations.txt)`)
  const versions = files.map((f) => f.slice(0, 14))
  const heldOthers = held.filter((v) => v !== version)
  const unheld = versions.filter((v) => v !== version && !heldOthers.includes(v))
  // On member Production: everything unheld. Newer than it: the independent ones (and, later, released held ones).
  const laterOnProduction = unheld.filter((v) => v > version)
  const fp = new Map([...sqlOf].map(([v, s]) => [v, footprint(s)]))
  const me = fp.get(version)
  const code = usesCode(sql)

  // What it needs: objects it uses (without an existence guard) that another migration creates.
  const needsBy = new Map()
  const heldNeeds = new Set()
  const created = new Map() // object -> versions creating it
  for (const v of versions) {
    if (v === version) continue
    for (const n of [...fp.get(v).creates].filter((x) => x.includes('.'))) created.set(n, [...(created.get(n) ?? []), v])
    for (const s of fp.get(v).schemas) created.set(`schema ${s}`, [...(created.get(`schema ${s}`) ?? []), v])
  }
  for (const [n, vs] of created) {
    if (me.creates.has(n)) continue
    const used = n.startsWith('schema ') ? unguardedUse(code, n.slice(7), true) : unguardedUse(code, n)
    if (!used) continue
    const before = vs.filter((v) => v < version && unheld.includes(v))
    if (before.length) {
      const by = before[0]
      needsBy.set(by, [...(needsBy.get(by) ?? []), n])
    } else if (vs.some((v) => heldOthers.includes(v))) {
      vs.filter((v) => heldOthers.includes(v)).forEach((v) => heldNeeds.add(v))
      problems.push(`refused: it uses ${n}, which only the held ${vs.filter((v) => heldOthers.includes(v)).join(', ')} creates`)
    } else problems.push(`refused: it uses ${n}, which only the newer ${vs.join(', ')} creates (a database built in version order would differ)`)
  }
  for (const l of me.literals) {
    const owners = versions.filter((v) => v !== version && fp.get(v).literals.has(l))
    if (owners.some((v) => laterOnProduction.includes(v))) problems.push(`refused: it adds the value '${l}', which the newer ${owners.join(', ')} also adds`)
  }

  // What it replaces, who else defines it, and its expected bodies before and after.
  const replaces = []
  for (const n of [...me.replaces, ...me.altered].filter((x, i, a) => x.includes('.') && a.indexOf(x) === i)) {
    const definers = versions.filter((v) => v !== version && (fp.get(v).creates.has(n) || fp.get(v).replaces.has(n) || fp.get(v).altered.has(n)))
    const earlier = definers.filter((v) => v < version && unheld.includes(v))
    const laterApplied = definers.filter((v) => laterOnProduction.includes(v))
    const laterHeld = definers.filter((v) => v > version && heldOthers.includes(v))
    const kind = signatures(sql, n)[0]?.startsWith('select') ? 'view' : 'function'
    const baseline = earlier.at(-1) ?? null
    if (!baseline) problems.push(`refused: it replaces ${n}, which no earlier applied migration creates`)
    for (const v of laterApplied) problems.push(`refused: it replaces ${n}, which the newer ${v} (applied on member Production) also defines: applying it out of order would regress ${v}`)
    replaces.push({
      object: n, kind, baseline, laterApplied, laterHeld,
      before: kind === 'function' && baseline ? functionBody(sqlOf.get(baseline), n) : null,
      after: kind === 'function' ? functionBody(sql, n) : null,
      // Held migrations released after it may replace it again (20270108000000 does): their bodies count once recorded.
      laterHeldBodies: kind === 'function' ? Object.fromEntries(laterHeld.map((v) => [v, functionBody(sqlOf.get(v), n)])) : {},
    })
  }
  // Objects it creates that a newer applied migration also creates (a collision on member Production).
  for (const n of me.creates) {
    const also = laterOnProduction.filter((v) => fp.get(v).creates.has(n) || fp.get(v).replaces.has(n))
    if (also.length) problems.push(`refused: it creates ${n}, which the newer ${also.join(', ')} also defines`)
  }
  // Shared check constraints: a static rewrite applied later would drop a newer migration's values (R4).
  for (const [c, dynamic] of me.constraints) {
    const also = laterOnProduction.filter((v) => fp.get(v).constraints.has(c))
    if (also.length && !dynamic) problems.push(`refused: it rewrites the constraint ${c} with a static list, and the newer ${also.join(', ')} rewrites it too`)
  }
  // Newer applied migrations that use what it replaces: only reviewed pairs with the same signature (R3).
  const touches = []
  const activates = []
  for (const v of laterOnProduction) {
    const c = usesCode(sqlOf.get(v))
    for (const r of replaces) {
      if (!new RegExp(`\\b${esc(r.object)}\\b`).test(c) || r.laterApplied.includes(v)) continue
      const reviewed = REVIEWED_REDEFINITION_USES.find(([o, h]) => o === r.object && h === version)
      const baseSig = r.baseline ? signatures(sqlOf.get(r.baseline), r.object).pop() : undefined
      const heldSig = signatures(sql, r.object).pop()
      const same = baseSig !== undefined && baseSig === heldSig
      touches.push({ migration: v, object: r.object, reviewed: Boolean(reviewed), sameSignature: same })
      if (!reviewed) problems.push(`refused: the newer ${v} uses ${r.object}, which it replaces, and the pair is not reviewed (scripts/db/members-held-guard.mjs REVIEWED_REDEFINITION_USES)`)
      else if (!same) problems.push(`refused: the newer ${v} uses ${r.object}, whose signature it changes (${baseSig} to ${heldSig})`)
    }
    const joined = c.replace(/'\s*\|\|\s*'/g, '')
    const reads = [...me.creates].filter((n) => n.includes('.') && new RegExp(`\\b${esc(n)}\\b`).test(joined))
    if (reads.length) activates.push({ migration: v, objects: reads })
  }

  // The hold rules (R1 to R4) once it is released: the held list without it, the independent list with it.
  let releasedProblems = []
  if (state !== 'other') {
    const t = releasedCopy(root, version)
    try { releasedProblems = heldGuardProblems(t) } catch (e) { releasedProblems = [`the released lists are invalid: ${String(e.stderr || e.message).trim()}`] } finally { rmSync(t, { recursive: true, force: true }) }
    for (const p of releasedProblems) problems.push(`refused: once released, the hold rules fail: ${p}`)
  }
  const triggers = [...top.matchAll(/create\s+trigger\s+([a-z_][a-z0-9_]*)[\s\S]*?\bon\s+([a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*)/g)].map((m) => ({ name: m[1], table: m[2] }))
  return {
    version, name: rel.name, file, sha256: sha, approved, state, problems,
    needs: [...needsBy].sort().map(([migration, objects]) => ({ migration, objects: objects.sort() })),
    heldNeeds: [...heldNeeds].sort(),
    creates: [...me.creates].filter((n) => n.includes('.')).sort(),
    triggers, replaces, touches, activates,
    laterOnProduction, unheldBefore: unheld.filter((v) => v < version), heldOthers,
    releasedProblems, allowedLater: independent.filter((v) => v !== version),
  }
}

// ---------------------------------------------------------------- the database

export function refuseUrl(url) {
  if (!url) return 'MEMBERS_PRODUCTION_DATABASE_URL is not set'
  if (NOT_MEMBER_PRODUCTION.some((r) => url.includes(r))) return 'refused: that URL names staging or the waitlist project, never member Production'
  return null
}
const isLocal = (url) => /@(127\.0\.0\.1|localhost)(:|\/)/.test(url)

function psql(url, args, input) {
  const r = spawnSync('psql', [url, '-X', '-q', '-v', 'ON_ERROR_STOP=1', ...args], { encoding: 'utf8', input, env: { ...process.env, PGCONNECT_TIMEOUT: process.env.PGCONNECT_TIMEOUT || '15' } })
  return { code: r.status, out: r.stdout ?? '', err: r.stderr ?? '' }
}
function readJson(url, sql) {
  const r = spawnSync('psql', [url, '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-c', 'begin transaction read only', '-c', sql, '-c', 'rollback'],
    { encoding: 'utf8', env: { ...process.env, PGOPTIONS: '-c default_transaction_read_only=on', PGCONNECT_TIMEOUT: process.env.PGCONNECT_TIMEOUT || '15' } })
  if (r.status !== 0) throw new Error(`could not read the database: ${(r.stderr || '').trim().split('\n').slice(-2).join(' ')}`)
  const line = r.stdout.split('\n').map((l) => l.trim()).find((l) => l.startsWith('{'))
  return JSON.parse(line)
}

const fnExists = (n) => `exists (select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace s on s.oid = p.pronamespace where s.nspname || '.' || p.proname = ${n})`
/** Read-only facts about the target for the plan. */
export function readFacts(url, plan) {
  const hist = readJson(url, `select json_build_object('history', to_regclass('supabase_migrations.schema_migrations') is not null)`)
  if (!hist.history) return { history: false }
  const needed = [...new Set(plan.needs.flatMap((n) => n.objects))].filter((n) => !n.startsWith('schema '))
  const fns = plan.replaces.filter((r) => r.kind === 'function').map((r) => r.object)
  const views = plan.replaces.filter((r) => r.kind === 'view').map((r) => r.object)
  const rel = RELEASES[plan.version]
  return readJson(url, `select json_build_object(
    'history', true,
    'server', current_setting('server_version'),
    'recorded', (select coalesce(json_agg(version::text order by version), '[]') from supabase_migrations.schema_migrations),
    'historyColumns', (select json_agg(column_name::text order by column_name) from information_schema.columns where table_schema = 'supabase_migrations' and table_name = 'schema_migrations'),
    'present', (select coalesce(json_agg(n), '[]') from unnest(${arr(plan.creates)}) n where to_regclass(n) is not null or ${fnExists('n')}),
    'triggers', (select coalesce(json_agg(t.tgname::text), '[]') from pg_catalog.pg_trigger t where not t.tgisinternal and t.tgname = any(${arr(plan.triggers.map((t) => t.name))})),
    'missingNeeds', (select coalesce(json_agg(n), '[]') from unnest(${arr(needed)}) n where to_regclass(n) is null and not ${fnExists('n')}),
    'bodies', (select coalesce(json_object_agg(n, (select coalesce(json_agg(md5(p.prosrc)), '[]') from pg_catalog.pg_proc p join pg_catalog.pg_namespace s on s.oid = p.pronamespace where s.nspname || '.' || p.proname = n)), '{}') from unnest(${arr(fns)}) n),
    'views', (select coalesce(json_object_agg(n, to_regclass(n) is not null), '{}') from unnest(${arr(views)}) n),
    'data', json_build_object(
      'members', (select count(*) from ops.member_access a where a.status = 'active' and (a.expires_at is null or a.expires_at > now())),
      'profiles', (select count(*) from public.profiles),
      'posts', (select count(*) from social.posts),
      'follows', (select count(*) from social.follows),
      'onboarded', (select count(*) from social.profile_details d where d.onboarded_at is not null),
      'waitlist', case when to_regclass('ops.waitlist') is null then null else (xpath('/row/c/text()', query_to_xml('select count(*) as c from ops.waitlist', false, true, '')))[1]::text::bigint end,
      'splitpost_taken', exists (select 1 from public.profiles p where p.username = 'splitpost'),
      'reads_as_splitpost', (select count(*) from public.profiles p where pg_catalog.strpos(pg_catalog.regexp_replace(pg_catalog.translate(pg_catalog.lower(coalesce(p.username, '') || ' ' || coalesce(p.display_name, '')), '013457$@!|', 'oieastsaii'), '[^a-z]', '', 'g'), 'splitpost') > 0)
    ),
    'officialRows', (select coalesce(json_object_agg(n, case when to_regclass(n) is null then null else (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %s', n), false, true, '')))[1]::text::bigint end), '{}') from unnest(${arr(rel.dataTables)}) n)
  )`)
}

/**
 * What the facts mean: { state: 'pending' | 'applied', problems, warnings }.
 * Pure (tested with synthetic facts). 'applied' with no problems is the idempotent no-op.
 */
export function judge(plan, facts, { files = null } = {}) {
  const problems = []
  const warnings = []
  if (!facts.history) return { state: 'pending', problems: ['refused: the database has no migration history (supabase_migrations.schema_migrations)'], warnings }
  const recorded = facts.recorded
  const known = files ?? null
  if (known) for (const v of recorded) if (!known.includes(v)) problems.push(`refused: ${v} is recorded on the database but is not a migration in this repository`)
  if (recorded.includes(plan.version)) {
    const missing = plan.creates.filter((n) => !facts.present.includes(n))
    if (missing.length) problems.push(`refused: ${plan.version} is recorded but ${missing.length} of its objects are missing (${missing.slice(0, 5).join(', ')}): investigate`)
    for (const r of plan.replaces.filter((x) => x.kind === 'function')) {
      const live = facts.bodies[r.object] ?? []
      const newer = Object.keys(r.laterHeldBodies ?? {}).filter((v) => recorded.includes(v)).sort().at(-1)
      const want = newer ? r.laterHeldBodies[newer] : r.after
      if (!(live.length === 1 && live[0] === md5(want ?? ''))) problems.push(`refused: ${plan.version} is recorded but ${r.object} is not ${newer ? `the definition of ${newer}, recorded after it` : 'its definition'}: investigate`)
    }
    return { state: 'applied', problems, warnings }
  }
  for (const v of plan.heldOthers) if (recorded.includes(v)) problems.push(`refused: the held ${v} is recorded on the database: the hold was bypassed; investigate first`)
  const missingBase = plan.unheldBefore.filter((v) => !recorded.includes(v))
  if (missingBase.length) problems.push(`refused: the database lacks ${missingBase.length} earlier migration(s) it is built on (${missingBase.slice(0, 5).join(', ')}): apply those first with the member Production workflow`)
  for (const n of plan.needs) if (!recorded.includes(n.migration)) problems.push(`refused: it needs ${n.migration} (${n.objects.slice(0, 3).join(', ')}), which is not recorded`)
  if (facts.missingNeeds.length) problems.push(`refused: objects it needs are missing on the database: ${facts.missingNeeds.slice(0, 5).join(', ')}`)
  const newer = recorded.filter((v) => v > plan.version)
  if (!newer.length) problems.push(`refused: nothing newer than ${plan.version} is recorded, so this is not out of order: release it with the normal member Production plan and apply`)
  const unexpected = newer.filter((v) => !plan.laterOnProduction.includes(v))
  if (unexpected.length) problems.push(`refused: newer migrations are recorded that member Production should not have: ${unexpected.join(', ')}`)
  if (facts.present.length) problems.push(`refused: ${facts.present.length} object(s) it creates already exist although ${plan.version} is not recorded (a partial or hand-made change): ${facts.present.slice(0, 5).join(', ')}`)
  if (facts.triggers.length) problems.push(`refused: triggers it creates already exist: ${facts.triggers.join(', ')}`)
  for (const r of plan.replaces) {
    if (r.kind === 'function') {
      const live = facts.bodies[r.object] ?? []
      if (live.length !== 1) problems.push(`refused: ${r.object} has ${live.length} definitions on the database (expected exactly one)`)
      else if (live[0] !== md5(r.before ?? '')) problems.push(`refused: ${r.object} on the database is not the definition ${r.baseline} wrote (drift: a hand-made or unrecorded change would be overwritten)`)
    } else if (!facts.views[r.object]) problems.push(`refused: the view ${r.object} is missing on the database`)
  }
  for (const c of ['version']) if (!facts.historyColumns?.includes(c)) problems.push(`refused: the migration history has no ${c} column`)
  const d = facts.data ?? {}
  if (d.splitpost_taken) warnings.push('the username splitpost is already taken: the official account setup (a separate, later step) would refuse until that is resolved')
  if (d.reads_as_splitpost > 0) warnings.push(`${d.reads_as_splitpost} existing profile(s) have a name that reads as "splitpost": they keep it; only setting or changing a name to one is refused from now on`)
  if (d.waitlist) warnings.push(`ops.waitlist holds ${d.waitlist} row(s): member Production should hold none (supabase/tests-members/001_member_production.sql); the release neither reads nor changes them`)
  return { state: 'pending', problems, warnings }
}

// The catalog, as compared before and after inside the apply transaction.
const SNAPSHOT = `
  select 'function'::text as kind, p.oid, s.nspname || '.' || p.proname as name, p.oid::regprocedure::text as ident,
         md5(p.prosrc || coalesce(p.proconfig::text, '') || p.prosecdef::text || p.provolatile::text || pg_catalog.pg_get_function_result(p.oid)) as def,
         coalesce(p.proacl::text, '') as acl, p.proowner as owner
  from pg_catalog.pg_proc p join pg_catalog.pg_namespace s on s.oid = p.pronamespace
  where s.nspname not in ('pg_catalog', 'information_schema') and s.nspname not like 'pg\\_%'
  union all
  select case c.relkind when 'v' then 'view' when 'm' then 'view' else 'table' end, c.oid, s.nspname || '.' || c.relname, c.oid::regclass::text,
         case when c.relkind in ('v', 'm') then md5(pg_catalog.pg_get_viewdef(c.oid))
              else md5(coalesce((select string_agg(a.attname || ':' || a.atttypid || ':' || a.attnotnull || ':' || a.attisdropped || ':' || coalesce(pg_catalog.pg_get_expr(d.adbin, d.adrelid), ''), ',' order by a.attnum)
                                 from pg_catalog.pg_attribute a left join pg_catalog.pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
                                 where a.attrelid = c.oid and a.attnum > 0), '') || c.relrowsecurity::text) end,
         coalesce(c.relacl::text, ''), c.relowner
  from pg_catalog.pg_class c join pg_catalog.pg_namespace s on s.oid = c.relnamespace
  where c.relkind in ('r', 'p', 'v', 'm') and s.nspname not in ('pg_catalog', 'information_schema') and s.nspname not like 'pg\\_%'
  union all
  select 'trigger', t.oid, t.tgrelid::regclass::text || '.' || t.tgname, t.tgrelid::regclass::text || '.' || t.tgname, md5(pg_catalog.pg_get_triggerdef(t.oid) || t.tgenabled::text), '', 0::oid
  from pg_catalog.pg_trigger t where not t.tgisinternal
  union all
  select 'constraint', k.oid, k.conrelid::regclass::text || '.' || k.conname, k.conrelid::regclass::text || '.' || k.conname, md5(pg_catalog.pg_get_constraintdef(k.oid)), '', 0::oid
  from pg_catalog.pg_constraint k join pg_catalog.pg_namespace s on s.oid = k.connamespace
  where k.conrelid <> 0 and s.nspname not in ('pg_catalog', 'information_schema') and s.nspname not like 'pg\\_%'
  union all
  select 'policy', y.oid, y.polrelid::regclass::text || '.' || y.polname, y.polrelid::regclass::text || '.' || y.polname,
         md5(y.polcmd::text || y.polpermissive::text || y.polroles::text || coalesce(pg_catalog.pg_get_expr(y.polqual, y.polrelid), '') || coalesce(pg_catalog.pg_get_expr(y.polwithcheck, y.polrelid), '')), '', 0::oid
  from pg_catalog.pg_policy y
  union all
  select 'schema', n.oid, n.nspname, n.nspname, '', coalesce(n.nspacl::text, ''), n.nspowner
  from pg_catalog.pg_namespace n where n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg\\_%'`

function dollar(text) {
  let tag
  do { tag = `oor_${randomBytes(6).toString("hex")}` } while (text.includes(tag))
  return `$${tag}$${text}$${tag}$`
}

/** The apply transaction for a verified plan; the migration is included from `copy` (a hashed copy). */
export function applySql(plan, copy, sqlText, newest, { failBeforeCommit = false } = {}) {
  const allowed = plan.replaces.map((r) => r.object)
  return `\\set ON_ERROR_STOP on
\\pset footer off
begin;
set local lock_timeout = '10s';
set local statement_timeout = '300s';
select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(${lit(LOCK_KEY)}));
-- No CLI push or other release can record a migration while this runs.
lock table supabase_migrations.schema_migrations in exclusive mode;
do $oor$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = ${lit(plan.version)}) then
    raise exception 'refused, nothing changed: ${plan.version} was recorded meanwhile';
  end if;
  if (select max(version) from supabase_migrations.schema_migrations) is distinct from ${lit(newest)} then
    raise exception 'refused, nothing changed: the migration history changed since it was verified';
  end if;
end $oor$;
create temp view oor_catalog as ${SNAPSHOT};
create temp table oor_before on commit drop as select * from oor_catalog;

-- ${plan.file} (sha256 ${plan.sha256}), from a verified copy.
\\i ${lit(copy)}

-- Later migrations stay authoritative: only what ${plan.version} replaces may change; nothing is removed; no grant or owner changes.
do $oor$
declare
  v_bad text[] := array[]::text[];
  v_changed text[] := array[]::text[];
  r record;
begin
  for r in select b.kind, b.name, b.ident, b.def, b.acl, b.owner, a.oid is null as gone, a.def as new_def, a.acl as new_acl, a.owner as new_owner
           from oor_before b left join oor_catalog a on a.kind = b.kind and a.oid = b.oid loop
    if r.gone then
      v_bad := v_bad || (r.kind || ' ' || r.ident || ' was removed');
    else
      if r.new_def is distinct from r.def then
        if r.kind in ('function', 'view') and r.name = any(${arr(allowed)}) then
          v_changed := v_changed || r.name;
        else
          v_bad := v_bad || (r.kind || ' ' || r.ident || ' changed');
        end if;
      end if;
      if r.new_acl is distinct from r.acl or r.new_owner is distinct from r.owner then
        v_bad := v_bad || (r.kind || ' ' || r.ident || ' changed its grants or owner');
      end if;
    end if;
  end loop;
  if cardinality(v_bad) > 0 then
    raise exception 'refused, rolled back: % (only ${allowed.length} replaced objects may change)', array_to_string(v_bad[1:10], '; ');
  end if;
  if (select count(distinct x) from unnest(v_changed) x) <> ${allowed.length} then
    raise exception 'refused, rolled back: expected exactly ${allowed.length} replaced definitions, saw %', array_to_string(v_changed, ', ');
  end if;
end $oor$;

-- Recorded as the Supabase CLI records a migration (the statements column, where the history has one).
do $oor$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'supabase_migrations' and table_name = 'schema_migrations' and column_name = 'statements') then
    execute 'insert into supabase_migrations.schema_migrations (version, name, statements) values ($1, $2, $3)'
      using ${lit(plan.version)}, ${lit(plan.name)}, array[${dollar(sqlText)}]::text[];
  else
    execute 'insert into supabase_migrations.schema_migrations (version, name) values ($1, $2)' using ${lit(plan.version)}, ${lit(plan.name)};
  end if;
end $oor$;
${failBeforeCommit ? "do $oor$ begin raise exception 'test: failure injected before commit'; end $oor$;\n" : ''}commit;
`
}

/** The rollback transaction: guards, the staging rollback's restore-and-remove section, the history row. */
export function rollbackSql(root, plan, mode) {
  const rel = RELEASES[plan.version]
  const src = readFileSync(join(root, rel.rollbackSource), 'utf8')
  const a = src.indexOf(rel.rollbackStart)
  const b = src.indexOf(rel.rollbackEnd)
  if (a < 0 || b < a) throw new Error(`${rel.rollbackSource} no longer has its restore section between the expected markers`)
  const section = src.slice(a, b)
  const tables = rel.dataTables
  return `\\set ON_ERROR_STOP on
begin;
set local lock_timeout = '10s';
set local statement_timeout = '300s';
select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(${lit(LOCK_KEY)}));
lock table supabase_migrations.schema_migrations in exclusive mode;
do $oor$
declare
  n bigint;
  t text;
begin
  if not exists (select 1 from supabase_migrations.schema_migrations where version = ${lit(plan.version)}) or to_regclass('social.official_account') is null then
    raise exception 'refused, nothing changed: ${plan.version} is not applied here';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > ${lit(plan.version)} and version <> all (${arr(plan.allowedLater)})) then
    raise exception 'refused, nothing changed: a migration that may depend on ${plan.version} is recorded (%): fix forward instead',
      (select string_agg(version, ', ' order by version) from supabase_migrations.schema_migrations where version > ${lit(plan.version)} and version <> all (${arr(plan.allowedLater)}));
  end if;
  foreach t in array ${arr(tables)} loop
    execute format('select count(*) from %s', t) into n;
    if n > 0 then
      raise exception 'refused, nothing changed: % holds % row(s): the official account was set up or used, so removing it would lose member-visible records; fix forward instead', t, n;
    end if;
  end loop;
end $oor$;
${section}
delete from supabase_migrations.schema_migrations where version = ${lit(plan.version)};
${mode === 'apply' ? 'commit;' : "rollback;\n\\echo 'Rollback rehearsed and rolled back: nothing changed.'"}
`
}

// ---------------------------------------------------------------- output

export function describe(plan) {
  const out = []
  out.push(`Out of order release of ${plan.version} (${plan.name ?? '?'}) to member Production`)
  if (!plan.file) return out
  out.push(`File: supabase/migrations/${plan.file}, sha256 ${plan.sha256} (${plan.approved === plan.sha256 ? 'approved' : 'NOT the approved hash'})${plan.state ? `; hold state: ${plan.state}` : ''}`)
  if (!plan.needs) return out
  out.push(`Needs (each must be recorded): ${plan.needs.length} earlier migration(s)`)
  for (const n of plan.needs) out.push(`  ${n.migration}: ${n.objects.slice(0, 6).join(', ')}${n.objects.length > 6 ? ` and ${n.objects.length - 6} more` : ''}`)
  out.push(`Needs held migrations: ${plan.heldNeeds.length ? plan.heldNeeds.join(', ') : 'none'}`)
  out.push(`Creates: ${plan.creates.length} objects, and ${plan.triggers.length} triggers (${plan.triggers.map((t) => `${t.name} on ${t.table}`).join(', ')})`)
  out.push(`Replaces (later migrations applied on member Production must not define them):`)
  for (const r of plan.replaces) out.push(`  ${r.kind} ${r.object}: last defined by ${r.baseline ?? 'none'}; newer applied definitions: ${r.laterApplied.length ? r.laterApplied.join(', ') : 'none'}${r.laterHeld.length ? `; held, applied after it: ${r.laterHeld.join(', ')}` : ''}`)
  const byMig = new Map()
  for (const t of plan.touches) byMig.set(t.migration, [...(byMig.get(t.migration) ?? []), `${t.object}${t.reviewed && t.sameSignature ? '' : ' (NOT reviewed)'}`])
  out.push(`Later applied migrations that use what it replaces (reviewed, same signature): ${byMig.size ? '' : 'none'}`)
  for (const [m, os] of byMig) out.push(`  ${m}: ${os.join(', ')}`)
  out.push(`Later applied migrations that read it only behind an existence check (their official account branches start answering): ${plan.activates.length ? plan.activates.map((a) => a.migration).join(', ') : 'none'}`)
  out.push(`Hold rules R1 to R4 once released: ${plan.releasedProblems.length ? `${plan.releasedProblems.length} problem(s)` : 'pass'}`)
  return out
}

function usage() {
  console.error('usage: node scripts/db/members-out-of-order-release.mjs <plan|verify|apply|rollback-verify|rollback> --version <14 digits> [--confirm "<phrase>"] [--root <repository>]')
  process.exit(2)
}

export function main(argv, env = process.env) {
  const mode = argv[0]
  const opt = (k) => { const i = argv.indexOf(k); return i > 0 ? argv[i + 1] : undefined }
  if (!['plan', 'verify', 'apply', 'rollback-verify', 'rollback'].includes(mode)) usage()
  const version = opt('--version')
  if (!/^\d{14}$/.test(version ?? '')) usage()
  const root = resolve(opt('--root') ?? REPO)
  const say = (l) => console.log(l)
  const refuse = (msgs) => { for (const m of [].concat(msgs)) console.error(`::error::${m}`); console.error('Nothing was changed.'); return 1 }

  const plan = staticPlan(root, version)
  describe(plan).forEach(say)
  if (plan.problems.length) return refuse(plan.problems)
  if (mode === 'plan') { say('Plan: no refusal in the repository. (verify reads the target database.)'); return 0 }

  const url = env.MEMBERS_PRODUCTION_DATABASE_URL
  const bad = refuseUrl(url)
  if (bad) return refuse(bad)
  const rel = RELEASES[version]
  if (mode === 'apply' && opt('--confirm') !== rel.applyPhrase) return refuse(`apply needs the phrase: ${rel.applyPhrase}`)
  if (mode === 'rollback' && opt('--confirm') !== rel.rollbackPhrase) return refuse(`rollback needs the phrase: ${rel.rollbackPhrase}`)
  const files = migrations(root).files.map((f) => f.slice(0, 14))

  let facts
  try { facts = readFacts(url, plan) } catch (e) { return refuse(e.message) }
  const j = judge(plan, facts, { files })
  say(`Target: PostgreSQL ${facts.server ?? '?'}; ${facts.recorded?.length ?? 0} migrations recorded, newest ${facts.recorded?.at(-1) ?? 'none'}`)
  if (facts.data) say(`Existing data: ${facts.data.members} active members, ${facts.data.profiles} profiles, ${facts.data.posts} posts, ${facts.data.follows} follows, ${facts.data.onboarded} finished first-time setup`)
  for (const w of j.warnings) say(`Note: ${w}`)

  if (mode === 'rollback-verify' || mode === 'rollback') {
    if (j.state !== 'applied') return refuse(`${version} is not applied on this database: nothing to roll back`)
    if (j.problems.length) return refuse(j.problems)
    const sqlText = rollbackSql(root, plan, mode === 'rollback' ? 'apply' : 'check')
    const r = psql(url, ['-f', '-'], sqlText)
    process.stdout.write(r.out)
    if (r.code !== 0) return refuse((r.err.match(/ERROR:\s+(.*)/) ?? [, r.err.trim()])[1])
    if (mode === 'rollback-verify') { say(`Rollback check passed: ${version} can be removed now (the rehearsal ran in a transaction and was rolled back).`); return 0 }
    const after = readFacts(url, plan)
    const left = after.present.length + after.triggers.length + (after.recorded.includes(version) ? 1 : 0)
    const wrong = plan.replaces.filter((x) => x.kind === 'function' && !((after.bodies[x.object] ?? []).length === 1 && after.bodies[x.object][0] === md5(x.before ?? '')))
    if (left || wrong.length) return refuse(`after the rollback, ${left} object(s) or record(s) remain and ${wrong.length} definition(s) differ from the earlier migrations (${wrong.map((x) => x.object).join(', ')})`)
    say(`Rolled back: ${version} removed, its record deleted, and ${plan.replaces.length} definitions restored exactly as ${[...new Set(plan.replaces.map((x) => x.baseline))].join(', ')} wrote them.`)
    return 0
  }

  if (j.state === 'applied') {
    if (j.problems.length) return refuse(j.problems)
    say(`Already applied: ${version} is recorded and every object and replaced definition is in place. Nothing was done.`)
    return 0
  }
  if (j.problems.length) return refuse(j.problems)
  const newer = facts.recorded.filter((v) => v > version)
  say(`supabase db push would refuse it: ${newer.length} newer migration(s) are recorded (${newer[0]} to ${newer.at(-1)}).`)
  if (mode === 'verify') { say(`Verified: ${version} can be applied out of order now. Nothing was changed.`); return 0 }

  // apply: a private copy of the file, hashed again, so what runs is what was approved.
  const dir = mkdtempSync(join(tmpdir(), 'oor-apply-'))
  try {
    const copy = join(dir, plan.file)
    copyFileSync(join(root, 'supabase/migrations', plan.file), copy)
    const text = readFileSync(copy)
    if (sha256(text) !== plan.approved) return refuse(`the copy of ${plan.file} does not match the approved hash`)
    const fail = env.OOR_TEST_FAIL_BEFORE_COMMIT === '1'
    if (fail && !isLocal(url)) return refuse('OOR_TEST_FAIL_BEFORE_COMMIT is for local test databases only')
    const r = psql(url, ['-f', '-'], applySql(plan, copy, text.toString('utf8'), facts.recorded.at(-1), { failBeforeCommit: fail }))
    if (r.code !== 0) return refuse(`the transaction was rolled back: ${(r.err.match(/ERROR:\s+(.*)/) ?? [, r.err.trim()])[1]}`)
    const after = judge(plan, readFacts(url, plan), { files })
    if (after.state !== 'applied' || after.problems.length) return refuse([`after the apply, ${version} is not in the expected state`, ...after.problems])
    say(`Applied: ${version} in one transaction and recorded; ${plan.creates.length} objects created, ${plan.replaces.length} definitions replaced, nothing else changed.`)
    return 0
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)))
