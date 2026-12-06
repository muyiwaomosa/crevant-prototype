#!/usr/bin/env node
// SP-ACT-001 R2.4: turns a reviewed batch of sample creator posts into a SQL
// file that queues them (ops.sample_queue_add, 20270120000000). It never
// connects to a database: the founder reviews the SQL and runs it.
//
//   node scripts/db/sample-content-load.mjs \
//     --batch docs/sp-act-001/content/batches/seed-1.json \
//     --schedules docs/sp-act-001/content/schedules.json \
//     [--prior docs/sp-act-001/content/batches/earlier.json ...] \
//     [--taxonomy docs/sp-mvp-ext-001/taxonomy/content-taxonomy.v0.2.json] \
//     [--actor founder] [--reason "seed batch, reviewed"] [--now 2027-01-10T00:00:00Z] [--allow-past] \
//     [--out seed-1.sql]
//
// Expands each creator's schedule profile into real timestamps (the creator's
// time zone, weekday and weekend windows, slot 1 and slot 2), with a
// deterministic jitter of up to 40 minutes either side of the window's middle,
// seeded by the post key and kept inside the window. Day posts (day 1 to 45)
// fall on start_date + day - 1; the 6 seed posts of each creator (3 per slot)
// fall on the 3 days before start_date, in key order.
//
// Refuses the batch (listing every problem) unless: every creator has exactly
// 2 posts (slot 1 and slot 2) on each scheduled day; no two posts of one
// creator are under 4 hours apart; no two creators' posts are under 3
// minutes apart (a post that would be is moved to its next jitter, still
// deterministic); no body repeats one in the batch or in the prior files;
// every body is 1 to 2,000 characters; no body makes a banned claim
// (credentials, testimonials, earnings, guarantees); topics and purposes are
// ids of the content taxonomy; nothing is scheduled in the past.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const MAX_BODY = 2000
export const JITTER_MINUTES = 40
export const SAME_CREATOR_MIN_MINUTES = 4 * 60
export const BETWEEN_CREATORS_MIN_MINUTES = 3
const JITTER_TRIES = 25
const ID = /^[a-z0-9][a-z0-9._-]{0,63}$/
const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

// Claims sample posts must never make (docs/sp-act-001/DECISIONS.md D9): credentials,
// testimonials, earnings with amounts, guarantees.
export const BANNED_CLAIMS = [
  { name: 'credential: certified', re: /\bcertified\b/i },
  { name: 'credential: licensed', re: /\blicen[cs]ed\b/i },
  { name: 'credential: Dr.', re: /\bDr\.(?=\s|$)/ },
  { name: 'credential: as a professional', re: /\bas an? (doctor|physician|nurse|therapist|psychologist|dietitian|nutritionist|pharmacist|lawyer|accountant|financial advisor|personal trainer)\b/i },
  { name: 'testimonial: changed my life', re: /\bchanged my life\b/i },
  { name: 'testimonial: life-changing', re: /\blife[- ]changing\b/i },
  { name: 'guarantee', re: /\bguarantee(d|s)?\b/i },
  { name: 'earnings claim with an amount', re: /\b(earn(ed|s|ing)?|made|make|making|income|profit|paid)\b[^.!?\n]{0,40}([$€£]\s?\d|\b\d[\d,.]*\s?(dollars|usd|cad|eur|gbp)\b)/i },
  { name: 'earnings claim with an amount', re: /([$€£]\s?\d[\d,.]*\s?k?|\b\d[\d,.]*\s?(dollars|usd|cad|eur|gbp)\b)[^.!?\n]{0,40}\b(earn(ed|s|ing)?|income|profit|per (hour|day|week|month)|a (day|week|month)|passive)\b/i,
  },
]

export function bannedClaims(body) {
  return BANNED_CLAIMS.filter((c) => c.re.test(body)).map((c) => c.name)
}

