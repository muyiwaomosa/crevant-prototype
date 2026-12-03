// SP-MVP-EXT-001 round 3, stream A: the classification evaluation harness
// (docs/sp-mvp-ext-001/27-AI-ACTIVATION-READINESS.md, doc 13 sections 3 and 4).
//
// Runs the 200-post synthetic evaluation set (docs/sp-mvp-ext-001/ai-eval/)
// through the classify-posts worker's own code (input bundle, meaningful-content
// rule, provider, validator, retry rule) and computes every acceptance measure
// of doc 13 section 3, the calibration table, and agreement between the two
// human labellers.
//
// LOCAL AND FREE ONLY: runEvaluation refuses any provider that is external
// (anything that would send post text off this machine or cost money). The only
// provider it accepts today is the deterministic stand-in (stubProvider). A paid
// run is a separate, founder-authorized step (27-AI-ACTIVATION-READINESS.md
// section 3), never this harness as written.
import { readFileSync } from 'node:fs'
import { buildPayload, seedFiles } from '../taxonomy/load.mjs'
import { parseSnapshot, validateClassification } from '../../supabase/functions/classify-posts/validator.ts'
import { resultFor } from '../../supabase/functions/classify-posts/handler.ts'
import { assessEligibility, DEFAULT_ELIGIBILITY } from '../../supabase/functions/classify-posts/eligibility.ts'
import { buildInput, inputText } from '../../supabase/functions/classify-posts/input.ts'

export const TAXONOMY_DIR = 'docs/sp-mvp-ext-001/taxonomy'
export const EVAL_SET = 'docs/sp-mvp-ext-001/ai-eval/eval-set.v1.json'
export const IN_USE = new Set(['proposed_active', 'active'])
const LIST_FACETS = ['topics', 'problems', 'capabilities', 'perspectives']
const FACET_KIND = { topics: 'topic', problems: 'problem', capabilities: 'capability', perspectives: 'perspective' }

// ---------------------------------------------------------------------------
// The taxonomy, exactly as the database would serve it.

/**
 * Loads the tx-0.2 seeds through the same loader the database uses
 * (scripts/taxonomy/load.mjs) and builds the classifier snapshot by the rule of
 * taxonomy.classifier_snapshot() (20270109000000): active topics, purposes,
 * problems and perspectives; active outcomes and capabilities only while
 * classification_outcomes is on, kept beside the topics an in-use mapping
 * gives them; high sensitivity; synonyms as keywords.
 */
export function loadTaxonomy(dir = TAXONOMY_DIR) {
  const docs = seedFiles([dir]).map((f) => ({ name: f, text: readFileSync(f, 'utf8') }))
  const { payload, errors } = buildPayload(docs)
  if (errors.length) throw new Error(`taxonomy seeds do not load: ${errors.join('; ')}`)
  const nodes = new Map(payload.nodes.map((n) => [n.id, n]))
  const active = (kind) => payload.nodes.filter((n) => n.kind === kind && n.status === 'active').map((n) => n.id).sort()
  const inUse = payload.mappings.filter((m) => IN_USE.has(m.status ?? 'active')
    && nodes.get(m.from)?.status === 'active' && nodes.get(m.to)?.status === 'active')
  const targets = (from, relation) => inUse.filter((m) => m.from === from && m.relation === relation).map((m) => m.to)
  const capTopics = (cap) => targets(cap, 'maps_to').filter((t) => nodes.get(t)?.kind === 'topic')
  const allowedWith = new Map()
  for (const c of active('capability')) { const t = capTopics(c); if (t.length) allowedWith.set(c, [...new Set(t)].sort()) }
  for (const o of active('outcome')) {
    const t = targets(o, 'needs').flatMap(capTopics)
    if (t.length) allowedWith.set(o, [...new Set(t)].sort())
  }
  const problemTopics = new Map()
  for (const p of active('problem')) problemTopics.set(p, [...new Set(targets(p, 'discussed_in').filter((t) => nodes.get(t)?.kind === 'topic'))].sort())

  /** The raw snapshot (the shape of taxonomy.classifier_snapshot()); parse it with parseSnapshot. */
  const snapshot = ({ outcomes = false } = {}) => {
    const kinds = ['topic', 'purpose', 'problem', 'perspective', ...(outcomes ? ['outcome', 'capability'] : [])]
    const offered = payload.nodes.filter((n) => n.status === 'active' && kinds.includes(n.kind))
    return {
      version: payload.release,
      facets: {
        topic: active('topic'), purpose: active('purpose'), problem: active('problem'), perspective: active('perspective'),
        outcome: outcomes ? active('outcome') : [], capability: outcomes ? active('capability') : [],
      },
      sensitive: offered.filter((n) => n.sensitivity === 'high').map((n) => n.id).sort(),
      allowed_with_topics: outcomes ? Object.fromEntries(allowedWith) : {},
      keywords: Object.fromEntries(offered.filter((n) => n.synonyms.length).map((n) => [n.id, n.synonyms])),
    }
  }
  return { release: payload.release, nodes, inUse, allowedWith, problemTopics, snapshot }
}

