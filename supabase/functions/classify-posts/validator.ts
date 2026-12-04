// classify-posts: the pure part (SP-MVP-EXT-001 WP3, foundations, switched off).
// No network, no database, no Deno or Node APIs: it runs unchanged in the Edge
// Function and in Vitest (validator.test.ts).
//
// It turns a provider's raw reply into what the database may store: every
// label is checked against the ACTIVE taxonomy snapshot it is given (an
// injectable allowed-id set), unknown ids are never kept and send the post to
// review, and a calibrated confidence (measured on a labelled set, never the
// model's own say-so) decides accept, review or discard. The database checks
// the ids again (svc_classify_complete). Design: docs/sp-mvp-ext-001/
// 05-AI-CONTENT-INTELLIGENCE.md, appendices B and C, generalised so the
// facet lists come from the taxonomy (stream A) rather than fixed enums.

export type ContentType = 'text' | 'photo_caption' | 'video_caption'
export type Evidence = 'explicit' | 'implied' | 'weak'
// 'outcome' and 'capability' are DIRECT classifications (the classifier says the post itself
// supports them, from the controlled list): stored as labels, distinct from the taxonomy-derived
// candidates (intel.derived_candidates, 20270109000000), which are computed on read and never
// stored or treated as a statement that the post addresses an outcome.
export type Facet = 'topic' | 'purpose' | 'problem' | 'outcome' | 'capability' | 'perspective'
export type ListFacet = Exclude<Facet, 'purpose'>
export type AdviceArea = 'none' | 'health' | 'finance' | 'relationships' | 'legal' | 'other'
export type Decision = 'accepted' | 'needs_review' | 'unclassified'

export const CONTENT_TYPES: readonly ContentType[] = ['text', 'photo_caption', 'video_caption']
export const EVIDENCE: readonly Evidence[] = ['explicit', 'implied', 'weak']
export const ADVICE: readonly AdviceArea[] = ['none', 'health', 'finance', 'relationships', 'legal', 'other']
export const ID = /^[a-z][a-z0-9_]{0,40}(\.[a-z0-9_]{1,40}){0,3}$/
const VERSION = /^[a-z0-9][a-z0-9.-]{0,31}$/

/** The active taxonomy: the allowed ids per facet, injected for each run. */
export interface TaxonomySnapshot {
  version: string
  facets: Record<Facet, ReadonlySet<string>>
  /** Ids that are only ever accepted on explicit evidence (health, faith, family, money hardship...). */
  sensitive: ReadonlySet<string>
  /** problem or outcome id -> the topic ids it may accompany (HM-02). Absent: allowed with any topic. */
  allowedWithTopics: ReadonlyMap<string, ReadonlySet<string>>
  /** Optional words per id, used only by the deterministic stub provider. */
  keywords: ReadonlyMap<string, readonly string[]>
}

const FACETS: readonly Facet[] = ['topic', 'purpose', 'problem', 'outcome', 'capability', 'perspective']
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && ID.test(x)) : [])

/**
 * Reads a snapshot in the shape of taxonomy.classifier_snapshot() (the
 * integration contract in 20270105000000) or of the bundled test seed.
 * Returns null for anything malformed: the worker then classifies nothing.
 */
export function parseSnapshot(raw: unknown): TaxonomySnapshot | null {
  if (!isObj(raw) || typeof raw.version !== 'string' || !VERSION.test(raw.version) || !isObj(raw.facets)) return null
  const facets = {} as Record<Facet, ReadonlySet<string>>
  for (const f of FACETS) facets[f] = new Set(ids((raw.facets as Record<string, unknown>)[f]))
  if (facets.topic.size === 0) return null
  const allowed = new Map<string, ReadonlySet<string>>()
  if (isObj(raw.allowed_with_topics)) for (const [k, v] of Object.entries(raw.allowed_with_topics)) if (ID.test(k)) allowed.set(k, new Set(ids(v)))
  const keywords = new Map<string, readonly string[]>()
  if (isObj(raw.keywords))
    for (const [k, v] of Object.entries(raw.keywords))
      if (ID.test(k) && Array.isArray(v)) keywords.set(k, v.filter((w): w is string => typeof w === 'string' && w.length > 0 && w.length <= 60))
  return { version: raw.version, facets, sensitive: new Set(ids(raw.sensitive)), allowedWithTopics: allowed, keywords }
}

