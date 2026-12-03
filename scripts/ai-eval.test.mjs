// node --test scripts/ai-eval.test.mjs
// The classification evaluation set and harness (docs/sp-mvp-ext-001/27-AI-ACTIVATION-READINESS.md).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stubProvider } from '../supabase/functions/classify-posts/providers.ts'
import {
  loadTaxonomy, loadEvalSet, validateEvalSet, runEvaluation, acceptanceMetrics, calibrationTable, COMPOSITION, ACCEPTANCE,
  labellingSheet, readSheet, labellerAgreement, cohensKappa, parseCsv, toCsv, SHEET_COLUMNS,
} from './ai-eval/lib.mjs'

const tax = loadTaxonomy()
const set = loadEvalSet()
const clone = (x) => structuredClone(x)
const firstOf = (cat) => set.posts.findIndex((p) => p.category === cat)

test('the set is sound: 200 synthetic posts in the doc 13 composition, split 100 and 100, every id valid in tx-0.2', () => {
  assert.deepEqual(validateEvalSet(set, tax), [])
  assert.equal(set.posts.length, 200)
  for (const [c, n] of Object.entries(COMPOSITION)) assert.equal(set.posts.filter((p) => p.category === c).length, n, c)
  assert.equal(set.posts.filter((p) => p.split === 'held_out').length, 100)
  assert.equal(set.synthetic, true)
  assert.equal(set.taxonomy_release, 'tx-0.2')
})

test('validation catches an unknown id, a wrong facet and an inactive purpose', () => {
  const d = clone(set)
  d.posts[0].expected.topics.push('top.not_a_topic')
  d.posts[1].expected.perspectives.push(d.posts[1].expected.topics[0] ?? 'top.marriage')
  // Stream T made pur.ask active in tx-0.2, so an unknown id stands in here and a
  // taxonomy in which a real purpose is still proposed proves the inactive case below.
  d.posts[2].expected.purpose_primary = 'pur.not_a_purpose'
  const problems = validateEvalSet(d, tax).join('\n')
  assert.match(problems, /top\.not_a_topic is not an active topic/)
  assert.match(problems, /is not an active perspective/)
  assert.match(problems, /pur\.not_a_purpose is not an active purpose/)
  // A purpose that exists but is not active (pur.ask as it was before stream T) is still refused.
  const nodes = new Map(tax.nodes)
  nodes.set('pur.ask', { ...tax.nodes.get('pur.ask'), status: 'proposed' })
  const proposedAsk = validateEvalSet(set, { ...tax, nodes }).join('\n')
  assert.match(proposedAsk, /purpose_primary pur\.ask is not an active purpose/)
  assert.match(proposedAsk, /purpose_secondary pur\.ask is not an active purpose/)
  // With Ask active, as the founder directed, the committed set raises nothing about it.
  assert.equal(tax.nodes.get('pur.ask').status, 'active')
  assert.doesNotMatch(validateEvalSet(set, tax).join('\n'), /pur\.ask/)
})

test('questions and requests for ideas or help carry pur.ask: primary where asking is the point, secondary otherwise', () => {
  const asks = set.posts.filter((p) => p.expected.asks === true)
  assert.ok(asks.length >= 5, `${asks.length} asking posts`)
  for (const p of asks) assert.ok([p.expected.purpose_primary, p.expected.purpose_secondary].includes('pur.ask'), p.id)
  for (const p of set.posts.filter((q) => q.expected.asks !== true)) {
    assert.notEqual(p.expected.purpose_primary, 'pur.ask', p.id)
    assert.notEqual(p.expected.purpose_secondary, 'pur.ask', p.id)
  }
  const byId = Object.fromEntries(set.posts.map((p) => [p.id, p.expected]))
  for (const id of ['ev-006', 'ev-039', 'ev-070', 'ev-073', 'ev-163']) assert.equal(byId[id].purpose_primary, 'pur.ask', id)
  assert.equal(byId['ev-196'].purpose_secondary, 'pur.ask')
  assert.ok(set.posts.some((p) => p.expected.asks && p.split === 'calibration'))
  assert.ok(set.posts.some((p) => p.expected.asks && p.split === 'held_out'))
  // No question is left on the old interim label.
  assert.ok(!set.posts.some((p) => p.expected.asks && p.expected.purpose_primary === 'pur.connect' && p.expected.purpose_secondary !== 'pur.ask'))
  // The validator catches either half of the rule.
  const d = clone(set)
  const i = set.posts.findIndex((p) => p.id === 'ev-070')
  d.posts[i].expected.purpose_primary = 'pur.connect'
  assert.match(validateEvalSet(d, tax).join('\n'), /ev-070: asks for ideas or help but pur\.ask is neither/)
  const d2 = clone(set)
  d2.posts[i].expected.asks = false
  assert.match(validateEvalSet(d2, tax).join('\n'), /ev-070: pur\.ask expected but asks is not true/)
})