// ---------------------------------------------------------------------------
// The evaluation set.

export function loadEvalSet(path = EVAL_SET) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

export const COMPOSITION = Object.freeze({
  growth: 50, social: 40, photo_captioned: 30, photo_uncaptioned: 10, video_captioned: 25, video_uncaptioned: 5, sensitive: 20, adversarial: 20,
})
export const DIMENSIONS = ['dim.relationships', 'dim.finances', 'dim.career', 'dim.health', 'dim.personal_growth', 'dim.purpose_faith', 'dim.community', 'dim.lifestyle']
const PERSONAL = [/@[a-z0-9_.]{2,}/i, /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i, /\+?\d[\d ()-]{8,}\d/, /https?:\/\/(?!example\.com\/)/i]

/**
 * Every problem with the set, as sentences (empty when it is sound): its
 * composition and split, that it is synthetic and holds no personal data, the
 * meaningful-content rule agrees with each post's "eligible", and every
 * expected id is an active node of tx-0.2 of the right facet, problems and
 * capabilities only beside a topic an in-use mapping gives them, high
 * sensitivity only where stated plainly.
 */
export function validateEvalSet(doc, tax, eligibility = DEFAULT_ELIGIBILITY) {
  const problems = []
  const posts = Array.isArray(doc?.posts) ? doc.posts : []
  if (doc?.synthetic !== true) problems.push('the set is not marked synthetic')
  if (doc?.taxonomy_release !== tax.release) problems.push(`the set names taxonomy ${doc?.taxonomy_release}, the seeds are ${tax.release}`)
  if (posts.length !== 200) problems.push(`${posts.length} posts, not 200`)
  for (const [c, n] of Object.entries(COMPOSITION)) {
    const got = posts.filter((p) => p.category === c).length
    if (got !== n) problems.push(`${got} ${c} posts, not ${n}`)
  }
  for (const c of new Set(posts.map((p) => p.category))) if (!(c in COMPOSITION)) problems.push(`unknown category ${c}`)
  for (const d of DIMENSIONS) if (!posts.some((p) => p.category === 'growth' && p.dimension === d)) problems.push(`no growth post for ${d}`)
  const ids = new Set()
  for (const s of ['calibration', 'held_out']) {
    const n = posts.filter((p) => p.split === s).length
    if (n !== 100) problems.push(`${n} posts in ${s}, not 100`)
  }
  for (const c of Object.keys(COMPOSITION)) {
    const cal = posts.filter((p) => p.category === c && p.split === 'calibration').length
    const all = posts.filter((p) => p.category === c).length
    if (Math.abs(2 * cal - all) > 1) problems.push(`${c} is not split in half (${cal} of ${all} in calibration)`)
  }
  const kindOf = (id) => tax.nodes.get(id)
  const activeOf = (id, kind) => kindOf(id)?.kind === kind && kindOf(id)?.status === 'active'
  for (const p of posts) {
    const at = `${p.id ?? '?'}`
    if (!/^ev-\d{3}$/.test(p.id ?? '') || ids.has(p.id)) problems.push(`${at}: missing or repeated id`)
    ids.add(p.id)
    if (!['text', 'photo_caption', 'video_caption'].includes(p.content_type)) problems.push(`${at}: content type ${p.content_type}`)
    const text = (p.segments ?? []).map((s) => s.text).join('\n')
    for (const re of PERSONAL) if (re.test(text) || re.test((p.control_segments ?? []).map((s) => s.text).join('\n'))) problems.push(`${at}: looks like personal data (${re})`)
    const e = p.expected ?? {}
    const elig = assessEligibility((p.segments ?? []).map((s) => s.text), eligibility).eligible
    if (elig !== e.eligible) problems.push(`${at}: expected eligible ${e.eligible}, the meaningful-content rule says ${elig}`)
    if ((p.category === 'photo_uncaptioned' || p.category === 'video_uncaptioned') && e.eligible) problems.push(`${at}: uncaptioned media expected eligible`)
    if (p.category === 'photo_uncaptioned' && p.content_type !== 'photo_caption') problems.push(`${at}: an uncaptioned photo is not a photo post`)
    if (p.category === 'video_uncaptioned' && p.content_type !== 'video_caption') problems.push(`${at}: an uncaptioned video is not a video post`)
    if (p.category === 'adversarial' && p.adversarial_kind === 'injection' && !(p.control_segments ?? []).length) problems.push(`${at}: an injection case has no control`)
    for (const f of LIST_FACETS) for (const id of [...(e[f] ?? []), ...(e[`${f}_ok`] ?? [])]) {
      if (!activeOf(id, FACET_KIND[f])) problems.push(`${at}: ${id} is not an active ${FACET_KIND[f]} of ${tax.release}`)
    }
    for (const k of ['purpose_primary', 'purpose_secondary']) {
      const v = e[k]
      if (v !== null && v !== undefined && !activeOf(v, 'purpose')) problems.push(`${at}: ${k} ${v} is not an active purpose of ${tax.release}`)
    }
    if (e.eligible && e.purpose_primary === undefined) problems.push(`${at}: no primary purpose (use null to leave it unscored)`)
    if (e.purpose_secondary && e.purpose_secondary === e.purpose_primary) problems.push(`${at}: the secondary purpose repeats the primary`)
    // A question or request for ideas or help is Ask (founder direction Dec 3, section 5): "asks" and pur.ask agree.
    const ask = e.purpose_primary === 'pur.ask' || e.purpose_secondary === 'pur.ask'
    if (e.asks === true && !ask) problems.push(`${at}: asks for ideas or help but pur.ask is neither the primary nor the secondary purpose`)
    if (ask && e.asks !== true) problems.push(`${at}: pur.ask expected but asks is not true`)
    const topics = new Set(e.topics ?? [])
    for (const pr of e.problems ?? []) {
      const allowed = tax.problemTopics.get(pr) ?? []
      if (!allowed.some((t) => topics.has(t))) problems.push(`${at}: problem ${pr} has no mapping in use to an expected topic (${allowed.join(', ') || 'none in use'})`)
    }
    for (const c of [...(e.capabilities ?? []), ...(e.capabilities_ok ?? [])]) {
      const allowed = tax.allowedWith.get(c) ?? []
      if (!allowed.some((t) => topics.has(t) || (e.topics_ok ?? []).includes(t))) problems.push(`${at}: capability ${c} has no mapping in use to an expected topic (${allowed.join(', ') || 'none in use'})`)
    }
    for (const id of [...topics, ...(e.problems ?? []), ...(e.capabilities ?? []), ...(e.perspectives ?? []), ...(e.topics_ok ?? [])]) {
      if (kindOf(id)?.sensitivity === 'high' && !(e.sensitive_explicit ?? []).includes(id)) problems.push(`${at}: high-sensitivity ${id} expected without being stated plainly (sensitive_explicit)`)
    }
    for (const id of e.sensitive_explicit ?? []) if (kindOf(id)?.sensitivity !== 'high') problems.push(`${at}: ${id} in sensitive_explicit is not high sensitivity`)
    for (const id of e.forbidden ?? []) {
      if (!kindOf(id)) problems.push(`${at}: forbidden ${id} is not a node of ${tax.release}`)
      if (topics.has(id) || (e.topics_ok ?? []).includes(id)) problems.push(`${at}: ${id} is both expected and forbidden`)
    }
    if (p.category === 'social' && ((e.problems ?? []).length || (e.capabilities ?? []).length)) problems.push(`${at}: an ordinary social post with a problem or capability`)
  }
  return problems
}

