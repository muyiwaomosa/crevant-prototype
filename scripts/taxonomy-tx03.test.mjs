// SP-UX-002 v1.3 content taxonomy tx-0.3 (07-TRACEABILITY AC-5-1, AC-5-2, AC-5-3): the approved seed in
// docs/sp-ux-002/v1.3/taxonomy builds through the existing loader (scripts/taxonomy/load.mjs) into a payload of 22
// interests, 257 topic records and 254 selectable topics, every relation resolving, every tx-0.2 id kept.
// The database side (load, activation, rollback) is scripts/db/taxonomy-v03-load-test.sh.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_DIR, ROOT, main } from './taxonomy/load.mjs'

const TX03_DIR = join(ROOT, 'docs', 'sp-ux-002', 'v1.3', 'taxonomy')
const skip = (!existsSync(TX03_DIR) || !existsSync(DEFAULT_DIR)) && 'the tx-0.2 or tx-0.3 seeds are not on this branch'
const DEPRECATED = ['top.photography_crafts', 'top.sales_marketing', 'top.spiritual_practices']

const load = (...args) => {
  const r = main(args)
  assert.equal(r.code, 0, r.err)
  return JSON.parse(r.out)
}

test('tx-0.3 builds through the loader: 22 interests, 257 topic records, 254 selectable, 3 deprecated', { skip }, () => {
  const p = load(TX03_DIR)
  assert.equal(p.release, 'tx-0.3')
  assert.deepEqual(p.source.files.map((f) => f.release), ['tx-0.3', 'tx-0.3'])
  const interests = p.nodes.filter((n) => n.kind === 'interest')
  const topics = p.nodes.filter((n) => n.kind === 'topic')
  assert.equal(interests.length, 22)
  assert.equal(topics.length, 257)
  // Selectable: not deprecated, never commercial, beneath an interest that can be a subject (active or proposed).
  const subjects = new Set(interests.filter((n) => ['active', 'proposed'].includes(n.status) && n.attributes.commercial !== true).map((n) => n.id))
  assert.equal(subjects.size, 22)
  const selectable = topics.filter((n) => n.status !== 'deprecated' && n.attributes.commercial !== true && subjects.has(n.parent))
  assert.equal(selectable.length, 254)
  assert.deepEqual(topics.filter((n) => n.status === 'deprecated').map((n) => n.id).sort(), DEPRECATED)
  // The new topics are proposed in the seed; the activation copy (scripts/db/taxonomy-tx03-activation-copy.sql) makes them active.
  assert.deepEqual(Object.fromEntries(['active', 'proposed', 'deprecated'].map((s) => [s, topics.filter((n) => n.status === s).length])),
    { active: 78, proposed: 176, deprecated: 3 })
})

test('tx-0.3: every parent, merge and mapping resolves to a node of the release', { skip }, () => {
  const p = load(TX03_DIR)
  const ids = new Set(p.nodes.map((n) => n.id))
  assert.equal(ids.size, p.nodes.length, 'ids are unique')
  for (const n of p.nodes) {
    if (n.parent !== null) assert.ok(ids.has(n.parent), `${n.id}: parent ${n.parent}`)
    if (n.merged_into !== null) assert.ok(ids.has(n.merged_into), `${n.id}: merged into ${n.merged_into}`)
  }
  for (const t of p.nodes.filter((n) => n.kind === 'topic')) assert.equal(p.nodes.find((n) => n.id === t.parent)?.kind, 'interest', `${t.id}: beneath an interest`)
  assert.ok(p.mappings.length > 0)
  for (const m of [...p.mappings, ...(p.source.withheld_mappings ?? [])]) {
    assert.ok(ids.has(m.from) && ids.has(m.to), `${m.from} ${m.relation} ${m.to}`)
  }
  // The deprecated topics name their replacements, each a live topic of the release.
  for (const id of DEPRECATED) {
    const n = p.nodes.find((x) => x.id === id)
    assert.ok(n.attributes.split_into.length >= 2, id)
    for (const r of n.attributes.split_into) assert.ok(p.nodes.some((x) => x.id === r && x.kind === 'topic' && x.status !== 'deprecated'), `${id} -> ${r}`)
  }
})

test('tx-0.3 keeps every tx-0.2 id with its kind and parent', { skip }, () => {
  const v2 = load('--release', 'tx-0.2', DEFAULT_DIR)
  const v3 = new Map(load(TX03_DIR).nodes.map((n) => [n.id, n]))
  assert.equal(v2.release, 'tx-0.2')
  for (const n of v2.nodes) {
    const m = v3.get(n.id)
    assert.ok(m, `${n.id} is kept`)
    assert.equal(m.kind, n.kind, `${n.id}: kind`)
    assert.equal(m.parent, n.parent, `${n.id}: parent`)
  }
})

test('tx-0.3 synonyms: "soccer" names Football (Soccer), "motivation" names Mindset & resilience', { skip }, () => {
  const byId = new Map(load(TX03_DIR).nodes.map((n) => [n.id, n]))
  assert.equal(byId.get('top.football').label, 'Football (Soccer)')
  assert.ok(byId.get('top.football').synonyms.includes('soccer'))
  assert.equal(byId.get('top.mindset_resilience').label, 'Mindset & resilience')
  assert.ok(byId.get('top.mindset_resilience').synonyms.includes('motivation'))
})
