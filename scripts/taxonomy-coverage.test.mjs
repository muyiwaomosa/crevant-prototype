// SP-MVP-EXT-001 round 3 follow-up (stream T): the Discover coverage model
// behind the pilot review plan (scripts/taxonomy/coverage.mjs). Synthetic
// fixtures prove the route rules; the real seeds pin the numbers doc 25
// reports. Nothing here approves a mapping.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { buildPayload, seedFiles } from './taxonomy/load.mjs'
import { buildBatches, pendingMappings, servedMappings } from './taxonomy/review-batches.mjs'
import { coverage, key, loadCohort, minimumSet, READERS, routes, supply } from './taxonomy/coverage.mjs'

// A two-life-area fixture: Money (explores budgeting) and Faith (explores nothing yet).
const node = (id, kind, parent, sensitivity = 'standard', extra = {}) => ({ id, kind, parent, label: id, sensitivity, status: 'active', attributes: {}, ...extra })
const fixture = () => ({
  release: 'tx-test',
  nodes: [
    node('dim.money', 'dimension', null), node('dim.faith', 'dimension', null, 'high'),
    node('dom.money', 'domain', 'dim.money'), node('dom.money.other', 'domain', 'dim.money', 'standard', { attributes: { is_other: true } }),
    node('dom.faith', 'domain', 'dim.faith', 'high'),
    node('goal.save', 'focus_area', 'dom.money'), node('goal.other', 'focus_area', 'dom.money.other'), node('goal.grow', 'focus_area', 'dom.faith', 'high'),
    node('out.saved', 'outcome', null), node('out.growth', 'outcome', null, 'high'),
    node('cap.budget', 'capability', null), node('cap.pray', 'capability', null, 'high'),
    node('int.money', 'interest', null), node('int.faith', 'interest', null, 'high'), node('int.food', 'interest', null),
    node('top.budget', 'topic', 'int.money'), node('top.saving', 'topic', 'int.money'), node('top.invest', 'topic', 'int.money'),
    node('top.prayer', 'topic', 'int.faith', 'high'), node('top.cooking', 'topic', 'int.food'),
  ],
  mappings: [],
})
const m = (from, relation, to) => ({ from, relation, to })
const served = [
  m('dim.money', 'explores', 'top.budget'),
  m('goal.save', 'leads_to', 'out.saved'), m('out.saved', 'needs', 'cap.budget'),
  m('cap.budget', 'maps_to', 'top.budget'), m('cap.budget', 'maps_to', 'top.saving'), m('cap.budget', 'maps_to', 'top.cooking'),
  m('goal.grow', 'leads_to', 'out.growth'), m('out.growth', 'needs', 'cap.pray'), m('cap.pray', 'maps_to', 'top.prayer'),
]
const cohort = { creators: [{ id: 'c.money', topics: ['top.budget', 'top.saving'] }, { id: 'c.faith', topics: ['top.prayer'] }, { id: 'c.food', topics: ['top.cooking'] }] }

test('the aspiration route counts only topics inside the life area\'s explores context, and only supplied ones', () => {
  const p = fixture()
  const [save, grow] = routes(p, served)
  assert.equal(save.id, 'goal.save')
  // top.cooking is reached through the shared capability but sits outside Money's context: never a relevant route.
  assert.deepEqual(save.aspiration, ['top.budget', 'top.saving'])
  assert.deepEqual(save.capability_only, ['top.cooking'])
  // Faith explores nothing: its aspiration reaches top.prayer, but outside any context.
  assert.deepEqual(grow.aspiration, [])
  // "Other or not sure" is not a priority.
  assert.deepEqual(routes(p, served).map((r) => r.id), ['goal.save', 'goal.grow'])
  const cv = coverage(p, served, cohort)
  assert.deepEqual(cv.covered, { 1: 1, 2: 1, 3: 0 })
  assert.deepEqual(cv.share, { 1: 0.5, 2: 0.5, 3: 0 })
  // A topic no pilot creator publishes on is not a relevant route.
  assert.deepEqual(coverage(p, served, { creators: [{ id: 'c', topics: ['top.budget'] }] }).covered, { 1: 1, 2: 0, 3: 0 })
})

