// Tests for scripts/db/sample-content-load.mjs (SP-ACT-001 R2.4): schedule
// expansion, deterministic jitter, every refusal, and the SQL it writes.
// Run: node --test scripts/db/sample-content-load.test.mjs (CI runs it through
// scripts/sample-content-load.test.mjs, under npm test).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  BANNED_CLAIMS, addDays, bannedClaims, jitterMinutes, localDate, localToUtc, main, planBatch, slotMinute, toSql,
} from './sample-content-load.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const FIX = join(ROOT, 'scripts/fixtures/sample-content')
const read = (f) => JSON.parse(readFileSync(f, 'utf8'))
const taxonomy = read(join(ROOT, 'docs/sp-mvp-ext-001/taxonomy/content-taxonomy.v0.2.json'))
const schedules = () => read(join(FIX, 'schedules.json'))
const batch = () => read(join(FIX, 'batch.json'))
const NOW = Date.parse('2027-01-01T00:00:00Z')
const plan = (over = {}) => planBatch({ batch: batch(), schedules: schedules(), taxonomy, now: NOW, ...over })
const torontoMinute = (iso) => {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
  return Number(p.slice(0, 2)) * 60 + Number(p.slice(3, 5))
}
const refusedWith = (over, pattern) => {
  const { problems } = plan(over)
  assert.ok(problems.some((p) => pattern.test(p)), `expected a problem matching ${pattern}, got:\n${problems.join('\n')}`)
}
const withPosts = (edit) => { const b = batch(); edit(b.posts, b); return b }

test('time zones: local times convert to UTC across standard and daylight time', () => {
  assert.equal(new Date(localToUtc('2027-01-11', 10 * 60 + 30, 'America/Toronto')).toISOString(), '2027-01-11T15:30:00.000Z')
  assert.equal(new Date(localToUtc('2027-07-11', 10 * 60 + 30, 'America/Toronto')).toISOString(), '2027-07-11T14:30:00.000Z')
  // The day daylight time starts (March 14, 2027) and the day it ends (November 7, 2027).
  assert.equal(new Date(localToUtc('2027-03-14', 10 * 60 + 30, 'America/Toronto')).toISOString(), '2027-03-14T14:30:00.000Z')
  assert.equal(new Date(localToUtc('2027-11-07', 18 * 60, 'America/Toronto')).toISOString(), '2027-11-07T23:00:00.000Z')
  assert.equal(new Date(localToUtc('2027-01-11', 9 * 60, 'Asia/Tokyo')).toISOString(), '2027-01-11T00:00:00.000Z')
  assert.equal(localDate(Date.parse('2027-01-12T03:00:00Z'), 'America/Toronto'), '2027-01-11')
  assert.equal(addDays('2027-01-01', -3), '2026-12-29')
})

test('jitter: deterministic per key, at most 40 minutes, always inside the window', () => {
  for (const key of ['food-d01-s1', 'money-s03', 'x', 'a-very-long-key-0001']) {
    assert.equal(jitterMinutes(key), jitterMinutes(key))
    assert.ok(Math.abs(jitterMinutes(key)) <= 40)
  }
  const spread = new Set(Array.from({ length: 200 }, (_, i) => jitterMinutes(`k${i}`)))
  assert.ok(spread.size > 40, 'jitter varies across keys')
  for (let i = 0; i < 200; i++) {
    const m = slotMinute(['10:30', '12:00'], `k${i}`)
    assert.ok(m >= 630 && m <= 720)
    const narrow = slotMinute(['10:00', '10:20'], `k${i}`)
    assert.ok(narrow >= 600 && narrow <= 620, 'a narrow window clamps the jitter')
  }
})