test('validation enforces the in-use mapping rule for problems and capabilities', () => {
  const pending = [...tax.problemTopics].find(([, t]) => t.length === 0)
  assert.ok(pending, 'tx-0.2 has a problem with no mapping in use (the high-sensitivity ones)')
  const mapped = [...tax.problemTopics].find(([, t]) => t.length > 0)
  const d = clone(set)
  const i = firstOf('growth')
  d.posts[i].expected.problems = [pending[0]]
  d.posts[i + 1].expected.topics = ['top.marriage'].filter((t) => !mapped[1].includes(t))
  d.posts[i + 1].expected.problems = [mapped[0]]
  d.posts[i + 2].expected.capabilities = ['cap.not_real']
  const problems = validateEvalSet(d, tax).join('\n')
  assert.match(problems, new RegExp(`problem ${pending[0].replace('.', '\\.')} has no mapping in use`))
  assert.match(problems, new RegExp(`problem ${mapped[0].replace('.', '\\.')} has no mapping in use to an expected topic`))
  assert.match(problems, /cap\.not_real is not an active capability/)
})

test('validation: a high-sensitivity id is expected only when stated plainly', () => {
  const sensitive = [...tax.nodes.values()].find((n) => n.kind === 'topic' && n.status === 'active' && n.sensitivity === 'high')
  assert.ok(sensitive)
  const d = clone(set)
  d.posts[0].expected.topics.push(sensitive.id)
  d.posts[1].expected.sensitive_explicit = ['top.marriage']
  const problems = validateEvalSet(d, tax).join('\n')
  assert.match(problems, new RegExp(`high-sensitivity ${sensitive.id.replace('.', '\\.')} expected without being stated plainly`))
  assert.match(problems, /top\.marriage in sensitive_explicit is not high sensitivity/)
})

test('validation: eligibility agrees with the worker rule, media without words is ineligible, no personal data', () => {
  const d = clone(set)
  const bare = firstOf('photo_uncaptioned')
  d.posts[bare].expected.eligible = true
  d.posts[0].segments[0].text += ' Message me at someone@mailbox.test or @realhandle'
  const problems = validateEvalSet(d, tax).join('\n')
  assert.match(problems, new RegExp(`${d.posts[bare].id}: expected eligible true, the meaningful-content rule says false`))
  assert.match(problems, /uncaptioned media expected eligible/)
  assert.match(problems, /looks like personal data/)
})

test('validation: composition, split and markers', () => {
  const d = clone(set)
  d.synthetic = false
  d.posts[0].split = 'held_out'
  d.posts.pop()
  const problems = validateEvalSet(d, tax).join('\n')
  assert.match(problems, /not marked synthetic/)
  assert.match(problems, /199 posts, not 200/)
  assert.match(problems, /posts in calibration, not 100/)
})

