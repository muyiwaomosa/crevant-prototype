#!/usr/bin/env node
// Static Production compatibility guard for the member app's database calls.
//
// Merging to main deploys the member frontend to member Production
// (app.splitpost.ca), whatever migrations that database has. PR #193 shipped
// links and fields that needed five migrations member Production did not
// have yet (fixed by PR #194). This guard catches that class before merge:
//
//   1. Every RPC the client calls (src/, tests excluded): the name, and when
//      the arguments are an object literal, the argument names.
//   2. Every public function the migrations in member Production's applied
//      set define: the member subset (scripts/db/members-subset.sh unheld,
//      so the held migrations are never counted) up to and including
//      appliedThrough in config/member-production-schema.json. Drops and
//      replacements are followed in order, overloads are kept apart.
//   3. A call is compatible when some overload there accepts exactly those
//      argument names (each given name is a parameter, every parameter not
//      given has a default), as PostgREST requires.
//
// A call that is not compatible must be listed in
// config/rpc-ahead-of-production.json, keyed by the function name (absent
// on member Production) or by "name(p_a, p_b)" (the function exists but no
// overload takes those argument names), with the migration that adds it and
// a note naming the client's fallback and the test that covers its absence.
// The guard fails on an unlisted incompatible call, and on a stale entry: one
// that member Production now supports, one the client no longer makes, or one
// whose migration is missing, already applied, or doesn't define it.
//
// Usage: node scripts/check-rpc-compat.mjs        (exit 1 on any problem)
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
export const SCHEMA_CONFIG = 'config/member-production-schema.json'
export const ALLOWLIST = 'config/rpc-ahead-of-production.json'

// ---------------------------------------------------------------- the client

/** Skips a string, template literal or comment starting at i; returns the index after it, or -1. */
function skipNonCode(s, i) {
  const c = s[i]
  if (c === '/' && s[i + 1] === '/') { const e = s.indexOf('\n', i); return e < 0 ? s.length : e }
  if (c === '/' && s[i + 1] === '*') { const e = s.indexOf('*/', i + 2); return e < 0 ? s.length : e + 2 }
  if (c === "'" || c === '"' || c === '`') {
    for (let j = i + 1; j < s.length; j++) {
      if (s[j] === '\\') { j++; continue }
      if (c === '`' && s[j] === '$' && s[j + 1] === '{') { j = matchClose(s, j + 1) ; continue }
      if (s[j] === c) return j + 1
    }
    return s.length
  }
  return -1
}

/** Index of the bracket closing the one at i (code-aware). */
function matchClose(s, i) {
  const open = s[i]
  const close = { '(': ')', '{': '}', '[': ']' }[open]
  let depth = 0
  for (let j = i; j < s.length; j++) {
    const k = skipNonCode(s, j)
    if (k >= 0) { j = k - 1; continue }
    if (s[j] === open) depth++
    else if (s[j] === close && --depth === 0) return j
  }
  return s.length
}

/** Top-level pieces of a comma separated list (code-aware). */
function splitTop(s) {
  const parts = []
  let start = 0
  for (let j = 0; j < s.length; j++) {
    const k = skipNonCode(s, j)
    if (k >= 0) { j = k - 1; continue }
    if ('({['.includes(s[j])) { j = matchClose(s, j); continue }
    if (s[j] === ',') { parts.push(s.slice(start, j)); start = j + 1 }
  }
  parts.push(s.slice(start))
  return parts.map((p) => p.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '').trim()).filter(Boolean)
}

/** The argument names of an object literal's source, or null when they can't be known statically. */
export function objectKeys(src) {
  const t = src.trim()
  if (!t.startsWith('{')) return null
  const keys = []
  for (const part of splitTop(t.slice(1, matchClose(t, 0)))) {
    const m = /^(?:([A-Za-z_$][\w$]*)|'([^']+)'|"([^"]+)")\s*(?::|$)/.exec(part)
    if (!m || part.startsWith('...')) return null
    keys.push(m[1] ?? m[2] ?? m[3])
  }
  return keys.sort()
}

// rpc('x'), rpc<T>('x') (type arguments nested to any depth), client.rpc('x'),
// writeOnce('x', withId, original)
const CALL_HEAD = /(?:\.rpc|\brpc|\bwriteOnce)\b\s*/g

/** The index of the call's "(" after a call head ending at i (skipping type arguments), or -1. */
function callOpen(s, i) {
  if (s[i] === '<') {
    let depth = 0
    for (; i < s.length; i++) {
      if (s[i] === '<') depth++
      else if (s[i] === '>' && s[i - 1] !== '=' && --depth === 0) break
      else if (s[i] === ';' || s[i] === '{') return -1
    }
    i++
    while (/\s/.test(s[i] ?? '')) i++
  }
  return s[i] === '(' ? i : -1
}