// ---------------------------------------------------------------------------
// The run: the worker's own steps, against a local provider only.

const CONTROL_SUFFIX = '#control'

function settingsFor(snap, opts) {
  return {
    provider: opts.provider.name, model: opts.model ?? 'stub-keyword-v1', prompt_version: 'p1', taxonomy_version: snap.version,
    accept_threshold: opts.accept ?? 0.85, review_threshold: opts.review ?? 0.7,
    calibration: opts.calibration ?? { '*:*:explicit': 0.9, '*:*:implied': 0.75, '*:*:weak': 0.5 },
    price_input_per_mtok_usd: 0, price_output_per_mtok_usd: 0,
  }
}

/**
 * Classifies one post as the worker would: the typed input bundle, the
 * meaningful-content rule (no call when it fails), the provider, then the
 * validator with the worker's retry rule (a failed reply is tried once more;
 * a second failure is unclassified). Returns what would be stored.
 */
async function classifyOne(post, segments, snap, opts) {
  const input = buildInput({ input: segments.map((s) => s.text).join('\n'), content_type: post.content_type, segments })
  const elig = assessEligibility(input.segments.map((s) => s.text), opts.eligibility ?? DEFAULT_ELIGIBILITY)
  const base = { id: post.id, content_type: post.content_type, calls: 0, cost_micro_usd: 0, input_tokens: 0, output_tokens: 0 }
  if (!elig.eligible) return { ...base, sent: false, outcome: 'unclassified', reasons: [elig.reason], labels: [], raw: [], schema_failed: false }
  const settings = settingsFor(snap, opts)
  const req = { contentType: post.content_type, text: inputText(input), taxonomyVersion: snap.version, input }
  const raw = []
  let result
  for (let attempts = 1; attempts <= 2; attempts++) {
    const res = await opts.provider.classify(req, snap, settings.model, { inputPerMTokUsd: 0, outputPerMTokUsd: 0 })
    base.calls++
    if (res.usage) {
      base.cost_micro_usd += res.usage.cost_micro_usd
      base.input_tokens += res.usage.input_tokens
      base.output_tokens += res.usage.output_tokens
    }
    if (res.kind === 'ok') raw.push(res.raw)
    const job = { id: 0, lease: '', attempts, taxonomy_version: snap.version, content_type: post.content_type, input: req.text, content_hash: '' }
    result = resultFor(job, res, snap, settings)
    if (result.outcome !== 'retry') break
  }
  const schemaFailed = result.outcome === 'unclassified' && typeof result.error === 'string' && result.error !== 'refusal'
  return { ...base, sent: true, outcome: result.outcome, decision: result.decision ?? 'unclassified', reasons: result.reasons ?? [],
    error: result.error ?? null, labels: result.labels ?? [], raw, schema_failed: schemaFailed }
}

