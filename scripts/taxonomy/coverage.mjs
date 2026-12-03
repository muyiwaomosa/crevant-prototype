// SP-MVP-EXT-001 round 3 follow-up (stream T, founder direction section 5):
// Discover coverage of plausible member priorities for a pilot creator
// cohort, computed from the taxonomy seeds with a given set of mappings in
// use. A review aid only: it changes no review status and approves nothing.
//
// The routes follow discover.member_targets (20270111000000, with the
// integration 3 consent gate of 20270112000000) exactly for the parts a
// priority's relevance depends on:
//
//   context(D)   the topics whose interest is the parent of a topic the life
//                area D explores (served `explores` mappings)
//   aspiration   focus area leads_to outcome, outcome needs capability,
//                capability maps_to topic, all served, the topic active AND
//                in context(D): Discover's "aspiration" route
//   capability   the same chain outside context(D): counted by Discover only
//                for a post that also carries a context key of D, so never on
//                its own (the context rule); not a relevant route here
//   dimension    a topic D explores: what choosing the whole life area adds
//
// A relevant route for a focus area is an aspiration route to a topic at
// least one pilot creator publishes on (the cohort's supply). Problem routes
// (served_by, discussed_in), structural tags (in_dimension, relates_to) and
// classifier priors (typical_purpose) have no reader in Discover or
// classification (doc 16, D-8; checked against the migrations), so they
// never change coverage.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from './load.mjs'

/** Carried into the batch file: what the cohort is and is not, and how to recompute. */
export const COHORT_NOTE = {
  basis: 'modelled supply, not confirmed recruitment: the archetypes are assumptions for review planning, not creators who have agreed to join',
  pilot_target: '20 to 30 creators, introduced in phases',
  recruit_for_gaps: ['relationships', 'marriage', 'parenting', 'health', 'fitness', 'emotional wellbeing', 'lifestyle', 'community'],
  recalculate: 'once the actual cohort is confirmed: update pilot-cohort.json, run node scripts/taxonomy/review-batches.mjs --write, then node --test scripts/taxonomy-coverage.test.mjs scripts/taxonomy-review-batches.test.mjs and update the pinned figures',
}

export const COHORT_FILE = join(ROOT, 'docs', 'sp-mvp-ext-001', 'taxonomy-review', 'pilot-cohort.json')
export const SERVED = new Set(['active', 'proposed_active'])
export const key = (m) => `${m.from} ${m.relation} ${m.to}`

export function loadCohort(file = COHORT_FILE) {
  return JSON.parse(readFileSync(file, 'utf8'))
}

/** The topics the cohort publishes on, with how many creators supply each. */
export function supply(cohort) {
  const count = new Map()
  for (const c of cohort.creators) for (const t of new Set(c.topics)) count.set(t, (count.get(t) ?? 0) + 1)
  return count
}

/**
 * The plausible member priorities: every active focus area a member can
 * choose (not under an "Other or not sure" domain), with its life area. A
 * member who chose one that needs consent is taken to have consented (the
 * consent gate is a precondition of the choice, not of the mapping).
 */
export function priorities(payload) {
  const byId = new Map(payload.nodes.map((n) => [n.id, n]))
  return payload.nodes
    .filter((n) => n.kind === 'focus_area' && n.status === 'active')
    .map((g) => {
      const dom = byId.get(g.parent)
      return { id: g.id, label: g.member_label ?? g.label, domain: dom?.id ?? null, dimension: dom?.parent ?? null,
               sensitivity: g.sensitivity, other: dom?.attributes?.is_other === true }
    })
    .filter((p) => !p.other && p.dimension)
}

/** Index of the mappings in use: relation -> from -> [to]. */
function index(mappings) {
  const ix = new Map()
  for (const m of mappings) {
    if (!ix.has(m.relation)) ix.set(m.relation, new Map())
    const r = ix.get(m.relation)
    if (!r.has(m.from)) r.set(m.from, [])
    r.get(m.from).push(m.to)
  }
  return (rel, from) => ix.get(rel)?.get(from) ?? []
}