test('a valid batch: two posts a day per creator, inside the windows, seeds on the 3 days before the start, deterministic', () => {
  const { rows, problems } = plan()
  assert.deepEqual(problems, [])
  assert.equal(rows.length, 20)
  assert.deepEqual(plan().rows, rows, 'the same batch plans the same times')
  const days = new Map()
  for (const r of rows) {
    const d = localDate(Date.parse(r.scheduled_at), 'America/Toronto')
    days.set(`${r.creator} ${d}`, (days.get(`${r.creator} ${d}`) ?? 0) + 1)
  }
  assert.deepEqual([...days.values()].every((n) => n === 2), true)
  assert.deepEqual([...new Set([...days.keys()].map((k) => k.split(' ')[1]))].sort(), ['2027-01-08', '2027-01-09', '2027-01-10', '2027-01-11', '2027-01-12'])
  // Seeds in key order: s01 and s02 on the first day, s05 and s06 on the last day before the start.
  const at = (key) => rows.find((r) => r.key === key)
  assert.equal(localDate(Date.parse(at('food-s01').scheduled_at), 'America/Toronto'), '2027-01-08')
  assert.equal(localDate(Date.parse(at('food-s06').scheduled_at), 'America/Toronto'), '2027-01-10')
  assert.equal(localDate(Date.parse(at('food-d02-s2').scheduled_at), 'America/Toronto'), '2027-01-12')
  // Weekday windows on Friday January 8 and Monday the 11th, weekend windows on Saturday and Sunday.
  const s = schedules().creators.food
  const inWindow = (r, [a, b]) => {
    const m = torontoMinute(r.scheduled_at)
    const toM = (x) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3))
    return m >= toM(a) && m <= toM(b)
  }
  assert.ok(inWindow(at('food-s01'), s.weekday[0]) && inWindow(at('food-s02'), s.weekday[1]))
  assert.ok(inWindow(at('food-s03'), s.weekend[0]) && inWindow(at('food-s04'), s.weekend[1]))
  assert.ok(inWindow(at('food-d01-s1'), s.weekday[0]) && inWindow(at('food-d01-s2'), s.weekday[1]))
  assert.equal(at('money-s01').account_topic, 'int.money')
  assert.equal(at('food-s01').purpose, 'pur.educate')
  assert.equal(at('food-s02').purpose, null)
  // Spacing holds: 4 hours per creator, 3 minutes between creators.
  const t = rows.map((r) => ({ c: r.creator, t: Date.parse(r.scheduled_at) })).sort((a, b) => a.t - b.t)
  for (let i = 0; i < t.length; i++) {
    for (let j = i + 1; j < t.length; j++) {
      const gap = (t[j].t - t[i].t) / 60000
      if (t[i].c === t[j].c) assert.ok(gap >= 240)
      else assert.ok(gap >= 3)
    }
  }
})

test('two creators on the same windows are kept at least 3 minutes apart, deterministically', () => {
  const sch = schedules()
  sch.creators.money = { ...sch.creators.food }
  const { rows, problems } = plan({ schedules: sch })
  assert.deepEqual(problems, [])
  const t = rows.map((r) => Date.parse(r.scheduled_at)).sort((a, b) => a - b)
  for (let i = 1; i < t.length; i++) assert.ok(t[i] - t[i - 1] >= 3 * 60000)
  assert.deepEqual(plan({ schedules: sch }).rows, rows)
})

test('refused: a day without exactly two posts (slot 1 and slot 2)', () => {
  refusedWith({ batch: withPosts((p) => p.splice(p.findIndex((x) => x.key === 'food-d02-s2'), 1)) }, /creator food on 2027-01-12: needs exactly 2 posts/)
  refusedWith({ batch: withPosts((p) => { p.find((x) => x.key === 'food-d02-s2').slot = 1 }) }, /food on 2027-01-12: needs exactly 2 posts, slot 1 and slot 2/)
  refusedWith({ batch: withPosts((p) => { p.push({ ...p.find((x) => x.key === 'food-d02-s2'), key: 'food-d02-s3', body: 'A third post on day two.' }) }) }, /needs exactly 2 posts/)
  refusedWith({ batch: withPosts((p) => { p.find((x) => x.key === 'food-s06').slot = 1 }) }, /seed posts must be 6, 3 for each slot/)
})

