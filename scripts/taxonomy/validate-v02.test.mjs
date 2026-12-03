// node --test scripts/taxonomy/*.test.mjs
// Taxonomy release tx-0.2 (founder direction Dec 3, sections 2 and 4): explicit
// mappings with strength, context and review status; intention types;
// coverage, orphan, duplicate, dangling-id, sensitivity and contextual
// relevance checks. tx-0.1 stays covered by validate.test.mjs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  validate, loadSeeds, seedVersions, DEFAULT_DIR, buildModel, relevance, matchAspirations, creatorOutcomesForSubjectsV2,
  nearDuplicateLabels, INTENTION_TYPES,
} from './validate.mjs'

const fresh = () => structuredClone(loadSeeds(DEFAULT_DIR, '0.2'))
const has = (errors, text) => assert.ok(errors.some((e) => e.includes(text)), `expected an error containing "${text}", got:\n${errors.join('\n')}`)
const FIXTURE = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'relevance.v0.2.json'), 'utf8'))
const ids = (list) => list.map((n) => n.id)

// The founder's coverage requirements (Dec 3, section 2), word for word.
const FOUNDER_COVERAGE = {
  Relationships: ['Marriage preparation', 'Trust', 'Intimacy', 'Relationship expectations', 'Dating', 'Singleness', 'Parenting stages', 'Blended families', 'Caregiving', 'Family relationships'],
  Money: ['Financial literacy', 'Investing education', 'Wealth building', 'Financial planning', 'Retirement preparation', 'Sustainable income', 'Financial independence'],
  'Career and work': ['Entrepreneurship', 'Business development', 'Professional development', 'Leadership', 'Workplace effectiveness', 'Project management', 'Problem-solving', 'Career transitions'],
  'Health and wellbeing': ['Everyday healthy living', 'Physical capability', 'Mobility', 'Fitness', 'Nutrition', 'Sleep', 'Appropriate health literacy', 'Emotional wellbeing', 'Clinical topics'],
  'Purpose and faith': ['Identity', 'Gifts', 'Purpose', 'Calling', 'Spiritual development', 'Discernment', 'Wisdom', 'Purposeful living'],
  'Personal growth': ['Character', 'Self-awareness', 'Mindset', 'Resilience', 'Critical thinking', 'Decision-making', 'Discipline', 'Productivity', 'Education'],
  'Lifestyle and fun': ['Entertainment', 'Culture', 'Sports', 'Recreation', 'Creativity', 'Travel', 'Personal expression', 'Home', 'Everyday life'],
  Community: ['Social connection', 'Mentoring', 'Belonging', 'Cultural communities', 'Community leadership', 'Service', 'Social impact'],
}

test('tx-0.2: the committed seeds are valid, and both releases are kept', () => {
  assert.deepEqual(seedVersions(DEFAULT_DIR), ['0.1', '0.2'])
  const { matrix, content } = fresh()
  const { errors, counts } = validate(matrix, content)
  assert.deepEqual(errors, [])
  assert.equal(matrix.release, 'tx-0.2')
  assert.equal(content.release, 'tx-0.2')
  assert.equal(counts.dimension, 8)
  assert.ok(counts.mapping > 400, `mappings: ${counts.mapping}`)
  assert.ok(counts.pending_human_review > 0)
})

test('stable ids: every tx-0.1 node survives in tx-0.2 with the same kind, none renumbered', () => {
  const old = loadSeeds(DEFAULT_DIR, '0.1')
  const { matrix, content } = fresh()
  const lists = ['dimensions', 'domains', 'goals', 'problems', 'outcomes', 'capabilities']
  const clists = ['interests', 'topics', 'purposes', 'formats', 'perspectives', 'intents', 'sharing_intents', 'creator_backgrounds', 'questions']
  for (const k of lists) {
    const now = new Set(ids(matrix[k]))
    for (const id of ids(old.matrix[k])) assert.ok(now.has(id), `${k}: ${id} missing (retire with status, never remove)`)
  }
  for (const k of clists) {
    const now = new Set(ids(content[k]))
    for (const id of ids(old.content[k])) assert.ok(now.has(id), `${k}: ${id} missing`)
  }
  // Every new node says when it was introduced.
  for (const k of lists) for (const n of matrix[k]) assert.ok(['tx-0.1', 'tx-0.2'].includes(n.introduced_in), `${n.id}: introduced_in`)
})