/** The routes of every priority with the given mappings in use. */
export function routes(payload, mappings, prios = priorities(payload)) {
  const byId = new Map(payload.nodes.map((n) => [n.id, n]))
  const active = (id) => byId.get(id)?.status === 'active'
  const out = index(mappings)
  const ctxCache = new Map()
  const context = (dim) => {
    if (!ctxCache.has(dim)) {
      const interests = new Set(out('explores', dim).map((t) => byId.get(t)).filter((t) => t?.kind === 'topic').map((t) => t.parent))
      ctxCache.set(dim, new Set(payload.nodes.filter((n) => n.kind === 'topic' && n.status === 'active' && interests.has(n.parent)).map((n) => n.id)))
    }
    return ctxCache.get(dim)
  }
  return prios.map((p) => {
    const reached = new Set()
    for (const o of out('leads_to', p.id)) for (const c of out('needs', o)) for (const t of out('maps_to', c)) {
      if (byId.get(t)?.kind === 'topic' && active(t)) reached.add(t)
    }
    const ctx = context(p.dimension)
    const aspiration = [...reached].filter((t) => ctx.has(t)).sort()
    return { ...p, aspiration, capability_only: [...reached].filter((t) => !ctx.has(t)).sort(),
             dimension: p.dimension, dimension_topics: out('explores', p.dimension).filter(active).sort() }
  })
}

/** Coverage: the share of priorities with at least n relevant routes (aspiration routes to supplied topics). */
export function coverage(payload, mappings, cohort, { ns = [1, 2, 3], prios } = {}) {
  const sup = supply(cohort)
  const rs = routes(payload, mappings, prios)
  const relevant = rs.map((r) => ({ id: r.id, dimension: r.dimension, sensitivity: r.sensitivity,
                                    relevant: r.aspiration.filter((t) => sup.has(t)) }))
  const by = Object.fromEntries(ns.map((n) => [n, relevant.filter((r) => r.relevant.length >= n).length]))
  return { priorities: relevant.length, covered: by,
           share: Object.fromEntries(ns.map((n) => [n, round(by[n] / relevant.length)])), detail: relevant }
}

export const round = (x) => Math.round(x * 1000) / 1000

// ---------------------------------------------------------------------------
// The review plan: the minimum set, tiers and the ranking of review packages.

/** Relations a live reader uses (checked against the migrations): what approving one can change. */
export const READERS = {
  explores: 'Discover: a life area\'s context (which topics count for its aspirations) and the dimension route',
  leads_to: 'Discover: the aspiration route; classification (B2, switch classification_outcomes): derived outcomes',
  needs: 'Discover: the aspiration route; classification (B2): derived capabilities',
  maps_to: 'Discover: the aspiration route; classification (B2): derived capabilities',
}
/** Review effort per mapping: who decides, times the effective sensitivity (assumptions, stated in doc 25). */
export const EFFORT = {
  route: { delegate: 0.25, founder_batch: 0.5, founder_individual: 1, founder_with_counsel: 2, founder_deferred: 1 },
  sensitivity: { standard: 1, elevated: 1.5, high: 2 },
}
export const THEME = { 'T-B01': 'problem routes', 'T-B02': 'health information', 'T-B03': 'trust and cultural community', 'T-B04': 'faith',
                       'T-B05': 'money', 'T-B06': 'wellbeing and support', 'T-B07': 'life-area context', 'T-B08': 'life-area tags',
                       'T-B09': 'life-area tags', 'T-B10': 'life-area tags', 'T-B11': 'classifier priors' }
// A life area's explores mappings are reviewed with that area's aspirations: they only matter together.
export const AREA = { 'dim.finances': 'money', 'dim.purpose_faith': 'faith', 'dim.relationships': 'relationships and family', 'dim.health': 'health' }
const themeOf = (m, batch) => (batch === 'T-B07' ? AREA[m.from] ?? 'life-area context' : THEME[batch] ?? 'other')
export const TIER_ORDER = ['launch_dependency', 'pilot_follow_up', 'can_wait']
const SENS = { standard: 0, elevated: 1, high: 2 }
export const N = 2

const capped = (cv, n) => cv.detail.map((d) => Math.min(d.relevant.length, n)).join()

