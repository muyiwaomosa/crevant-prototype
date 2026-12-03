#!/usr/bin/env node
// Checks the taxonomy seeds (SP-MVP-EXT-001, docs/sp-mvp-ext-001/taxonomy):
// unique stable IDs, every mapping resolves to the right kind of node, no
// orphan topics or capabilities, every domain has at least one outcome, every
// dimension has an "other" domain, sensitivity flags present and valid, high
// sensitivity interests never inferable, deprecated nodes replaced correctly,
// and the worked examples use real IDs.
//
//   node scripts/taxonomy/validate.mjs [taxonomy-dir]
//
// Exits 1 and lists every error when something is wrong. No dependencies.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ID = /^[a-z]{3,4}\.[a-z0-9_]+(\.[a-z0-9_]+)*$/
const LEVELS = ['standard', 'elevated', 'high']
const STATUSES = ['active', 'deprecated', 'proposed']

// Which collection holds which ID prefix.
const KINDS = {
  dim: 'dimension', dom: 'domain', goal: 'goal', prb: 'problem', out: 'outcome', cap: 'capability',
  int: 'interest', top: 'topic', pur: 'purpose', fmt: 'format', per: 'perspective',
}
const SENSITIVE_KINDS = ['dimension', 'domain', 'goal', 'problem', 'outcome', 'capability', 'interest', 'topic']

export function validate(matrix, content) {
  const errors = []
  const err = (m) => errors.push(m)
  const nodes = new Map()

  const collections = [
    ['dimension', matrix.dimensions], ['domain', matrix.domains], ['goal', matrix.goals], ['problem', matrix.problems],
    ['outcome', matrix.outcomes], ['capability', matrix.capabilities], ['interest', content.interests], ['topic', content.topics],
    ['purpose', content.purposes], ['format', content.formats], ['perspective', content.perspectives],
  ]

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

  const active = (list) => (list ?? []).filter((n) => n.status !== 'deprecated')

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
  for (const i of active(content.interests)) {
    if (!active(content.topics).some((t) => t.interest === i.id)) err(`${i.id}: interest has no topics`)
    if (i.sensitivity === 'high' && i.inferable_today) err(`${i.id}: high sensitivity interest must not be inferable`)
    if (i.origin === 'existing' && !i.legacy_slug) err(`${i.id}: existing interest needs legacy_slug`)
  }

  // 7. Worked examples use real IDs of the right kinds.
  for (const x of content.examples ?? []) {
    const from = `example ${x.id}`
    refs(from, x.topics, 'topic')
    ref(from, x.format, 'format')
    ref(from, x.purpose?.primary, 'purpose', { allowNull: x.unclassified === true })
    ref(from, x.purpose?.secondary, 'purpose', { allowNull: true })
    if (x.proposed_purpose) ref(from, x.proposed_purpose, 'purpose')
    refs(from, x.problems, 'problem')
    refs(from, x.perspective, 'perspective')
    refs(from, x.derived_outcomes ?? [], 'outcome')
    if (!x.unclassified && (!x.topics || x.topics.length === 0)) err(`${from}: classified example with no topic`)
    // The written-down outcomes must be exactly what the matching rule derives.
    const derived = goalMatches(x, matrix).map((m) => m.outcome)
    if (JSON.stringify(derived) !== JSON.stringify(x.derived_outcomes ?? [])) {
      err(`${from}: derived_outcomes ${JSON.stringify(x.derived_outcomes)} differ from the matching rule ${JSON.stringify(derived)}`)
    }
  }

  return { errors, counts: Object.fromEntries(collections.map(([k, l]) => [k, (l ?? []).length])) }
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

export function loadSeeds(dir) {
  const read = (f) => JSON.parse(readFileSync(join(dir, f), 'utf8'))
  return { matrix: read('needs-matrix.v0.1.json'), content: read('content-taxonomy.v0.1.json') }
}

export const DEFAULT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'sp-mvp-ext-001', 'taxonomy')

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { matrix, content } = loadSeeds(process.argv[2] ?? DEFAULT_DIR)
  const { errors, counts } = validate(matrix, content)
  if (errors.length) {
    console.error(`taxonomy: ${errors.length} error(s)`)
    for (const e of errors) console.error(`  - ${e}`)
    process.exit(1)
  }
  console.log('taxonomy: ok', counts)
}
