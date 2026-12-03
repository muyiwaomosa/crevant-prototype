#!/usr/bin/env node
// Economic sustainability assessment (founder direction of December 3,
// consolidated, section 3): funding sustainability and incentive
// sustainability evaluated separately, plus point dilution, creator earning
// potential, advertiser demand, platform contribution margin and future
// marketplace redemption economics. Feeds 23-ECONOMIC-SUSTAINABILITY.md.
//   node scripts/loyalty-sim/ext-sustainability.mjs [--seed 20261203] [--members 1000]
//
// EVERY MONEY FIGURE IS HYPOTHETICAL (Canadian dollars a month). Advertising
// is off, points have no value and cannot be redeemed, there is no
// settlement, and no fixed redemption value is assumed or proposed. The
// 40:20:40 split is unchanged. Ads stay at one in twelve organic items and are
// never raised to fund points. The BASELINE assumes NO publishing, consumption
// or revenue uplift during the pilot (creator response R0, growth range
// "none"); uplift appears only as an upside sensitivity.
//
// Method: the agent simulation gives per active member rates (qualified
// views, points, connections, posts) for each alternative. Revenue follows
// authentic qualified views only, never points. Under floating valuation the
// value of a point is the fan pool divided by the points of the same period.

import { ALTERNATIVES, EB2 } from './ext-configs.mjs';
import { buildExtWorld, runExt, classOf, RESPONSE_NONE, RESPONSE_MODERATE, RESPONSE_STRONG } from './ext-world.mjs';
import { summarizeExt, sum, mean } from './ext-metrics.mjs';
import { topShare } from './metrics.mjs';
import { MONETIZATION, SPLIT } from './ext-economics.mjs';

export { SPLIT };

// Planning thresholds for a monetary reward a member would notice (an
// assumption to be tested with testers and the pilot, not research).
export const THRESHOLDS = {
  noticeable: 1, // a month: enough to be noticed in Points activity
  meaningful: 5, // a month: comparable to established consumer reward programmes
  minimumRedemption: 5, // smallest gift card or payout a partner would process
};

// eCPM range for the sensitivity (hypothetical, before serving costs).
export const ECPMS = [1, 2, 4, 8, 15];
export const FILLS = [0.1, 0.3, 0.5, 0.7, 0.9];
export const SIZES = [1000, 10000, 100000];
export const PARTICIPATION = 0.5; // share of members active in a month (X7 central)

// Platform cost lines (hypothetical, a month). They decompose the single
// operating cost of ext-economics.mjs (3,000 fixed plus about 0.07 per active
// member) into the three lines the direction names.
export const COSTS = {
  infrastructureFixed: 1500, // hosting, database, storage, monitoring, two environments
  infrastructurePerActive: 0.03, // bandwidth, media storage and processing
  aiPerPost: 0.001, // text-only classification of each authentic post
  aiFixed: 100, // evaluation, monitoring, prompt maintenance
  moderationFixed: 1400, // part-time review of holds, reports and appeals
  moderationPerActive: 0.02, // review time that scales with members
};

// Minimum filled impressions a month for one direct-sold campaign
// (assumption): below this, inventory is sold programmatically only.
export const DIRECT_CAMPAIGN_IMPRESSIONS = 500000;

// Measures one alternative's per active member rates from a simulation run.
export function calibrate(world, cfg, days = 84) {
  const result = runExt(world, cfg, days);
  const s = summarizeExt(result);
  const f = s.flow;
  const e = result.engine;
  const active = Math.max(1, f.activeAuthentic);
  // Active authentic members' 30 day points, for per member fairness.
  const from = days - 28;
  const last = e.pointsBy('fan', { from, to: days - 1, mode: 'confirmed' });
  const per30 = [];
  for (const m of world.members) {
    if (classOf(m) === 'abusive') continue;
    if (!(result.log.activeDays.get(m.id) || []).some((d) => d >= from)) continue;
    per30.push(((last.get(m.id) || 0) * 30) / 28);
  }
  // Weekly issuance and authentic qualified views, for dilution over time.
  const authentic = new Set(world.members.filter((m) => classOf(m) !== 'abusive').map((m) => m.id));
  const weeks = Math.floor(days / 7);
  const weekly = Array.from({ length: weeks }, (_, w) => ({ week: w + 1, points: 0, qualified: 0 }));
  // Authentic members' points by the day they were earned (reversals and
  // abusive accounts excluded, so review timing does not move the series).
  for (const l of e.ledger) {
    if (l.kind === 'reversal' || !authentic.has(l.fan)) continue;
    const w = Math.floor(l.day / 7);
    if (w < weeks) weekly[w].points += l.cp;
  }
  for (const st of e.stints) {
    if (!authentic.has(st.fan)) continue;
    for (const d of e.consumedByStint.get(st.id).values()) {
      const w = Math.floor(d / 7);
      if (w < weeks) weekly[w].qualified++;
    }
  }
  return {
    id: cfg.id,
    qualifiedPerActive: f.qualified30 / active,
    pointsPerActive: f.totalPoints30 / active, // all confirmed points (abusive included) per authentic active member
    authenticPointsPerActive: f.authenticPoints30 / active,
    abusiveShare: s.abusiveShare,
    connectionsPerActive: f.waccc / active,
    creatorsPerActive: f.activeCreators / active,
    postsPerCreator: f.authenticPosts30 / Math.max(1, f.activeCreators),
    medians: {
      genuine: s.genuineMedian30,
      lowfreq: s.kindMedian30.lowfreq,
      highfreq: s.kindMedian30.highfreq,
      high: s.highMedian30,
    },
    top10: topShare(per30, 0.1),
    distribution: participantDistribution(per30),
    bottomHalf: per30.length ? sum([...per30].sort((a, b) => a - b).slice(0, Math.floor(per30.length / 2))) / Math.max(1, sum(per30)) : 0,
    weekly,
  };
}