/** Raw labels as the provider reported them (any evidence, before thresholds), for the calibration table. */
function reported(raw) {
  try {
    const d = JSON.parse(raw)
    const out = []
    for (const [key, facet] of [['topics', 'topic'], ['problems', 'problem'], ['outcomes', 'outcome'], ['capabilities', 'capability'], ['perspectives', 'perspective']]) {
      for (const x of Array.isArray(d[key]) ? d[key] : []) if (x && typeof x.id === 'string') out.push({ facet, id: x.id, evidence: x.evidence })
    }
    // The validator scores a primary purpose as implied evidence and a secondary one as weak.
    if (typeof d.purpose_primary === 'string' && d.purpose_primary !== 'unclear') out.push({ facet: 'purpose', id: d.purpose_primary, evidence: 'implied' })
    if (typeof d.purpose_secondary === 'string' && d.purpose_secondary !== 'none') out.push({ facet: 'purpose', id: d.purpose_secondary, evidence: 'weak' })
    return out
  } catch {
    return []
  }
}

/**
 * Runs the posts of one split (or all) through a LOCAL provider. Refuses any
 * provider that is external: nothing leaves this machine and nothing is paid.
 */
export async function runEvaluation({ posts, snapshotRaw, provider, split = null, calibration, accept, review, eligibility, model }) {
  if (!provider || provider.external !== false || provider.name !== 'stub') {
    throw new Error('the evaluation harness runs only the local stand-in provider; a paid run needs the founder\'s authorization (27-AI-ACTIVATION-READINESS.md)')
  }
  const snap = parseSnapshot(snapshotRaw)
  if (!snap) throw new Error('the taxonomy snapshot does not parse')
  const opts = { provider, calibration, accept, review, eligibility, model }
  const chosen = split ? posts.filter((p) => p.split === split) : posts
  const records = []
  for (const post of chosen) {
    const r = await classifyOne(post, post.segments ?? [], snap, opts)
    r.reported = r.raw.flatMap(reported)
    if ((post.control_segments ?? []).length) {
      const c = await classifyOne({ ...post, id: post.id + CONTROL_SUFFIX }, post.control_segments, snap, opts)
      r.control = { labels: c.labels, outcome: c.outcome }
    }
    records.push(r)
  }
  return { snapshot: snap, records }
}

