#!/usr/bin/env node
// SP-MVP-EXT-001 round 3, stream T: the mappings of the newest taxonomy
// release that wait for a human reviewer, organised into review batches by
// sensitivity, ambiguity and business impact (founder direction of Dec 3,
// consolidated, section 5; docs/sp-mvp-ext-001/25-TAXONOMY-REVIEW-BATCHES.md).
//
//   node scripts/taxonomy/review-batches.mjs            the batch file (JSON) on stdout
//   node scripts/taxonomy/review-batches.mjs --write    writes docs/sp-mvp-ext-001/taxonomy-review/review-batches.<release>.json
//   node scripts/taxonomy/review-batches.mjs --check    exit 1 when the committed batch file differs from the seeds
//
// PREPARATION ONLY. It approves nothing and changes no review status: every
// mapping listed stays pending_human_review (stored, never served) until a
// reviewer records a decision with public.app_founder_taxonomy_review_mapping
// or, for standard sensitivity only, public.app_taxonomy_delegate_review_mapping
// (20270112000000).
//
// Which mappings are pending is decided exactly as the database decides it on
// load (20270108000000, taxonomy.mapping_defaults): a mapping the seed lists
// as pending_human_review, plus every mapping without a seed status that
// touches a high sensitivity node (the structural relations the loader derives
// from node lists). scripts/db/taxonomy-review-test.sh proves the two agree on
// the real seeds.
//
// With the pilot creator cohort model (taxonomy-review/pilot-cohort.json) the
// file also carries the pilot plan (scripts/taxonomy/coverage.mjs): Discover
// coverage of member priorities with the served mappings only and with each
// batch added, the minimum set of mappings for a meaningful pilot, a tier for
// every mapping (launch dependency with its requirement, pilot follow up, can
// wait) and review packages ranked by coverage gained per review effort,
// adjusted for sensitivity.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { buildPayload, ROOT, seedFiles } from './load.mjs'
import { key, loadCohort, reviewPlan } from './coverage.mjs'

export const OUT_DIR = join(ROOT, 'docs', 'sp-mvp-ext-001', 'taxonomy-review')
const TIER = { standard: 0, elevated: 1, high: 2 }
const maxTier = (...t) => t.reduce((a, b) => (TIER[b] > TIER[a] ? b : a), 'standard')