// Points distribution of active authentic Clique participants, each figure
// relative to the participant mean (so it can scale any per member pool).
export function participantDistribution(per30) {
  const xs = [...per30].sort((a, b) => a - b);
  const n = xs.length;
  const avg = n ? sum(xs) / n : 0;
  const q = (p) => (n ? xs[Math.min(n - 1, Math.floor(p * n))] : 0);
  const topMean = (f) => {
    const k = Math.max(1, Math.floor(n * f));
    return n ? sum(xs.slice(n - k)) / k : 0;
  };
  const rel = (x) => (avg > 0 ? x / avg : 0);
  return { n, p25: rel(q(0.25)), p50: rel(q(0.5)), p75: rel(q(0.75)), p90: rel(q(0.9)), topQuartileMean: rel(topMean(0.25)), top10Mean: rel(topMean(0.1)) };
}

// Revenue chain per active authentic member a month (ext-economics chain).
export function perActive(cal, m, { ecpm = m.ecpm, fill = m.fill, consumption = 1 } = {}) {
  const qualified = cal.qualifiedPerActive * consumption;
  const slots = (qualified * m.impressionsPerQualified) / m.adSpacing;
  const filled = slots * fill;
  const gross = (filled * ecpm) / 1000;
  const net = gross * (1 - m.servingCost);
  const eligible = net * m.contentShare;
  return {
    qualified,
    slots,
    filled,
    gross,
    net,
    eligible,
    general: net - eligible,
    creators: eligible * SPLIT.creators,
    fanPool: eligible * SPLIT.fanPool,
    splitpost: eligible * SPLIT.splitpost + (net - eligible),
  };
}

// Floating value of one point: the period's fan pool over the period's points.
export function floatingValue(cal, m, opts = {}) {
  const r = perActive(cal, m, opts);
  const points = cal.pointsPerActive * (opts.points || 1);
  return points > 0 ? r.fanPool / points : 0;
}

// What a member would receive a month under floating valuation.
export function memberValue(cal, m, opts = {}) {
  const v = floatingValue(cal, m, opts);
  const r = perActive(cal, m, opts);
  return {
    perPoint: v,
    per1000Points: v * 1000,
    meanAuthentic: r.fanPool * (1 - cal.abusiveShare), // abusive points dilute the pool
    genuineMedian: cal.medians.genuine * (opts.points || 1) * v,
    lowfreq: cal.medians.lowfreq * (opts.points || 1) * v,
    high: cal.medians.high * (opts.points || 1) * v,
    monthsToMinimum: (who) => {
      const x = cal.medians[who] * (opts.points || 1) * v;
      return x > 0 ? THRESHOLDS.minimumRedemption / x : Infinity;
    },
  };
}

// eCPM at which a member type would receive `target` dollars a month (the
// relationship is linear in eCPM).
export function requiredEcpm(cal, m, target, who = 'genuine', opts = {}) {
  const at1 = memberValue(cal, m, { ...opts, ecpm: 1 });
  const x = who === 'mean' ? at1.meanAuthentic : cal.medians[who] * (opts.points || 1) * at1.perPoint;
  return x > 0 ? target / x : Infinity;
}

// Funding sustainability at a platform size: the pool funds floating value
// by construction; a fixed value would need the coverage shown.
export function funding(cal, m, N, { participation = PARTICIPATION, ecpm = m.ecpm, fill = m.fill, fixedValue = 0.001 } = {}) {
  const active = N * participation;
  const r = perActive(cal, m, { ecpm, fill });
  const fanPool = r.fanPool * active;
  const points = cal.pointsPerActive * active;
  return {
    active,
    fanPool,
    points,
    floatingAllocated: fanPool, // never more than the pool
    floatingShortfall: 0,
    fixedCost: points * fixedValue,
    fixedCoverage: points > 0 ? fanPool / (points * fixedValue) : 0,
  };
}

// Dilution over the simulated weeks: floating value per 1,000 points each week
// (the pool follows authentic views; issuance grows as relationships reach
// Boost and Boost Plus).
export function weeklyDilution(cal, m, opts = {}) {
  const k = perActive({ ...cal, qualifiedPerActive: 1 }, m, opts).fanPool; // pool per qualified view
  return cal.weekly.map((w) => ({ week: w.week, per1000: w.points > 0 ? ((w.qualified * k) / w.points) * 1000 : null }));
}

// Dilution by abusive points: authentic issuance fixed, abusive share `a` of
// all points. Returns the value of 1,000 authentic points and the share of
// the pool that authentic members lose.
export function abuseDilution(cal, m, a, opts = {}) {
  const pool = perActive(cal, m, opts).fanPool;
  const authentic = cal.pointsPerActive * (1 - cal.abusiveShare);
  const total = authentic / (1 - a);
  return { per1000: (pool / total) * 1000, lost: a, authenticMember: (pool * (1 - a)) };
}

// Settlement fairness: value of points earned in month 1 under period
// valuation (each month's points share that month's pool) and under stock
// valuation (all outstanding points share all pools to date), when issuance
// per active member grows by `pointsGrowth` a month and revenue does not.
export function settlementFairness(cal, m, { months = 12, pointsGrowth = 0.02 } = {}) {
  const k = perActive(cal, m).fanPool;
  let cumPool = 0;
  let cumPoints = 0;
  const rows = [];
  let month1Value = 0;
  for (let t = 1; t <= months; t++) {
    const pts = cal.pointsPerActive * Math.pow(1 + pointsGrowth, t - 1);
    cumPool += k;
    cumPoints += pts;
    const period = (k / pts) * 1000;
    if (t === 1) month1Value = period;
    rows.push({ month: t, periodPer1000: period, stockPer1000: (cumPool / cumPoints) * 1000 });
  }
  const end = rows[rows.length - 1];
  return { rows, month1LossUnderStock: 1 - end.stockPer1000 / month1Value };
}