test('refused: one creator under 4 hours apart, two creators under 3 minutes apart', () => {
  const sch = schedules()
  sch.creators.food.weekday = [['10:00', '11:00'], ['12:00', '13:00']]
  refusedWith({ schedules: sch }, /food-.* one creator's posts \d+ minutes apart/)
  const pinned = schedules()
  pinned.creators.food.weekday = [['10:00', '10:00'], ['17:30', '17:30']]
  pinned.creators.money.weekday = [['10:01', '10:01'], ['21:00', '21:00']]
  refusedWith({ schedules: pinned }, /two creators 1 minutes apart/)
})

test('refused: duplicate bodies in the batch and against the prior inventory', () => {
  refusedWith({ batch: withPosts((p) => { p.find((x) => x.key === 'money-d02-s2').body = '  what did you COOK this week that   surprised you? ' }) }, /money-d02-s2: repeats a body in post food-d02-s2/)
  refusedWith({ priors: [['Tip: salt pasta water like you mean it, then taste the water.']] }, /food-d02-s1: repeats a body in the prior inventory/)
  refusedWith({ priors: [{ posts: [{ body: 'Small win: the grocery list worked. Stuck to it, mostly.' }] }] }, /money-d02-s2: repeats a body in the prior inventory/)
})

test('refused: body length, banned claims, topics, purposes, creators, keys and the past', () => {
  refusedWith({ batch: withPosts((p) => { p[0].body = 'a'.repeat(2001) }) }, /body must be 1 to 2000 characters \(has 2001\)/)
  refusedWith({ batch: withPosts((p) => { p[0].body = '   ' }) }, /body must be 1 to 2000 characters \(has 0\)/)
  assert.deepEqual(plan({ batch: withPosts((p) => { p[0].body = 'é'.repeat(2000) }) }).problems, [], '2,000 characters (not bytes) are accepted')
  for (const [body, claim] of [
    ['As a certified chef I recommend this.', /certified/],
    ['Licensed dietitian here: eat more beans.', /licensed/],
    ['Dr. Patel told me to try this.', /Dr\./],
    ['As a doctor, I always say rest more.', /as a professional/],
    ['This recipe changed my life.', /changed my life/],
    ['Guaranteed to save you money.', /guarantee/],
    ['I earned $2,000 last month from my blog.', /earnings/],
    ['Make $500 a week with this side hustle.', /earnings/],
    ['$300 per month in passive income.', /earnings/],
  ]) {
    refusedWith({ batch: withPosts((p) => { p[0].body = body }) }, claim)
  }
  for (const body of ['A $5 grocery haul that lasted three dinners.', 'Doctor appointments are easier with a list.', 'Paid off the card this month. Small win.']) {
    assert.deepEqual(bannedClaims(body), [], body)
  }
  assert.ok(BANNED_CLAIMS.length >= 8)
  refusedWith({ batch: withPosts((p) => { p[0].topic = 'food' }) }, /topic "food" is not a subject id/)
  refusedWith({ batch: withPosts((p) => { p[0].topic = 'int.cooking' }) }, /topic "int.cooking" is not a subject id/)
  assert.deepEqual(plan({ batch: withPosts((p) => { p[0].topic = 'int.career' }) }).problems, [], 'a proposed tx-0.2 subject is valid')
  refusedWith({ batch: withPosts((p) => { p[0].purpose = 'pur.sell' }) }, /purpose "pur.sell" is not a purpose id/)
  refusedWith({ batch: withPosts((p) => { p[0].creator = 'travel' }) }, /creator "travel" has no schedule/)
  refusedWith({ batch: withPosts((p) => { p[1].key = p[0].key }) }, /key used twice/)
  refusedWith({ batch: withPosts((p) => { p[0].key = 'Food S01' }) }, /key must be lowercase/)
  refusedWith({ batch: withPosts((p) => { p[6].day = 46 }) }, /a day post has day 1 to 45/)
  refusedWith({ batch: withPosts((p) => { p[0].day = 1 }) }, /a seed post has day 0/)
  refusedWith({ batch: withPosts((p, b) => { b.approved_by = 'reviewer@example.com' }) }, /approved_by/)
  refusedWith({ batch: withPosts((p, b) => { b.start_date = '2027-02-30' }) }, /start_date/)
  refusedWith({ now: Date.parse('2027-01-10T00:00:00Z') }, /food-s01: scheduled in the past/)
  assert.deepEqual(plan({ now: Date.parse('2027-01-10T00:00:00Z'), allowPast: true }).problems, [])
  const sch = schedules()
  sch.creators.food.weekend = [['09:00', '11:00']]
  refusedWith({ schedules: sch }, /food needs two weekend windows/)
})

test('the SQL: one all-or-nothing ops.sample_queue_add call with the planned rows', () => {
  const b = batch()
  const { rows } = plan()
  const sql = toSql({ batch: b, rows, reason: 'fixture batch, reviewed' })
  assert.match(sql, /^\\set ON_ERROR_STOP on$/m)
  assert.match(sql, /^begin;$/m)
  assert.match(sql, /^commit;$/m)
  const m = sql.match(/select ops\.sample_queue_add\('founder', 'fixture-1', 'Test reviewer', \$(sp_batch_[0-9a-f]{12})\$([\s\S]*)\$\1\$::jsonb, 'fixture batch, reviewed'\) as queued;/)
  assert.ok(m, 'the call is there, dollar quoted')
  const payload = JSON.parse(m[2])
  assert.equal(payload.length, 20)
  assert.deepEqual(Object.keys(payload[0]).sort(), ['account_topic', 'body', 'key', 'purpose', 'scheduled_at', 'topic'])
  assert.deepEqual(payload.map((r) => r.key), rows.map((r) => r.key))
  assert.equal(toSql({ batch: b, rows, reason: 'fixture batch, reviewed' }), sql, 'deterministic')
  const quoted = toSql({ batch: { ...b, approved_by: "O'Neil" }, rows, reason: "it's reviewed" })
  assert.match(quoted, /'O''Neil'/)
  assert.match(quoted, /'it''s reviewed'/)
  assert.throws(() => toSql({ batch: b, rows, actor: 'me@example.com' }), /actor/)
  assert.throws(() => toSql({ batch: b, rows, reason: ' ' }), /reason/)
})

test('the command line: writes the SQL file, never connects, and refuses a bad batch with every problem listed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sample-load-'))
  try {
    const out = join(dir, 'batch.sql')
    const script = join(ROOT, 'scripts/db/sample-content-load.mjs')
    execFileSync(process.execPath, [script, '--batch', join(FIX, 'batch.json'), '--schedules', join(FIX, 'schedules.json'), '--now', '2027-01-01T00:00:00Z', '--out', out], { encoding: 'utf8', stdio: 'pipe' })
    assert.match(readFileSync(out, 'utf8'), /ops\.sample_queue_add/)
    const { rows } = main(['--batch', join(FIX, 'batch.json'), '--schedules', join(FIX, 'schedules.json'), '--now', '2027-01-01T00:00:00Z', '--out', out])
    assert.equal(rows.length, 20)
    const bad = withPosts((p) => { p[0].body = 'Guaranteed results.'; p[1].topic = 'int.nope' })
    writeFileSync(join(dir, 'bad.json'), JSON.stringify(bad))
    let err
    try {
      execFileSync(process.execPath, [script, '--batch', join(dir, 'bad.json'), '--schedules', join(FIX, 'schedules.json'), '--now', '2027-01-01T00:00:00Z', '--out', join(dir, 'bad.sql')], { encoding: 'utf8', stdio: 'pipe' })
    } catch (e) { err = e }
    assert.ok(err && err.status === 1)
    assert.match(err.stderr, /Refused: 2 problem\(s\)/)
    assert.match(err.stderr, /guarantee/)
    assert.match(err.stderr, /int\.nope/)
    assert.throws(() => readFileSync(join(dir, 'bad.sql')), /ENOENT/, 'nothing is written for a refused batch')
    assert.doesNotMatch(readFileSync(script, 'utf8'), /\b(pg|postgres|psql|fetch|http)\(/, 'the loader never connects anywhere')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