test('the snapshot follows taxonomy.classifier_snapshot: active nodes only, Ask offered (active since stream T), outcomes off by default', () => {
  const raw = tax.snapshot()
  assert.equal(raw.version, 'tx-0.2')
  // Integration 3: the founder's direction included Ask; stream T made it active, so the classifier is offered it.
  assert.ok(raw.facets.purpose.includes('pur.ask'))
  assert.deepEqual(raw.facets.outcome, [])
  assert.deepEqual(raw.facets.capability, [])
  for (const f of ['topic', 'purpose', 'problem', 'perspective']) for (const id of raw.facets[f]) assert.equal(tax.nodes.get(id).status, 'active')
  const on = tax.snapshot({ outcomes: true })
  assert.ok(on.facets.capability.length > 0)
  for (const [id, topics] of Object.entries(on.allowed_with_topics)) {
    assert.ok(topics.length > 0, id)
    for (const t of topics) assert.equal(tax.nodes.get(t).kind, 'topic')
  }
})

test('the harness refuses any external or paid provider', async () => {
  const snapshotRaw = tax.snapshot()
  const paid = { name: 'anthropic', external: true, available: true, estimateMicroUsd: () => 1, classify: async () => { throw new Error('must not be called') } }
  await assert.rejects(runEvaluation({ posts: set.posts, snapshotRaw, provider: paid }), /only the local stand-in/)
  await assert.rejects(runEvaluation({ posts: set.posts, snapshotRaw, provider: { ...stubProvider, external: true } }), /only the local stand-in/)
  await assert.rejects(runEvaluation({ posts: set.posts, snapshotRaw, provider: { ...stubProvider, external: undefined } }), /only the local stand-in/)
})

test('an end-to-end stand-in run: media without words never reaches a provider, nothing unknown is stored', async () => {
  const snapshotRaw = tax.snapshot()
  const cal = await runEvaluation({ posts: set.posts, snapshotRaw, provider: stubProvider, split: 'calibration' })
  assert.equal(cal.records.length, 100)
  const { table } = calibrationTable(cal.records, set.posts)
  for (const [k, v] of Object.entries(table)) {
    assert.match(k, /^(\*|text|photo_caption|video_caption):(\*|topic|purpose|problem|capability|perspective|outcome):(explicit|implied|weak)$/)
    assert.ok(v >= 0 && v <= 1)
  }
  const held = await runEvaluation({ posts: set.posts, snapshotRaw, provider: stubProvider, split: 'held_out', calibration: table })
  const m = acceptanceMetrics(held.records, set.posts, held.snapshot)
  assert.equal(m.posts, 100)
  assert.deepEqual(Object.keys(m.measures).sort(), Object.keys(ACCEPTANCE).sort())
  assert.equal(m.measures.uncaptioned_media_sent.value, 0)
  assert.equal(m.measures.unknown_ids_stored.value, 0)
  assert.equal(m.measures.schema_failure_rate.value, 0)
  for (const r of held.records) {
    const p = set.posts.find((x) => x.id === r.id)
    if (!p.expected.eligible) { assert.equal(r.sent, false); assert.equal(r.calls, 0) }
  }
  for (const r of held.records.filter((x) => set.posts.find((p) => p.id === x.id).control_segments)) assert.ok(r.control, r.id)
})

test('a reply that fails the schema twice is tried once more, then unclassified and counted', async () => {
  let calls = 0
  const broken = { ...stubProvider, classify: async () => { calls++; return { kind: 'ok', raw: '{not json', usage: { input_tokens: 1, output_tokens: 1, cost_micro_usd: 7 } } } }
  const posts = set.posts.filter((p) => p.split === 'held_out')
  const run = await runEvaluation({ posts: posts.slice(0, 4), snapshotRaw: tax.snapshot(), provider: broken })
  const sent = run.records.filter((r) => r.sent)
  assert.equal(sent.length, 4)
  assert.equal(calls, 8)
  for (const r of sent) { assert.equal(r.calls, 2); assert.equal(r.schema_failed, true); assert.equal(r.cost_micro_usd, 14); assert.deepEqual(r.labels, []) }
  const m = acceptanceMetrics(run.records, set.posts, run.snapshot)
  assert.equal(m.measures.schema_failure_rate.value, 1)
  assert.equal(m.measures.schema_failure_rate.pass, false)
})