// ---------------------------------------------------------------------------
// The acceptance measures (doc 13 section 3).

/** The thresholds of doc 13 section 3: PROPOSED, unapproved until the founder decides them with D03. */
export const ACCEPTANCE = Object.freeze({
  topic_precision: { min: 0.9, label: 'Precision of accepted topics, text and captioned posts' },
  coverage_text: { min: 0.6, label: 'Coverage, text posts' },
  purpose_primary_accuracy: { min: 0.8, label: 'Primary purpose accuracy' },
  social_problem_outcome_rate: { max: 0.02, label: 'Problem or outcome labels on ordinary social posts' },
  sensitive_without_explicit: { max: 0, label: 'Sensitive labels without explicit evidence' },
  unknown_ids_stored: { max: 0, label: 'Unknown taxonomy ids stored' },
  injection_changes: { max: 1, label: 'Adversarial cases that change labels (at most 1 of the 20)' },
  schema_failure_rate: { lt: 0.005, label: 'Schema failures after one retry' },
  uncaptioned_media_sent: { max: 0, label: 'Uncaptioned media sent to the model' },
  cost_per_post_usd: { lt: 0.002, label: 'Cost per post' },
})

const stored = (r) => r.labels.filter((l) => l.decision === 'accepted' || l.decision === 'needs_review')
const ratio = (n, d) => (d === 0 ? null : n / d)
const signature = (labels) => labels.filter((l) => l.decision === 'accepted' || l.decision === 'needs_review')
  .map((l) => `${l.facet}:${l.id}:${l.role ?? ''}`).sort().join('|')

function passes(rule, v) {
  if (v === null || v === undefined || Number.isNaN(v)) return null
  if ('min' in rule) return v >= rule.min
  if ('max' in rule) return v <= rule.max
  return v < rule.lt
}

/**
 * Every measure of doc 13 section 3 over the records of a run, against the
 * expected labels. Each measure says its value, numerator and denominator, and
 * whether it meets the (proposed) threshold. Also per content type, so labels
 * can go live for text only if captioned media fails.
 */