/**
 * The smallest set of pending mappings that keeps every priority at the
 * coverage all of them would give, each priority's relevant routes counted up
 * to n (n = 1: every aspiration the cohort can serve gets its first route),
 * found by removing mappings one at a time, most sensitive first (so a less
 * sensitive alternative is kept where one exists). `fixed` mappings are kept
 * and never removed. Irreducible: no mapping in it can go without some
 * priority losing a relevant route.
 */
export function minimumSet(payload, served, pending, cohort, { n = 1, fixed = [], prios = priorities(payload) } = {}) {
  const target = capped(coverage(payload, [...served, ...pending], cohort, { prios }), n)
  const tier = (m) => SENS[m.effective ?? 'standard']
  const ends = (m) => SENS[m.ends?.[0] ?? 'standard'] + SENS[m.ends?.[1] ?? 'standard']
  const fixedKeys = new Set(fixed.map(key))
  // Removed first: the most sensitive, then the most sensitive ends, then one whose target no pilot creator publishes on.
  const sup = supply(cohort)
  const unsupplied = (m) => (sup.has(m.to) ? 0 : 1)
  let keep = pending.filter((m) => READERS[m.relation] || fixedKeys.has(key(m)))
    .sort((a, b) => tier(b) - tier(a) || ends(b) - ends(a) || unsupplied(b) - unsupplied(a) || key(a).localeCompare(key(b)))
  for (const m of [...keep]) {
    if (fixedKeys.has(key(m))) continue
    const trial = keep.filter((x) => x !== m)
    if (capped(coverage(payload, [...served, ...trial], cohort, { prios }), n) === target) keep = trial
  }
  return keep.sort((a, b) => key(a).localeCompare(key(b)))
}

const byLifeArea = (cv) => {
  const o = {}
  for (const d of cv.detail) {
    o[d.dimension] ??= { priorities: 0, 1: 0, [N]: 0 }
    o[d.dimension].priorities++
    if (d.relevant.length >= 1) o[d.dimension][1]++
    if (d.relevant.length >= N) o[d.dimension][N]++
  }
  return Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)))
}

