#!/usr/bin/env node
// Checks the taxonomy seeds (SP-MVP-EXT-001, docs/sp-mvp-ext-001/taxonomy).
//
// Release tx-0.1 (needs-matrix.v0.1.json, content-taxonomy.v0.1.json) keeps
// its mappings inline on the nodes (goal.outcome, outcome.capabilities,
// capability.topics) and is checked exactly as before: unique stable IDs,
// every mapping resolves to the right kind of node, no orphan topics or
// capabilities, every domain has at least one outcome, every dimension has an
// "other" domain, sensitivity flags present and valid, high sensitivity
// interests never inferable, deprecated nodes replaced correctly, the worked
// examples use real IDs, and the creator intelligence nodes (CR-02 to CR-06)
// are consistent.
//
// Release tx-0.2 and later (needs-matrix.v0.2.json, content-taxonomy.v0.2.json)
// keep every cross-layer relation in a top-level "mappings" list, each with a
// relevance strength, a context condition and a review status (founder
// direction of Dec 3, section 2). On top of the node checks above it checks:
// the four internal intention types on aspirations (an aspiration never links
// to a problem), mapping kinds, strengths, contexts and statuses, duplicate
// mappings, near duplicate labels, orphan nodes in every layer, that no high
// sensitivity mapping is active or proposed active, that a transferable
// capability never connects content without a context condition, that every
// founder coverage requirement resolves to a node, and that the worked
// examples agree with the contextual relevance rule (relevance() below).
//
//   node scripts/taxonomy/validate.mjs [taxonomy-dir]     checks every release in the folder
//
// Exits 1 and lists every error when something is wrong. No dependencies.

import { readFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ID = /^[a-z]{3,4}\.[a-z0-9_]+(\.[a-z0-9_]+)*$/
const LEVELS = ['standard', 'elevated', 'high']
const STATUSES = ['active', 'deprecated', 'proposed']

// Which collection holds which ID prefix.
const KINDS = {
  dim: 'dimension', dom: 'domain', goal: 'goal', prb: 'problem', out: 'outcome', cap: 'capability',
  int: 'interest', top: 'topic', pur: 'purpose', fmt: 'format', per: 'perspective',
  itn: 'intent', shr: 'sharing_intent', bkg: 'background', qst: 'question',
}
const SENSITIVE_KINDS = ['dimension', 'domain', 'goal', 'problem', 'outcome', 'capability', 'interest', 'topic', 'background']

// ---- tx-0.2 mapping model

/** Every relation a tx-0.2 mapping may use: the kinds it joins, and whether it is on an aspiration's relevance path. */
export const RELATIONS = {
  leads_to: { from: 'goal', to: 'outcome' }, // aspiration -> desired outcome
  needs: { from: 'outcome', to: 'capability' }, // outcome -> transferable or specific capability
  maps_to: { from: 'capability', to: 'topic' }, // capability -> content topic
  served_by: { from: 'problem', to: 'outcome' }, // optional route: a problem a post names -> outcome
  discussed_in: { from: 'problem', to: 'topic' }, // optional route: problem -> topics that discuss it
  explores: { from: 'dimension', to: 'topic' }, // "Other or not sure" -> the dimension's starter topics
  typical_purpose: { from: 'topic', to: 'purpose' }, // classifier prior and evaluation only; never a label
}
export const STRENGTHS = ['core', 'strong', 'supporting']
export const CONTEXT_MODES = ['same_dimension', 'topic_overlap', 'unconditional']
export const MAPPING_STATUSES = ['proposed_active', 'pending_human_review', 'active', 'retired']
export const INTENTION_TYPES = ['overcome', 'improve', 'achieve', 'explore']
// Relations whose target is shared across life areas, so they always need a context condition.
const CONTEXT_REQUIRED = ['leads_to', 'served_by']
const rank = (s) => LEVELS.indexOf(s)
const maxLevel = (...xs) => xs.reduce((a, b) => (rank(b) > rank(a) ? b : a), 'standard')

export const isExplicit = (matrix) => Array.isArray(matrix?.mappings)

function collectionsOf(matrix, content) {
  return [
    ['dimension', matrix.dimensions], ['domain', matrix.domains], ['goal', matrix.goals], ['problem', matrix.problems],
    ['outcome', matrix.outcomes], ['capability', matrix.capabilities], ['interest', content.interests], ['topic', content.topics],
    ['purpose', content.purposes], ['format', content.formats], ['perspective', content.perspectives],
    ['intent', content.intents], ['sharing_intent', content.sharing_intents], ['background', content.creator_backgrounds],
    ['question', content.questions],
  ]
}

// Shared node checks: release pairing, ids, kinds, statuses, sensitivity, replacements.
function checkNodes(matrix, content, err) {
  const nodes = new Map()
  const collections = collectionsOf(matrix, content)
  if (matrix.release !== content.needs_matrix_release || content.release !== matrix.content_taxonomy_release) {
    err(`release mismatch: matrix ${matrix.release} expects content ${matrix.content_taxonomy_release}; content ${content.release} expects matrix ${content.needs_matrix_release}`)
  }
  // 1. IDs: present, well formed, right prefix, unique across both files.
  for (const [kind, list] of collections) {
    if (!Array.isArray(list)) { err(`missing list of ${kind} nodes`); continue }
    for (const n of list) {
      if (typeof n.id !== 'string' || !ID.test(n.id)) { err(`${kind}: bad id ${JSON.stringify(n.id)}`); continue }
      if (KINDS[n.id.split('.')[0]] !== kind) err(`${n.id}: prefix does not match kind ${kind}`)
      if (nodes.has(n.id)) err(`duplicate id ${n.id}`)
      nodes.set(n.id, { ...n, kind })
      if (n.status !== undefined && !STATUSES.includes(n.status)) err(`${n.id}: unknown status ${n.status}`)
      // 2. Sensitivity on every node that a member could select or a post could carry.
      if (SENSITIVE_KINDS.includes(kind) && !LEVELS.includes(n.sensitivity)) err(`${n.id}: sensitivity missing or invalid`)
    }
  }
  const ref = (from, id, kind, { allowNull = false } = {}) => {
    if (id === null || id === undefined) { if (!allowNull) err(`${from}: missing ${kind} reference`); return null }
    const n = nodes.get(id)
    if (!n) { err(`${from}: ${id} does not resolve`); return null }
    if (n.kind !== kind) { err(`${from}: ${id} is a ${n.kind}, expected ${kind}`); return null }
    if (n.status === 'deprecated') err(`${from}: points to deprecated ${id}`)
    return n
  }
  const refs = (from, ids, kind) => (Array.isArray(ids) ? ids : (err(`${from}: expected a list of ${kind}`), [])).map((id) => ref(from, id, kind))
  // 3. Deprecated nodes must say what replaces them (same kind, active), or null.
  for (const n of nodes.values()) {
    if (n.status === 'deprecated' && n.replaced_by) {
      const r = nodes.get(n.replaced_by)
      if (!r || r.kind !== n.kind || r.status !== 'active') err(`${n.id}: replaced_by ${n.replaced_by} must be an active ${n.kind}`)
    }
  }
  return { nodes, ref, refs, collections }
}

const active = (list) => (list ?? []).filter((n) => n.status !== 'deprecated')

// Shared: interests, creator intelligence (CR-02 to CR-06) and creator outcome wording.
function checkInterestsAndCreators(matrix, content, { refs, ref }, err, goalPurposes) {
  for (const i of active(content.interests)) {
    if (!active(content.topics).some((t) => t.interest === i.id)) err(`${i.id}: interest has no topics`)
    if (i.sensitivity === 'high' && i.inferable_today) err(`${i.id}: high sensitivity interest must not be inferable`)
    if (i.origin === 'existing' && !i.legacy_slug) err(`${i.id}: existing interest needs legacy_slug`)
  }
  for (const i of active(content.intents)) {
    refs(i.id, i.questions, 'question')
    if (i.grants_nothing !== true) err(`${i.id}: an intent must grant nothing (CR-01, CR-08)`)
  }
  for (const s of active(content.sharing_intents)) {
    refs(s.id, s.purposes, 'purpose')
    const expected = (s.purposes ?? []).some((p) => goalPurposes.includes(p))
    if (s.asks_creator_outcomes !== expected) err(`${s.id}: asks_creator_outcomes must be ${expected} (CR-05: educate, equip or inspire only)`)
  }
  for (const b of active(content.creator_backgrounds)) {
    ref(b.id, b.related_perspective, 'perspective', { allowNull: true })
    if (b.declaration !== 'self_declared' || b.verification_supported !== false) err(`${b.id}: must be self-declared with no verification in MVP (CR-06, CR-12)`)
    if (b.public_default !== false) err(`${b.id}: must be private by default`)
    if (b.related_perspective === 'per.faith_based' && b.sensitivity !== 'high') err(`${b.id}: faith background must be high sensitivity`)
  }
  for (const o of active(matrix.outcomes)) {
    if (typeof o.creator_selectable !== 'boolean') err(`${o.id}: creator_selectable missing`)
    else if (o.creator_selectable && !o.creator_label) err(`${o.id}: creator_selectable outcome needs creator_label`)
    if (o.open && o.creator_selectable) err(`${o.id}: an open outcome cannot be offered to creators`)
  }
}

export function validate(matrix, content) {
  if (isExplicit(matrix)) return validateExplicit(matrix, content)
  const errors = []
  const err = (m) => errors.push(m)
  const { ref, refs, collections } = checkNodes(matrix, content, err)

  // 4. Hierarchy and mappings resolve.
  for (const d of active(matrix.dimensions)) refs(d.id, d.explore_topics, 'topic')
  for (const d of active(matrix.domains)) ref(d.id, d.dimension, 'dimension')
  for (const g of active(matrix.goals)) {
    ref(g.id, g.domain, 'domain')
    ref(g.id, g.problem, 'problem', { allowNull: true })
    ref(g.id, g.outcome, 'outcome')
  }
  for (const o of active(matrix.outcomes)) {
    refs(o.id, o.capabilities, 'capability')
    if (!o.open && (!o.capabilities || o.capabilities.length === 0)) err(`${o.id}: needs at least one capability (or open: true)`)
  }
  for (const c of active(matrix.capabilities)) {
    refs(c.id, c.topics, 'topic')
    if (!c.topics || c.topics.length === 0) err(`${c.id}: maps to no topic`)
  }
  for (const t of active(content.topics)) ref(t.id, t.interest, 'interest')

  // 5. Every dimension has domains including one "other"; every domain has an outcome.
  for (const d of active(matrix.dimensions)) {
    const doms = active(matrix.domains).filter((x) => x.dimension === d.id)
    if (doms.length === 0) err(`${d.id}: has no domains`)
    if (!doms.some((x) => x.is_other)) err(`${d.id}: has no "other / not sure" domain`)
  }
  for (const d of active(matrix.domains)) {
    if (!active(matrix.goals).some((g) => g.domain === d.id && g.outcome)) err(`${d.id}: has no outcome`)
  }

  // 6. No orphans: each capability is used by an outcome; each topic is reached
  // by a capability or marked everyday (ordinary social content); each interest has a topic.
  const usedCaps = new Set(active(matrix.outcomes).flatMap((o) => o.capabilities ?? []))
  for (const c of active(matrix.capabilities)) if (!usedCaps.has(c.id)) err(`${c.id}: orphan capability (no outcome uses it)`)
  const mappedTopics = new Set(active(matrix.capabilities).flatMap((c) => c.topics ?? []))
  for (const t of active(content.topics)) {
    if (!mappedTopics.has(t.id) && t.everyday !== true) err(`${t.id}: orphan topic (no capability maps to it and not everyday)`)
  }

  // 7. Worked examples use real IDs of the right kinds.
  for (const x of content.examples ?? []) {
    const from = `example ${x.id}`
    checkExampleRefs(x, from, { ref, refs }, err)
    refs(from, x.derived_outcomes ?? [], 'outcome')
    // The written-down outcomes must be exactly what the matching rule derives.
    const derived = goalMatches(x, matrix).map((m) => m.outcome)
    if (JSON.stringify(derived) !== JSON.stringify(x.derived_outcomes ?? [])) {
      err(`${from}: derived_outcomes ${JSON.stringify(x.derived_outcomes)} differ from the matching rule ${JSON.stringify(derived)}`)
    }
  }

  // 8. Creator intelligence (CR-02 to CR-06), interests and creator outcomes.
  checkInterestsAndCreators(matrix, content, { ref, refs }, err, GOAL_PURPOSES)

  return { errors, counts: Object.fromEntries(collections.map(([k, l]) => [k, (l ?? []).length])) }
}

function checkExampleRefs(x, from, { ref, refs }, err) {
  refs(from, x.topics, 'topic')
  ref(from, x.format, 'format')
  ref(from, x.purpose?.primary, 'purpose', { allowNull: x.unclassified === true })
  ref(from, x.purpose?.secondary, 'purpose', { allowNull: true })
  if (x.proposed_purpose) ref(from, x.proposed_purpose, 'purpose')
  refs(from, x.problems, 'problem')
  refs(from, x.perspective, 'perspective')
  if (!x.unclassified && (!x.topics || x.topics.length === 0)) err(`${from}: classified example with no topic`)
}

// ---------------------------------------------------------------------------
// tx-0.2: explicit mappings with strength, context and review status.

/** All mappings of a release (needs matrix and content taxonomy), in file order. */
export const mappingsOf = (matrix, content) => [...(matrix.mappings ?? []), ...(content.mappings ?? [])]

/** The sensitivity of a mapping: the most protective tier of its two ends (founder direction section 5). */
export const mappingSensitivity = (m, nodes) => maxLevel(nodes.get(m.from)?.sensitivity ?? 'standard', nodes.get(m.to)?.sensitivity ?? 'standard')

// Words that do not make two labels different.
const STOP = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'to', 'in', 'for', 'with', 'my', 'your', 'i', 'at', 'on', 'more', 'better', 'well', 'what', 'you'])
export function labelTokens(label) {
  return [...new Set(String(label ?? '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/)
    .filter((w) => w && !STOP.has(w)).map((w) => (w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)))].sort()
}
/** Pairs of nodes of the same kind whose labels are identical or nearly so (token overlap of 80% or more). */
export function nearDuplicateLabels(list, { allow = [] } = {}) {
  const allowed = new Set(allow.map((p) => [...p].sort().join(' ')))
  const items = list.map((n) => ({ id: n.id, tokens: labelTokens(n.member_label && n.id.startsWith('goal.') ? n.member_label : n.label ?? n.member_label) }))
  const out = []
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i].tokens
      const b = items[j].tokens
      if (a.length === 0 || b.length === 0) continue
      const inter = a.filter((w) => b.includes(w)).length
      const jaccard = inter / new Set([...a, ...b]).size
      if (jaccard >= 0.8 && !allowed.has([items[i].id, items[j].id].sort().join(' '))) out.push([items[i].id, items[j].id])
    }
  }
  return out
}

