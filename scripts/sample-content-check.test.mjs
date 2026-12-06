// Tests for scripts/sample-content-check.mjs (SP-ACT-001 sample content pre-review checks).
// Run: node --test scripts/sample-content-check.test.mjs (also under npm test).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { bannedIn, checkInventory, jaccard, loadInventory, parsePlan, trigrams } from './sample-content-check.mjs'

const schedules = { creators: { food: {}, money: {} } }
const plan = (series) => parsePlan(`* **${series}**: a series.\n| 1 | 1 | Practical | Title one | x |\n| 1 | 2 | Question | Title two | y |\n`)
const plans = { food: plan('Pantry Roll Call'), money: plan('Small Leaks') }
const post = (creator, slot, body, extra = {}) => ({
  key: `${creator}-d01-${slot}`, creator, kind: 'day', day: 1, slot, topic: `int.${creator}`, purpose: 'pur.equip', body, ...extra,
})
const batch = (posts) => [['days-01-01.json', { batch: 'days-01-01', approved_by: null, start_date: null, posts }]]
const valid = () => [
  post('food', 1, 'Pantry Roll Call: rice, five ways, with notes on texture and timing.'),
  post('food', 2, 'Honest question about weeknight dinners and the fallback you reach for.'),
  post('money', 1, 'Small Leaks: the coffee on the way in, noticed rather than banned.'),
  post('money', 2, 'Which bill surprised you most in your first year of renting alone?'),
]
const problemsFor = (posts, extra = {}) => checkInventory({ batches: batch(posts), schedules, plans, ...extra }).problems

test('trigram similarity: identical text is 1, unrelated text is 0', () => {
  const a = trigrams('the quick brown fox jumps over the lazy dog')
  assert.equal(jaccard(a, a), 1)
  assert.equal(jaccard(a, trigrams('completely different words appear in this sentence')), 0)
  assert.equal(jaccard(new Set(), a), 0)
})

test('banned patterns: claims are caught, ordinary words are not', () => {
  assert.deepEqual(bannedIn('Collect points and rewards today'), ['points', 'rewards'])
  assert.ok(bannedIn('Studies show this works').includes('studies show'))
  assert.ok(bannedIn('It changed my life').includes('testimonial'))
  // The loader (scripts/db/sample-content-load.mjs) refuses 'life-changing' even after 'not', so this check does too.
  assert.ok(bannedIn('Not amazing, not life-changing. Okay.').includes('testimonial'))
  assert.deepEqual(bannedIn('I learn a little every day and eat an apple by the windows.'), [])
})

test('a clean inventory passes', () => {
  assert.deepEqual(problemsFor(valid()), [])
})

test('refused: exact and near duplicates, shared openings, banned claims', () => {
  const dup = valid()
  dup[3].body = dup[1].body.toUpperCase()
  assert.ok(problemsFor(dup).some((p) => /repeats the body of food-d01-2/.test(p)))
  const near = valid()
  near[3].body = `${near[1].body} Also tell me.`
  assert.ok(problemsFor(near).some((p) => /trigram similarity/.test(p)))
  const opening = valid()
  opening[3].body = 'Honest question about weeknight budgets, not dinners this time.'
  assert.ok(problemsFor(opening).some((p) => /opening "honest question about weeknight" used by more than one creator/.test(p)))
  const claim = valid()
  claim[0].body = 'Pantry Roll Call: as a certified chef, here is my rice.'
  assert.ok(problemsFor(claim).some((p) => /banned pattern \(credential\)/.test(p)))
})

test('refused: a creator day without exactly slot 1 and slot 2, bad keys, topics and plan rows', () => {
  assert.ok(problemsFor(valid().slice(0, 3)).some((p) => /money day 1: needs exactly slot 1 and slot 2/.test(p)))
  const key = valid()
  key[0].key = 'food-d1-1'
  assert.ok(problemsFor(key).some((p) => /key food-d01-1/.test(p)))
  const topic = valid()
  topic[0].topic = 'int.money'
  assert.ok(problemsFor(topic).some((p) => /topic should be int.food/.test(p)))
  const off = valid().map((p) => ({ ...p, day: 2, key: p.key.replace('d01', 'd02') }))
  assert.ok(problemsFor(off).some((p) => /no row for day 2 slot 1 in plans\/food.md/.test(p)))
})

test('the committed SP-ACT-001 inventory passes every check', () => {
  const inv = loadInventory(fileURLToPath(new URL('../docs/sp-act-001/content', import.meta.url)))
  const { problems, posts } = checkInventory(inv)
  assert.deepEqual(problems, [])
  assert.ok(posts.length >= 132)
})