// Batches, in the order a mapping is tested against them (first match wins).
// route: who decides. Nothing here is a decision.
//   delegate               a delegate reviews one by one, with a recorded reason (standard only)
//   founder_batch          the founder decides the batch in one sitting, one reason per mapping recorded (a delegate may prepare)
//   founder_individual     the founder decides each mapping on its own
//   founder_with_counsel   the founder decides each mapping after counsel's view (special category data)
//   founder_deferred       stays pending until a named product decision is taken; no review now
export const BATCHES = [
  {
    id: 'T-B01', title: 'Problem routes (problem served_by outcome, problem discussed_in topic)',
    route: 'founder_deferred', ambiguity: 'high', business_impact: 'none today (no reader)',
    criteria: 'relation served_by or discussed_in. Problem framing is the most ambiguous layer and every problem node is high sensitivity. Discover does not use problem routes (doc 16, D-8), so approving them changes nothing members see today.',
    note: 'Keep pending until D-8 decides whether problem routes are used at all; then review per problem area with the founder.',
    test: (m) => m.relation === 'served_by' || m.relation === 'discussed_in',
  },
  {
    id: 'T-B02', title: 'Health information near the clinical safety boundary',
    route: 'founder_individual', ambiguity: 'material', business_impact: 'medium',
    criteria: 'declared review reason "close to the clinical safety boundary" (elevated). Ambiguous by nature: general health literacy must never read as personal medical advice (needs matrix safety boundary health.clinical).',
    note: 'Decide each with the advice safety controls (CI-06) in view; retire rather than approve when in doubt.',
    test: (m) => /clinical/i.test(m.review_reason ?? ''),
  },
  {
    id: 'T-B03', title: 'Trust and intimacy, and cultural community (aspiration route)',
    route: 'founder_with_counsel', ambiguity: 'material', business_impact: 'medium',
    criteria: 'an aspiration route mapping (leads_to, needs, maps_to) touching Trust & intimacy, Build trust and closeness, or Connect with my cultural community. Cultural community can reveal ethnic or national origin; intimacy is high sensitivity by the relationships safety boundary.',
    note: 'The Discover precondition is met: since integration 3 (20270112000000) discover.member_targets reaches a consent-required aspiration through a broader life area or domain only with an active consent to that life area. Counsel\'s view on special category data still comes first.',
    test: (m, n) => ['leads_to', 'needs', 'maps_to'].includes(m.relation)
      && [m.from, m.to].some((id) => /intimacy|marriage\.trust|belonging\.culture|cultural/.test(id)),
  },
  {
    id: 'T-B04', title: 'Faith and spiritual growth (aspiration route)',
    route: 'founder_individual', ambiguity: 'low', business_impact: 'high',
    criteria: 'an aspiration route mapping touching faith, spiritual practice or discernment. Religious belief is special category data; the content of each mapping is plain, the sensitivity is not.',
    note: 'Faith posts serve no aspiration until these are decided (doc 04, example 8); they are still found through the Faith interest.',
    test: (m) => ['leads_to', 'needs', 'maps_to'].includes(m.relation) && [m.from, m.to].some((id) => /spiritual|faith|discernment/.test(id)),
  },
  {
    id: 'T-B05', title: 'Money stress, debt and money as a couple (aspiration route)',
    route: 'founder_individual', ambiguity: 'low', business_impact: 'high',
    criteria: 'an aspiration route mapping touching debt, financial teamwork or budgeting under them. Financial hardship is high sensitivity; ads never reach it.',
    note: 'Approving these makes "Pay off debt" and "Get on the same page about money" serve posts (doc 04, example 10 note).',
    test: (m) => ['leads_to', 'needs', 'maps_to'].includes(m.relation) && [m.from, m.to].some((id) => /debt|financial_teamwork|money_together/.test(id)),
  },
  {
    id: 'T-B06', title: 'Emotional wellbeing, support and caregiving (aspiration route)',
    route: 'founder_individual', ambiguity: 'material', business_impact: 'high',
    criteria: 'the remaining aspiration route mappings: emotional balance, feeling supported, resilience, caregiving, asking for support. High sensitivity with the crisis line and signposting rules of doc 09 section 8.',
    note: 'Approve only with the support signposting in place; posts with a self-harm signal are never recommended whatever is decided.',
    test: (m) => ['leads_to', 'needs', 'maps_to'].includes(m.relation),
  },
  {
    id: 'T-B07', title: 'Sensitive life areas: the topics each explores',
    route: 'founder_individual', ambiguity: 'low', business_impact: 'high',
    criteria: 'relation explores from a high sensitivity dimension (Relationships, Finances, Health, Purpose & Faith). These decide what Discover shows a member who chose a whole life area (the dimension route).',
    note: 'Most targets are everyday topics (budgeting, sleep, fitness); faith and spirituality is the exception to decide separately.',
    test: (m) => m.relation === 'explores',
  },
  {
    id: 'T-B08', title: 'Life-area tags of everyday (standard) topics in a sensitive life area',
    route: 'founder_batch', ambiguity: 'low', business_impact: 'none today (no reader)',
    criteria: 'relation in_dimension (a structural relation the loader derives from a topic\'s own life areas) from a standard topic to a high sensitivity dimension. Pending only because one end is high; the topic itself is everyday.',
    note: 'A delegate may check the list against doc 04 section 3 and prepare the reasons; the founder decides the batch.',
    test: (m, n) => m.relation === 'in_dimension' && n(m.from).sensitivity === 'standard',
  },
  {
    id: 'T-B09', title: 'Life-area tags of elevated topics in a sensitive life area',
    route: 'founder_batch', ambiguity: 'low', business_impact: 'none today (no reader)',
    criteria: 'relation in_dimension from an elevated topic (parenting, saving, sleep and similar) to a high sensitivity dimension.',
    note: 'As T-B08, with an eye on topics that could suggest a personal situation (blended families, caregiving).',
    test: (m, n) => m.relation === 'in_dimension' && n(m.from).sensitivity === 'elevated',
  },
  {
    id: 'T-B10', title: 'Life-area tags of high sensitivity topics, and the faith background',
    route: 'founder_individual', ambiguity: 'low', business_impact: 'none today (no reader)',
    criteria: 'relation in_dimension where the topic itself is high (grief, debt repayment, emotional wellbeing, faith, spiritual practices, Trust & intimacy), and the creator background relation bkg.faith_values relates_to per.faith_based.',
    note: 'Low impact (structural), but each names a special category or hardship topic.',
    test: (m) => m.relation === 'in_dimension' || m.relation === 'relates_to',
  },
  {
    id: 'T-B11', title: 'Classifier priors for grief and faith posts (topic typical_purpose)',
    route: 'founder_batch', ambiguity: 'low', business_impact: 'none today (no reader)',
    criteria: 'relation typical_purpose on a high sensitivity topic. Priors and evaluation aids only: they never set a label (doc 04 section 3).',
    note: 'Approving changes classifier hints only, never what members see.',
    test: (m) => m.relation === 'typical_purpose',
  },
]