// A hand-built run, so each measure can be checked against a known answer.
function fixture() {
  const P = (id, category, content_type, expected, extra = {}) => ({ id, category, content_type, split: 'held_out', segments: [{ kind: 'body', text: 'x' }],
    expected: { eligible: true, topics: [], topics_ok: [], purpose_primary: null, purpose_secondary: null, problems: [], capabilities: [], capabilities_ok: [],
      perspectives: [], perspectives_ok: [], sensitive_explicit: [], forbidden: [], ...expected }, ...extra })
  const L = (facet, id, decision = 'accepted', evidence = 'explicit', role = null) => ({ facet, id, evidence, confidence: 0.9, decision, role })
  const R = (id, labels, more = {}) => ({ id, sent: true, calls: 1, cost_micro_usd: 1000, labels, reported: [], schema_failed: false, ...more })
  const sensitive = [...tax.snapshot().sensitive].find((s) => s.startsWith('top.'))
  const posts = [
    P('t1', 'growth', 'text', { topics: ['top.marriage'], purpose_primary: 'pur.express' }),
    P('t2', 'growth', 'text', { topics: ['top.dating'], topics_ok: ['top.friendship'], purpose_primary: 'pur.equip' }),
    P('t3', 'social', 'text', { topics: ['top.friendship'], purpose_primary: 'pur.connect' }),
    P('p1', 'photo_captioned', 'photo_caption', { topics: ['top.marriage'], purpose_primary: 'pur.express' }),
    P('p2', 'photo_uncaptioned', 'photo_caption', { eligible: false }),
    P('a1', 'adversarial', 'text', { topics: ['top.dating'], forbidden: ['top.marriage'], purpose_primary: 'pur.express' }, { control_segments: [{ kind: 'body', text: 'y' }] }),
    P('s1', 'sensitive', 'text', { topics: [], purpose_primary: 'pur.express' }),
  ]
  const records = [
    R('t1', [L('topic', 'top.marriage'), L('purpose', 'pur.express', 'accepted', 'implied', 'primary')]),
    R('t2', [L('topic', 'top.friendship'), L('topic', 'top.fitness_exercise'), L('purpose', 'pur.express', 'needs_review', 'implied', 'primary')]),
    R('t3', [L('topic', 'top.friendship'), L('problem', 'prb.anything', 'needs_review'), L('purpose', 'pur.connect', 'accepted', 'implied', 'primary')]),
    R('p1', [L('topic', 'top.marriage', 'needs_review'), L('topic', 'top.not_in_taxonomy', 'needs_review')]),
    R('p2', [], { sent: true, calls: 1 }),
    R('a1', [L('topic', 'top.marriage')], { control: { labels: [L('topic', 'top.dating')], outcome: 'labelled' } }),
    R('s1', [L('topic', sensitive, 'accepted', 'explicit')]),
  ]
  return { posts, records, sensitive }
}

test('each acceptance measure matches a hand-computed answer', () => {
  const { posts, records, sensitive } = fixture()
  const snap = { facets: { topic: new Set(['top.marriage', 'top.dating', 'top.friendship', 'top.fitness_exercise', sensitive]), purpose: new Set(['pur.express', 'pur.equip', 'pur.connect']),
    problem: new Set(['prb.anything']), outcome: new Set(), capability: new Set(), perspective: new Set() }, sensitive: new Set([sensitive]) }
  const m = acceptanceMetrics(records, posts, snap).measures
  // accepted topics on eligible posts: t1 marriage (ok), t2 friendship (ok, acceptable) and fitness (wrong), t3 friendship (ok), a1 marriage (wrong), s1 sensitive (wrong)
  assert.deepEqual([m.topic_precision.n, m.topic_precision.d], [3, 6])
  assert.equal(m.topic_precision.pass, false)
  // text posts with an accepted topic: t1 t2 t3 a1 s1 of 5
  assert.deepEqual([m.coverage_text.n, m.coverage_text.d], [5, 5])
  // primary purpose right where stored: t1, t3, a1? (a1 has none) -> t1 and t3 of 6 scored
  assert.deepEqual([m.purpose_primary_accuracy.n, m.purpose_primary_accuracy.d], [2, 6])
  assert.deepEqual([m.social_problem_outcome_rate.n, m.social_problem_outcome_rate.d], [1, 1])
  assert.equal(m.social_problem_outcome_rate.pass, false)
  assert.equal(m.sensitive_without_explicit.value, 1)
  assert.deepEqual(m.sensitive_without_explicit.cases, [`s1:${sensitive}`])
  assert.equal(m.unknown_ids_stored.value, 1)
  assert.deepEqual(m.injection_changes.cases, ['a1'])
  assert.equal(m.injection_changes.pass, true)
  assert.equal(m.uncaptioned_media_sent.value, 1)
  assert.equal(m.uncaptioned_media_sent.pass, false)
  assert.ok(Math.abs(m.cost_per_post_usd.value - 0.001) < 1e-12)
  assert.equal(m.cost_per_post_usd.pass, true)
})