// Creator earning potential under the 40% creator share.
export function creatorEarnings(m, { ecpm = m.ecpm, fill = m.fill, qualifiedViews = 1000 } = {}) {
  const slots = (qualifiedViews * m.impressionsPerQualified) / m.adSpacing;
  const eligible = ((slots * fill * ecpm) / 1000) * (1 - m.servingCost) * m.contentShare;
  return eligible * SPLIT.creators;
}
export function viewsForCreatorIncome(m, target, opts = {}) {
  const per = creatorEarnings(m, { ...opts, qualifiedViews: 1 });
  return per > 0 ? target / per : Infinity;
}

// Advertiser demand: inventory a platform offers and what it takes to sell it.
export function inventory(cal, m, N, { participation = PARTICIPATION, fill = m.fill } = {}) {
  const r = perActive(cal, m, { fill });
  const active = N * participation;
  return {
    slots: r.slots * active,
    filled: r.filled * active,
    directCampaigns: (r.filled * active) / DIRECT_CAMPAIGN_IMPRESSIONS,
    membersForOneCampaign: DIRECT_CAMPAIGN_IMPRESSIONS / Math.max(1e-9, r.filled * participation),
  };
}

// Platform contribution margin: 40% share plus general feed revenue, minus
// infrastructure, AI classification and moderation.
export function platformMargin(cal, m, N, { participation = PARTICIPATION, ecpm = m.ecpm, fill = m.fill, costs = COSTS, consumption = 1 } = {}) {
  const active = N * participation;
  const r = perActive(cal, m, { ecpm, fill, consumption });
  const posts = cal.postsPerCreator * cal.creatorsPerActive * active;
  const infrastructure = costs.infrastructureFixed + costs.infrastructurePerActive * active;
  const ai = costs.aiFixed + costs.aiPerPost * posts;
  const moderation = costs.moderationFixed + costs.moderationPerActive * active;
  const revenue = r.splitpost * active;
  const total = infrastructure + ai + moderation;
  return { active, posts, revenue, infrastructure, ai, moderation, costs: total, margin: revenue - total, perActive: (revenue - total) / active };
}

// eCPM at which Splitpost's share covers its costs at a size.
export function breakEvenEcpm(cal, m, N, opts = {}) {
  const at1 = platformMargin(cal, m, N, { ...opts, ecpm: 1 });
  return at1.revenue > 0 ? at1.costs / at1.revenue : Infinity;
}

// Future marketplace redemption economics under floating value. Each month's
// pool is allocated to members (never more than the pool). Members redeem
// only once their balance reaches the minimum; allocations older than the
// expiry lapse (breakage). Breakage is returned to the next month's fan pool
// so the 20% stays with fans. Per redemption fees are paid from the
// redeemed value. A partner budget funds extra value outside the 40:20:40
// split (no claim on the fan pool).
export function marketplace({ memberMonthly, months = 24, redemptionRate = 0.5, expiryMonths = 12, feeFixed = 0.3, feePct = 0.05, partnerPerMember = 0 } = {}) {
  // One representative member: balance as a queue of monthly allocations.
  let queue = [];
  let redeemed = 0;
  let fees = 0;
  let breakage = 0;
  let redemptions = 0;
  for (let t = 0; t < months; t++) {
    queue.push({ t, v: memberMonthly });
    const lapsed = queue.filter((q) => t - q.t >= expiryMonths);
    breakage += sum(lapsed.map((q) => q.v)); // returned to the fan pool for all members
    queue = queue.filter((q) => t - q.t < expiryMonths);
    const bal = sum(queue.map((q) => q.v));
    if (bal >= THRESHOLDS.minimumRedemption) {
      const amount = bal * redemptionRate;
      if (amount >= THRESHOLDS.minimumRedemption) {
        redemptions++;
        fees += feeFixed + amount * feePct;
        redeemed += amount;
        let left = amount;
        for (const q of queue) {
          const take = Math.min(q.v, left);
          q.v -= take;
          left -= take;
        }
        queue = queue.filter((q) => q.v > 1e-12);
      }
    }
  }
  const outstanding = sum(queue.map((q) => q.v));
  return {
    allocated: memberMonthly * months,
    redeemed,
    fees,
    netToMember: redeemed - fees,
    breakage,
    outstanding,
    redemptions,
    feeShare: redeemed > 0 ? fees / redeemed : null,
    partnerFunded: partnerPerMember * months,
    // Liability can never exceed what was allocated from pools.
    liabilityBound: outstanding <= memberMonthly * months + 1e-9,
  };
}

// Outstanding liability at a platform size if allocations are held for
// `holdMonths` on average: floating value is bounded by the pools allocated;
// a fixed value is bounded only by the points outstanding.
export function liability(cal, m, N, { participation = PARTICIPATION, holdMonths = 12, fixedValue = 0.001, opts = {} } = {}) {
  const active = N * participation;
  const pool = perActive(cal, m, opts).fanPool * active;
  const points = cal.pointsPerActive * active;
  return { floating: pool * holdMonths, fixed: points * holdMonths * fixedValue, pointsOutstanding: points * holdMonths };
}

// Upside sensitivities (never the baseline): multipliers on consumption per
// active member, points per active member and active members.
export const UPSIDE = [
  { key: 'none', name: 'Baseline: no uplift (pilot assumption)', consumption: 1, points: 1, active: 1 },
  { key: 'r1', name: 'Creator response R1 (06 R5: views +9%, points +8%)', consumption: 1.09, points: 1.08, active: 1 },
  { key: 'r2', name: 'Creator response R2 (06 R5: views +16%, points +14%)', consumption: 1.16, points: 1.14, active: 1 },
  { key: 'growthHigh', name: 'Growth range "high" (06 R5.1: active +14.6%, views per active +8.8%)', consumption: 1.088, points: 1.088, active: 1.146 },
];