/** Calibrated precision per "content type:facet:evidence"; "*" matches any content type or facet. */
export type Calibration = Readonly<Record<string, number>>
export function calibrated(cal: Calibration, t: ContentType, f: Facet, e: Evidence): number {
  for (const k of [`${t}:${f}:${e}`, `*:${f}:${e}`, `${t}:*:${e}`, `*:*:${e}`]) {
    const v = cal[k]
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1) return v
  }
  return 0
}

export interface Thresholds {
  /** At or above: accepted. */
  accept: number
  /** At or above (and below accept): kept, sent to review. Below: discarded, never stored. */
  review: number
}

/** The threshold rule. Thresholds that make no sense discard everything (never accept by accident). */
export function decide(confidence: number, t: Thresholds): Decision {
  if (!(t.review > 0 && t.review < t.accept && t.accept <= 1)) return 'unclassified'
  return confidence >= t.accept ? 'accepted' : confidence >= t.review ? 'needs_review' : 'unclassified'
}

export const LIMITS: Record<ListFacet, number> = { topic: 3, problem: 2, outcome: 2, capability: 2, perspective: 2 }
const LIST_KEYS: Record<ListFacet, string> = { topic: 'topics', problem: 'problems', outcome: 'outcomes', capability: 'capabilities', perspective: 'perspectives' }
export const TOP_KEYS = ['taxonomy_version', 'no_topic_fits', 'topics', 'problems', 'outcomes', 'capabilities', 'perspectives',
  'purpose_primary', 'purpose_secondary', 'advice_area'] as const
/** Keys a reply may leave out (an older prompt version had no capabilities): read as an empty list. */
const OPTIONAL_KEYS: readonly string[] = ['capabilities']
const LIST_FACETS: readonly ListFacet[] = ['topic', 'problem', 'outcome', 'capability', 'perspective']

export interface ValidLabel { facet: Facet; id: string; evidence: Evidence; confidence: number; decision: Decision; role: 'primary' | 'secondary' | null }
export interface ValidClassification {
  taxonomyVersion: string
  /** Only accepted or needs_review labels: discarded ones are never stored. */
  labels: ValidLabel[]
  adviceArea: AdviceArea
  decision: Decision
  reasons: string[]
}
export type ValidationResult = { ok: true; value: ValidClassification } | { ok: false; error: string }

const oneOf = <T extends string>(v: unknown, set: readonly T[]): v is T => typeof v === 'string' && (set as readonly string[]).includes(v)
const onlyKeys = (o: Record<string, unknown>, keys: readonly string[]) => Object.keys(o).every((k) => keys.includes(k))

/**
 * Validates the raw provider text. Never throws. Not JSON, extra keys, a
 * wrong taxonomy version or a wrong shape is a failure (the worker retries
 * once, then stores "unclassified"). Unknown ids are dropped and force review.
 */
