// SP-MVP-EXT-001 round 3, stream T (20270112000000): the review batches of the
// mappings the taxonomy seeds leave pending_human_review
// (scripts/taxonomy/review-batches.mjs), and the Ask purpose's member wording.
// Nothing here approves a mapping: the batch file is preparation only.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { BATCHES, buildBatches, fromSeeds, outFile, render } from './taxonomy/review-batches.mjs'
import { buildPayload, seedFiles } from './taxonomy/load.mjs'

const real = () => {
  const docs = seedFiles([]).map((f) => ({ name: basename(f), text: readFileSync(f, 'utf8') }))
  const { payload, errors } = buildPayload(docs)
  assert.deepEqual(errors, [])
  return payload
}
const key = (m) => `${m.from} ${m.relation} ${m.to}`

test('every pending mapping is in exactly one batch, and the committed batch file is current', () => {
  const doc = fromSeeds()
  assert.deepEqual(doc.unassigned, [])
  const all = doc.batches.flatMap((b) => b.mappings.map(key))
  assert.equal(new Set(all).size, all.length, 'no mapping in two batches')
  assert.equal(all.length, doc.totals.pending)
  assert.equal(doc.totals.pending, doc.totals.listed + doc.totals.structural)
  for (const b of doc.batches) assert.equal(b.count, b.mappings.length)
  assert.deepEqual(doc.batches.map((b) => b.id), BATCHES.map((b) => b.id))
  assert.ok(existsSync(outFile(doc.release)), 'run node scripts/taxonomy/review-batches.mjs --write')
  assert.equal(readFileSync(outFile(doc.release), 'utf8'), render(doc), 'the batch file is stale: run node scripts/taxonomy/review-batches.mjs --write')
})

test('tx-0.2: 149 pending (99 listed, 50 structural), none of them standard, so none can be delegated', () => {
  const doc = fromSeeds()
  if (doc.release !== 'tx-0.2') return
  assert.deepEqual(doc.totals, { pending: 149, listed: 99, structural: 50, delegable: 0, by_effective_sensitivity: { standard: 0, elevated: 5, high: 144 } })
  assert.deepEqual(Object.fromEntries(doc.batches.map((b) => [b.id, b.count])), {
    'T-B01': 38, 'T-B02': 5, 'T-B03': 3, 'T-B04': 14, 'T-B05': 8, 'T-B06': 12, 'T-B07': 15, 'T-B08': 17, 'T-B09': 25, 'T-B10': 8, 'T-B11': 4,
  })
  assert.ok(doc.batches.find((b) => b.id === 'T-B03').mappings.some((m) => key(m) === 'goal.community.belonging.culture leads_to out.belonging'))
})

test('an elevated or high mapping is never routed to a delegate; only standard ones are delegable', () => {
  const doc = fromSeeds()
  for (const b of doc.batches) {
    for (const m of b.mappings) {
      assert.equal(m.delegable, m.effective_sensitivity === 'standard', key(m))
      if (m.effective_sensitivity !== 'standard') assert.notEqual(b.route, 'delegate', `${b.id} routes ${key(m)} to a delegate`)
    }
  }
  // A synthetic standard mapping between standard nodes is delegable; touching a high node makes it pending and not.
  const payload = {
    release: 'tx-test',
    nodes: [{ id: 'top.a', label: 'A', sensitivity: 'standard' }, { id: 'top.b', label: 'B', sensitivity: 'standard' }, { id: 'top.h', label: 'H', sensitivity: 'high' }],
    mappings: [{ from: 'top.a', relation: 'related_to', to: 'top.b', review_status: 'pending_human_review', sensitivity: 'standard' },
               { from: 'top.a', relation: 'related_to', to: 'top.h' }],
    source: {},
  }
  const out = buildBatches(payload)
  const all = [...out.unassigned, ...out.batches.flatMap((b) => b.mappings)]
  assert.equal(all.length, 2)
  assert.equal(all.find((m) => m.to === 'top.b').delegable, true)
  assert.equal(all.find((m) => m.to === 'top.h').delegable, false)
  assert.equal(out.totals.delegable, 1)
})

test('the batch file approves nothing: every mapping in it is withheld from the load', () => {
  const payload = real()
  const doc = buildBatches(payload)
  const served = new Set(payload.mappings.filter((m) => ['active', 'proposed_active'].includes(m.review_status ?? m.status)).map(key))
  for (const b of doc.batches) for (const m of b.mappings) assert.ok(!served.has(key(m)), `${key(m)} is pending and must not load as usable`)
  assert.match(doc.status, /nothing approved/)
})

test('Ask is active with natural member wording, never goal eligible, and Trust & intimacy and cultural community keep their tiers', () => {
  const payload = real()
  const node = (id) => payload.nodes.find((n) => n.id === id)
  const ask = node('pur.ask')
  assert.ok(ask, 'pur.ask is in the seeds')
  assert.equal(ask.status ?? 'active', 'active')
  assert.equal(ask.member_label, 'Asking for ideas or help')
  assert.equal(ask.attributes?.goal_eligible ?? ask.goal_eligible, false)
  // Member wording, not coaching language.
  assert.doesNotMatch(ask.member_label, /coach|journey|unlock|empower|level up|you should|best self/i)
  assert.equal(node('top.intimacy').sensitivity, 'high')
  assert.equal(node('goal.community.belonging.culture').sensitivity, 'high')
  assert.ok(['elevated', 'high'].includes(node('top.cultural_communities').sensitivity))
  for (const id of ['top.intimacy', 'top.cultural_communities', 'goal.community.belonging.culture']) assert.equal(node(id).status ?? 'active', 'active', id)
})
