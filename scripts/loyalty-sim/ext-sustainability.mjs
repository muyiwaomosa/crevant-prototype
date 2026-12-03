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
    bottomHalf: per30.length ? sum([...per30].sort((a, b) => a - b).slice(0, Math.floor(per30.length / 2))) / Math.max(1, sum(per30)) : 0,
    weekly,
  };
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