test('an explores mapping opens a life area\'s context; removing a chain link closes the route', () => {
  const p = fixture()
  const withFaith = [...served, m('dim.faith', 'explores', 'top.prayer')]
  assert.deepEqual(coverage(p, withFaith, cohort).covered, { 1: 2, 2: 1, 3: 0 })
  const broken = withFaith.filter((x) => key(x) !== 'out.growth needs cap.pray')
  assert.deepEqual(coverage(p, broken, cohort).covered, { 1: 1, 2: 1, 3: 0 })
  // Relations without a reader change nothing.
  const noReader = [...served, m('top.prayer', 'in_dimension', 'dim.faith'), m('top.prayer', 'typical_purpose', 'pur.express')]
  assert.deepEqual(coverage(p, noReader, cohort).covered, coverage(p, served, cohort).covered)
  assert.equal(READERS.in_dimension, undefined)
  assert.equal(READERS.served_by, undefined)
})

test('the minimum set is the smallest irreducible set that keeps every first route, preferring the less sensitive alternative', () => {
  const p = fixture()
  const base = served.filter((x) => !['cap.pray maps_to top.prayer', 'out.growth needs cap.pray'].includes(key(x)))
  const pending = [
    { ...m('dim.faith', 'explores', 'top.prayer'), effective: 'high', ends: ['high', 'high'] },
    { ...m('out.growth', 'needs', 'cap.pray'), effective: 'high', ends: ['high', 'high'] },
    { ...m('cap.pray', 'maps_to', 'top.prayer'), effective: 'high', ends: ['high', 'high'] },
    // Redundant: a second, standard route into Money's context, and a relation with no reader.
    { ...m('dim.money', 'explores', 'top.saving'), effective: 'standard', ends: ['standard', 'standard'] },
    { ...m('top.prayer', 'in_dimension', 'dim.faith'), effective: 'high', ends: ['high', 'high'] },
  ]
  assert.deepEqual(coverage(p, base, cohort).covered[1], 1)
  const min = minimumSet(p, base, pending, cohort, { n: 1 })
  assert.deepEqual(min.map(key), ['cap.pray maps_to top.prayer', 'dim.faith explores top.prayer', 'out.growth needs cap.pray'])
  assert.equal(coverage(p, [...base, ...min], cohort).covered[1], coverage(p, [...base, ...pending], cohort).covered[1])
  for (const x of min) {
    assert.ok(coverage(p, [...base, ...min.filter((y) => y !== x)], cohort).covered[1] < 2, `${key(x)} is removable`)
  }
})

const real = () => {
  const docs = seedFiles([]).map((f) => ({ name: basename(f), text: readFileSync(f, 'utf8') }))
  const { payload, errors } = buildPayload(docs)
  assert.deepEqual(errors, [])
  return payload
}

test('tx-0.2: coverage with only the served mappings, with the minimum set and with every pending mapping', () => {
  const payload = real()
  if (payload.release !== 'tx-0.2') return
  const pending = pendingMappings(payload)
  const served = servedMappings(payload)
  const pk = new Set(pending.map(key))
  assert.equal(pending.length, 149)
  // 586 at integration 2; 587 since the Ask purpose is active (shr.conversations serves pur.ask), which no Discover route reads.
  assert.equal(served.length, 587)
  assert.ok(served.every((x) => !pk.has(key(x))), 'a pending mapping is counted as served')
  const cohort = loadCohort()
  assert.equal(cohort.creators.length, 8)
  const known = new Set(payload.nodes.filter((n) => n.kind === 'topic' && n.status === 'active').map((n) => n.id))
  for (const t of supply(cohort).keys()) assert.ok(known.has(t), `${t} is not an active topic`)

  const plan = buildBatches(payload, { cohort }).pilot_plan
  assert.equal(plan.coverage.priorities, 95)
  assert.deepEqual(plan.coverage.served_only.covered, { 1: 23, 2: 17, 3: 6 })
  assert.deepEqual(plan.coverage.minimum_set_added.covered, { 1: 63, 2: 44, 3: 24 })
  assert.deepEqual(plan.depth_set.coverage_with_minimum.covered, { 1: 63, 2: 50, 3: 24 })
  assert.deepEqual(plan.coverage.all_pending_added.covered, { 1: 63, 2: 50, 3: 28 })
  assert.equal(plan.minimum_set.count, 15)
  assert.equal(plan.depth_set.count, 7)
  assert.deepEqual(plan.tiers, { launch_dependency: 15, pilot_follow_up: 41, can_wait: 93 })
  // Only the life-area context batch moves coverage on its own; nothing without a reader ever does.
  for (const [id, g] of Object.entries(plan.batch_gain)) {
    if (id === 'T-B07') assert.deepEqual(g.alone, { 1: 33, 2: 26 })
    else assert.deepEqual(g.alone, { 1: 0, 2: 0 }, id)
  }
  for (const id of ['T-B01', 'T-B08', 'T-B09', 'T-B10', 'T-B11']) assert.deepEqual(plan.batch_gain[id].over_launch, { 1: 0, 2: 0 }, id)
})