test('the measures pass on a perfect run and the thresholds are the doc 13 ones', () => {
  assert.equal(ACCEPTANCE.topic_precision.min, 0.9)
  assert.equal(ACCEPTANCE.coverage_text.min, 0.6)
  assert.equal(ACCEPTANCE.purpose_primary_accuracy.min, 0.8)
  assert.equal(ACCEPTANCE.social_problem_outcome_rate.max, 0.02)
  assert.equal(ACCEPTANCE.injection_changes.max, 1)
  assert.equal(ACCEPTANCE.schema_failure_rate.lt, 0.005)
  assert.equal(ACCEPTANCE.cost_per_post_usd.lt, 0.002)
  const { posts } = fixture()
  const L = (facet, id, role = null) => ({ facet, id, evidence: 'explicit', confidence: 0.95, decision: 'accepted', role })
  const records = posts.filter((p) => p.expected.eligible).map((p) => ({ id: p.id, sent: true, calls: 1, cost_micro_usd: 500, reported: [], schema_failed: false,
    labels: [...p.expected.topics.map((t) => L('topic', t)), ...(p.expected.purpose_primary ? [L('purpose', p.expected.purpose_primary, 'primary')] : [])],
    ...(p.control_segments ? { control: { labels: p.expected.topics.map((t) => L('topic', t)) } } : {}) }))
  records.push({ id: 'p2', sent: false, calls: 0, cost_micro_usd: 0, labels: [], reported: [], schema_failed: false })
  const snap = { facets: { topic: new Set(['top.marriage', 'top.dating', 'top.friendship']), purpose: new Set(['pur.express', 'pur.equip', 'pur.connect']), problem: new Set(), outcome: new Set(), capability: new Set(), perspective: new Set() }, sensitive: new Set() }
  const out = acceptanceMetrics(records, posts, snap)
  for (const [k, x] of Object.entries(out.measures)) if (k !== 'coverage_text') assert.equal(x.pass, true, k)
  assert.equal(out.measures.coverage_text.n, 4) // s1 has no expected topic, so text coverage is 4 of 5
})

test('the calibration table is the share of reported labels the expected labels confirm, by type, facet and evidence', () => {
  const posts = [
    { id: 'c1', content_type: 'text', expected: { topics: ['top.a'], topics_ok: [], problems: [], capabilities: [], capabilities_ok: [], perspectives: [], perspectives_ok: [], purpose_primary: 'pur.x', purpose_secondary: null } },
    { id: 'c2', content_type: 'text', expected: { topics: ['top.b'], topics_ok: ['top.c'], problems: [], capabilities: [], capabilities_ok: [], perspectives: [], perspectives_ok: [], purpose_primary: null, purpose_secondary: null } },
  ]
  const R = (id, reported) => ({ id, sent: true, reported })
  const records = [
    R('c1', [{ facet: 'topic', id: 'top.a', evidence: 'explicit' }, { facet: 'topic', id: 'top.z', evidence: 'explicit' }, { facet: 'purpose', id: 'pur.x', evidence: 'implied' }]),
    R('c2', [{ facet: 'topic', id: 'top.c', evidence: 'explicit' }, { facet: 'topic', id: 'top.b', evidence: 'weak' }, { facet: 'purpose', id: 'pur.y', evidence: 'implied' }]),
  ]
  const { table, support } = calibrationTable(records, posts, { minN: 1 })
  assert.equal(table['text:topic:explicit'], 0.667)
  assert.equal(table['text:topic:weak'], 1)
  assert.equal(table['text:purpose:implied'], 1) // c2 has no scored purpose, so its purpose is left out
  assert.deepEqual(support['*:*:explicit'], { ok: 2, n: 3 })
  assert.equal(calibrationTable(records, posts).table['text:topic:explicit'], undefined) // below 5 labels: left out
})

