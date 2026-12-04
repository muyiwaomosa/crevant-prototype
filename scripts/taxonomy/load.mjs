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
// Release tx-0.2 and later (founder direction of Dec 3; branch
// claude/ext-doc-taxonomy) keep every cross-layer relation in a top-level
// "mappings" list ({from, relation, to, strength, context, status, ...}) and
// each topic's life areas in "dimensions". The loader reads both. Because
// taxonomy.mappings (20270104000000) has no review status yet, a mapping that
// is pending_human_review or retired is WITHHELD from the payload's mappings
// (it would otherwise become live with the version) and listed instead in
// source.withheld_mappings, so the draft still records it. The extra mapping
// fields (strength, context, status, sensitivity) travel in the payload;
// load_version ignores them until the schema has a place for them (doc 03,
// section 10). A folder holding more than one release loads only the newest,
// or the one named with --release.
//
// With 20270108000000 (stream A2) the database has that place: load_version
// stores strength, context, status (as the review status) and the other
// fields, and also loads source.withheld_mappings with their status, so a
// pending or retired mapping is recorded but never served (members and the
// server read only proposed_active and reviewed active mappings). An
// aspiration's intention_type (in attributes) is validated here: overcome,
// improve, achieve or explore, on goals only.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const DEFAULT_DIR = join(ROOT, 'docs', 'sp-mvp-ext-001', 'taxonomy')

const ID = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/
const STATUSES = ['active', 'proposed', 'deprecated']
const SENSITIVITIES = ['standard', 'elevated', 'high']
export const INTENTION_TYPES = ['overcome', 'improve', 'achieve', 'explore']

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
  problems: { kind: 'problem' },
  outcomes: { kind: 'outcome', relations: { capabilities: 'needs' } },
  capabilities: { kind: 'capability', relations: { topics: 'maps_to' } },
  // content-taxonomy
  interests: { kind: 'interest' },
  topics: { kind: 'topic', parent: 'interest', relations: { dimensions: 'in_dimension' } },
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
export const NOT_NODES = new Set(['examples', 'provenance_fields', 'rules', 'creator_subject_rules', 'coverage_requirements', 'safety_boundaries', 'distinct_labels'])
// Mapping statuses (tx-0.2): which become part of a loaded version, which are withheld.
export const LOADED_MAPPING_STATUSES = ['active', 'proposed_active']
export const WITHHELD_MAPPING_STATUSES = ['pending_human_review', 'retired']
// Extra mapping fields carried in the payload (ignored by load_version until the schema stores them).
const MAPPING_FIELDS = ['strength', 'context', 'status', 'sensitivity', 'review', 'review_reason', 'introduced_in']
const CORE = new Set(['id', 'label', 'member_label', 'description', 'synonyms', 'sensitivity', 'status', 'merged_into', 'replaced_by',
  'sort_order', 'legacy_slug'])

const sha256 = (text) => createHash('sha256').update(text).digest('hex')
const asList = (v) => (v === null || v === undefined ? [] : Array.isArray(v) ? v : [v])

const releaseKey = (r) => String(r).replace(/^[^0-9]*/, '').split(/[.-]/).map((x) => Number.parseInt(x, 10) || 0)
const newer = (a, b) => {
  const x = releaseKey(a)
  const y = releaseKey(b)
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0)
  return false
}

/**
 * The seed files to read: the *.json files of a directory, or the files given.
 * A directory holding several releases (the v0.1 seeds are kept beside v0.2)
 * yields only the files of the newest release, or of opts.release. Files given
 * by name are always read as given.
 */