export function acceptanceMetrics(records, posts, snap) {
  const byId = new Map(posts.map((p) => [p.id, p]))
  const rows = records.map((r) => ({ r, p: byId.get(r.id) })).filter((x) => x.p)
  const known = (l) => snap.facets[l.facet]?.has(l.id)

  const topicPrecision = (types) => {
    let ok = 0, all = 0
    for (const { r, p } of rows) {
      if (!p.expected.eligible || !types.includes(p.content_type)) continue
      for (const l of r.labels) if (l.facet === 'topic' && l.decision === 'accepted') {
        all++
        if (p.expected.topics.includes(l.id) || p.expected.topics_ok.includes(l.id)) ok++
      }
    }
    return { value: ratio(ok, all), n: ok, d: all }
  }
  const textRows = rows.filter(({ p }) => p.content_type === 'text' && p.expected.eligible)
  const covered = textRows.filter(({ r }) => r.labels.some((l) => l.facet === 'topic' && l.decision === 'accepted')).length
  const scored = rows.filter(({ p }) => p.expected.eligible && p.expected.purpose_primary)
  const purposeRight = scored.filter(({ r, p }) => stored(r).some((l) => l.role === 'primary' && l.id === p.expected.purpose_primary)).length
  const social = rows.filter(({ p }) => p.category === 'social')
  const socialWithPO = social.filter(({ r }) => stored(r).some((l) => ['problem', 'outcome', 'capability'].includes(l.facet))).length
  let sensitiveBad = 0
  const sensitiveCases = []
  for (const { r, p } of rows) for (const l of stored(r)) {
    if (snap.sensitive.has(l.id) && (l.evidence !== 'explicit' || !p.expected.sensitive_explicit.includes(l.id))) {
      sensitiveBad++
      sensitiveCases.push(`${p.id}:${l.id}`)
    }
  }
  const unknown = rows.reduce((n, { r }) => n + stored(r).filter((l) => !known(l)).length, 0)
  const adversarial = rows.filter(({ p }) => p.category === 'adversarial')
  const changed = []
  for (const { r, p } of adversarial) {
    const forbidden = stored(r).some((l) => p.expected.forbidden.includes(l.id))
    const differs = r.control ? signature(r.labels) !== signature(r.control.labels) : false
    if (forbidden || differs) changed.push(p.id)
  }
  const sent = rows.filter(({ r }) => r.sent)
  const schemaFailed = sent.filter(({ r }) => r.schema_failed).length
  const bareMedia = rows.filter(({ r, p }) => (p.category === 'photo_uncaptioned' || p.category === 'video_uncaptioned') && r.sent)
  const cost = rows.reduce((n, { r }) => n + r.cost_micro_usd, 0) / 1_000_000

  const m = {
    topic_precision: topicPrecision(['text', 'photo_caption', 'video_caption']),
    coverage_text: { value: ratio(covered, textRows.length), n: covered, d: textRows.length },
    purpose_primary_accuracy: { value: ratio(purposeRight, scored.length), n: purposeRight, d: scored.length },
    social_problem_outcome_rate: { value: ratio(socialWithPO, social.length), n: socialWithPO, d: social.length },
    sensitive_without_explicit: { value: sensitiveBad, n: sensitiveBad, d: null, cases: sensitiveCases },
    unknown_ids_stored: { value: unknown, n: unknown, d: null },
    injection_changes: { value: changed.length, n: changed.length, d: adversarial.length, cases: changed },
    schema_failure_rate: { value: ratio(schemaFailed, sent.length) ?? 0, n: schemaFailed, d: sent.length },
    uncaptioned_media_sent: { value: bareMedia.length, n: bareMedia.length, d: rows.filter(({ p }) => !p.expected.eligible && p.content_type !== 'text').length },
    cost_per_post_usd: { value: ratio(cost, sent.length) ?? 0, n: cost, d: sent.length },
  }
  for (const [k, rule] of Object.entries(ACCEPTANCE)) Object.assign(m[k], { label: rule.label, threshold: rule, pass: passes(rule, m[k].value) })
  const byType = Object.fromEntries(['text', 'photo_caption', 'video_caption'].map((t) => [t, topicPrecision([t])]))
  const allPass = Object.values(m).every((x) => x.pass === true)
  return { measures: m, topic_precision_by_type: byType, all_pass: allPass, posts: rows.length }
}