export const normalizeBody = (b) => String(b).trim().replace(/\s+/g, ' ').toLowerCase()
export const charLength = (s) => [...s].length

// The offset of a time zone at an instant, in milliseconds (local minus UTC).
function tzOffset(ms, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(ms)).filter((p) => p.type !== 'literal').map((p) => [p.type, Number(p.value)]))
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - ms
}

// A local date and minute of the day in a time zone, as a UTC instant (ms).
export function localToUtc(date, minuteOfDay, timeZone) {
  const [y, m, d] = date.split('-').map(Number)
  const guess = Date.UTC(y, m - 1, d, 0, minuteOfDay)
  let t = guess - tzOffset(guess, timeZone)
  t = guess - tzOffset(t, timeZone)
  return t
}

// The local calendar date of an instant in a time zone.
export function localDate(ms, timeZone) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms))
}

export function addDays(date, n) {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

const isWeekend = (date) => {
  const [y, m, d] = date.split('-').map(Number)
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return wd === 0 || wd === 6
}
const minutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))

// A deterministic offset in [-JITTER_MINUTES, JITTER_MINUTES], seeded by the key (and the try).
export function jitterMinutes(key, attempt = 0) {
  const h = createHash('sha256').update(`${key}#${attempt}`).digest()
  return (h.readUInt32BE(0) % (2 * JITTER_MINUTES + 1)) - JITTER_MINUTES
}

// The minute of the day for a post in a window, its jitter kept inside the window.
export function slotMinute([start, end], key, attempt = 0) {
  const a = minutes(start)
  const b = minutes(end)
  const mid = Math.round((a + b) / 2)
  return Math.min(b, Math.max(a, mid + jitterMinutes(key, attempt)))
}

export function taxonomyIds(taxonomy) {
  return {
    interests: new Set((taxonomy.interests ?? []).filter((i) => i.status !== 'deprecated').map((i) => i.id)),
    purposes: new Set((taxonomy.purposes ?? []).filter((p) => p.status !== 'deprecated').map((p) => p.id)),
  }
}

function priorBodies(prior) {
  const list = Array.isArray(prior) ? prior : prior?.posts ?? []
  return list.map((p) => (typeof p === 'string' ? p : p?.body)).filter((b) => typeof b === 'string')
}

function checkSchedules(schedules, problems) {
  const tzOk = (tz) => {
    try { new Intl.DateTimeFormat('en-CA', { timeZone: tz }); return true } catch { return false }
  }
  if (!schedules || typeof schedules !== 'object' || !schedules.creators || typeof schedules.creators !== 'object') {
    problems.push('schedules: a "creators" object is required')
    return
  }
  for (const [c, s] of Object.entries(schedules.creators)) {
    const tz = s.timezone ?? schedules.timezone_default
    if (!tz || !tzOk(tz)) problems.push(`schedules: ${c} has no valid time zone`)
    for (const kind of ['weekday', 'weekend']) {
      const w = s[kind]
      if (!Array.isArray(w) || w.length !== 2 || !w.every((p) => Array.isArray(p) && p.length === 2 && HHMM.test(p[0]) && HHMM.test(p[1]) && minutes(p[0]) <= minutes(p[1]))) {
        problems.push(`schedules: ${c} needs two ${kind} windows ["HH:MM","HH:MM"] (start not after end)`)
      }
    }
  }
}