/** The plan for the review batch file. batchOf: mapping key -> { id, route }. */
export function reviewPlan(payload, served, pending, cohort, batchOf) {
  const prios = priorities(payload)
  const label = new Map(prios.map((p) => [p.id, p.label]))
  const byId = new Map(payload.nodes.map((n) => [n.id, n]))
  const sup = supply(cohort)
  const creatorsOf = (t) => cohort.creators.filter((c) => c.topics.includes(t)).map((c) => c.id)
  const cov = (ms) => coverage(payload, [...served, ...ms], cohort, { prios })
  const summary = (cv) => ({ covered: cv.covered, share: cv.share })
  const baseline = cov([])
  const everything = cov(pending)
  // The minimum set: every aspiration the cohort can serve gets its first relevant route (launch dependencies).
  const minimum = minimumSet(payload, served, pending, cohort, { n: 1, prios })
  const minCov = cov(minimum)
  const inMin = new Set(minimum.map(key))
  // Depth: what else keeps every aspiration at N routes where all pending mappings would give them (first follow up).
  const depth = minimumSet(payload, served, pending, cohort, { n: N, fixed: minimum, prios }).filter((m) => !inMin.has(key(m)))
  const inDepth = new Set(depth.map(key))

  const decide = new Map()
  for (const m of pending) {
    const k = key(m)
    if (!READERS[m.relation]) {
      decide.set(k, { tier: 'can_wait', reason: `no reader: ${m.relation} is used by neither Discover nor classification, so approving it changes nothing members see` })
      continue
    }
    if (inDepth.has(k)) {
      decide.set(k, { tier: 'pilot_follow_up', depth: true, reason: `depth: with the minimum set, needed to give an aspiration its second relevant route (n = ${N})` })
      continue
    }
    if (!inMin.has(k)) {
      decide.set(k, { tier: 'pilot_follow_up', reason: 'read by Discover or classification, but adds no first or second route from the pilot cohort (more depth, or topics no modelled pilot creator publishes on)' })
      continue
    }
    const without = cov(minimum.filter((x) => key(x) !== k))
    const lostAll = []
    without.detail.forEach((d, i) => {
      const had = minCov.detail[i].relevant
      if (had.length >= 1 && d.relevant.length === 0) lostAll.push({ id: d.id, topics: had })
    })
    if (!lostAll.length) throw new Error(`${k} is in the minimum set but removing it loses no first route`)
    const topics = [...new Set(lostAll.flatMap((x) => x.topics))].sort()
    const technical = m.relation === 'explores'
      ? `Discover counts an aspiration's topics only inside its life area's context, which only an explores mapping sets (discover.member_targets, context rule); no served explores mapping gives ${m.from} the interest ${byId.get(m.to)?.parent}`
      : `the only path from these aspirations to a topic the cohort publishes on runs through this ${m.relation} mapping (aspiration route: leads_to, needs, maps_to)`
    decide.set(k, {
      tier: 'launch_dependency',
      reason: 'in the minimum set; without it an aspiration gets nothing from the pilot cohort',
      requirement: {
        technical,
        business: `without it ${lostAll.length} aspiration(s) get no relevant route although the pilot cohort publishes on ${topics.join(', ')} (${[...new Set(topics.flatMap(creatorsOf))].sort().join(', ')})`,
        privacy: m.effective === 'high'
          ? 'high sensitivity: decided by the founder in person; served only to members who chose the aspiration (with consent where needed) and never inferred about anyone'
          : null,
        aspirations: lostAll.map((x) => x.id),
      },
    })
  }

  // Review packages (tier by theme), ranked greedily by coverage gained per sensitivity-adjusted effort,
  // launch dependencies first, then follow ups, then the rest.
  const effort = (m) => EFFORT.route[batchOf.get(key(m))?.route ?? 'founder_individual'] * EFFORT.sensitivity[m.effective ?? 'standard']
  const groups = new Map()
  for (const m of pending) {
    const d = decide.get(key(m))
    const theme = (d.depth ? 'depth: ' : '') + themeOf(m, batchOf.get(key(m))?.id)
    const id = `${d.tier}:${theme}`
    if (!groups.has(id)) groups.set(id, { tier: d.tier, theme, depth: !!d.depth, mappings: [] })
    groups.get(id).mappings.push(m)
  }
  const score = (cv) => cv.covered[1] + cv.covered[N] + cv.covered[3]
  let inUse = []
  let current = baseline
  const ranked = []
  const left = [...groups.values()]
  while (left.length) {
    // Within the follow ups, the depth packages first.
    const t = TIER_ORDER.find((x) => left.some((g) => g.tier === x))
    const pool = left.filter((x) => x.tier === t)
    const firstPool = pool.some((g) => g.depth) ? pool.filter((g) => g.depth) : pool
    let best = null
    for (const g of firstPool.sort((a, b) => a.theme.localeCompare(b.theme))) {
      const cv = cov([...inUse, ...g.mappings])
      const e = g.mappings.reduce((s, m) => s + effort(m), 0)
      const gain = score(cv) - score(current)
      const r = { g, cv, e, ratio: gain / e }
      if (!best || r.ratio > best.ratio || (r.ratio === best.ratio && r.e < best.e)) best = r
    }
    left.splice(left.indexOf(best.g), 1)
    inUse = [...inUse, ...best.g.mappings]
    ranked.push({ ...best, before: current })
    current = best.cv
  }
  const prefix = { launch_dependency: 'L', pilot_follow_up: 'F', can_wait: 'W' }
  const counters = {}
  const packages = ranked.map((r, i) => {
    const p = prefix[r.g.tier]
    counters[p] = (counters[p] ?? 0) + 1
    const gain = Object.fromEntries([1, N, 3].map((n) => [n, r.cv.covered[n] - r.before.covered[n]]))
    return {
      id: `P-${p}${counters[p]}`, rank: i + 1, tier: r.g.tier, theme: r.g.theme, count: r.g.mappings.length,
      from_batches: [...new Set(r.g.mappings.map((m) => batchOf.get(key(m))?.id))].sort(),
      routes: [...new Set(r.g.mappings.map((m) => batchOf.get(key(m))?.route))].sort(),
      effective_sensitivity: Object.fromEntries(['standard', 'elevated', 'high'].map((s) => [s, r.g.mappings.filter((m) => m.effective === s).length]).filter(([, c]) => c)),
      coverage_gain: gain, review_effort: round(r.e), gain_per_effort: round(r.ratio), coverage_after: summary(r.cv),
      mappings: r.g.mappings.map(key).sort(),
    }
  })

  // Each original batch on its own, and on top of the launch dependencies.
  const launch = pending.filter((m) => decide.get(key(m)).tier === 'launch_dependency')
  const launchCov = cov(launch)
  const batchGain = {}
  for (const id of Object.keys(THEME)) {
    const ms = pending.filter((m) => batchOf.get(key(m))?.id === id)
    const alone = cov(ms)
    const onTop = cov([...launch, ...ms])
    batchGain[id] = { alone: { 1: alone.covered[1] - baseline.covered[1], [N]: alone.covered[N] - baseline.covered[N] },
                      over_launch: { 1: onTop.covered[1] - launchCov.covered[1], [N]: onTop.covered[N] - launchCov.covered[N] } }
  }

  return {
    definition: {
      priority: 'an active focus area (aspiration) a member can choose, outside the "Other or not sure" domains, in its life area; consent is taken as given where the aspiration needs it',
      relevant_route: 'an aspiration route (leads_to, needs, maps_to, inside the life area\'s explores context, as discover.member_targets) to a topic at least one modelled pilot creator publishes on',
      coverage: `the share of priorities with at least n relevant routes; n = 1, ${N} (the headline) and 3`,
      readers: READERS,
      effort: EFFORT,
      minimum_set: 'the smallest irreducible set of pending mappings that gives every aspiration the pilot cohort can serve at all its first relevant route (what all 149 would give at n = 1); found by removing mappings most sensitive first, so a less sensitive alternative is kept where one exists',
      depth_set: `added to the minimum set: the smallest further set that gives those aspirations ${N} relevant routes where all 149 would`,
      tiers: {
        launch_dependency: 'in the minimum set: without it some aspiration gets no relevant route at all from the pilot cohort (requirement stated per mapping)',
        pilot_follow_up: 'read by Discover or classification but not needed for any aspiration\'s first route from the pilot cohort; the depth set first, then the rest, in package order',
        can_wait: 'no reader today (problem routes, life-area tags, the background relation, classifier priors): approving changes nothing members see',
      },
      ranking: 'packages in tier order (launch dependencies, depth, other follow ups, can wait); within each, greedily by the gain in priorities covered (n = 1, 2 and 3 added up) per unit of review effort, counted after the packages ranked before it',
    },
    cohort: { file: 'docs/sp-mvp-ext-001/taxonomy-review/pilot-cohort.json', note: COHORT_NOTE, creators: cohort.creators.length, topics: [...sup.keys()].sort() },
    served_mappings: served.length,
    coverage: {
      priorities: baseline.priorities,
      served_only: summary(baseline),
      launch_dependencies_added: summary(launchCov),
      minimum_set_added: summary(minCov),
      all_pending_added: summary(everything),
      by_life_area: { served_only: byLifeArea(baseline), launch_dependencies_added: byLifeArea(launchCov), all_pending_added: byLifeArea(everything) },
      no_relevant_route_even_with_all: everything.detail.filter((d) => d.relevant.length === 0).map((d) => d.id).sort(),
    },
    batch_gain: batchGain,
    minimum_set: { count: minimum.length, mappings: minimum.map(key) },
    depth_set: { count: depth.length, mappings: depth.map(key), coverage_with_minimum: summary(cov([...minimum, ...depth])) },
    tiers: Object.fromEntries(TIER_ORDER.map((t) => [t, pending.filter((m) => decide.get(key(m)).tier === t).length])),
    launch_dependencies: launch.map((m) => ({
      mapping: key(m), batch: batchOf.get(key(m))?.id, effective_sensitivity: m.effective,
      requirement: decide.get(key(m)).requirement,
      aspiration_labels: decide.get(key(m)).requirement.aspirations.map((a) => label.get(a)),
    })).sort((a, b) => a.mapping.localeCompare(b.mapping)),
    packages,
    decisions: decide,
  }
}
