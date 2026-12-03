#!/usr/bin/env node
// Turns the taxonomy seeds (SP-MVP-EXT-001, docs/sp-mvp-ext-001/taxonomy:
// content-taxonomy.*.json and needs-matrix.*.json) into the one payload the
// database loads as a draft version (20270104000000_taxonomy_foundation.sql):
//
//   node scripts/taxonomy/load.mjs [dir-or-files...]               the payload (JSON) for
//                                                                    public.app_founder_taxonomy_load(p_payload, p_reason)
//   node scripts/taxonomy/load.mjs --sql --reason "why" [dir...]   one SQL statement for the
//                                                                    SQL editor (taxonomy.load_version, as postgres)
//
// FOUNDATIONS ONLY: loading creates a DRAFT; nothing reads a draft. The
// founder activates a version only after approving its content (EXT-D01).
//
// Tolerant by design, because the seeds are still being extended: every
// known list becomes nodes of one kind; any field the loader does not map is
// kept in the node's attributes; lists it does not know are reported on
// stderr and skipped (never guessed). It refuses (exit 1, every problem
// listed) on what the database would refuse anyway: a malformed or duplicate
// id, a parent or relation that does not resolve, an unknown status or
// sensitivity, or seeds of different releases.
//
// Needs Matrix v0.2 (20270108000000), read when present and never required,
// so v0.1 seeds load unchanged: an aspiration's (focus area's) internal
// intention_type (overcome, improve, achieve or explore; aspirations only);
// "aspirations" as another name for the "goals" list; a relation given as an
// object ({ id, strength, context, review_status, sensitivity }) instead of
// an id; and top-level "mappings" (or "*_mappings") lists of
// { from, relation, to, strength, context, review_status, sensitivity }.
// A seed never makes a mapping active: only a recorded human review does
// (taxonomy.review_mapping), so "active" is loaded as proposed_active, and a
// high-sensitivity mapping (marked high, or touching a high node) as
// pending_human_review, each with a warning. The same mapping given twice
// with different attributes is refused; given twice the same, it is loaded
// once with a warning.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const DEFAULT_DIR = join(ROOT, 'docs', 'sp-mvp-ext-001', 'taxonomy')

const ID = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/
const STATUSES = ['active', 'proposed', 'deprecated']
const SENSITIVITIES = ['standard', 'elevated', 'high']
const INTENTIONS = ['overcome', 'improve', 'achieve', 'explore']
const STRENGTHS = ['strong', 'moderate', 'weak']
const REVIEWS = ['proposed_active', 'pending_human_review', 'active', 'retired']
const RELATION = /^[a-z][a-z_]{1,39}$/
const CONTEXT_LISTS = ['requires_any', 'requires_all', 'excludes_any']

/**
 * Which list holds which kind of node. parent: the field naming the parent
 * node. relations: field (one id or a list) -> relation name of the mapping.
 * label / description: fields to fall back on when the node has no label or
 * description of its own.
 */
export const LISTS = {
  // needs-matrix
  dimensions: { kind: 'dimension', relations: { explore_topics: 'explores' }, description: ['member_prompt'] },
  domains: { kind: 'domain', parent: 'dimension' },
  goals: { kind: 'focus_area', parent: 'domain', relations: { problem: 'addresses', outcome: 'leads_to' }, label: ['member_label'] },
  // v0.2's name for the same list (an aspiration is a focus area).
  aspirations: { kind: 'focus_area', parent: 'domain', relations: { problem: 'addresses', outcome: 'leads_to' }, label: ['member_label'] },
  problems: { kind: 'problem' },
  outcomes: { kind: 'outcome', relations: { capabilities: 'needs' } },
  capabilities: { kind: 'capability', relations: { topics: 'maps_to' } },
  // content-taxonomy
  interests: { kind: 'interest' },
  topics: { kind: 'topic', parent: 'interest' },
  purposes: { kind: 'purpose' },
  formats: { kind: 'format' },
  perspectives: { kind: 'perspective', description: ['evidence_required'] },
  // creator intelligence (CR-02 to CR-06)
  intents: { kind: 'intent', relations: { questions: 'asks' }, description: ['member_help'] },
  sharing_intents: { kind: 'sharing_intent', relations: { purposes: 'serves' } },
  creator_backgrounds: { kind: 'background_type', relations: { related_perspective: 'relates_to' } },
  questions: { kind: 'question', label: ['prompt'] },
}
// Lists that are not nodes (documentation, worked examples, rules in words).
export const NOT_NODES = new Set(['examples', 'provenance_fields', 'rules', 'creator_subject_rules'])
const CORE = new Set(['id', 'label', 'member_label', 'description', 'synonyms', 'sensitivity', 'status', 'merged_into', 'replaced_by',
  'sort_order', 'legacy_slug', 'intention_type'])