// Expands and validates a batch. Returns { rows, problems }; rows carry
// key, creator, account_topic, scheduled_at (ISO UTC), body, topic, purpose.
export function planBatch({ batch, schedules, priors = [], taxonomy, now = Date.now(), allowPast = false }) {
  const problems = []
  const { interests, purposes } = taxonomyIds(taxonomy)
  if (!batch || typeof batch !== 'object') return { rows: [], problems: ['batch: not a JSON object'] }
  if (typeof batch.batch !== 'string' || !ID.test(batch.batch)) problems.push('batch: "batch" must be a lowercase name (letters, digits, . _ -)')
  if (typeof batch.approved_by !== 'string' || !batch.approved_by.trim() || batch.approved_by.length > 100 || batch.approved_by.includes('@')) {
    problems.push('batch: "approved_by" must name the reviewer (no email address)')
  }
  if (typeof batch.start_date !== 'string' || !DATE.test(batch.start_date) || addDays(batch.start_date, 0) !== batch.start_date) {
    problems.push('batch: "start_date" must be YYYY-MM-DD')
  }
  if (!Array.isArray(batch.posts) || batch.posts.length === 0) problems.push('batch: "posts" must be a non-empty list')
  checkSchedules(schedules, problems)
  if (problems.length) return { rows: [], problems }

  const posts = batch.posts
  const keys = new Set()
  const ok = []
  for (const [i, p] of posts.entries()) {
    const at = `post ${p?.key ?? `#${i + 1}`}`
    const bad = (msg) => problems.push(`${at}: ${msg}`)
    if (!p || typeof p !== 'object') { bad('not an object'); continue }
    let valid = true
    if (typeof p.key !== 'string' || !ID.test(p.key)) { bad('key must be lowercase letters, digits, . _ -'); valid = false }
    else if (keys.has(p.key)) { bad('key used twice'); valid = false }
    else keys.add(p.key)
    const sched = schedules.creators[p.creator]
    if (!sched) { bad(`creator "${p.creator}" has no schedule`); valid = false }
    if (p.kind !== 'seed' && p.kind !== 'day') { bad('kind must be "seed" or "day"'); valid = false }
    if (p.kind === 'seed' && p.day !== 0) { bad('a seed post has day 0'); valid = false }
    if (p.kind === 'day' && !(Number.isInteger(p.day) && p.day >= 1 && p.day <= 45)) { bad('a day post has day 1 to 45'); valid = false }
    if (p.slot !== 1 && p.slot !== 2) { bad('slot must be 1 or 2'); valid = false }
    // Content problems refuse the batch but keep the post in the schedule checks (no knock-on problems).
    if (!interests.has(p.topic)) bad(`topic "${p.topic}" is not a subject id of the content taxonomy`)
    if (p.purpose != null && !purposes.has(p.purpose)) bad(`purpose "${p.purpose}" is not a purpose id of the content taxonomy`)
    if (typeof p.body !== 'string') { bad('body must be text'); valid = false }
    else {
      const n = charLength(p.body.trim())
      if (n < 1 || n > MAX_BODY) bad(`body must be 1 to ${MAX_BODY} characters (has ${n})`)
      for (const claim of bannedClaims(p.body)) bad(`banned claim (${claim})`)
    }
    if (sched) {
      const accountTopic = sched.topic ?? `int.${p.creator}`
      if (!interests.has(accountTopic)) { bad(`creator "${p.creator}" has no valid account topic (${accountTopic})`); valid = false }
    }
    if (valid) ok.push(p)
  }

  // Exact duplicates, in the batch and against the prior inventory.
  const seen = new Map()
  for (const b of priors.flatMap(priorBodies)) seen.set(normalizeBody(b), 'the prior inventory')
  for (const p of ok) {
    const n = normalizeBody(p.body)
    if (seen.has(n)) problems.push(`post ${p.key}: repeats a body in ${seen.get(n)}`)
    else seen.set(n, `post ${p.key}`)
  }

  // Dates: day posts on start_date + day - 1; seeds, 3 per slot, on the 3 days before start_date in key order.
  const dated = []
  const byCreator = new Map()
  for (const p of ok) byCreator.set(p.creator, [...(byCreator.get(p.creator) ?? []), p])
  for (const [creator, list] of byCreator) {
    for (const p of list.filter((x) => x.kind === 'day')) dated.push({ ...p, date: addDays(batch.start_date, p.day - 1) })
    const seeds = list.filter((x) => x.kind === 'seed')
    if (seeds.length) {
      for (const slot of [1, 2]) {
        const s = seeds.filter((x) => x.slot === slot).sort((a, b) => (a.key < b.key ? -1 : 1))
        if (s.length !== 3) problems.push(`creator ${creator}: seed posts must be 6, 3 for each slot (slot ${slot} has ${s.length})`)
        s.forEach((x, k) => dated.push({ ...x, date: addDays(batch.start_date, -3 + k) }))
      }
    }
  }

  // Exactly 2 a day per creator: slot 1 and slot 2.
  const perDay = new Map()
  for (const p of dated) {
    const k = `${p.creator} ${p.date}`
    perDay.set(k, [...(perDay.get(k) ?? []), p.slot])
  }
  for (const [k, slots] of perDay) {
    if (slots.length !== 2 || !slots.includes(1) || !slots.includes(2)) {
      problems.push(`creator ${k.replace(' ', ' on ')}: needs exactly 2 posts, slot 1 and slot 2 (has ${slots.length}: ${slots.join(', ')})`)
    }
  }

  // Times, in a fixed order; a post within 3 minutes of another creator's moves to its next jitter.
  dated.sort((a, b) => (a.date + a.slot + a.creator + a.key < b.date + b.slot + b.creator + b.key ? -1 : 1))
  const placed = []
  for (const p of dated) {
    const sched = schedules.creators[p.creator]
    const tz = sched.timezone ?? schedules.timezone_default
    const window = (isWeekend(p.date) ? sched.weekend : sched.weekday)[p.slot - 1]
    let t
    for (let attempt = 0; attempt < JITTER_TRIES; attempt++) {
      const candidate = localToUtc(p.date, slotMinute(window, p.key, attempt), tz)
      t ??= candidate
      if (!placed.some((q) => q.creator !== p.creator && Math.abs(q.t - candidate) < BETWEEN_CREATORS_MIN_MINUTES * 60000)) { t = candidate; break }
    }
    placed.push({ ...p, t, timezone: tz })
  }

  // The spacing rules, checked on the final times.
  const sorted = [...placed].sort((a, b) => a.t - b.t)
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length && sorted[j].t - sorted[i].t < SAME_CREATOR_MIN_MINUTES * 60000; j++) {
      const a = sorted[i], b = sorted[j]
      const gap = (b.t - a.t) / 60000
      if (a.creator === b.creator) problems.push(`posts ${a.key} and ${b.key}: one creator's posts ${gap} minutes apart (at least ${SAME_CREATOR_MIN_MINUTES})`)
      else if (gap < BETWEEN_CREATORS_MIN_MINUTES) problems.push(`posts ${a.key} and ${b.key}: two creators ${gap} minutes apart (at least ${BETWEEN_CREATORS_MIN_MINUTES})`)
    }
  }
  if (!allowPast) {
    for (const p of placed) if (p.t < now) problems.push(`post ${p.key}: scheduled in the past (${new Date(p.t).toISOString()})`)
  }

  const rows = placed.sort((a, b) => a.t - b.t || (a.key < b.key ? -1 : 1)).map((p) => ({
    key: p.key,
    creator: p.creator,
    account_topic: schedules.creators[p.creator].topic ?? `int.${p.creator}`,
    scheduled_at: new Date(p.t).toISOString(),
    local: `${localDate(p.t, p.timezone)} ${new Intl.DateTimeFormat('en-CA', { timeZone: p.timezone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).format(new Date(p.t))} ${p.timezone}`,
    body: p.body.trim(),
    topic: p.topic,
    purpose: p.purpose ?? null,
  }))
  return { rows, problems }
}