test('the tx-0.1 inline mappings all survive as tx-0.2 mappings', () => {
  const old = loadSeeds(DEFAULT_DIR, '0.1').matrix
  const { matrix } = fresh()
  const have = new Set(matrix.mappings.map((m) => `${m.from} ${m.relation} ${m.to}`))
  for (const g of old.goals) assert.ok(have.has(`${g.id} leads_to ${g.outcome}`), g.id)
  for (const o of old.outcomes) for (const c of o.capabilities) assert.ok(have.has(`${o.id} needs ${c}`), `${o.id} ${c}`)
  for (const c of old.capabilities) for (const t of c.topics) assert.ok(have.has(`${c.id} maps_to ${t}`), `${c.id} ${t}`)
  // The tx-0.1 goal -> problem link becomes the optional problem route.
  for (const g of old.goals.filter((x) => x.problem)) assert.ok(have.has(`${g.problem} served_by ${g.outcome}`), g.problem)
})

test('coverage: every founder coverage item resolves to at least one node', () => {
  const { matrix } = fresh()
  const nodes = new Set([...Object.values(matrix).filter(Array.isArray).flat().map((n) => n?.id), ...ids(fresh().content.topics), ...ids(fresh().content.purposes)])
  for (const [area, items] of Object.entries(FOUNDER_COVERAGE)) {
    for (const item of items) {
      const c = matrix.coverage_requirements.find((x) => x.area === area && x.item.startsWith(item))
      assert.ok(c, `${area}: ${item} not listed`)
      assert.ok(c.resolves_to.length > 0 && c.resolves_to.every((id) => nodes.has(id)), `${area}: ${item} does not resolve`)
    }
  }
})

test('coverage: a requirement that resolves to nothing, or to a missing id, is refused', () => {
  const { matrix, content } = fresh()
  matrix.coverage_requirements[0].resolves_to = []
  matrix.coverage_requirements[1].resolves_to = ['cap.nope']
  const { errors } = validate(matrix, content)
  has(errors, 'resolves to no node')
  has(errors, 'cap.nope does not resolve')
})

test('intention types: four, internal, one per aspiration; an aspiration never implies a problem', () => {
  const { matrix } = fresh()
  assert.deepEqual(Object.keys(matrix.intention_types).filter((k) => !k.startsWith('_')), INTENTION_TYPES)
  for (const g of matrix.goals) {
    assert.ok(INTENTION_TYPES.includes(g.intention_type), g.id)
    assert.ok(!('problem' in g), `${g.id} names a problem`)
  }
  for (const t of INTENTION_TYPES) assert.ok(matrix.goals.some((g) => g.intention_type === t), `no aspiration of type ${t}`)
  assert.ok(!matrix.mappings.some((m) => m.from.startsWith('goal.') && m.to.startsWith('prb.')))
  // "Get promoted" is an aspiration, not evidence of career stagnation.
  assert.ok(!matrix.mappings.some((m) => m.from === 'goal.career.advancement.promotion' && m.to === 'prb.career_stagnation'))
})

test('detects a missing intention type and an aspiration linked to a problem', () => {
  const { matrix, content } = fresh()
  delete matrix.goals[0].intention_type
  matrix.goals[1].problem = 'prb.growing_apart'
  matrix.mappings.push({ ...matrix.mappings[0], to: 'prb.recurring_conflict' })
  const { errors } = validate(matrix, content)
  has(errors, `${matrix.goals[0].id}: intention_type must be one of`)
  has(errors, 'an aspiration never names a problem')
  has(errors, 'an aspiration never implies a problem')
})