const MAPPING_FIELDS = new Set(['id', 'to', 'from', 'relation', 'strength', 'context', 'context_condition', 'review_status', 'sensitivity', 'note'])

const sha256 = (text) => createHash('sha256').update(text).digest('hex')
const asList = (v) => (v === null || v === undefined ? [] : Array.isArray(v) ? v : [v])
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

/**
 * A mapping's v0.2 attributes as given ({} for a v0.1 mapping), or the
 * problems with them. Context node ids are resolved later.
 */
function mappingAttributes(m, where) {
  const problems = []
  const attrs = {}
  for (const k of Object.keys(m)) if (!MAPPING_FIELDS.has(k)) problems.push(`${where}: unknown mapping field "${k}"`)
  if (m.strength !== undefined && m.strength !== null) {
    if (STRENGTHS.includes(m.strength)) attrs.strength = m.strength
    else problems.push(`${where}: unknown strength ${JSON.stringify(m.strength)}`)
  }
  const context = m.context ?? m.context_condition
  if (context !== undefined && context !== null) {
    const ok = isObject(context) && Object.keys(context).length > 0 && Object.entries(context).every(([k, v]) =>
      k === 'note' ? typeof v === 'string' && v.length >= 1 && v.length <= 300
        : CONTEXT_LISTS.includes(k) && Array.isArray(v) && v.length >= 1 && v.length <= 50 && v.every((x) => typeof x === 'string' && ID.test(x)))
    if (ok) attrs.context = context
    else problems.push(`${where}: a context is requires_any, requires_all or excludes_any (1 to 50 ids each) and an optional note`)
  }
  if (m.sensitivity !== undefined && m.sensitivity !== null) {
    if (!SENSITIVITIES.includes(m.sensitivity)) problems.push(`${where}: unknown sensitivity ${JSON.stringify(m.sensitivity)}`)
    else if (m.sensitivity === 'high') attrs.sensitivity = 'high'
  }
  if (m.review_status !== undefined && m.review_status !== null) {
    if (REVIEWS.includes(m.review_status)) attrs.review_status = m.review_status
    else problems.push(`${where}: unknown review status ${JSON.stringify(m.review_status)}`)
  }
  return { attrs, problems }
}

/** The seed files to read: every *.json in a directory, or the files given. */
export function seedFiles(paths) {
  const out = []
  for (const p of paths.length ? paths : [DEFAULT_DIR]) {
    if (statSync(p).isDirectory()) {
      for (const f of readdirSync(p).sort()) if (f.endsWith('.json')) out.push(join(p, f))
    } else out.push(p)
  }
  return out
}

/**
 * The payload for one release from parsed seed documents ([{ name, text }]).
 * Returns { payload, errors, warnings }; the payload is only usable when
 * errors is empty.
 */