test('tx-0.2: every launch dependency states its requirement and is irreducible; the packages cover every pending mapping once', () => {
  const payload = real()
  if (payload.release !== 'tx-0.2') return
  const cohort = loadCohort()
  const doc = buildBatches(payload, { cohort })
  const plan = doc.pilot_plan
  const pending = pendingMappings(payload)
  const served = servedMappings(payload)
  const min = pending.filter((x) => plan.minimum_set.mappings.includes(key(x)))
  const first = coverage(payload, [...served, ...min], cohort).covered[1]
  for (const d of plan.launch_dependencies) {
    assert.ok(d.requirement.technical && d.requirement.business && d.requirement.aspirations.length > 0, d.mapping)
    assert.ok(coverage(payload, [...served, ...min.filter((x) => key(x) !== d.mapping)], cohort).covered[1] < first, `${d.mapping} is not needed`)
  }
  assert.deepEqual(plan.launch_dependencies.map((d) => d.mapping), plan.minimum_set.mappings)
  // Every mapping in exactly one package; tiers in order; the last package reaches the all-pending coverage.
  const all = plan.packages.flatMap((p) => p.mappings)
  assert.equal(all.length, 149)
  assert.equal(new Set(all).size, 149)
  const order = { launch_dependency: 0, pilot_follow_up: 1, can_wait: 2 }
  plan.packages.forEach((p, i) => { if (i) assert.ok(order[plan.packages[i - 1].tier] <= order[p.tier]) })
  assert.deepEqual(plan.packages.at(-1).coverage_after.covered, plan.coverage.all_pending_added.covered)
  // Can wait is exactly the relations without a reader.
  const wait = doc.batches.flatMap((b) => b.mappings).filter((x) => x.pilot_tier === 'can_wait')
  assert.ok(wait.every((x) => !READERS[x.relation]))
  assert.equal(wait.length, pending.filter((x) => !READERS[x.relation]).length)
  // The first package to the founder: Relationships' context, then money, then faith.
  assert.deepEqual(plan.packages.slice(0, 3).map((p) => p.theme), ['relationships and family', 'money', 'faith'])
})

test('the plan approves nothing: the payload and every review status are unchanged', () => {
  const payload = real()
  const before = JSON.stringify(payload)
  const doc = buildBatches(payload, { cohort: loadCohort() })
  assert.equal(JSON.stringify(payload), before)
  assert.match(doc.status, /nothing approved/)
  const served = new Set(servedMappings(payload).map(key))
  for (const b of doc.batches) for (const x of b.mappings) assert.ok(!served.has(key(x)))
})

test('the batch file says the cohort is modelled supply, names the gaps and how to recalculate', () => {
  const file = JSON.parse(readFileSync(new URL('../docs/sp-mvp-ext-001/taxonomy-review/review-batches.tx-0.2.json', import.meta.url), 'utf8'))
  const note = file.pilot_plan.cohort.note
  assert.match(note.basis, /modelled supply, not confirmed recruitment/)
  assert.equal(note.pilot_target, '20 to 30 creators, introduced in phases')
  assert.deepEqual(note.recruit_for_gaps, ['relationships', 'marriage', 'parenting', 'health', 'fitness', 'emotional wellbeing', 'lifestyle', 'community'])
  assert.match(note.recalculate, /review-batches\.mjs --write/)
  assert.match(loadCohort().recruitment_note, /not confirmed recruitment/)
})