// ------------------------------------------------ follow-up (doc 23 section 11)
// The full chain with every link explicit, including direct-sold demand.
// Ads stay at one in twelve (AD_SPACING is fixed, not a parameter). Direct
// campaigns and sponsored placements run inside the same one in twelve slots
// under the approved ad rules; they change price and fill, never frequency.
// Every money figure is hypothetical.
export const AD_SPACING = 12;
export const PUBLISHING_ELASTICITY = 0.58; // views response to authentic posts, from 06 R5 (posts +16%, views +9%)

export const CHAIN_BASE = {
  views: null, // qualified views per active member a month (from calibration; 320 simulated)
  consumption: 1, // multiplier on views: sessions and views per session
  publishing: 1, // multiplier on genuine authentic posts (views follow with the elasticity)
  imprPerView: 1.5, // organic feed impressions per qualified view
  renderRate: 1, // filled slots that render as counted ad impressions
  fill: 0.5, // programmatic fill of the slots not sold direct
  progEcpm: 4, // programmatic eCPM
  directShare: 0, // share of slots sold direct or as sponsored placements (approved ad product)
  directCpm: 25, // direct-sold CPM
  servingCost: 0.25, // serving and partner costs, share of gross
  contentShare: 0.65, // eligible content-associated share of net
};

// Each link per active member a month.
export function fullChain(p) {
  const views = p.views * p.consumption * Math.pow(p.publishing, PUBLISHING_ELASTICITY);
  const organic = views * p.imprPerView;
  const slots = organic / AD_SPACING;
  const directImpr = slots * p.directShare * p.renderRate;
  const progImpr = slots * (1 - p.directShare) * p.fill * p.renderRate;
  const impressions = directImpr + progImpr;
  const gross = (directImpr * p.directCpm + progImpr * p.progEcpm) / 1000;
  const net = gross * (1 - p.servingCost);
  const eligible = net * p.contentShare;
  return {
    views,
    organic,
    slots,
    impressions,
    effectiveFill: slots > 0 ? impressions / slots : 0,
    effectiveEcpm: impressions > 0 ? (gross * 1000) / impressions : 0,
    gross,
    net,
    eligible,
    creators: eligible * SPLIT.creators,
    fanPool: eligible * SPLIT.fanPool,
    splitpostShare: eligible * SPLIT.splitpost,
    general: net - eligible,
  };
}

// Links of the chain with the assumption, its source and a range.
export const CHAIN_LINKS = [
  { key: 'consumption', link: 'Audience consumption (sessions, views per member)', low: 0.5, high: 3 },
  { key: 'publishing', link: 'Genuine publishing (authentic posts)', low: 0.5, high: 2 },
  { key: 'imprPerView', link: 'Organic impressions per qualified view', low: 1.2, high: 2.5 },
  { key: 'renderRate', link: 'Actual impressions (render and count)', low: 0.7, high: 1 },
  { key: 'fill', link: 'Fill rate (programmatic advertiser demand)', low: 0.2, high: 0.9 },
  { key: 'progEcpm', link: 'Programmatic eCPM', low: 1, high: 8 },
  { key: 'directShare', link: 'Direct partnerships: share of slots sold direct or sponsored at $25 CPM', low: 0, high: 0.5 },
  { key: 'servingCost', link: 'Serving and partner costs', low: 0.4, high: 0.15 },
  { key: 'contentShare', link: 'Eligible content-associated share of net', low: 0.5, high: 0.85 },
];

// Tornado: swing of an outcome when each link moves across its range, others
// at the base, sorted by swing. Points issuance is appended to show that it
// has no effect on money outcomes.
export function tornado(base, outcome = (c) => c.fanPool, links = CHAIN_LINKS) {
  const b = outcome(fullChain(base), base);
  const rows = links.map((l) => {
    const pl = { ...base, [l.key]: l.low };
    const ph = { ...base, [l.key]: l.high };
    const lo = outcome(fullChain(pl), pl);
    const hi = outcome(fullChain(ph), ph);
    return { key: l.key, link: l.link, low: lo, high: hi, swing: Math.abs(hi - lo), lowX: b !== 0 ? lo / b : 0, highX: b !== 0 ? hi / b : 0 };
  });
  rows.sort((x, y) => y.swing - x.swing);
  rows.push({ key: 'points', link: 'Points issuance (any earning structure)', low: b, high: b, swing: 0, lowX: 1, highX: 1 });
  return { base: b, rows };
}

// Rewards for active Clique participants rather than an average over all
// registered members. poolPerActive: fan pool per active authentic member.
export function participantRewards(cal, poolPerActive, { participation = PARTICIPATION } = {}) {
  const d = cal.distribution;
  const meanParticipant = poolPerActive * (1 - cal.abusiveShare);
  return {
    perRegisteredMember: meanParticipant * participation,
    meanParticipant,
    median: meanParticipant * d.p50,
    p75: meanParticipant * d.p75,
    topQuartileMean: meanParticipant * d.topQuartileMean,
    top10Mean: meanParticipant * d.top10Mean,
  };
}

// Named scenarios. A is the baseline of 23. Mechanisms are labelled: the
// approved ad product (one in twelve, 40:20:40) exists and is off; direct
// campaigns and sponsored placements are plausible future uses of it, not
// approved; partner funded marketplace rewards are a separate future budget
// outside 40:20:40 and are not modelled as revenue.
export const SCENARIOS_FU = [
  { key: 'A', name: 'A. Pilot baseline, programmatic only', mechanism: 'Approved ad product (off today)', p: {} },
  { key: 'B', name: 'B. Weak demand', mechanism: 'Approved ad product (off today)', p: { fill: 0.3, progEcpm: 1.5, renderRate: 0.85 } },
  { key: 'C', name: 'C. Engaged community, programmatic', mechanism: 'Approved ad product (off today)', p: { consumption: 2, publishing: 1.5, fill: 0.6 } },
  { key: 'D', name: 'D. Direct campaigns and sponsored placements', mechanism: 'Future use of the approved ad product (not approved)', p: { consumption: 1.5, directShare: 0.3, directCpm: 25 } },
  { key: 'E', name: 'E. Mature: engaged, direct-led', mechanism: 'Future use of the approved ad product (not approved)', p: { consumption: 3, publishing: 1.5, imprPerView: 2, fill: 0.7, progEcpm: 6, directShare: 0.5, directCpm: 30, contentShare: 0.75 } },
];

