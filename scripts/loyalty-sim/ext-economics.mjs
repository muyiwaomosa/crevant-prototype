// Economic chain for the revised loyalty simulation (founder direction of
// December 3, section 7.7 and 8, and the supplementary clarification on the
// economic flywheel). ILLUSTRATIVE, UNAPPROVED assumptions throughout.
//
// Simulated points are not liabilities. Every money figure below is a
// hypothetical "if" calculation: advertising is off, points have no value
// and cannot be redeemed, and no partner funding is assumed.
//
// Chain: qualified consumption by authentic members -> organic impressions
// (not every impression qualifies, not every post is seen) -> ad slots at a
// fixed, conservative frequency (never raised to fund points) -> filled
// impressions (fill rate, advertiser demand) -> gross revenue (eCPM) -> net
// after serving and partner costs -> eligible net content-associated revenue
// (40% creators, 20% fan pool, 40% Splitpost) and general feed revenue
// (100% Splitpost under the existing rules) -> operating costs -> margin.
// Abusive accounts' consumption is invalid traffic: it creates no revenue.

import { mulberry32 } from './world.mjs';
import { topShare } from './metrics.mjs';

export const SPLIT = { creators: 0.4, fanPool: 0.2, splitpost: 0.4 }; // approved baseline, unchanged

// All money in Canadian dollars a month. Values are assumptions for a
// sensitivity analysis, not forecasts.
export const MONETIZATION = {
  zero: { name: 'Advertising off (the MVP today)', impressionsPerQualified: 1.5, adSpacing: 12, fill: 0, ecpm: 0, servingCost: 0, contentShare: 0.65, opCostPerActive: 0.08, fixedCost: 3000 },
  conservative: { name: 'Conservative', impressionsPerQualified: 1.4, adSpacing: 12, fill: 0.3, ecpm: 1.5, servingCost: 0.3, contentShare: 0.6, opCostPerActive: 0.08, fixedCost: 3000 },
  moderate: { name: 'Moderate', impressionsPerQualified: 1.5, adSpacing: 12, fill: 0.5, ecpm: 4, servingCost: 0.25, contentShare: 0.65, opCostPerActive: 0.07, fixedCost: 3000 },
  optimistic: { name: 'Optimistic', impressionsPerQualified: 1.6, adSpacing: 12, fill: 0.7, ecpm: 8, servingCost: 0.2, contentShare: 0.7, opCostPerActive: 0.06, fixedCost: 3000 },
};

// Hypothetical value of one point if points were ever redeemable.
export const POINT_VALUES = [0.0005, 0.001, 0.0025];

// flow: the `flow` block of summarizeExt (per month, at the simulated size).
// scale multiplies volumes (platform size relative to the simulation).
// revenueFrom: another flow whose activity sets revenue (participation up,
// revenue flat).
export function monetize(flow, m, { scale = 1, revenueFrom = null, abusiveShare = 0 } = {}) {
  const src = revenueFrom || flow;
  const qualified = src.qualified30 * scale;
  const organic = qualified * m.impressionsPerQualified;
  const slots = organic / m.adSpacing;
  const filled = slots * m.fill;
  const gross = (filled * m.ecpm) / 1000;
  const net = gross * (1 - m.servingCost);
  const eligible = net * m.contentShare;
  const general = net - eligible;
  const creators = eligible * SPLIT.creators;
  const fanPool = eligible * SPLIT.fanPool;
  const splitpost = eligible * SPLIT.splitpost + general;
  const active = flow.activeAuthentic * scale;
  const opCost = active * m.opCostPerActive + m.fixedCost;
  const points = flow.totalPoints30 * scale;
  const authenticPoints = flow.authenticPoints30 * scale;
  const connections = flow.waccc * scale;
  const per1000 = (x) => (points > 0 ? x / (points / 1000) : 0);
  const out = {
    qualified,
    organic,
    slots,
    filled,
    gross,
    net,
    eligible,
    general,
    creators,
    fanPool,
    splitpost,
    opCost,
    margin: splitpost - opCost,
    points,
    authenticPoints,
    eligiblePer1000Points: per1000(eligible),
    fanPoolPer1000Points: per1000(fanPool),
    creatorPerRelationship: connections > 0 ? creators / connections : 0,
    floatingPointValue: points > 0 ? fanPool / points : 0,
    // Value legitimate members lose to abusive points under floating valuation.
    dilution: fanPool * abusiveShare,
    byValue: POINT_VALUES.map((v) => {
      const cost = points * v;
      const shortfall = Math.max(0, cost - fanPool);
      return { v, cost, shortfall, marginAfter: splitpost - opCost - shortfall, coverage: cost > 0 ? fanPool / cost : 0 };
    }),
  };
  return out;
}

// Incremental revenue against incremental reward funding, from a baseline.
export function incremental(base, alt, v) {
  const dRevenue = alt.eligible + alt.general - (base.eligible + base.general);
  const dFunding = (alt.points - base.points) * v;
  return { dRevenue, dFunding, ratio: dFunding > 0 ? dRevenue / dFunding : null, dFanPool: alt.fanPool - base.fanPool };
}

// Scales a simulated distribution of 30 day points to a platform of N
// members with a participation rate (active share) and an abusive account
// prevalence, by deterministic resampling. Inactive members earn nothing.
export function scaleDistribution(sim, N, { participation = 0.5, abusivePrevalence = 0.04, seed = 7 } = {}) {
  const rng = mulberry32(seed + N);
  const active = Math.round(N * participation);
  const abusive = Math.round(active * abusivePrevalence);
  const pick = (arr) => (arr.length ? arr[Math.floor(rng() * arr.length)] : 0);
  const values = [];
  const cls = [];
  for (let i = 0; i < active - abusive; i++) {
    // Keep the simulated ratio of high-activity to other genuine members.
    const high = rng() < sim.highShare;
    values.push(pick(high ? sim.high : sim.genuine));
    cls.push(high ? 'high' : 'genuine');
  }
  for (let i = 0; i < abusive; i++) {
    values.push(pick(sim.abusive));
    cls.push('abusive');
  }
  for (let i = active; i < N; i++) {
    values.push(0);
    cls.push('inactive');
  }
  const total = values.reduce((a, b) => a + b, 0);
  const byClass = { genuine: 0, high: 0, abusive: 0 };
  values.forEach((v, i) => {
    if (byClass[cls[i]] !== undefined) byClass[cls[i]] += v;
  });
  return {
    N,
    active,
    total,
    perActive: total / Math.max(1, active),
    perCreator: total / Math.max(1, Math.round(N / 8)),
    top1: topShare(values, 0.01),
    top10: topShare(values, 0.1),
    abusiveShare: byClass.abusive / Math.max(1, total),
    byClass,
  };
}

// The per-class 30 day samples of active members from one simulation run.
export function samplesFrom(summary, world) {
  const genuine = [];
  const high = [];
  const abusive = [];
  for (const m of world.members) {
    const v = summary.per30ByMember.get(m.id) || 0;
    if (v <= 0) continue;
    if (['fake', 'ring', 'ringCreator', 'cycler'].includes(m.kind)) abusive.push(v);
    else if (m.kind === 'high') high.push(v);
    else genuine.push(v);
  }
  return { genuine, high, abusive, highShare: high.length / Math.max(1, high.length + genuine.length) };
}