test('problems are a complete optional route: each reaches an outcome and a topic', () => {
  const { matrix } = fresh()
  for (const p of matrix.problems) {
    assert.ok(matrix.mappings.some((m) => m.from === p.id && m.relation === 'served_by'), `${p.id} served_by`)
    assert.ok(matrix.mappings.some((m) => m.from === p.id && m.relation === 'discussed_in'), `${p.id} discussed_in`)
  }
})

test('every mapping carries a strength, a context condition and a status', () => {
  const { matrix, content } = fresh()
  for (const m of [...matrix.mappings, ...content.mappings]) {
    assert.ok(['core', 'strong', 'supporting'].includes(m.strength))
    assert.ok(['same_dimension', 'topic_overlap', 'unconditional'].includes(m.context?.mode))
    assert.ok(['proposed_active', 'pending_human_review'].includes(m.status), `${m.from} ${m.to}: ${m.status}`)
  }
})

test('sensitive mappings are never active: every high sensitivity mapping is pending human review', () => {
  const { matrix, content } = fresh()
  const all = [...matrix.mappings, ...content.mappings]
  const high = all.filter((m) => m.sensitivity === 'high')
  assert.ok(high.length > 0)
  for (const m of high) assert.equal(m.status, 'pending_human_review', `${m.from} ${m.relation} ${m.to}`)
  // Faith, emotional wellbeing and the clinical boundary are all held for review.
  for (const id of ['top.faith_spirituality', 'top.emotional_wellbeing', 'out.emotional_balance', 'out.supported', 'cap.discernment', 'top.health_literacy']) {
    const touching = all.filter((m) => m.from === id || m.to === id)
    assert.ok(touching.length > 0 && touching.every((m) => m.status === 'pending_human_review'), id)
  }
  assert.ok(!all.some((m) => m.status === 'active'), 'nothing is active before review and founder activation')
})

test('detects a high sensitivity mapping marked active or proposed active, and an active one without review', () => {
  const { matrix, content } = fresh()
  const m = matrix.mappings.find((x) => x.sensitivity === 'high')
  m.status = 'proposed_active'
  const o = matrix.mappings.find((x) => x.sensitivity === 'standard' && x.relation === 'needs')
  o.status = 'active'
  const { errors } = validate(matrix, content)
  has(errors, 'high sensitivity mapping must be pending_human_review, not proposed_active')
  has(errors, 'active needs a recorded human review')
})

test('detects a declared sensitivity weaker than the most protective end', () => {
  const { matrix, content } = fresh()
  matrix.mappings.find((x) => x.sensitivity === 'high').sensitivity = 'standard'
  has(validate(matrix, content).errors, 'sensitivity must be high')
})

test('detects duplicate mappings and dangling or wrong-kind ids', () => {
  const { matrix, content } = fresh()
  matrix.mappings.push({ ...matrix.mappings[5] })
  matrix.mappings.push({ ...matrix.mappings[6], to: 'out.nope' })
  matrix.mappings.push({ ...matrix.mappings[7], to: 'cap.leadership' })
  content.topics[0].dimensions = ['dim.nope']
  const { errors } = validate(matrix, content)
  has(errors, `duplicate mapping ${matrix.mappings[5].from} ${matrix.mappings[5].relation} ${matrix.mappings[5].to}`)
  has(errors, 'out.nope does not resolve')
  has(errors, 'cap.leadership is a capability, expected outcome')
  has(errors, 'dim.nope does not resolve')
})