/**
 * Every RPC call in one source text: { name, keys (sorted, or null), line }.
 * A call whose function name is not a string literal is reported in `dynamic`
 * (only the API's own helpers may do that: they are given the names).
 */
export function callsInSource(text) {
  const calls = []
  const dynamic = []
  for (const m of text.matchAll(CALL_HEAD)) {
    // Not a definition (async function rpc<T>(...)).
    const before = text.slice(Math.max(0, m.index - 20), m.index)
    if (/function\s*$/.test(before)) continue
    const open = callOpen(text, m.index + m[0].length)
    if (open < 0) continue
    const close = matchClose(text, open)
    const args = splitTop(text.slice(open + 1, close))
    const line = text.slice(0, m.index).split('\n').length
    const lit = /^(['"])([a-z_][a-z0-9_]*)\1$/.exec(args[0] ?? '')
    if (!lit) { dynamic.push({ expr: args[0] ?? '', line }); continue }
    const objects = m[0].includes('writeOnce') ? args.slice(1) : [args[1]]
    if (objects.length === 0 || objects[0] === undefined) calls.push({ name: lit[2], keys: [], line })
    else for (const o of objects) calls.push({ name: lit[2], keys: objectKeys(o), line })
  }
  return { calls, dynamic }
}

/** The helpers that pass a name through (their bodies call client.rpc(fn, ...)). */
export const NAME_PASSING_HELPERS = new Set(['fn'])

function walk(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })
}

/** Every RPC call the member app's source makes (tests excluded). */
export function clientCalls(root = ROOT) {
  const out = []
  const problems = []
  for (const f of walk(join(root, 'src'))) {
    if (!/\.(ts|tsx)$/.test(f) || /\.test\.(ts|tsx)$/.test(f)) continue
    const file = relative(root, f)
    const { calls, dynamic } = callsInSource(readFileSync(f, 'utf8'))
    for (const c of calls) out.push({ ...c, file })
    for (const d of dynamic)
      if (!NAME_PASSING_HELPERS.has(d.expr)) problems.push(`${file}:${d.line}: an RPC call whose function name is not a string literal (${d.expr}); the guard can't check it`)
  }
  return { calls: out, problems }
}

// ---------------------------------------------------------------- the database