export function validateClassification(raw: string, tax: TaxonomySnapshot, contentType: ContentType, calibration: Calibration, thresholds: Thresholds): ValidationResult {
  if (typeof raw !== 'string' || raw.length > 8_000) return { ok: false, error: 'too_long' }
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return { ok: false, error: 'not_json' }
  }
  if (!isObj(data) || !onlyKeys(data, TOP_KEYS)) return { ok: false, error: 'bad_shape' }
  // A list the taxonomy offers nothing for is left out of the schema (outputSchema), and capabilities
  // are absent from older prompt versions: either reads as an empty list.
  for (const f of LIST_FACETS) if (!(LIST_KEYS[f] in data) && (tax.facets[f].size === 0 || OPTIONAL_KEYS.includes(LIST_KEYS[f]))) data[LIST_KEYS[f]] = []
  if (TOP_KEYS.some((k) => !(k in data))) return { ok: false, error: 'bad_shape' }
  if (data.taxonomy_version !== tax.version) return { ok: false, error: 'wrong_taxonomy_version' }
  if (typeof data.no_topic_fits !== 'boolean' || !oneOf(data.advice_area, ADVICE)) return { ok: false, error: 'bad_shape' }
  const reasons: string[] = []
  const labels: ValidLabel[] = []
  let forceReview = false
  const note = (r: string) => { if (!reasons.includes(r)) reasons.push(r) }

  const readList = (facet: ListFacet): boolean => {
    const list = (data as Record<string, unknown>)[LIST_KEYS[facet]]
    if (!Array.isArray(list)) return false
    const seen = new Set<string>()
    for (const item of list) {
      if (!isObj(item) || !onlyKeys(item, ['id', 'evidence']) || typeof item.id !== 'string' || !oneOf(item.evidence, EVIDENCE)) return false
      if (!ID.test(item.id) || !tax.facets[facet].has(item.id)) {
        // Never stored. It means the model strayed (or was steered): a person looks.
        note(`unknown_${facet}_id`)
        forceReview = true
        continue
      }
      if (seen.has(item.id)) continue
      if (seen.size >= LIMITS[facet]) {
        note(`too_many_${facet}s`)
        break
      }
      seen.add(item.id)
      let confidence = calibrated(calibration, contentType, facet, item.evidence)
      if (tax.sensitive.has(item.id) && item.evidence !== 'explicit') {
        confidence = 0 // sensitive ids only on explicit evidence: never inferred
        note('sensitive_needs_explicit')
      }
      labels.push({ facet, id: item.id, evidence: item.evidence, confidence, decision: decide(confidence, thresholds), role: null })
    }
    return true
  }
  for (const f of ['topic', 'problem', 'outcome', 'capability', 'perspective'] as const) if (!readList(f)) return { ok: false, error: 'bad_shape' }

  // Problems, outcomes and capabilities are only kept beside a topic they are mapped to (HM-02).
  // A direct outcome or capability is the classifier's statement about the CONTENT, from the
  // controlled list; a topic alone never implies one (that is a derived candidate, never stored).
  const keptTopics = new Set(labels.filter((l) => l.facet === 'topic' && l.decision !== 'unclassified').map((l) => l.id))
  for (const l of labels) {
    if (l.facet !== 'problem' && l.facet !== 'outcome' && l.facet !== 'capability') continue
    const allowed = tax.allowedWithTopics.get(l.id)
    const ok = allowed ? [...allowed].some((t) => keptTopics.has(t)) : keptTopics.size > 0
    if (!ok) {
      l.decision = 'unclassified'
      note(`${l.facet}_without_mapped_topic`)
    }
  }

  const anyTopic = labels.some((l) => l.facet === 'topic')
  if (data.no_topic_fits && anyTopic) {
    forceReview = true
    note('no_topic_fits_but_topics_given')
  }

  // Purpose: one primary (or "unclear") and an optional different secondary.
  const purposes = [...tax.facets.purpose]
  if (data.purpose_primary !== 'unclear') {
    if (typeof data.purpose_primary !== 'string' || !ID.test(data.purpose_primary)) return { ok: false, error: 'bad_shape' }
    if (!tax.facets.purpose.has(data.purpose_primary)) {
      note('unknown_purpose_id')
      forceReview = true
    } else {
      const c = calibrated(calibration, contentType, 'purpose', 'implied')
      labels.push({ facet: 'purpose', id: data.purpose_primary, evidence: 'implied', confidence: c, decision: decide(c, thresholds), role: 'primary' })
    }
  }
  if (data.purpose_secondary !== 'none') {
    if (typeof data.purpose_secondary !== 'string' || !ID.test(data.purpose_secondary)) return { ok: false, error: 'bad_shape' }
    const primary = labels.find((l) => l.role === 'primary')
    if (!purposes.includes(data.purpose_secondary)) {
      note('unknown_purpose_id')
      forceReview = true
    } else if (primary && primary.id !== data.purpose_secondary) {
      const c = calibrated(calibration, contentType, 'purpose', 'weak')
      labels.push({ facet: 'purpose', id: data.purpose_secondary, evidence: 'weak', confidence: c, decision: decide(c, thresholds), role: 'secondary' })
    }
  }

  const content = labels.filter((l) => l.facet !== 'purpose')
  const anyAccepted = content.some((l) => l.decision === 'accepted')
  const anyReview = content.some((l) => l.decision === 'needs_review')
  const decision: Decision = forceReview && (anyAccepted || anyReview || labels.some((l) => l.decision !== 'unclassified'))
    ? 'needs_review'
    : anyAccepted ? 'accepted' : anyReview ? 'needs_review' : 'unclassified'
  if (decision === 'unclassified') note(forceReview ? 'nothing_valid' : anyTopic ? 'below_threshold' : 'no_topic')
  if (data.advice_area !== 'none') note(`advice_${data.advice_area}`)
  // While a post is in review, nothing of it counts as accepted.
  if (decision === 'needs_review') for (const l of labels) if (l.decision === 'accepted') l.decision = 'needs_review'

  return {
    ok: true,
    value: {
      taxonomyVersion: tax.version,
      labels: decision === 'unclassified' ? [] : labels.filter((l) => l.decision !== 'unclassified'),
      adviceArea: data.advice_area,
      decision,
      reasons,
    },
  }
}