function validateExplicit(matrix, content) {
  const errors = []
  const err = (m) => errors.push(m)
  const { nodes, ref, refs, collections } = checkNodes(matrix, content, err)
  const goalPurposes = active(content.purposes).filter((p) => p.goal_eligible === true).map((p) => p.id)
  for (const p of active(content.purposes)) if (typeof p.goal_eligible !== 'boolean') err(`${p.id}: goal_eligible missing`)
  const intentionTypes = Object.keys(matrix.intention_types ?? {}).filter((k) => !k.startsWith('_'))
  if (JSON.stringify(intentionTypes) !== JSON.stringify(INTENTION_TYPES)) err(`intention_types must be exactly ${INTENTION_TYPES.join(', ')}`)

  // Hierarchy.
  for (const d of active(matrix.domains)) ref(d.id, d.dimension, 'dimension')
  for (const g of active(matrix.goals)) {
    ref(g.id, g.domain, 'domain')
    if (!INTENTION_TYPES.includes(g.intention_type)) err(`${g.id}: intention_type must be one of ${INTENTION_TYPES.join(', ')}`)
    // An aspiration never implies a problem (founder direction section 2).
    if ('problem' in g || 'problems' in g) err(`${g.id}: an aspiration never names a problem (problems are an optional route from content)`)
    if ('outcome' in g || 'capabilities' in g || 'topics' in g) err(`${g.id}: inline mappings are not used in ${matrix.release}; use mappings`)
  }
  for (const o of active(matrix.outcomes)) if ('capabilities' in o) err(`${o.id}: inline mappings are not used in ${matrix.release}; use mappings`)
  for (const c of active(matrix.capabilities)) {
    if ('topics' in c) err(`${c.id}: inline mappings are not used in ${matrix.release}; use mappings`)
    if (typeof c.transferable !== 'boolean') err(`${c.id}: transferable missing`)
  }
  for (const d of active(matrix.dimensions)) if ('explore_topics' in d) err(`${d.id}: inline mappings are not used in ${matrix.release}; use mappings`)
  for (const t of active(content.topics)) {
    ref(t.id, t.interest, 'interest')
    if (!Array.isArray(t.dimensions) || t.dimensions.length === 0) err(`${t.id}: needs at least one dimension`)
    else refs(t.id, t.dimensions, 'dimension')
    if (t.context_neutral !== undefined && (t.context_neutral !== true || t.everyday !== true)) err(`${t.id}: context_neutral is only for everyday topics (true or absent)`)
  }
  for (const d of active(matrix.dimensions)) {
    const doms = active(matrix.domains).filter((x) => x.dimension === d.id)
    if (doms.length === 0) err(`${d.id}: has no domains`)
    if (!doms.some((x) => x.is_other)) err(`${d.id}: has no "other / not sure" domain`)
  }

  // Mappings: kinds, strength, context, status, sensitivity, duplicates.
  const seen = new Set()
  const all = mappingsOf(matrix, content)
  for (const [i, m] of all.entries()) {
    const at = `mapping ${m.from ?? '?'} ${m.relation ?? '?'} ${m.to ?? '?'}`
    const spec = RELATIONS[m.relation]
    if (!spec) { err(`${at}: unknown relation (mapping ${i})`); continue }
    const from = nodes.get(m.from)
    const to = nodes.get(m.to)
    if (!from) err(`${at}: ${m.from} does not resolve`)
    else if (from.kind !== spec.from) err(`${at}: ${m.from} is a ${from.kind}, expected ${spec.from}`)
    if (!to) err(`${at}: ${m.to} does not resolve`)
    else if (to.kind !== spec.to) err(`${at}: ${m.to} is a ${to.kind}, expected ${spec.to}`)
    if (from?.kind === 'goal' && to?.kind === 'problem') err(`${at}: an aspiration never implies a problem`)
    const key = `${m.from} ${m.relation} ${m.to}`
    if (seen.has(key)) err(`duplicate mapping ${key}`)
    seen.add(key)
    if (!STRENGTHS.includes(m.strength)) err(`${at}: strength must be one of ${STRENGTHS.join(', ')}`)
    if (!MAPPING_STATUSES.includes(m.status)) err(`${at}: status must be one of ${MAPPING_STATUSES.join(', ')}`)
    const c = m.context
    if (!c || typeof c !== 'object' || !CONTEXT_MODES.includes(c.mode)) err(`${at}: context.mode must be one of ${CONTEXT_MODES.join(', ')}`)
    else {
      if (c.mode === 'topic_overlap') {
        if (!Array.isArray(c.topics) || c.topics.length === 0) err(`${at}: topic_overlap needs topics`)
        else refs(at, c.topics, 'topic')
      }
      if (c.also_dimensions !== undefined) {
        if (c.mode !== 'same_dimension') err(`${at}: also_dimensions only with same_dimension`)
        refs(at, c.also_dimensions, 'dimension')
      }
      if (c.mode === 'unconditional') {
        if (CONTEXT_REQUIRED.includes(m.relation)) err(`${at}: ${m.relation} must carry a context condition (shared ${spec.to}s span life areas)`)
        if (m.relation === 'needs' && to?.transferable) err(`${at}: a transferable capability never connects content without a context condition`)
      }
    }
    if (!from || !to) continue
    const sens = mappingSensitivity(m, nodes)
    if (m.sensitivity !== sens) err(`${at}: sensitivity must be ${sens} (the most protective of its two ends)`)
    if (sens === 'high' && m.status !== 'pending_human_review' && m.status !== 'retired') err(`${at}: high sensitivity mapping must be pending_human_review, not ${m.status}`)
    if (m.status === 'active' && !(m.review?.reviewed_by && m.review?.reviewed_at)) err(`${at}: active needs a recorded human review`)
    if ((from.status === 'deprecated' || to.status === 'deprecated') && m.status !== 'retired') err(`${at}: points to a deprecated node; retire the mapping`)
  }

  // Orphans in every layer (pending and proposed mappings both count: they exist, awaiting review).
  const live = all.filter((m) => m.status !== 'retired')
  const out = (rel, id) => live.some((m) => m.relation === rel && m.from === id)
  const inn = (rel, id) => live.some((m) => m.relation === rel && m.to === id)
  for (const d of active(matrix.dimensions)) if (!out('explores', d.id)) err(`${d.id}: explores no topic`)
  for (const d of active(matrix.domains)) {
    if (!active(matrix.goals).some((g) => g.domain === d.id && out('leads_to', g.id))) err(`${d.id}: has no outcome`)
  }
  for (const g of active(matrix.goals)) if (!out('leads_to', g.id)) err(`${g.id}: orphan aspiration (leads to no outcome)`)
  for (const o of active(matrix.outcomes)) {
    if (!o.open && !out('needs', o.id)) err(`${o.id}: needs at least one capability (or open: true)`)
    if (!inn('leads_to', o.id) && !inn('served_by', o.id)) err(`${o.id}: orphan outcome (no aspiration or problem reaches it)`)
  }
  for (const c of active(matrix.capabilities)) {
    if (!inn('needs', c.id)) err(`${c.id}: orphan capability (no outcome uses it)`)
    if (!out('maps_to', c.id)) err(`${c.id}: maps to no topic`)
  }
  for (const p of active(matrix.problems)) {
    if (!out('served_by', p.id)) err(`${p.id}: orphan problem (served by no outcome)`)
    if (!out('discussed_in', p.id)) err(`${p.id}: problem maps to no topic`)
  }
  for (const t of active(content.topics)) {
    if (!inn('maps_to', t.id) && t.everyday !== true) err(`${t.id}: orphan topic (no capability maps to it and not everyday)`)
  }

  // Near duplicate labels within a kind ("Other or not sure" placeholders excepted).
  const allow = matrix.distinct_labels ?? []
  for (const [kind, list] of collections) {
    const pool = active(list).filter((n) => !n.is_other && !(kind === 'goal' && n.domain?.endsWith('.other')))
    for (const [a, b] of nearDuplicateLabels(pool, { allow })) err(`near duplicate ${kind} labels: ${a} and ${b}`)
  }

  // Founder coverage requirements resolve.
  const areas = new Set()
  for (const c of matrix.coverage_requirements ?? []) {
    areas.add(c.area)
    const at = `coverage ${c.area}: ${c.item}`
    if (!Array.isArray(c.resolves_to) || c.resolves_to.length === 0) { err(`${at}: resolves to no node`); continue }
    for (const id of c.resolves_to) {
      const n = nodes.get(id)
      if (!n) err(`${at}: ${id} does not resolve`)
      else if (n.status === 'deprecated') err(`${at}: ${id} is deprecated`)
    }
  }
  if (areas.size !== 8) err(`coverage requirements cover ${areas.size} founder areas, expected 8`)

  // Worked examples agree with the contextual relevance rule.
  const model = buildModel(matrix, content)
  for (const x of content.examples ?? []) {
    const from = `example ${x.id}`
    checkExampleRefs(x, from, { ref, refs }, err)
    refs(from, x.derived_aspirations ?? [], 'goal')
    const derived = matchAspirations(model, x).map((m) => m.goal).sort()
    if (JSON.stringify(derived) !== JSON.stringify(x.derived_aspirations ?? [])) {
      err(`${from}: derived_aspirations ${JSON.stringify(x.derived_aspirations)} differ from the relevance rule ${JSON.stringify(derived)}`)
    }
  }

  checkInterestsAndCreators(matrix, content, { ref, refs }, err, goalPurposes)

  const counts = Object.fromEntries(collections.map(([k, l]) => [k, (l ?? []).length]))
  counts.mapping = all.length
  counts.pending_human_review = all.filter((m) => m.status === 'pending_human_review').length
  counts.proposed_active = all.filter((m) => m.status === 'proposed_active').length
  return { errors, counts }
}