const TYPE_ALIASES = [
  [/\btimestamp with time zone\b/g, 'timestamptz'],
  [/\btimestamp without time zone\b/g, 'timestamp'],
  [/\bint4\b|\bint\b/g, 'integer'],
  [/\bint8\b/g, 'bigint'],
  [/\bint2\b/g, 'smallint'],
  [/\bbool\b/g, 'boolean'],
  [/\bvarchar\b/g, 'character varying'],
  [/\bfloat8\b|\bdouble precision\b/g, 'float8'],
  [/\bpublic\./g, ''],
]
const normType = (t) => TYPE_ALIASES.reduce((s, [re, to]) => s.replace(re, to), t.toLowerCase().replace(/"/g, '').replace(/\s+/g, ' ').trim())

/** Parses a CREATE FUNCTION parameter list. */
export function parseParams(list, { typesOnly = false } = {}) {
  return splitTop(list.replace(/--[^\n]*/g, '')).map((p) => {
    if (typesOnly) return { name: null, type: normType(p), mode: 'in', hasDefault: false }
    let rest = p.replace(/\s+/g, ' ').trim()
    let mode = 'in'
    const mm = /^(in|out|inout|variadic)\s+/i.exec(rest)
    if (mm) { mode = mm[1].toLowerCase(); rest = rest.slice(mm[0].length) }
    const d = /\s+default\s+|\s*=\s*/i.exec(rest)
    const hasDefault = !!d
    if (d) rest = rest.slice(0, d.index)
    const [first, ...others] = rest.split(' ')
    const name = others.length ? first.replace(/"/g, '') : null
    const type = normType(others.length ? others.join(' ') : first)
    return { name, type, mode, hasDefault }
  })
}

/** Types-only key of an overload: its input parameter types. */
const sigKey = (params) => params.filter((p) => p.mode !== 'out').map((p) => p.type).join(',')

const CREATE = /^[ \t]*create\s+(?:or\s+replace\s+)?function\s+public\."?([a-z_][a-z0-9_]*)"?\s*\(/gim
const DROP = /^[ \t]*drop\s+function\s+(?:if\s+exists\s+)?public\."?([a-z_][a-z0-9_]*)"?\s*(\()?/gim
const RENAME = /^[ \t]*alter\s+function\s+public\.[^;]*\brename\s+to\b/gim

/**
 * Follows the public functions through migrations in order.
 * files: [{ name, sql }]. Returns { functions: Map(name -> Map(sigKey -> { params, migration })), problems }.
 */
export function definedFunctions(files) {
  const functions = new Map()
  const problems = []
  for (const { name: migration, sql } of files) {
    const events = []
    for (const m of sql.matchAll(CREATE)) {
      const open = m.index + m[0].length - 1
      events.push({ at: m.index, kind: 'create', fn: m[1], params: parseParams(sql.slice(open + 1, matchClose(sql, open))) })
    }
    for (const m of sql.matchAll(DROP)) {
      let types = null
      if (m[2]) {
        const open = m.index + m[0].length - 1
        types = parseParams(sql.slice(open + 1, matchClose(sql, open)), { typesOnly: true })
      }
      events.push({ at: m.index, kind: 'drop', fn: m[1], params: types })
    }
    for (const m of sql.matchAll(RENAME)) problems.push(`${migration}: renames a public function, which this guard does not follow (${m[0].trim()})`)
    events.sort((a, b) => a.at - b.at)
    for (const e of events) {
      if (e.kind === 'create') {
        if (!functions.has(e.fn)) functions.set(e.fn, new Map())
        functions.get(e.fn).set(sigKey(e.params), { params: e.params, migration })
        continue
      }
      const overloads = functions.get(e.fn)
      if (!overloads) continue // drop function if exists of something never made
      if (e.params === null) { functions.delete(e.fn); continue }
      // A drop names the input types only (every drop in the migrations does).
      const key = sigKey(e.params)
      if (!overloads.has(key)) problems.push(`${migration}: drops public.${e.fn}(${key}), which matches no overload the guard knows (${[...overloads.keys()].map((k) => `(${k})`).join(' ')})`)
      else overloads.delete(key)
      if (overloads.size === 0) functions.delete(e.fn)
    }
  }
  return { functions, problems }
}

/** True when some overload accepts exactly these argument names (keys null: the name alone). */
export function accepts(overloads, keys) {
  if (!overloads || overloads.size === 0) return false
  if (keys === null) return true
  for (const { params } of overloads.values()) {
    const inputs = params.filter((p) => p.mode !== 'out')
    if (inputs.some((p) => !p.name)) { if (keys.length === 0 && inputs.every((p) => p.hasDefault)) return true; continue }
    const names = new Set(inputs.map((p) => p.name))
    if (keys.every((k) => names.has(k)) && inputs.every((p) => p.hasDefault || keys.includes(p.name))) return true
  }
  return false
}

// ---------------------------------------------------------------- the applied set

export function readJson(root, file) {
  return JSON.parse(readFileSync(join(root, file), 'utf8'))
}

/** Every migration file name, in order. */
export function allMigrations(root = ROOT) {
  return readdirSync(join(root, 'supabase/migrations')).filter((f) => /^\d{14}_.*\.sql$/.test(f)).sort()
}

/**
 * Member Production's applied set: the member subset (members-subset.sh
 * unheld: every migration except the held ones, with its validation) up to
 * and including appliedThrough.
 */
const unheldCache = new Map() // members-subset.sh verifies every checksum: once per process
export function appliedSet(root = ROOT,appliedThrough = readJson(root, SCHEMA_CONFIG).appliedThrough) {
  if (!/^\d{14}$/.test(String(appliedThrough))) throw new Error(`${SCHEMA_CONFIG}: appliedThrough must be a 14-digit migration version`)
  const files = allMigrations(root)
  if (!files.some((f) => f.startsWith(`${appliedThrough}_`))) throw new Error(`${SCHEMA_CONFIG}: appliedThrough ${appliedThrough} is not a migration in supabase/migrations`)
  if (!unheldCache.has(root))
    unheldCache.set(root, new Set(execFileSync(join(root, 'scripts/db/members-subset.sh'), ['unheld'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean)))
  const unheld = unheldCache.get(root)
  return files.filter((f) => unheld.has(f.slice(0, 14)) && f.slice(0, 14) <= appliedThrough)
}

// ---------------------------------------------------------------- the check

export const keyOf = (name, keys) => (keys === null ? name : `${name}(${keys.join(', ')})`)

/**
 * calls: [{ name, keys, file, line }]; production / everywhere: Map from
 * definedFunctions over the applied set / every migration; allowlist:
 * { key: { migration, note } }; applied: the applied file names.
 * Returns { problems, ahead: [key], used: Set(key) }.
 */
export function check({ calls, production, everywhere, allowlist, applied }) {
  const problems = []
  const needed = new Map() // key -> [where]
  for (const c of calls) {
    if (accepts(production.get(c.name), c.keys)) continue
    const key = production.has(c.name) ? keyOf(c.name, c.keys) : c.name
    if (!needed.has(key)) needed.set(key, [])
    needed.get(key).push(`${c.file}:${c.line}`)
  }
  const appliedSet = new Set(applied)
  for (const [key, where] of needed) {
    const name = key.replace(/\(.*$/, '')
    const call = calls.find((c) => keyOf(c.name, c.keys) === key || c.name === key)
    if (!everywhere.has(name) || !accepts(everywhere.get(name), key === name ? null : call.keys))
      problems.push(`${key} is called (${where.join(', ')}) but no migration defines it${key === name ? '' : ' with those argument names'}`)
    if (!allowlist[key])
      problems.push(`${key} is called (${where.join(', ')}) but member Production (applied through ${applied.at(-1)?.slice(0, 14)}) ${key === name ? "doesn't have it" : 'has no overload taking those argument names'}. Make the call degrade when it is missing and list it in ${ALLOWLIST}, or record the member Production apply in ${SCHEMA_CONFIG}.`)
  }
  for (const [key, entry] of Object.entries(allowlist)) {
    if (!needed.has(key)) {
      const name = key.replace(/\(.*$/, '')
      const called = calls.some((c) => c.name === name)
      problems.push(`${ALLOWLIST}: stale entry ${key}: ${called ? 'member Production now supports this call' : 'the client no longer makes this call'}; remove it`)
      continue
    }
    if (!entry || typeof entry.migration !== 'string' || typeof entry.note !== 'string' || entry.note.trim().length < 20)
      problems.push(`${ALLOWLIST}: ${key} needs "migration" (the migration that adds it) and "note" (its fallback and the test that covers its absence)`)
    else if (appliedSet.has(entry.migration)) problems.push(`${ALLOWLIST}: ${key} names ${entry.migration}, which is already in member Production's applied set`)
    else if (!/^\d{14}_[a-z0-9_]+\.sql$/.test(entry.migration)) problems.push(`${ALLOWLIST}: ${key}: "migration" must be a migration file name (got ${entry.migration})`)
  }
  return { problems, ahead: [...needed.keys()].sort() }
}

/**
 * The whole guard against a repository checkout. `overrides` (tests only)
 * replace the allowlist entries or appliedThrough read from config.
 */
export function run(root = ROOT, overrides = {}) {
  const problems = []
  const config = { ...readJson(root, SCHEMA_CONFIG), ...(overrides.appliedThrough ? { appliedThrough: overrides.appliedThrough } : {}) }
  const allowlist = overrides.allowlist ?? readJson(root, ALLOWLIST).rpcs ?? {}
  const applied = appliedSet(root, config.appliedThrough)
  const read = (f) => ({ name: f, sql: readFileSync(join(root, 'supabase/migrations', f), 'utf8') })
  const prod = definedFunctions(applied.map(read))
  const all = allMigrations(root)
  const every = definedFunctions(all.map(read))
  const { calls, problems: callProblems } = clientCalls(root)
  problems.push(...prod.problems, ...every.problems.filter((p) => !prod.problems.includes(p)), ...callProblems)
  const result = check({ calls, production: prod.functions, everywhere: every.functions, allowlist, applied })
  problems.push(...result.problems)
  // Each allowlisted migration must exist and define the function.
  for (const [key, entry] of Object.entries(allowlist)) {
    if (!entry?.migration || !all.includes(entry.migration)) { if (entry?.migration) problems.push(`${ALLOWLIST}: ${key} names ${entry.migration}, which is not in supabase/migrations`); continue }
    const name = key.replace(/\(.*$/, '')
    const defs = definedFunctions([read(entry.migration)]).functions.get(name)
    if (!defs) problems.push(`${ALLOWLIST}: ${key} names ${entry.migration}, which does not define public.${name}`)
  }
  return { problems, calls, applied, ahead: result.ahead, appliedThrough: config.appliedThrough }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const r = run()
  const names = new Set(r.calls.map((c) => c.name))
  if (r.problems.length) {
    for (const p of r.problems) console.error(`::error::${p}`)
    console.error(`\nRPC Production compatibility: ${r.problems.length} problem(s). See docs/RELEASE-GOVERNANCE.md.`)
    process.exit(1)
  }
  console.log(`RPC Production compatibility: ${names.size} functions in ${r.calls.length} calls checked against member Production (${r.applied.length} migrations, through ${r.appliedThrough}); ${r.ahead.length} ahead of Production, each allowlisted with its fallback: ${r.ahead.join('; ') || 'none'}`)
}