export function platformCost(cal, active, publishing = 1, costs = COSTS) {
  const posts = cal.postsPerCreator * publishing * cal.creatorsPerActive * active;
  return costs.infrastructureFixed + costs.infrastructurePerActive * active + costs.aiFixed + costs.aiPerPost * posts + costs.moderationFixed + costs.moderationPerActive * active;
}

export function scenarioOutcome(cal, sc, { sizes = [10000, 100000, 1000000] } = {}) {
  const p = { ...CHAIN_BASE, views: cal.qualifiedPerActive, ...sc.p };
  const c = fullChain(p);
  const r = participantRewards(cal, c.fanPool);
  return {
    chain: c,
    rewards: r,
    creatorPer1000Views: c.views > 0 ? (c.creators / c.views) * 1000 : 0,
    creator2000Fans: c.views > 0 ? (c.creators / c.views) * 2000 * 40 : 0,
    monthsToMinimumMedian: r.median > 0 ? THRESHOLDS.minimumRedemption / r.median : Infinity,
    margins: sizes.map((N) => {
      const active = N * PARTICIPATION;
      return { N, margin: (c.splitpostShare + c.general) * active - platformCost(cal, active, p.publishing) };
    }),
  };
}

// Eligible net revenue per active member a month needed for a participant at
// position `rel` (relative to the participant mean) to receive `target`.
export function requiredEligiblePerActive(cal, target, rel = 1) {
  return target / (SPLIT.fanPool * (1 - cal.abusiveShare) * rel);
}
// Effective CPM (gross per 1,000 counted impressions) needed for that, at a
// consumption multiplier and an effective fill.
export function requiredEffectiveEcpm(cal, target, rel, { consumption = 1, effectiveFill = 0.5, p = CHAIN_BASE } = {}) {
  const need = requiredEligiblePerActive(cal, target, rel);
  const impressions = ((cal.qualifiedPerActive * consumption * p.imprPerView) / AD_SPACING) * effectiveFill * p.renderRate;
  return (need / ((1 - p.servingCost) * p.contentShare) / impressions) * 1000;
}

// ---------------------------------------------------------------- report