const sqlLiteral = (s) => `'${String(s).replace(/'/g, "''")}'`

// The SQL the founder runs: one all-or-nothing call of ops.sample_queue_add.
export function toSql({ batch, rows, actor = 'founder', reason, source = 'batch' }) {
  if (!actor || actor.length > 100 || actor.includes('@')) throw new Error('actor must be a label such as founder (no email address)')
  const why = reason ?? `load reviewed batch ${batch.batch}`
  if (!why.trim() || why.length > 500 || why.includes('@')) throw new Error('reason must be 1 to 500 characters (no email address)')
  const payload = rows.map((r) => JSON.stringify({ key: r.key, account_topic: r.account_topic, scheduled_at: r.scheduled_at, body: r.body, topic: r.topic, purpose: r.purpose }))
  const json = `[\n${payload.join(',\n')}\n]`
  const tag = `sp_batch_${createHash('sha256').update(json).digest('hex').slice(0, 12)}`
  if (json.includes(`$${tag}$`)) throw new Error('the batch text contains the quoting tag; rename a post')
  return [
    `-- Sample creator posts, batch ${batch.batch} (approved by ${batch.approved_by}), from ${source}.`,
    `-- Generated by scripts/db/sample-content-load.mjs: ${rows.length} posts. Review, then run as the owner (SQL Editor or psql):`,
    `--   psql "<url>" -X -v ON_ERROR_STOP=1 -f <this file>`,
    `-- ops.sample_queue_add checks every row again and loads all or nothing (20270120000000).`,
    ...rows.map((r) => `--   ${r.key}  ${r.local}  ${r.creator}`),
    `\\set ON_ERROR_STOP on`,
    `begin;`,
    `select ops.sample_queue_add(${sqlLiteral(actor)}, ${sqlLiteral(batch.batch)}, ${sqlLiteral(batch.approved_by)}, $${tag}$${json}$${tag}$::jsonb, ${sqlLiteral(why)}) as queued;`,
    `commit;`,
    '',
  ].join('\n')
}