// ---------------------------------------------------------------------------
// tx-0.2 contextual relevance.
//
// A post serves a member's aspiration only through a usable path
//   aspiration -leads_to-> outcome -needs-> capability -maps_to-> post topic
// or, when the post itself names a problem (optional route),
//   aspiration -leads_to-> outcome <-served_by- problem named by the post
// AND every context condition on that path holds for the post:
//   same_dimension: the post carries at least one topic in the aspiration's
//     own dimension, or in a dimension an edge on the path explicitly bridges
//     to (also_dimensions); context-neutral topics (personal stories,
//     celebrations) never count;
//   topic_overlap: the post carries one of the listed topics;
//   unconditional: nothing more.
// So a shared capability alone never makes unrelated content relevant: a
// leadership post about corporate sales does not reach a parenting
// aspiration unless the post is also about family life.
// Purpose gate as in tx-0.1: only goal-eligible purposes (educate, equip,
// inspire), never commercial, never unclassified. Usable mappings: active and
// proposed_active; pending_human_review only with { includePending: true }
// (evaluation), retired never.

export function buildModel(matrix, content) {
  const nodes = new Map()
  for (const [kind, list] of collectionsOf(matrix, content)) for (const n of list ?? []) nodes.set(n.id, { ...n, kind })
  const domains = new Map(matrix.domains.map((d) => [d.id, d]))
  // A context-neutral topic (personal stories, celebrations) says how something is shared, not what life area it is about.
  const topicDims = new Map((content.topics ?? []).map((t) => [t.id, t.context_neutral === true ? [] : t.dimensions ?? []]))
  const out = new Map()
  for (const m of mappingsOf(matrix, content)) {
    const k = `${m.relation} ${m.from}`
    if (!out.has(k)) out.set(k, [])
    out.get(k).push(m)
  }
  const goalPurposes = (content.purposes ?? []).filter((p) => p.goal_eligible === true && p.status !== 'deprecated').map((p) => p.id)
  const weights = matrix.mapping_model?.strength_weights ?? { core: 1, strong: 0.7, supporting: 0.4 }
  return { matrix, content, nodes, domains, topicDims, out, goalPurposes, weights }
}