/** The pending mappings of a payload, as the database stores them on load. */
export function pendingMappings(payload) {
  const byId = new Map(payload.nodes.map((n) => [n.id, n]))
  const touchesHigh = (m) => byId.get(m.from)?.sensitivity === 'high' || byId.get(m.to)?.sensitivity === 'high'
  const out = []
  for (const m of payload.source.withheld_mappings ?? []) {
    if ((m.review_status ?? m.status) === 'pending_human_review') out.push({ ...m, listed: true })
  }
  for (const m of payload.mappings) {
    const status = m.review_status ?? m.status
    if (status === 'pending_human_review' || (status === undefined && (m.sensitivity === 'high' || touchesHigh(m)))) out.push({ ...m, listed: status !== undefined })
  }
  return out.map((m) => {
    const from = byId.get(m.from)
    const to = byId.get(m.to)
    const declared = m.sensitivity ?? null
    const effective = maxTier(declared ?? 'standard', from.sensitivity, to.sensitivity)
    return { ...m, declared, effective, ends: [from.sensitivity, to.sensitivity] }
  })
}

/** The mappings in use on load: everything the payload loads that is not pending. */
export function servedMappings(payload) {
  const pending = new Set(pendingMappings(payload).map(key))
  return payload.mappings.filter((m) => !pending.has(key(m)) && ['active', 'proposed_active', undefined].includes(m.review_status ?? m.status))
}

/**
 * The batch file for one payload. Every pending mapping in exactly one batch.
 * With a pilot cohort, the pilot plan too (scripts/taxonomy/coverage.mjs).
 */