function parseArgs(argv) {
  const a = { prior: [] }
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i]
    const v = () => { if (i + 1 >= argv.length) throw new Error(`${k} needs a value`); return argv[++i] }
    if (k === '--batch') a.batch = v()
    else if (k === '--schedules') a.schedules = v()
    else if (k === '--prior') a.prior.push(v())
    else if (k === '--taxonomy') a.taxonomy = v()
    else if (k === '--out') a.out = v()
    else if (k === '--actor') a.actor = v()
    else if (k === '--reason') a.reason = v()
    else if (k === '--now') a.now = v()
    else if (k === '--allow-past') a.allowPast = true
    else throw new Error(`unknown argument ${k}`)
  }
  if (!a.batch || !a.schedules) throw new Error('usage: sample-content-load.mjs --batch <file> --schedules <file> [--prior <file>]... [--taxonomy <file>] [--out <file>] [--actor <label>] [--reason <text>] [--now <iso>] [--allow-past]')
  return a
}

export function main(argv) {
  const a = parseArgs(argv)
  const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'))
  const batch = readJson(a.batch)
  const now = a.now ? Date.parse(a.now) : Date.now()
  if (Number.isNaN(now)) throw new Error('--now must be an ISO date and time')
  const { rows, problems } = planBatch({
    batch,
    schedules: readJson(a.schedules),
    priors: a.prior.map(readJson),
    taxonomy: readJson(a.taxonomy ?? new URL('../../docs/sp-mvp-ext-001/taxonomy/content-taxonomy.v0.2.json', import.meta.url)),
    now,
    allowPast: a.allowPast,
  })
  if (problems.length) {
    const err = new Error(`Refused: ${problems.length} problem(s) in ${a.batch}:\n${problems.map((p) => `  - ${p}`).join('\n')}`)
    err.problems = problems
    throw err
  }
  const sql = toSql({ batch, rows, actor: a.actor, reason: a.reason, source: a.batch })
  if (a.out) writeFileSync(a.out, sql)
  else process.stdout.write(sql)
  return { rows, sql }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    const { rows } = main(process.argv.slice(2))
    process.stderr.write(`OK: ${rows.length} posts planned.\n`)
  } catch (e) {
    process.stderr.write(`${e.message}\n`)
    process.exit(1)
  }
}