const usable = (m, opts) => m.status === 'active' || m.status === 'proposed_active' || (opts.includePending === true && m.status === 'pending_human_review')
const edges = (model, relation, from, opts) => (model.out.get(`${relation} ${from}`) ?? []).filter((m) => usable(m, opts))
const live = (model, id) => model.nodes.get(id) && model.nodes.get(id).status !== 'deprecated'

/** The dimension of an aspiration (through its domain). */
export const dimensionOfGoal = (model, goalId) => model.domains.get(model.nodes.get(goalId)?.domain)?.dimension ?? null

function contextHolds(model, path, dim, post) {
  const topics = new Set(post.topics ?? [])
  const allowed = new Set([dim])
  let needDim = false
  for (const m of path) {
    const c = m.context ?? { mode: 'same_dimension' }
    if (c.mode === 'same_dimension') { needDim = true; for (const d of c.also_dimensions ?? []) allowed.add(d) }
    if (c.mode === 'topic_overlap' && !(c.topics ?? []).some((t) => topics.has(t))) return false
  }
  if (!needDim) return true
  return [...topics].some((t) => (model.topicDims.get(t) ?? []).some((d) => allowed.has(d)))
}

const eligiblePost = (model, post) => {
  const purposes = [post.purpose?.primary, post.purpose?.secondary]
  return !post.unclassified && !post.commercial && purposes.some((p) => model.goalPurposes.includes(p))
}