/** The output JSON schema for a provider with structured output (Appendix B, ids from the snapshot). */
export function outputSchema(tax: TaxonomySnapshot): Record<string, unknown> {
  const list = (facet: ListFacet) => ({
    type: 'array',
    items: {
      type: 'object', additionalProperties: false, required: ['id', 'evidence'],
      properties: { id: { type: 'string', enum: [...tax.facets[facet]].sort() }, evidence: { type: 'string', enum: [...EVIDENCE] } },
    },
  })
  // A facet the taxonomy offers nothing for (outcomes and capabilities while classification_outcomes
  // is off) is left out entirely: an empty enum is not a valid schema, and the validator reads it as [].
  const empty = new Set(LIST_FACETS.filter((f) => tax.facets[f].size === 0).map((f) => LIST_KEYS[f]))
  const purposes = [...tax.facets.purpose].sort()
  return {
    type: 'object',
    additionalProperties: false,
    required: TOP_KEYS.filter((k) => !empty.has(k)),
    properties: Object.fromEntries(Object.entries({
      taxonomy_version: { type: 'string', enum: [tax.version] },
      no_topic_fits: { type: 'boolean' },
      topics: list('topic'),
      problems: list('problem'),
      outcomes: list('outcome'),
      capabilities: list('capability'),
      perspectives: list('perspective'),
      purpose_primary: { type: 'string', enum: [...purposes, 'unclear'] },
      purpose_secondary: { type: 'string', enum: [...purposes, 'none'] },
      advice_area: { type: 'string', enum: [...ADVICE] },
    }).filter(([k]) => !empty.has(k))),
  }
}

/**
 * The distinct words of a text (NFKC, lower case; emoji, symbols and
 * punctuation dropped). Mirrors intel.words() in 20270105000000.
 */
export function words(s: string): Set<string> {
  return new Set(s.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu) ?? [])
}

/**
 * Material edit (doc 05 section 7): word sets differ by more than 20 percent
 * (Jaccard below 0.8), or words were added to a post that had at most three.
 * Mirrors intel.is_material_edit() (same test vectors in tests-local/520).
 */
export function isMaterialEdit(before: string, after: string): boolean {
  const a = words(before)
  const b = words(after)
  if (a.size === 0 && b.size === 0) return false
  if (a.size <= 3 && b.size > a.size) return true
  let inter = 0
  for (const w of a) if (b.has(w)) inter++
  const union = a.size + b.size - inter
  return union > 0 && inter / union < 0.8
}