export function buildPayload(docs) {
  const errors = []
  const warnings = []
  const nodes = []
  const byId = new Map()
  const pending = []
  const releases = new Set()
  const source = { files: [] }
  const mappingLists = []

  for (const { name, text } of docs) {
    let doc
    try {
      doc = JSON.parse(text)
    } catch (e) {
      errors.push(`${name}: not valid JSON (${e.message})`)
      continue
    }
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
      errors.push(`${name}: not a JSON object`)
      continue
    }
    if (typeof doc.release === 'string') releases.add(doc.release)
    else errors.push(`${name}: no release`)
    source.files.push({ name, kind: doc.kind ?? null, version: doc.version ?? null, release: doc.release ?? null, status: doc.status ?? null, sha256: sha256(text) })

    for (const [key, list] of Object.entries(doc)) {
      if (!Array.isArray(list)) continue
      if (key === 'mappings' || key.endsWith('_mappings')) { mappingLists.push({ name, list }); continue }
      const spec = LISTS[key]
      if (!spec) {
        if (!NOT_NODES.has(key) && list.some((x) => x && typeof x === 'object' && typeof x.id === 'string')) {
          warnings.push(`${name}: list "${key}" (${list.length} entries) is not a known kind of node; skipped`)
        }
        continue
      }
      list.forEach((n, i) => {
        const where = `${name} ${key}[${i}]`
        if (!n || typeof n !== 'object' || Array.isArray(n)) { errors.push(`${where}: not an object`); return }
        if (typeof n.id !== 'string' || !ID.test(n.id) || n.id.length > 120) { errors.push(`${where}: bad id ${JSON.stringify(n.id)}`); return }
        if (byId.has(n.id)) { errors.push(`${n.id}: duplicate id`); return }
        const status = n.status ?? 'active'
        if (!STATUSES.includes(status)) errors.push(`${n.id}: unknown status ${JSON.stringify(status)}`)
        const sensitivity = n.sensitivity ?? 'standard'
        if (!SENSITIVITIES.includes(sensitivity)) errors.push(`${n.id}: unknown sensitivity ${JSON.stringify(sensitivity)}`)
        const label = [n.label, ...(spec.label ?? []).map((f) => n[f])].find((v) => typeof v === 'string' && v.trim())
        if (!label) errors.push(`${n.id}: no label`)
        const description = [n.description, ...(spec.description ?? []).map((f) => n[f])].find((v) => typeof v === 'string' && v.trim()) ?? null
        const synonyms = asList(n.synonyms)
        if (synonyms.some((s) => typeof s !== 'string')) errors.push(`${n.id}: synonyms must be words`)
        const used = new Set([...CORE, ...(spec.parent ? [spec.parent] : []), ...Object.keys(spec.relations ?? {}), ...(spec.label ?? []), ...(spec.description ?? [])])
        const attributes = {}
        for (const [k, v] of Object.entries(n)) if (!used.has(k)) attributes[k] = v
        // A field used as a fallback label or description is kept too, so nothing is lost.
        for (const f of [...(spec.label ?? []), ...(spec.description ?? [])]) if (n[f] !== undefined && f !== 'member_label') attributes[f] = n[f]
        if (n.intention_type !== undefined && n.intention_type !== null) {
          if (spec.kind !== 'focus_area') errors.push(`${n.id}: only an aspiration (focus area) has an intention type`)
          else if (!INTENTIONS.includes(n.intention_type)) errors.push(`${n.id}: unknown intention type ${JSON.stringify(n.intention_type)}`)
        }
        const mergedInto = n.merged_into ?? (status === 'deprecated' ? n.replaced_by ?? null : null)
        const node = {
          id: n.id,
          kind: spec.kind,
          parent: spec.parent ? n[spec.parent] ?? null : null,
          label: label ?? null,
          member_label: typeof n.member_label === 'string' && n.member_label.trim() ? n.member_label : null,
          description,
          synonyms: synonyms.filter((s) => typeof s === 'string'),
          sensitivity,
          status,
          merged_into: mergedInto,
          legacy_slug: typeof n.legacy_slug === 'string' ? n.legacy_slug : null,
          sort_order: Number.isInteger(n.sort_order) ? n.sort_order : null,
          attributes,
        }
        if (typeof n.intention_type === 'string') node.intention_type = n.intention_type
        nodes.push(node)
        byId.set(n.id, node)
        if (node.parent !== null && typeof node.parent !== 'string') errors.push(`${n.id}: ${spec.parent} must be one id`)
        for (const [field, relation] of Object.entries(spec.relations ?? {})) {
          asList(n[field]).forEach((to, j) => {
            if (!isObject(to)) { pending.push({ from: n.id, relation, to, field, attrs: {} }); return }
            const { attrs, problems } = mappingAttributes(to, `${n.id} ${field}[${j}]`)
            errors.push(...problems)
            pending.push({ from: n.id, relation, to: to.id ?? to.to, field, attrs })
          })
        }
      })
    }
  }
  // Mappings listed on their own (v0.2), resolved with the inline ones.
  for (const { name, list } of mappingLists) {
    list.forEach((m, i) => {
      const where = `${name} mappings[${i}]`
      if (!isObject(m)) { errors.push(`${where}: not an object`); return }
      if (typeof m.relation !== 'string' || !RELATION.test(m.relation)) { errors.push(`${where}: bad relation ${JSON.stringify(m.relation)}`); return }
      if (typeof m.from !== 'string' || !byId.has(m.from)) { errors.push(`${where}: from ${JSON.stringify(m.from)} does not resolve`); return }
      const { attrs, problems } = mappingAttributes(m, where)
      errors.push(...problems)
      pending.push({ from: m.from, relation: m.relation, to: m.to, field: 'to', attrs })
    })
  }

  if (releases.size > 1) errors.push(`the seeds are of different releases: ${[...releases].sort().join(', ')}`)
  for (const n of nodes) {
    if (typeof n.parent === 'string' && !byId.has(n.parent)) errors.push(`${n.id}: parent ${n.parent} does not resolve`)
    if (n.merged_into !== null) {
      const t = byId.get(n.merged_into)
      if (!t) errors.push(`${n.id}: merged into ${n.merged_into}, which does not resolve`)
      else if (t.kind !== n.kind || t.status === 'deprecated') errors.push(`${n.id}: merged into ${n.merged_into}, which is not a live ${n.kind}`)
    }
    if (n.legacy_slug !== null && n.kind !== 'interest') errors.push(`${n.id}: only an interest maps to a legacy slug`)
  }
  const mappings = []
  const seen = new Map()
  for (const m of pending) {
    if (typeof m.to !== 'string') { errors.push(`${m.from}: ${m.field} must name ids`); continue }
    if (!byId.has(m.to)) { errors.push(`${m.from}: ${m.field} ${m.to} does not resolve`); continue }
    if (m.from === m.to) continue
    const k = `${m.from} ${m.relation} ${m.to}`
    const attrs = { ...m.attrs }
    for (const id of CONTEXT_LISTS.flatMap((l) => attrs.context?.[l] ?? [])) {
      if (!byId.has(id)) errors.push(`${k}: context node ${id} does not resolve`)
    }
    // Only a recorded human review makes a mapping active; high sensitivity waits for one.
    if (attrs.review_status === 'active') {
      warnings.push(`${k}: a seed cannot make a mapping active (a recorded human review does); loaded as proposed_active`)
      attrs.review_status = 'proposed_active'
    }
    const high = attrs.sensitivity === 'high' || byId.get(m.from).sensitivity === 'high' || byId.get(m.to).sensitivity === 'high'
    if (high && attrs.review_status === 'proposed_active') {
      warnings.push(`${k}: high sensitivity; loaded as pending_human_review`)
      attrs.review_status = 'pending_human_review'
    }
    const mapping = { from: m.from, relation: m.relation, to: m.to, ...attrs }
    const fingerprint = JSON.stringify(Object.keys(attrs).sort().map((f) => [f, attrs[f]]))
    if (seen.has(k)) {
      if (seen.get(k) !== fingerprint) errors.push(`${k}: given twice with different attributes`)
      else if (Object.keys(attrs).length) warnings.push(`${k}: given twice; loaded once`)
      continue
    }
    seen.set(k, fingerprint)
    mappings.push(mapping)
  }
  if (nodes.length === 0 && errors.length === 0) errors.push('no nodes found')
  const release = releases.size === 1 ? [...releases][0] : null
  return { payload: { release, source, nodes, mappings }, errors, warnings }
}