/** Per outcome, the score with which a post serves an aspiration (empty when it does not). */
export function outcomeScores(model, goalId, post, opts = {}) {
  if (!eligiblePost(model, post) || !live(model, goalId)) return []
  const dim = dimensionOfGoal(model, goalId)
  const topics = new Set(post.topics ?? [])
  const w = (m) => model.weights[m.strength] ?? 0
  const res = []
  for (const e1 of edges(model, 'leads_to', goalId, opts)) {
    const o = model.nodes.get(e1.to)
    if (!live(model, o?.id)) continue
    const parts = []
    if (o.open) {
      // "Other or not sure": the dimension's explore topics.
      const hit = edges(model, 'explores', dim, opts).filter((x) => topics.has(x.to) && contextHolds(model, [e1, x], dim, post))
      if (hit.length) parts.push({ via: `explores ${hit[0].to}`, s: w(e1) * Math.max(...hit.map(w)) })
    } else {
      for (const e2 of edges(model, 'needs', o.id, opts)) {
        if (!live(model, e2.to)) continue
        let best = null
        for (const e3 of edges(model, 'maps_to', e2.to, opts)) {
          if (!topics.has(e3.to) || !live(model, e3.to)) continue
          if (!contextHolds(model, [e1, e2, e3], dim, post)) continue
          const s = w(e1) * w(e2) * w(e3)
          if (!best || s > best.s) best = { via: `${e2.to} ${e3.to}`, s }
        }
        if (best) parts.push(best)
      }
      for (const p of post.problems ?? []) {
        for (const e4 of edges(model, 'served_by', p, opts)) {
          if (e4.to === o.id && contextHolds(model, [e1, e4], dim, post)) parts.push({ via: `problem ${p}`, s: w(e1) * w(e4) })
        }
      }
    }
    if (parts.length) res.push({ outcome: o.id, score: Math.round(parts.reduce((a, b) => a + b.s, 0) * 100) / 100, via: parts.map((x) => x.via) })
  }
  return res.sort((a, b) => b.score - a.score || a.outcome.localeCompare(b.outcome))
}