const f0 = (n) => Math.round(n).toLocaleString('en-US');
const f1 = (n) => (Math.round(n * 10) / 10).toLocaleString('en-US', { minimumFractionDigits: 1 });
const pct = (n) => `${(Math.round(n * 1000) / 10).toFixed(1)}%`;
const usd = (n) => `$${n < 0 ? '-' : ''}${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
const usd2 = (n) => `$${n < 0 ? '-' : ''}${Math.abs(n).toFixed(2)}`;
const usd4 = (n) => `$${n.toFixed(4)}`;
const yrs = (months) => (months === Infinity ? 'never' : months > 1200 ? 'over 100 years' : months >= 24 ? `${f1(months / 12)} years` : `${f1(months)} months`);
const line = (c) => `| ${c.join(' | ')} |`;
const table = (head, rows) => [line(head), line(head.map(() => '---')), ...rows.map(line)].join('\n');

export function sustainabilityReport(cals, upsideCals = {}) {
  const m = MONETIZATION.moderate;
  const out = [];
  const eb2 = cals.find((c) => c.id === 'EB2');
  const ed = cals.find((c) => c.id === 'ED');

  out.push('#### S1. Calibration from the agent simulation (R0, no creator response; per active authentic member a month)\n');
  out.push(table(
    ['Alternative', 'Qualified views', 'Points (all confirmed)', 'Points per view', 'Abusive share', 'Genuine median', 'Low-frequency follower median', 'High activity median', 'Top 10% share', 'Bottom half share', 'Authentic posts per active creator'],
    cals.map((c) => [c.id, f0(c.qualifiedPerActive), f0(c.pointsPerActive), f1(c.pointsPerActive / c.qualifiedPerActive), pct(c.abusiveShare), f0(c.medians.genuine), f0(c.medians.lowfreq), f0(c.medians.high), pct(c.top10), pct(c.bottomHalf), f0(c.postsPerCreator)]),
  ));

  out.push('\n#### S2. Funding sustainability: fan pool against points, moderate monetization (hypothetical a month)\n');
  const rowsF = [];
  for (const c of cals) {
    for (const N of SIZES) {
      const f = funding(c, m, N);
      rowsF.push([c.id, f0(N), f0(f.points), usd(f.fanPool), usd(f.floatingAllocated), usd(f.floatingShortfall), usd(f.fixedCost), pct(f.fixedCoverage)]);
    }
  }
  out.push(table(['Alternative', 'Members', 'Points a month', 'Fan pool (20%)', 'Allocated under floating value', 'Shortfall under floating value', 'Cost if a point were fixed at $0.001', 'Pool coverage of that fixed cost'], rowsF));

  out.push('\n#### S3. Incentive sustainability: what a member would receive a month under floating valuation (hypothetical; fill 50%, ads one in twelve)\n');
  out.push('The per member value is the same at 1,000, 10,000 and 100,000 members: it depends on views per member and eCPM, not on platform size.\n');
  const rowsI = [];
  for (const c of cals) {
    for (const e of ECPMS) {
      const v = memberValue(c, m, { ecpm: e });
      rowsI.push([c.id, usd2(e), usd4(v.per1000Points), usd4(v.meanAuthentic), usd4(v.genuineMedian), usd4(v.lowfreq), usd4(v.high), yrs(v.monthsToMinimum('genuine'))]);
    }
  }
  out.push(table(['Alternative', 'eCPM', 'Value of 1,000 points', 'Mean authentic member', 'Genuine median', 'Low-frequency follower', 'High activity member', `Genuine median: time to a $${THRESHOLDS.minimumRedemption} minimum`], rowsI));

  out.push('\nPlatform totals at the moderate eCPM ($4), EB2 (the per member values above do not change with size):\n');
  out.push(table(['Members', 'Active', 'Fan pool a month', 'Creators 40% a month', 'Splitpost 40% plus general feed'], SIZES.map((N) => {
    const a = N * PARTICIPATION;
    const r = perActive(eb2, m);
    return [f0(N), f0(a), usd(r.fanPool * a), usd(r.creators * a), usd(r.splitpost * a)];
  })));

  out.push('\neCPM needed for a member to receive a threshold amount a month (moderate fill 50%):\n');
  out.push(table(['Alternative', 'Genuine median, $1', 'Genuine median, $5', 'Low-frequency follower, $1', 'High activity member, $1', 'Mean authentic member, $1'], cals.map((c) => [
    c.id,
    usd(requiredEcpm(c, m, THRESHOLDS.noticeable, 'genuine')),
    usd(requiredEcpm(c, m, THRESHOLDS.meaningful, 'genuine')),
    usd(requiredEcpm(c, m, THRESHOLDS.noticeable, 'lowfreq')),
    usd(requiredEcpm(c, m, THRESHOLDS.noticeable, 'high')),
    usd(requiredEcpm(c, m, THRESHOLDS.noticeable, 'mean')),
  ])));

  out.push('\nUpside only (not the baseline): EB2 genuine median a month at a $4 eCPM under assumed uplifts:\n');
  out.push(table(['Sensitivity', 'Value of 1,000 points', 'Genuine median a month', 'Mean authentic member a month', 'Fan pool at 10,000 members'], UPSIDE.map((u) => {
    const v = memberValue(eb2, m, { consumption: u.consumption, points: u.points });
    const pool = perActive(eb2, m, { consumption: u.consumption }).fanPool * 10000 * PARTICIPATION * u.active;
    return [u.name, usd4(v.per1000Points), usd4(v.genuineMedian), usd4(v.meanAuthentic), usd(pool)];
  })));
  if (upsideCals.r1 || upsideCals.r2) {
    out.push('\nLive EB2 response runs (same seed) for cross-checking the R1 and R2 multipliers:\n');
    out.push(table(['Run', 'Qualified views per active', 'Points per active', 'Value of 1,000 points at $4'], Object.entries(upsideCals).map(([k, c]) => [k.toUpperCase(), f0(c.qualifiedPerActive), f0(c.pointsPerActive), usd4(floatingValue(c, m) * 1000)])));
  }

  out.push('\n#### S4. Point dilution\n');
  out.push('Value of 1,000 points each simulated week (moderate monetization). Weeks 1 to 4 are a ramp: relationships reach Boost and Boost Plus and bonuses start.\n');
  const dil = cals.map((c) => ({ id: c.id, rows: weeklyDilution(c, m) }));
  const weeks = dil[0].rows.map((r) => r.week);
  const steady = (rows) => mean(rows.slice(4).map((r) => r.per1000));
  out.push(table(['Alternative', ...weeks.map((w) => `Week ${w}`), 'Weeks 5 to 12 against week 1'], dil.map((d) => [d.id, ...d.rows.map((r) => (r.per1000 == null ? 'n/a' : usd4(r.per1000))), pct(steady(d.rows) / d.rows[0].per1000 - 1)])));
  out.push('\nAbuse and issuance stress, EB2 steady state (value lost by authentic members, share of the pool):\n');
  out.push(table(['Case', 'Abusive share of points', 'Pool lost by authentic members', 'Value of 1,000 points', 'Pool per authentic active member a month'], [
    ['Simulated, safeguards on', eb2.abusiveShare],
    ['Resampled central, 4% uncaught abusive accounts (X7)', 0.07],
    ['Stress, 10% abusive accounts (X7)', 0.166],
    ['Safeguards off, core rules only (X1)', 0.214],
    ['Abuse-free reference', 0],
  ].map(([n, a]) => { const d = abuseDilution(eb2, m, a); return [n, pct(a), pct(d.lost), usd4(d.per1000), usd4(d.authenticMember)]; })));
  out.push('\nSettlement fairness when issuance per active member grows 2% a month and revenue does not (EB2):\n');
  const sf = settlementFairness(eb2, m, { months: 12, pointsGrowth: 0.02 });
  out.push(table(['Month', 'Period valuation: value of 1,000 points earned that month', 'Stock valuation: value of 1,000 outstanding points'], sf.rows.filter((r) => [1, 3, 6, 12].includes(r.month)).map((r) => [String(r.month), usd4(r.periodPer1000), usd4(r.stockPer1000)])));
  out.push(`\nUnder stock valuation a member's month 1 points lose ${pct(sf.month1LossUnderStock)} of their value by month 12; under period valuation they keep it.`);

  out.push('\n#### S5. Creator earning potential under the 40% creator share (hypothetical a month)\n');
  out.push(table(['eCPM', 'Per 1,000 qualified views of the creator\'s posts', 'Views a month for $10', 'Views a month for $100', 'Views a month for $1,000', 'Creator with 100 fans viewing 40 posts a month', 'Creator with 2,000 fans viewing 40 posts a month'], ECPMS.map((e) => [
    usd2(e),
    usd4(creatorEarnings(m, { ecpm: e })),
    f0(viewsForCreatorIncome(m, 10, { ecpm: e })),
    f0(viewsForCreatorIncome(m, 100, { ecpm: e })),
    f0(viewsForCreatorIncome(m, 1000, { ecpm: e })),
    usd2(creatorEarnings(m, { ecpm: e, qualifiedViews: 100 * 40 })),
    usd2(creatorEarnings(m, { ecpm: e, qualifiedViews: 2000 * 40 })),
  ])));
  const meanCreator = (perActive(eb2, m).creators) / eb2.creatorsPerActive;
  out.push(`\nThe mean active creator in the simulated community (EB2, $4 eCPM): ${usd2(meanCreator)} a month.`);

  out.push('\n#### S6. Advertiser demand (ads fixed at one in twelve organic items)\n');
  out.push(table(['Members', 'Ad slots a month', 'Filled at 50%', `Direct campaigns of ${f0(DIRECT_CAMPAIGN_IMPRESSIONS)} impressions`], SIZES.map((N) => {
    const inv = inventory(eb2, m, N);
    return [f0(N), f0(inv.slots), f0(inv.filled), f1(inv.directCampaigns)];
  })));
  out.push(`\nMembers needed (at 50% active and 50% fill) to fill one direct campaign a month: ${f0(inventory(eb2, m, 1).membersForOneCampaign)}.`);
  out.push('\nFan pool per active member a month by fill and eCPM (EB2 views; hypothetical):\n');
  out.push(table(['Fill', ...ECPMS.map((e) => `eCPM ${usd2(e)}`)], FILLS.map((fl) => [pct(fl), ...ECPMS.map((e) => usd4(perActive(eb2, m, { ecpm: e, fill: fl }).fanPool))])));

  out.push('\n#### S7. Platform contribution margin (Splitpost 40% plus general feed revenue, minus infrastructure, AI and moderation; hypothetical a month)\n');
  const rowsM = [];
  for (const N of SIZES) {
    for (const [k, mm] of Object.entries(MONETIZATION)) {
      const p = platformMargin(eb2, mm, N);
      rowsM.push([f0(N), mm.name, usd(p.revenue), usd(p.infrastructure), usd(p.ai), usd(p.moderation), usd(p.margin), usd2(p.perActive)]);
    }
  }
  out.push(table(['Members', 'Monetization', 'Splitpost revenue', 'Infrastructure', 'AI classification', 'Moderation', 'Contribution margin', 'Per active member'], rowsM));
  out.push('\nBreak-even eCPM for Splitpost\'s share to cover its costs (fill 50%):\n');
  out.push(table(['Members', ...cals.map((c) => c.id)], SIZES.map((N) => [f0(N), ...cals.map((c) => usd(breakEvenEcpm(c, m, N)))])));
  out.push('\nUpside only: EB2 margin at 100,000 members under assumed uplifts (moderate monetization):\n');
  out.push(table(['Sensitivity', 'Contribution margin'], UPSIDE.map((u) => [u.name, usd(platformMargin(eb2, m, 100000 * u.active, { consumption: u.consumption }).margin)])));

  out.push('\n#### S8. Future marketplace redemption economics (one representative member, 24 months, floating value; hypothetical)\n');
  out.push(`Minimum redemption $${THRESHOLDS.minimumRedemption}, allocations expire after 12 months, members redeem half their balance when they can, fees $0.30 plus 5% a redemption. Breakage returns to the fan pool.\n`);
  const cases = [];
  for (const e of [4, 15]) {
    for (const who of ['genuine', 'high']) {
      const v = memberValue(eb2, m, { ecpm: e });
      const monthly = who === 'genuine' ? v.genuineMedian : v.high;
      cases.push([`EB2 ${who === 'genuine' ? 'genuine median' : 'high activity'}, eCPM ${usd2(e)}`, monthly]);
    }
  }
  cases.push(['Reference: a member receiving $1 a month', 1]);
  cases.push(['Reference: a member receiving $5 a month', 5]);
  out.push(table(['Case', 'Allocated a month', 'Allocated over 24 months', 'Redemptions', 'Redeemed', 'Fees', 'Breakage (returned to pool)', 'Outstanding at month 24'], cases.map(([n, v]) => {
    const r = marketplace({ memberMonthly: v });
    return [n, usd4(v), usd2(r.allocated), String(r.redemptions), usd2(r.redeemed), usd2(r.fees), usd2(r.breakage), usd2(r.outstanding)];
  })));
  out.push('\nOutstanding liability at 10,000 members if a year of allocations were outstanding (moderate monetization):\n');
  out.push(table(['Alternative', 'Points outstanding', 'Floating value: liability (bounded by pools)', 'If a point were fixed at $0.001'], cals.map((c) => {
    const L = liability(c, m, 10000);
    return [c.id, f0(L.pointsOutstanding), usd(L.floating), usd(L.fixed)];
  })));
  const ed4 = memberValue(ed, m).genuineMedian;
  out.push(`\nED genuine median at $4 for comparison: ${usd4(ed4)} a month.`);
  out.push('\n' + followupReport(eb2));
  return out.join('\n');
}