test('detects orphan nodes in every layer', () => {
  const { matrix, content } = fresh()
  matrix.capabilities.push({ id: 'cap.juggling', label: 'Juggling', synonyms: [], sensitivity: 'standard', transferable: false, status: 'active' })
  matrix.outcomes.push({ id: 'out.juggled', label: 'Juggled', member_label: 'Juggled', sensitivity: 'standard', creator_selectable: false, status: 'active' })
  matrix.problems.push({ id: 'prb.dropped_balls', label: 'Dropped balls', sensitivity: 'standard', synonyms: [], member_facing: false, status: 'active' })
  matrix.goals.push({ id: 'goal.lifestyle.hobbies.juggle', domain: 'dom.lifestyle.hobbies', member_label: 'Juggle', intention_type: 'explore', sensitivity: 'standard', status: 'active' })
  content.topics.push({ id: 'top.unicycles', label: 'Unicycles', interest: 'int.sports', sensitivity: 'standard', everyday: false, dimensions: ['dim.lifestyle'], status: 'active' })
  const { errors } = validate(matrix, content)
  has(errors, 'cap.juggling: orphan capability')
  has(errors, 'cap.juggling: maps to no topic')
  has(errors, 'out.juggled: orphan outcome')
  has(errors, 'out.juggled: needs at least one capability')
  has(errors, 'prb.dropped_balls: orphan problem')
  has(errors, 'prb.dropped_balls: problem maps to no topic')
  has(errors, 'goal.lifestyle.hobbies.juggle: orphan aspiration')
  has(errors, 'top.unicycles: orphan topic')
})

test('detects near duplicate labels within a kind, and honours the reviewed allowlist', () => {
  const { matrix, content } = fresh()
  content.topics.push({ id: 'top.leaders', label: 'Leadership', interest: 'int.career', sensitivity: 'standard', everyday: true, dimensions: ['dim.career'], status: 'active' })
  matrix.capabilities.push({ id: 'cap.budgets', label: 'Budgetings', synonyms: [], sensitivity: 'standard', transferable: false, status: 'active' })
  const { errors } = validate(matrix, content)
  has(errors, 'near duplicate topic labels: top.leadership and top.leaders')
  has(errors, 'near duplicate capability labels: cap.budgeting and cap.budgets')
  assert.deepEqual(nearDuplicateLabels([{ id: 'top.a', label: 'Sales & marketing' }, { id: 'top.b', label: 'Marketing and sales' }]), [['top.a', 'top.b']])
  assert.deepEqual(nearDuplicateLabels([{ id: 'top.a', label: 'Sales & marketing' }, { id: 'top.b', label: 'Marketing and sales' }], { allow: [['top.b', 'top.a']] }), [])
  assert.deepEqual(nearDuplicateLabels([{ id: 'top.a', label: 'Saving' }, { id: 'top.b', label: 'Savings goals' }]), [])
})

test('a transferable capability, an aspiration and a problem route always carry a context condition', () => {
  const { matrix, content } = fresh()
  const needs = matrix.mappings.find((m) => m.relation === 'needs' && m.to === 'cap.leadership')
  needs.context = { mode: 'unconditional' }
  matrix.mappings.find((m) => m.relation === 'leads_to').context = { mode: 'unconditional' }
  matrix.mappings.find((m) => m.relation === 'served_by').context = { mode: 'unconditional' }
  matrix.mappings.find((m) => m.relation === 'needs' && m.context.mode === 'topic_overlap').context = { mode: 'topic_overlap', topics: [] }
  const { errors } = validate(matrix, content)
  has(errors, 'a transferable capability never connects content without a context condition')
  has(errors, 'leads_to must carry a context condition')
  has(errors, 'served_by must carry a context condition')
  has(errors, 'topic_overlap needs topics')
})

test('contextual relevance: the fixture pairs that must and must not connect', () => {
  const { matrix, content } = fresh()
  const model = buildModel(matrix, content)
  assert.equal(FIXTURE.release, matrix.release)
  for (const c of FIXTURE.cases) {
    const r = relevance(model, c.aspiration, c.post)
    assert.equal(r.relevant, c.expect === 'connect', `${c.id}: ${c.why} (${JSON.stringify(r)})`)
    if (c.with_pending) assert.equal(relevance(model, c.aspiration, c.post, { includePending: true }).relevant, c.with_pending === 'connect', `${c.id} with pending`)
  }
})

test('contextual relevance: without the context conditions the shared capability would connect (the test bites)', () => {
  const { matrix, content } = fresh()
  for (const m of matrix.mappings) m.context = { mode: 'unconditional' }
  const model = buildModel(matrix, content)
  const sales = FIXTURE.cases.find((c) => c.id === 'rel.02')
  assert.equal(relevance(model, sales.aspiration, sales.post).relevant, true)
})