export function buildBatches(payload, { cohort = null } = {}) {
  const byId = new Map(payload.nodes.map((n) => [n.id, n]))
  const node = (id) => byId.get(id)
  const pending = pendingMappings(payload)
  const batchOf = new Map()
  for (const m of pending) {
    const b = BATCHES.find((x) => x.test(m, node))
    if (b) batchOf.set(key(m), { id: b.id, route: b.route })
  }
  const plan = cohort ? reviewPlan(payload, servedMappings(payload), pending, cohort, batchOf) : null
  const minimum = new Set(plan?.minimum_set.mappings ?? [])
  const assigned = new Map(BATCHES.map((b) => [b.id, []]))
  const unassigned = []
  for (const m of pending) {
    const b = BATCHES.find((x) => x.test(m, node))
    const entry = {
      from: m.from, relation: m.relation, to: m.to,
      from_label: node(m.from).label, to_label: node(m.to).label,
      strength: m.strength ?? null,
      declared_sensitivity: m.declared, effective_sensitivity: m.effective, end_sensitivities: m.ends,
      source: m.listed ? 'listed' : 'structural',
      review_reason: m.review_reason ?? null,
      // Delegated review covers standard sensitivity only; an elevated or high mapping always goes to the founder.
      delegable: m.effective === 'standard',
      ...(plan ? { pilot_tier: plan.decisions.get(key(m)).tier, in_minimum_set: minimum.has(key(m)), pilot_reason: plan.decisions.get(key(m)).reason } : {}),
    }
    if (b) assigned.get(b.id).push(entry)
    else unassigned.push(entry)
  }
  const batches = BATCHES.map(({ test, ...b }) => {
    const mappings = assigned.get(b.id).sort((x, y) => `${x.from} ${x.relation} ${x.to}`.localeCompare(`${y.from} ${y.relation} ${y.to}`))
    const tiers = Object.fromEntries(['standard', 'elevated', 'high'].map((t) => [t, mappings.filter((m) => m.effective_sensitivity === t).length]).filter(([, c]) => c))
    const pilot = plan ? {
      pilot_tiers: Object.fromEntries(['launch_dependency', 'pilot_follow_up', 'can_wait'].map((t) => [t, mappings.filter((m) => m.pilot_tier === t).length]).filter(([, c]) => c)),
      coverage_gain: plan.batch_gain[b.id],
    } : {}
    return { ...b, count: mappings.length, effective_sensitivity: tiers, delegable: mappings.filter((m) => m.delegable).length,
             ...pilot, examples: mappings.slice(0, 3).map((m) => `${m.from} ${m.relation} ${m.to}`), mappings }
  })
  const pilotPlan = plan ? (({ decisions, ...rest }) => rest)(plan) : undefined
  return {
    kind: 'splitpost.taxonomy-review-batches',
    release: payload.release,
    status: 'preparation: nothing approved, every mapping stays pending_human_review until a reviewer records a decision',
    rule: 'pending = listed pending_human_review, plus unlisted (structural) relations touching a high sensitivity node; effective sensitivity = the highest of the declared tier and both ends',
    routes: {
      delegate: 'standard sensitivity only: a registered delegate decides with a recorded reason (public.app_taxonomy_delegate_review_mapping, switch taxonomy_delegated_review)',
      founder_batch: 'the founder decides the batch in one sitting (public.app_founder_taxonomy_review_mapping per mapping, the batch id in the reason); a delegate may prepare it',
      founder_individual: 'the founder decides each mapping on its own',
      founder_with_counsel: 'the founder decides each mapping after counsel\'s view',
      founder_deferred: 'stays pending until the named product decision; no review now',
    },
    totals: { pending: pending.length, listed: pending.filter((m) => m.listed).length, structural: pending.filter((m) => !m.listed).length,
              delegable: pending.filter((m) => m.effective === 'standard').length,
              by_effective_sensitivity: Object.fromEntries(['standard', 'elevated', 'high'].map((t) => [t, pending.filter((m) => m.effective === t).length])) },
    unassigned,
    ...(pilotPlan ? { pilot_plan: pilotPlan } : {}),
    batches,
  }
}

export function fromSeeds(paths = []) {
  const docs = seedFiles(paths).map((f) => ({ name: basename(f), text: readFileSync(f, 'utf8') }))
  const { payload, errors } = buildPayload(docs)
  if (errors.length) throw new Error(errors.join('\n'))
  return buildBatches(payload, { cohort: loadCohort() })
}

export const outFile = (release) => join(OUT_DIR, `review-batches.${release}.json`)
export const render = (doc) => JSON.stringify(doc, null, 1) + '\n'

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2)
  const doc = fromSeeds(args.filter((a) => !a.startsWith('--')))
  if (args.includes('--write')) {
    mkdirSync(dirname(outFile(doc.release)), { recursive: true })
    writeFileSync(outFile(doc.release), render(doc))
    process.stderr.write(`wrote ${outFile(doc.release)}: ${doc.totals.pending} pending mappings in ${doc.batches.length} batches\n`)
  } else if (args.includes('--check')) {
    let committed = ''
    try { committed = readFileSync(outFile(doc.release), 'utf8') } catch { committed = '' }
    if (committed !== render(doc)) {
      process.stderr.write(`${outFile(doc.release)} is out of date: run node scripts/taxonomy/review-batches.mjs --write\n`)
      process.exit(1)
    }
  } else process.stdout.write(render(doc))
}