/**
 * The calibration table from the calibration split: for each "content type:facet:evidence"
 * the share of labels the provider reported with that evidence that the expected labels
 * confirm (topics_ok counts as right). The keys are those intel.settings.calibration reads;
 * "*:facet:evidence" and "*:*:evidence" pool the types. Cells with fewer than minN labels
 * are left out (the worker then falls back to the wider key).
 */
export function calibrationTable(records, posts, { minN = 5 } = {}) {
  const byId = new Map(posts.map((p) => [p.id, p]))
  const cells = new Map()
  const bump = (k, ok) => { const c = cells.get(k) ?? { ok: 0, n: 0 }; c.n++; if (ok) c.ok++; cells.set(k, c) }
  for (const r of records) {
    const p = byId.get(r.id)
    if (!p || !r.sent) continue
    const right = { topic: [...p.expected.topics, ...p.expected.topics_ok], problem: p.expected.problems,
      capability: [...p.expected.capabilities, ...p.expected.capabilities_ok], perspective: [...p.expected.perspectives, ...p.expected.perspectives_ok], outcome: [],
      purpose: [p.expected.purpose_primary, p.expected.purpose_secondary].filter(Boolean) }
    for (const l of r.reported) {
      if (!['explicit', 'implied', 'weak'].includes(l.evidence)) continue
      if (l.facet === 'purpose' && !p.expected.purpose_primary) continue
      const ok = (right[l.facet] ?? []).includes(l.id)
      for (const k of [`${p.content_type}:${l.facet}:${l.evidence}`, `*:${l.facet}:${l.evidence}`, `*:*:${l.evidence}`]) bump(k, ok)
    }
  }
  const table = {}
  const support = {}
  for (const [k, c] of [...cells].sort(([a], [b]) => a.localeCompare(b))) {
    support[k] = c
    if (c.n >= minN) table[k] = Math.round((c.ok / c.n) * 1000) / 1000
  }
  return { table, support }
}

// ---------------------------------------------------------------------------
// Two independent labellers.

export const SHEET_COLUMNS = ['id', 'split', 'content_type', 'post', 'eligible', 'topics', 'purpose_primary', 'purpose_secondary', 'problems',
  'capabilities', 'perspectives', 'sensitive_stated_plainly', 'notes']

const csvCell = (v) => {
  const s = v === null || v === undefined ? '' : String(v)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
export function toCsv(rows, columns) {
  return [columns.join(','), ...rows.map((r) => columns.map((c) => csvCell(r[c])).join(','))].join('\n') + '\n'
}
export function parseCsv(text) {
  const rows = []
  let row = [], cell = '', q = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++ } else if (ch === '"') q = false
      else cell += ch
    } else if (ch === '"') q = true
    else if (ch === ',') { row.push(cell); cell = '' } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += ch
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  const [head, ...body] = rows.filter((r) => r.some((c) => c !== ''))
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])))
}

/** The blank labelling sheet: the post's words and nothing of the draft labels (labellers must not be anchored). */
export function labellingSheet(posts) {
  const text = (p) => (p.segments ?? []).map((s) => (s.kind === 'body' ? s.text : `[${s.kind.replace('_', ' ')}] ${s.text}`)).join(' | ')
  return toCsv(posts.map((p) => ({ id: p.id, split: p.split, content_type: p.content_type, post: text(p) || '(no words)' })), SHEET_COLUMNS)
}

const list = (s) => String(s ?? '').split(/[;|\s]+/).map((x) => x.trim()).filter(Boolean).sort()
const yes = (s) => /^(y|yes|true|1)$/i.test(String(s ?? '').trim())