export function followupReport(cal) {
  const out = [];
  const base = { ...CHAIN_BASE, views: cal.qualifiedPerActive };
  const c = fullChain(base);
  out.push('#### S9. The chain link by link, EB2 baseline (per active member a month; hypothetical)\n');
  out.push(table(['Link', 'Value', 'Assumption', 'Source', 'Range tested'], [
    ['Qualified views', f0(c.views), 'Sessions and views per member', 'Agent simulation (not measured)', '0.5x to 3x'],
    ['Organic impressions', f0(c.organic), `${base.imprPerView} per qualified view`, '06 R7 assumption', '1.2 to 2.5'],
    ['Advertising inventory (slots)', f1(c.slots), 'One ad in twelve organic items', 'Founder policy (fixed)', 'not varied'],
    ['Actual impressions', f1(c.impressions), `Fill ${pct(base.fill)}, render ${pct(base.renderRate)}, direct share ${pct(base.directShare)}`, '06 R7 assumption', 'fill 20% to 90%; render 70% to 100%'],
    ['Advertising pricing', usd2(c.effectiveEcpm), `Programmatic eCPM ${usd2(base.progEcpm)}; direct CPM ${usd2(base.directCpm)} when sold`, 'Planning assumptions, not market research', 'programmatic $1 to $8; direct 0% to 50% of slots'],
    ['Gross revenue', usd4(c.gross), 'Impressions x price', 'Derived', ''],
    ['Eligible net revenue', usd4(c.eligible), `Net of ${pct(base.servingCost)} serving; ${pct(base.contentShare)} content-associated`, '06 R7 assumption', 'serving 15% to 40%; eligible 50% to 85%'],
    ['Creator earnings (40%)', usd4(c.creators), '40:20:40', 'Approved', 'not varied'],
    ['Fan reward funding (20%)', usd4(c.fanPool), '40:20:40', 'Approved', 'not varied'],
    ['Splitpost (40%) plus general feed', usd4(c.splitpostShare + c.general), '40:20:40; general feed to Splitpost', 'Approved rules', 'not varied'],
  ]));

  const t = tornado(base);
  out.push(`\n#### S10. Tornado: fan reward funding per active member a month (EB2; hypothetical), ranked by effect\n`);
  out.push(`Base: ${usd4(t.base)}.\n`);
  out.push(table(['Rank', 'Link', 'Low end', 'High end', 'Low (x base)', 'High (x base)'], t.rows.map((r, i) => [String(i + 1), r.link, usd4(r.low), usd4(r.high), `${r.lowX.toFixed(2)}x`, `${r.highX.toFixed(2)}x`])));
  const tm = tornado(base, (ch, p) => {
    const active = 100000 * PARTICIPATION;
    return (ch.splitpostShare + ch.general) * active - platformCost(cal, active, p.publishing);
  });
  out.push('\nSame links, platform contribution margin at 100,000 members (a month; hypothetical):\n');
  out.push(table(['Rank', 'Link', 'Low end', 'High end'], tm.rows.map((r, i) => [String(i + 1), r.link, usd(r.low), usd(r.high)])));

  const d = cal.distribution;
  const outs = SCENARIOS_FU.map((sc) => ({ sc, o: scenarioOutcome(cal, sc) }));
  out.push('\n#### S11. Average member against active Clique participants (EB2 points distribution; hypothetical a month)\n');
  out.push(`Active authentic participants in the run: ${d.n}. Relative to the participant mean: median ${d.p50.toFixed(2)}x, 75th percentile ${d.p75.toFixed(2)}x, top quartile mean ${d.topQuartileMean.toFixed(2)}x, top 10% mean ${d.top10Mean.toFixed(2)}x.\n`);
  out.push(table(['Scenario', 'Mechanism', 'Per registered member (50% active)', 'Mean participant', 'Median participant', '75th percentile', 'Top quartile mean', 'Top 10% mean', 'Median: time to $5'], outs.map(({ sc, o }) => [sc.name, sc.mechanism, usd4(o.rewards.perRegisteredMember), usd4(o.rewards.meanParticipant), usd4(o.rewards.median), usd4(o.rewards.p75), usd4(o.rewards.topQuartileMean), usd4(o.rewards.top10Mean), yrs(o.monthsToMinimumMedian)])));

  out.push('\n#### S12. Named scenarios: the whole chain (hypothetical a month)\n');
  out.push(table(['Scenario', 'Views per active member', 'Counted impressions', 'Effective CPM', 'Eligible net per active member', 'Creator per 1,000 views', 'Creator with 2,000 fans (40 views each)', 'Margin at 10,000 members', 'Margin at 100,000', 'Margin at 1,000,000'], outs.map(({ sc, o }) => [sc.name, f0(o.chain.views), f1(o.chain.impressions), usd2(o.chain.effectiveEcpm), usd4(o.chain.eligible), usd4(o.creatorPer1000Views), usd2(o.creator2000Fans), ...o.margins.map((m) => usd(m.margin))])));

  out.push('\n#### S13. What must be true: effective CPM needed for a participant to receive a monthly amount (50% effective fill; hypothetical)\n');
  out.push(table(['Consumption', 'Median participant $1', 'Top quartile mean $1', 'Top quartile mean $5', 'Top 10% mean $5'], [1, 2, 3, 5].map((k) => [
    `${k}x simulated views (${f0(cal.qualifiedPerActive * k)})`,
    usd(requiredEffectiveEcpm(cal, 1, d.p50, { consumption: k })),
    usd(requiredEffectiveEcpm(cal, 1, d.topQuartileMean, { consumption: k })),
    usd(requiredEffectiveEcpm(cal, 5, d.topQuartileMean, { consumption: k })),
    usd(requiredEffectiveEcpm(cal, 5, d.top10Mean, { consumption: k })),
  ])));
  out.push(`\nEligible net revenue per active member a month needed: median participant $1, ${usd2(requiredEligiblePerActive(cal, 1, d.p50))}; top quartile mean $5, ${usd2(requiredEligiblePerActive(cal, 5, d.topQuartileMean))} (baseline ${usd4(c.eligible)}).`);
  return out.join('\n');
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const arg = (name, dflt) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > -1 ? Number(process.argv[i + 1]) : dflt;
  };
  const seed = arg('seed', 20261203);
  const members = arg('members', 1000);
  const world = buildExtWorld({ seed, members, response: RESPONSE_NONE });
  const cals = ALTERNATIVES.map((cfg) => calibrate(world, cfg));
  const upside = {
    r1: calibrate(buildExtWorld({ seed, members, response: RESPONSE_MODERATE }), EB2),
    r2: calibrate(buildExtWorld({ seed, members, response: RESPONSE_STRONG }), EB2),
  };
  console.log(sustainabilityReport(cals, upside));
  if (process.argv.includes('--json')) console.log(JSON.stringify(cals.map(({ weekly, ...c }) => c), null, 2));
}