test('retired mappings are never used, pending ones only on request', () => {
  const { matrix, content } = fresh()
  const post = { topics: ['top.leadership'], purpose: { primary: 'pur.equip' } }
  assert.equal(relevance(buildModel(matrix, content), 'goal.career.leadership.lead_well', post).relevant, true)
  for (const m of matrix.mappings.filter((x) => x.to === 'top.leadership' && x.relation === 'maps_to')) m.status = 'retired'
  const model = buildModel(matrix, content)
  assert.equal(relevance(model, 'goal.career.leadership.lead_well', post).relevant, false)
  assert.equal(relevance(model, 'goal.career.leadership.lead_well', post, { includePending: true }).relevant, false)
})

test('worked examples: ordinary posts serve no aspiration; drift from the rule is detected', () => {
  const { matrix, content } = fresh()
  const model = buildModel(matrix, content)
  for (const id of ['ex.01', 'ex.03', 'ex.04', 'ex.05', 'ex.09', 'ex.11', 'ex.13']) {
    assert.deepEqual(matchAspirations(model, content.examples.find((x) => x.id === id)), [], id)
  }
  const ex06 = content.examples.find((x) => x.id === 'ex.06')
  assert.ok(ex06.derived_aspirations.includes('goal.career.advancement.promotion'))
  assert.ok(!ex06.derived_aspirations.includes('goal.relationships.parenting.lead_family'))
  // The debt story no longer reaches travel through the shared budgeting capability.
  assert.ok(!content.examples.find((x) => x.id === 'ex.10').derived_aspirations.includes('goal.lifestyle.travel.travel_more'))
  content.examples.find((x) => x.id === 'ex.05').derived_aspirations = ['goal.career.advancement.promotion']
  has(validate(matrix, content).errors, 'differ from the relevance rule')
})

test('CR-05 in tx-0.2: a leadership creator is offered work outcomes, not parenting or community ones', () => {
  const { matrix, content } = fresh()
  const model = buildModel(matrix, content)
  const outs = creatorOutcomesForSubjectsV2(model, ['top.leadership'])
  assert.ok(outs.includes('out.career_progress') && outs.includes('out.effective_leadership'))
  for (const o of ['out.confident_parenting', 'out.community_impact', 'out.debt_free', 'out.supported']) assert.ok(!outs.includes(o), o)
  assert.ok(creatorOutcomesForSubjectsV2(model, ['top.leadership', 'top.parenting']).includes('out.confident_parenting'))
})

test('purposes: ask is active (founder direction Dec 3, section 5) with a member label and never goal eligible; celebrate and inform are not new purposes; only educate, equip and inspire are goal eligible', () => {
  const { content } = fresh()
  const p = Object.fromEntries(content.purposes.map((x) => [x.id, x]))
  assert.equal(p['pur.ask'].status, 'active')
  assert.equal(p['pur.ask'].member_label, 'Asking for ideas or help')
  assert.equal(p['pur.ask'].goal_eligible, false)
  assert.ok(!p['pur.celebrate'] && !p['pur.inform'])
  assert.deepEqual(content.purposes.filter((x) => x.goal_eligible).map((x) => x.id), ['pur.educate', 'pur.equip', 'pur.inspire'])
  // typical_purpose is a classifier prior only: it never feeds the relevance path.
  assert.ok(content.mappings.every((m) => m.relation === 'typical_purpose'))
})

test('member-facing wording avoids coaching language (founder terminology, section 1)', () => {
  const { matrix } = fresh()
  const avoid = /who do you want to become|becoming who you want|areas of life do you want to improve|personal goals|problems do you want to solve|personal growth journey|multiplier|ledger|loyalty tier|qualified consumption|cooldown/i
  const texts = [...matrix.dimensions, ...matrix.domains, ...matrix.goals, ...matrix.outcomes].flatMap((n) => [n.member_label, n.member_prompt]).filter(Boolean)
  for (const t of texts) assert.ok(!avoid.test(t), t)
  // Problems are never member facing.
  assert.ok(matrix.problems.every((p) => p.member_facing === false))
})