/** One SQL statement for the SQL editor (the payload as a dollar-quoted literal). */
export function toSql(payload, reason) {
  const json = JSON.stringify(payload)
  let tag = 'taxonomy'
  while (json.includes(`$${tag}$`) || reason.includes(`$${tag}$`)) tag += '_'
  return `select taxonomy.load_version($${tag}$${json}$${tag}$::jsonb, 'sql-editor', $${tag}$${reason}$${tag}$);\n`
}

export function main(argv) {
  const args = [...argv]
  const sql = args.includes('--sql')
  const ri = args.indexOf('--reason')
  const reason = ri >= 0 ? args[ri + 1] ?? '' : ''
  const paths = args.filter((a, i) => a !== '--sql' && a !== '--reason' && !(ri >= 0 && i === ri + 1))
  if (sql && reason.trim().length < 3) {
    return { code: 2, err: 'usage: node scripts/taxonomy/load.mjs --sql --reason "why this release is loaded" [dir-or-files...]\n' }
  }
  let docs
  try {
    docs = seedFiles(paths).map((f) => ({ name: basename(f), text: readFileSync(f, 'utf8') }))
  } catch (e) {
    return { code: 1, err: `cannot read the seeds: ${e.message}\n` }
  }
  const { payload, errors, warnings } = buildPayload(docs)
  const notes = warnings.map((w) => `warning: ${w}\n`).join('')
  if (errors.length) return { code: 1, err: notes + errors.map((e) => `error: ${e}\n`).join('') }
  return { code: 0, out: sql ? toSql(payload, reason.trim()) : JSON.stringify(payload) + '\n', err: notes }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = main(process.argv.slice(2))
  if (r.err) process.stderr.write(r.err)
  if (r.out) process.stdout.write(r.out)
  process.exit(r.code)
}