/** Whether a post serves an aspiration, with the best outcome and score. */
export function relevance(model, goalId, post, opts = {}) {
  const [best] = outcomeScores(model, goalId, post, opts)
  return best ? { relevant: true, ...best } : { relevant: false, score: 0 }
}

/** Every aspiration a post serves, best first. */
export function matchAspirations(model, post, opts = {}) {
  const res = []
  for (const g of model.matrix.goals) {
    if (g.status === 'deprecated') continue
    const r = relevance(model, g.id, post, opts)
    if (r.relevant) res.push({ goal: g.id, outcome: r.outcome, score: r.score })
  }
  return res.sort((a, b) => b.score - a.score || a.goal.localeCompare(b.goal))
}

/** CR-05 for tx-0.2: outcomes a creator may choose, narrowed by context to what their subjects can serve. */
export function creatorOutcomesForSubjectsV2(model, subjectIds, opts = {}) {
  const topics = [...expandSubjects(subjectIds, model.content)]
  const post = { topics, purpose: { primary: model.goalPurposes[0] } }
  const outs = new Set()
  for (const g of model.matrix.goals) for (const r of outcomeScores(model, g.id, post, opts)) outs.add(r.outcome)
  return model.matrix.outcomes.filter((o) => outs.has(o.id) && o.creator_selectable && o.status !== 'deprecated').map((o) => o.id)
}

// ---------------------------------------------------------------------------
// tx-0.1 helpers (inline mappings). Unchanged.

// Topics under a list of subjects (interest IDs expand to their topics; topic IDs stay).
function expandSubjects(subjectIds, content) {
  const out = new Set()
  for (const id of subjectIds) {
    if (id.startsWith('top.')) out.add(id)
    else for (const t of content.topics) if (t.interest === id && t.status !== 'deprecated') out.add(t.id)
  }
  return out
}