export function seedFiles(paths, opts = {}) {
  const out = []
  for (const p of paths.length ? paths : [DEFAULT_DIR]) {
    if (statSync(p).isDirectory()) {
      const files = readdirSync(p).sort().filter((f) => f.endsWith('.json')).map((f) => join(p, f))
      const byRelease = new Map()
      for (const f of files) {
        let r = null
        try { r = JSON.parse(readFileSync(f, 'utf8'))?.release ?? null } catch { r = null }
        if (!byRelease.has(r)) byRelease.set(r, [])
        byRelease.get(r).push(f)
      }
      const releases = [...byRelease.keys()].filter((r) => typeof r === 'string')
      if (releases.length <= 1 && !opts.release) { out.push(...files); continue }
      const pick = opts.release ?? releases.reduce((a, b) => (newer(b, a) ? b : a))
      // Files without a readable release stay in, so the payload reports them.
      out.push(...(byRelease.get(pick) ?? []), ...(byRelease.get(null) ?? []))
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
      if (key === 'mappings') {
        list.forEach((m, i) => {
          if (!m || typeof m !== 'object' || Array.isArray(m)) { errors.push(`${name} mappings[${i}]: not an object`); return }
          if (typeof m.relation !== 'string' || !/^[a-z][a-z_]{1,39}$/.test(m.relation)) { errors.push(`${name} mappings[${i}]: bad relation ${JSON.stringify(m.relation)}`); return }
          const extra = Object.fromEntries(MAPPING_FIELDS.filter((f) => m[f] !== undefined).map((f) => [f, m[f]]))
          const status = m.status ?? 'active'
          if (![...LOADED_MAPPING_STATUSES, ...WITHHELD_MAPPING_STATUSES].includes(status)) errors.push(`${name} mappings[${i}]: unknown status ${JSON.stringify(status)}`)
          pending.push({ from: m.from, relation: m.relation, to: m.to, field: 'mappings', extra, withheld: WITHHELD_MAPPING_STATUSES.includes(status) })
        })
        continue
      }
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
        // tx-0.2: an aspiration's internal intention type, kept in attributes (20270108000000 also stores it apart).
        if (n.intention_type !== undefined && n.intention_type !== null) {
          if (spec.kind !== 'focus_area') errors.push(`${n.id}: only an aspiration (goal) has an intention type`)
          else if (!INTENTION_TYPES.includes(n.intention_type)) errors.push(`${n.id}: unknown intention type ${JSON.stringify(n.intention_type)}`)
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
        nodes.push(node)
        byId.set(n.id, node)
        if (node.parent !== null && typeof node.parent !== 'string') errors.push(`${n.id}: ${spec.parent} must be one id`)
        for (const [field, relation] of Object.entries(spec.relations ?? {})) {
          for (const to of asList(n[field])) pending.push({ from: n.id, relation, to, field })
        }
      })
    }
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
  const withheld = []
  const seen = new Set()
  for (const m of pending) {
    if (m.field === 'mappings' && (typeof m.from !== 'string' || !byId.has(m.from))) { errors.push(`mappings: ${JSON.stringify(m.from)} does not resolve`); continue }
    if (typeof m.to !== 'string') { errors.push(`${m.from}: ${m.field} must name ids`); continue }
    if (!byId.has(m.to)) { errors.push(`${m.from}: ${m.field} ${m.to} does not resolve`); continue }
    const k = `${m.from} ${m.relation} ${m.to}`
    if (seen.has(k) || m.from === m.to) continue
    seen.add(k)
    if (m.withheld) withheld.push({ from: m.from, relation: m.relation, to: m.to, ...m.extra })
    else mappings.push({ from: m.from, relation: m.relation, to: m.to, ...(m.extra ?? {}) })
  }
  if (withheld.length) {
    source.withheld_mappings = withheld
    warnings.push(`${withheld.length} mapping(s) pending human review or retired are withheld from the version's mappings (kept in source.withheld_mappings)`)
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
  const li = args.indexOf('--release')
  const release = li >= 0 ? args[li + 1] : undefined
  const paths = args.filter((a, i) => a !== '--sql' && a !== '--reason' && a !== '--release' && !(ri >= 0 && i === ri + 1) && !(li >= 0 && i === li + 1))
  if (sql && reason.trim().length < 3) {
    return { code: 2, err: 'usage: node scripts/taxonomy/load.mjs --sql --reason "why this release is loaded" [dir-or-files...]\n' }
  }
  let docs
  try {
    docs = seedFiles(paths, { release }).map((f) => ({ name: basename(f), text: readFileSync(f, 'utf8') }))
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
  // exitCode, never process.exit(): stdout to a pipe is written asynchronously,
  // and exiting at once cut the payload (about 312 KB for tx-0.2) at the
  // 65,536-byte pipe buffer. Node exits on its own once the write has drained.
  process.exitCode = r.code
  // A reader that stops early (| head) is not a crash: report it and fail.
  process.stdout.on('error', (e) => {
    process.stderr.write(`error: cannot write the output: ${e.code ?? e.message}\n`)
    process.exitCode = 1
  })
  if (r.err) process.stderr.write(r.err)
  if (r.out) process.stdout.write(r.out)
}