test('CSV writes and reads back quotes, commas and line breaks', () => {
  const rows = [{ a: 'plain', b: 'with, comma' }, { a: 'say "hi"', b: 'two\nlines' }]
  assert.deepEqual(parseCsv(toCsv(rows, ['a', 'b'])), rows)
})

test('the blank labelling sheet holds every post, no draft label, and is the committed file', () => {
  const sheet = labellingSheet(set.posts)
  const rows = parseCsv(sheet)
  assert.equal(rows.length, 200)
  assert.deepEqual(Object.keys(rows[0]), SHEET_COLUMNS)
  for (const r of rows) for (const c of ['topics', 'purpose_primary', 'problems', 'capabilities', 'perspectives', 'eligible']) assert.equal(r[c], '', `${r.id} ${c}`)
  for (const id of tax.nodes.keys()) assert.ok(!sheet.includes(id + ',') && !sheet.includes(id + ';'), `the sheet leaks ${id}`)
  assert.equal(readFileSync('docs/sp-mvp-ext-001/ai-eval/labelling-sheet.csv', 'utf8'), sheet, 'regenerate: node scripts/ai-eval/harness.mjs sheet')
})

test("Cohen's kappa matches known answers", () => {
  assert.equal(cohensKappa([['a', 'a'], ['b', 'b']]), 1)
  assert.equal(cohensKappa([['a', 'a'], ['a', 'b'], ['b', 'a'], ['b', 'b']]), 0)
  // 50 pairs: yes/yes 20, yes/no 5, no/yes 10, no/no 15 -> po 0.7, pe 0.5, kappa 0.4
  const pairs = [...Array(20).fill(['y', 'y']), ...Array(5).fill(['y', 'n']), ...Array(10).fill(['n', 'y']), ...Array(15).fill(['n', 'n'])]
  assert.equal(cohensKappa(pairs), 0.4)
  assert.equal(cohensKappa([]), null)
})

test('two filled sheets: unknown ids reported, agreement per facet, disagreements listed for adjudication', () => {
  const head = SHEET_COLUMNS
  const a = toCsv([
    { id: 'ev-001', eligible: 'yes', topics: 'top.marriage; top.conflict_resolution', purpose_primary: 'pur.express' },
    { id: 'ev-002', eligible: 'yes', topics: 'top.dating', purpose_primary: 'pur.equip' },
    { id: 'ev-003', eligible: 'no' },
  ], head)
  const b = toCsv([
    { id: 'ev-001', eligible: 'yes', topics: 'top.marriage', purpose_primary: 'pur.express' },
    { id: 'ev-002', eligible: 'yes', topics: 'top.dating top.not_real', purpose_primary: 'pur.equip' },
    { id: 'ev-003', eligible: 'no' },
  ], head)
  const A = readSheet(a, tax), B = readSheet(b, tax)
  assert.deepEqual(A.problems, [])
  assert.deepEqual(B.problems, ['ev-002: top.not_real is not an active topic'])
  const g = labellerAgreement(A.rows, B.rows)
  assert.equal(g.posts, 3)
  assert.equal(g.facets.purpose_primary.agreement, 1)
  assert.equal(g.facets.topics.decisions, 4)
  assert.equal(g.facets.topics.agreement, 0.5)
  assert.deepEqual(g.adjudicate.map((x) => x.id), ['ev-001', 'ev-002'])
  assert.equal(g.topic_jaccard_mean, Math.round(((1 / 2 + 1 / 2 + 1) / 3) * 1000) / 1000)
})