// CR-05: the outcomes a creator is offered, narrowed to what their subjects can serve.
export function creatorOutcomesForSubjects(subjectIds, matrix, content) {
  const topics = expandSubjects(subjectIds, content)
  const caps = new Set(matrix.capabilities.filter((c) => c.status !== 'deprecated' && c.topics.some((t) => topics.has(t))).map((c) => c.id))
  return matrix.outcomes.filter((o) => o.creator_selectable && o.status !== 'deprecated' && o.capabilities.some((c) => caps.has(c))).map((o) => o.id)
}

// Doc 11: subject suggestions for a Learn plus Create member, from the focus
// areas (dimension or domain IDs) they chose. Only standard sensitivity
// subjects are pre-ticked, because creator subjects can be made public.
export function subjectSuggestionsForFocus(focusIds, matrix, content) {
  const goals = matrix.goals.filter((g) => g.status !== 'deprecated' && focusIds.some((f) => g.domain === f || g.domain.startsWith(`${f.replace(/^dim\./, 'dom.')}.`)))
  const topics = new Set(goals.flatMap((g) => topicsForGoal(g.id, matrix)))
  const byId = Object.fromEntries(content.topics.map((t) => [t.id, t]))
  const interests = Object.fromEntries(content.interests.map((i) => [i.id, i]))
  const ids = [...new Set([...topics].map((t) => byId[t]?.interest).filter(Boolean))].sort()
  return ids.map((id) => ({ subject: id, preselect: interests[id].sensitivity === 'standard' }))
}

// The deterministic goal matching rule proposed in doc 04 section 7. A post is
// eligible for goal matching only when its purpose is educate, equip or
// inspire and it is not commercial. It then serves every outcome that has a
// capability mapped to one of the post's topics; the score is how many of the
// outcome's capabilities it touches. Ordinary posts (express, connect,
// entertain) are matched through interests only, never through goals.
export const GOAL_PURPOSES = ['pur.educate', 'pur.equip', 'pur.inspire']

export function goalMatches(post, matrix) {
  const purposes = [post.purpose?.primary, post.purpose?.secondary]
  if (post.unclassified || post.commercial || !purposes.some((p) => GOAL_PURPOSES.includes(p))) return []
  const topics = new Set(post.topics ?? [])
  const caps = new Map(matrix.capabilities.filter((c) => c.status !== 'deprecated').map((c) => [c.id, c]))
  return matrix.outcomes
    .filter((o) => o.status !== 'deprecated' && !o.open)
    .map((o) => ({ outcome: o.id, score: o.capabilities.filter((id) => (caps.get(id)?.topics ?? []).some((t) => topics.has(t))).length }))
    .filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score || a.outcome.localeCompare(b.outcome))
}

// The topics a member's goal reaches: goal -> outcome -> capabilities -> topics,
// or the dimension's explore_topics for an "Other or not sure" goal.
export function topicsForGoal(goalId, matrix) {
  const goal = matrix.goals.find((g) => g.id === goalId)
  if (!goal) return []
  const outcome = matrix.outcomes.find((o) => o.id === goal.outcome)
  if (outcome?.open) {
    const domain = matrix.domains.find((d) => d.id === goal.domain)
    return [...(matrix.dimensions.find((d) => d.id === domain?.dimension)?.explore_topics ?? [])]
  }
  const caps = matrix.capabilities.filter((c) => outcome?.capabilities.includes(c.id))
  return [...new Set(caps.flatMap((c) => c.topics))].sort()
}

/** The seeds of one release by file version (default 0.1, the release the original tests cover). */
export function loadSeeds(dir, version = '0.1') {
  const read = (f) => JSON.parse(readFileSync(join(dir, f), 'utf8'))
  return { matrix: read(`needs-matrix.v${version}.json`), content: read(`content-taxonomy.v${version}.json`) }
}

/** Every release version in a folder (from the needs-matrix.v*.json file names), oldest first. */
export function seedVersions(dir) {
  return readdirSync(dir).map((f) => /^needs-matrix\.v(\d+\.\d+)\.json$/.exec(f)?.[1]).filter(Boolean)
    .sort((a, b) => a.split('.').map(Number).reduce((x, y, i) => x || y - b.split('.').map(Number)[i], 0))
}

export const DEFAULT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'sp-mvp-ext-001', 'taxonomy')

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const dir = process.argv[2] ?? DEFAULT_DIR
  let failed = false
  for (const v of seedVersions(dir)) {
    const { matrix, content } = loadSeeds(dir, v)
    const { errors, counts } = validate(matrix, content)
    if (errors.length) {
      failed = true
      console.error(`taxonomy ${matrix.release}: ${errors.length} error(s)`)
      for (const e of errors) console.error(`  - ${e}`)
    } else console.log(`taxonomy ${matrix.release}: ok`, counts)
  }
  if (failed) process.exit(1)
}