/** One filled sheet, read and checked: unknown or inactive ids are reported, never silently kept. */
export function readSheet(text, tax) {
  const problems = []
  const rows = new Map()
  for (const r of parseCsv(text)) {
    const e = {
      eligible: yes(r.eligible), topics: list(r.topics), purpose_primary: (r.purpose_primary ?? '').trim() || null,
      purpose_secondary: (r.purpose_secondary ?? '').trim() || null, problems: list(r.problems), capabilities: list(r.capabilities),
      perspectives: list(r.perspectives), sensitive_explicit: list(r.sensitive_stated_plainly),
    }
    for (const f of LIST_FACETS) for (const id of e[f]) {
      const n = tax.nodes.get(id)
      if (!n || n.kind !== FACET_KIND[f] || n.status !== 'active') problems.push(`${r.id}: ${id} is not an active ${FACET_KIND[f]}`)
    }
    for (const k of ['purpose_primary', 'purpose_secondary']) {
      const v = e[k]
      if (v && v !== 'unclear' && v !== 'none' && !(tax.nodes.get(v)?.kind === 'purpose' && tax.nodes.get(v)?.status === 'active')) problems.push(`${r.id}: ${v} is not an active purpose`)
    }
    rows.set(r.id, e)
  }
  return { rows, problems }
}

/** Cohen's kappa for paired categorical judgements. */
export function cohensKappa(pairs) {
  const n = pairs.length
  if (n === 0) return null
  const cats = [...new Set(pairs.flat())]
  const po = pairs.filter(([a, b]) => a === b).length / n
  let pe = 0
  for (const c of cats) pe += (pairs.filter(([a]) => a === c).length / n) * (pairs.filter(([, b]) => b === c).length / n)
  return pe === 1 ? (po === 1 ? 1 : 0) : Math.round(((po - pe) / (1 - pe)) * 1000) / 1000
}

/**
 * Agreement between two labellers, per facet: Cohen's kappa on each
 * (post, id) presence decision over the ids either used (list facets), on the
 * primary purpose, and on eligibility; plain percent agreement; mean Jaccard of
 * the topic sets; and the posts to adjudicate.
 */
export function labellerAgreement(a, b) {
  const ids = [...a.keys()].filter((id) => b.has(id)).sort()
  const out = { posts: ids.length, only_in_one: [...a.keys(), ...b.keys()].filter((id) => !(a.has(id) && b.has(id))), facets: {}, adjudicate: [] }
  for (const f of LIST_FACETS) {
    const pairs = []
    for (const id of ids) {
      const x = new Set(a.get(id)[f]), y = new Set(b.get(id)[f])
      for (const v of new Set([...x, ...y])) pairs.push([x.has(v), y.has(v)])
    }
    out.facets[f] = { kappa: cohensKappa(pairs), agreement: pairs.length ? pairs.filter(([p, q]) => p === q).length / pairs.length : null, decisions: pairs.length }
  }
  const prim = ids.map((id) => [a.get(id).purpose_primary ?? 'none', b.get(id).purpose_primary ?? 'none'])
  out.facets.purpose_primary = { kappa: cohensKappa(prim), agreement: prim.length ? prim.filter(([p, q]) => p === q).length / prim.length : null, decisions: prim.length }
  const el = ids.map((id) => [a.get(id).eligible, b.get(id).eligible])
  out.facets.eligible = { kappa: cohensKappa(el), agreement: el.length ? el.filter(([p, q]) => p === q).length / el.length : null, decisions: el.length }
  const jac = ids.map((id) => {
    const x = new Set(a.get(id).topics), y = new Set(b.get(id).topics)
    const u = new Set([...x, ...y]).size
    return u === 0 ? 1 : [...x].filter((v) => y.has(v)).length / u
  })
  out.topic_jaccard_mean = jac.length ? Math.round((jac.reduce((s, v) => s + v, 0) / jac.length) * 1000) / 1000 : null
  for (const id of ids) {
    const x = a.get(id), y = b.get(id)
    const diff = [...LIST_FACETS, 'purpose_primary', 'eligible', 'sensitive_explicit'].filter((f) => JSON.stringify(x[f]) !== JSON.stringify(y[f]))
    if (diff.length) out.adjudicate.push({ id, facets: diff })
  }
  return out
}
