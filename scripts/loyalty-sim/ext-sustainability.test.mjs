// Tests for the economic sustainability module (23-ECONOMIC-SUSTAINABILITY.md).
// Fixed seeds throughout. Run: node --test scripts/loyalty-sim/*.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EA, EB2, ED } from './ext-configs.mjs';
import { buildExtWorld } from './ext-world.mjs';
import { MONETIZATION } from './ext-economics.mjs';
import { mulberry32 } from './world.mjs';
import {
  SPLIT, THRESHOLDS, UPSIDE, calibrate, perActive, floatingValue, memberValue, requiredEcpm, funding, abuseDilution,
  settlementFairness, creatorEarnings, viewsForCreatorIncome, inventory, platformMargin, breakEvenEcpm, marketplace, liability,
  AD_SPACING, CHAIN_BASE, CHAIN_LINKS, fullChain, tornado, participantDistribution, participantRewards, SCENARIOS_FU, scenarioOutcome,
  requiredEligiblePerActive, requiredEffectiveEcpm,
} from './ext-sustainability.mjs';

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} != ${b}`);
const cal = {
  id: 'T',
  qualifiedPerActive: 320,
  pointsPerActive: 1450,
  authenticPointsPerActive: 1410,
  abusiveShare: 0.026,
  connectionsPerActive: 9,
  creatorsPerActive: 0.15,
  postsPerCreator: 50,
  medians: { genuine: 1170, lowfreq: 450, highfreq: 2000, high: 4750 },
  top10: 0.28,
  bottomHalf: 0.23,
  weekly: [],
};
const m = MONETIZATION.moderate;

test('sustainability: 40:20:40 is preserved, ads stay at one in twelve, and no revenue funds nothing', () => {
  assert.deepEqual(SPLIT, { creators: 0.4, fanPool: 0.2, splitpost: 0.4 });
  for (const mm of Object.values(MONETIZATION)) assert.equal(mm.adSpacing, 12);
  const r = perActive(cal, m);
  close(r.creators, r.eligible * 0.4);
  close(r.fanPool, r.eligible * 0.2);
  close(r.splitpost - r.general, r.eligible * 0.4);
  const zero = memberValue(cal, MONETIZATION.zero);
  assert.equal(zero.perPoint, 0);
  assert.equal(zero.genuineMedian, 0);
  assert.equal(zero.monthsToMinimum('genuine'), Infinity);
  assert.equal(UPSIDE[0].consumption, 1);
  assert.equal(UPSIDE[0].points, 1);
  assert.equal(UPSIDE[0].active, 1);
});

test('funding: floating value never allocates more than the pool, whatever the issuance', () => {
  const rng = mulberry32(20261203);
  for (let i = 0; i < 50; i++) {
    const c = { ...cal, pointsPerActive: 100 + rng() * 10000, qualifiedPerActive: 50 + rng() * 1000 };
    const f = funding(c, m, 10000, { ecpm: 1 + rng() * 20, fill: rng() });
    close(f.floatingAllocated, f.fanPool);
    assert.equal(f.floatingShortfall, 0);
  }
  assert.ok(funding(cal, m, 10000).fixedCoverage < 0.01);
});

test('incentives: per member value does not depend on platform size, is linear in eCPM, and required eCPM inverts it', () => {
  const a = funding(cal, m, 1000);
  const b = funding(cal, m, 100000);
  close(a.fanPool / a.active, b.fanPool / b.active);
  close(memberValue(cal, m, { ecpm: 8 }).genuineMedian, 2 * memberValue(cal, m, { ecpm: 4 }).genuineMedian);
  for (const who of ['genuine', 'lowfreq', 'high']) {
    const e = requiredEcpm(cal, m, THRESHOLDS.noticeable, who);
    close(memberValue(cal, m, { ecpm: e })[who === 'genuine' ? 'genuineMedian' : who], THRESHOLDS.noticeable, 1e-9);
  }
  // More points for the same pool: a lower value per point, the same pool.
  assert.ok(floatingValue({ ...cal, pointsPerActive: 2900 }, m) < floatingValue(cal, m));
  close(memberValue({ ...cal, pointsPerActive: 2900 }, m).meanAuthentic, memberValue(cal, m).meanAuthentic);
});

test('dilution: abusive points lower authentic value; stock valuation dilutes early points, period valuation does not', () => {
  const xs = [0, 0.026, 0.07, 0.166].map((a) => abuseDilution(cal, m, a));
  for (let i = 1; i < xs.length; i++) assert.ok(xs[i].per1000 < xs[i - 1].per1000 && xs[i].authenticMember < xs[i - 1].authenticMember);
  const flat = settlementFairness(cal, m, { pointsGrowth: 0 });
  close(flat.month1LossUnderStock, 0);
  const grow = settlementFairness(cal, m, { pointsGrowth: 0.02 });
  assert.ok(grow.month1LossUnderStock > 0);
  assert.ok(grow.rows[11].periodPer1000 < grow.rows[0].periodPer1000);
  assert.ok(grow.rows[11].stockPer1000 > grow.rows[11].periodPer1000);
});

test('creators, advertisers and margin: linear earnings, fixed inventory per member, break-even eCPM falls with size', () => {
  close(creatorEarnings(m, { qualifiedViews: 2000 }), 2 * creatorEarnings(m, { qualifiedViews: 1000 }));
  close(creatorEarnings(m, { qualifiedViews: viewsForCreatorIncome(m, 100) }), 100, 1e-9);
  const inv = inventory(cal, m, 10000);
  close(inv.slots, (cal.qualifiedPerActive * m.impressionsPerQualified * 5000) / 12);
  const off = platformMargin(cal, MONETIZATION.zero, 10000);
  close(off.margin, -off.costs);
  const sizes = [1000, 10000, 100000].map((N) => breakEvenEcpm(cal, m, N));
  assert.ok(sizes[0] > sizes[1] && sizes[1] > sizes[2]);
  close(platformMargin(cal, m, 10000, { ecpm: sizes[1] }).margin, 0, 1e-6);
});

test('marketplace: liability is bounded by allocations; balances below the minimum lapse as breakage', () => {
  const tiny = marketplace({ memberMonthly: 0.006, months: 24, expiryMonths: 12 });
  assert.equal(tiny.redemptions, 0);
  close(tiny.breakage, 0.006 * 12);
  close(tiny.breakage + tiny.outstanding, tiny.allocated);
  assert.ok(tiny.liabilityBound);
  const five = marketplace({ memberMonthly: 5, months: 24 });
  assert.ok(five.redemptions > 0 && five.fees > 0 && five.netToMember < five.redeemed);
  close(five.redeemed + five.breakage + five.outstanding, five.allocated, 1e-9);
  const L = liability(cal, m, 10000);
  assert.ok(L.floating < L.fixed);
});

test('calibration from the agent simulation is deterministic and orders issuance EA > EB2 > ED', () => {
  const w = buildExtWorld({ seed: 7, members: 120 });
  const a = calibrate(w, EB2, 28);
  const b = calibrate(buildExtWorld({ seed: 7, members: 120 }), EB2, 28);
  assert.deepEqual(a, b);
  assert.equal(a.weekly.length, 4);
  const ea = calibrate(w, EA, 28);
  const ed = calibrate(w, ED, 28);
  assert.ok(ea.pointsPerActive > a.pointsPerActive && a.pointsPerActive > ed.pointsPerActive);
  assert.ok(a.qualifiedPerActive > 0);
  // Revenue follows views, not points: ED's floating value per point is higher.
  assert.ok(floatingValue(ed, m) > floatingValue(a, m));
  // Participant distribution is measured from the run.
  assert.ok(a.distribution.n > 0 && a.distribution.p50 > 0 && a.distribution.topQuartileMean > 1);
});

// ---- follow-up (doc 23 section 11)
const fuCal = { ...cal, distribution: participantDistribution(Array.from({ length: 400 }, (_, i) => Math.floor(mulberry32(42 + i)() * 3000))) };

test('full chain: reproduces the 23 chain at the base, keeps one in twelve and 40:20:40, and direct share at zero changes nothing', () => {
  assert.equal(AD_SPACING, 12);
  assert.ok(!('adSpacing' in CHAIN_BASE));
  const base = { ...CHAIN_BASE, views: cal.qualifiedPerActive };
  const c = fullChain(base);
  const old = perActive(cal, m);
  close(c.fanPool, old.fanPool);
  close(c.creators, old.creators);
  close(c.splitpostShare + c.general, old.splitpost);
  close(c.slots, (cal.qualifiedPerActive * 1.5) / 12);
  close(fullChain({ ...base, directCpm: 99 }).fanPool, c.fanPool);
  close(c.creators, 2 * c.fanPool);
  // Direct demand fills its share fully at its own price.
  const d = fullChain({ ...base, directShare: 0.3 });
  assert.ok(d.impressions > c.impressions && d.effectiveEcpm > c.effectiveEcpm);
});

test('tornado: every link moves the outcome, points issuance never does, ranked by swing', () => {
  const t = tornado({ ...CHAIN_BASE, views: 320 });
  assert.equal(t.rows.length, CHAIN_LINKS.length + 1);
  const last = t.rows[t.rows.length - 1];
  assert.equal(last.key, 'points');
  assert.equal(last.swing, 0);
  for (let i = 1; i < t.rows.length; i++) assert.ok(t.rows[i - 1].swing >= t.rows[i].swing);
  for (const r of t.rows.slice(0, -1)) assert.ok(r.swing > 0, r.key);
  assert.equal(t.rows[0].key, 'directShare');
});

test('participants: the pool concentrates on active participants; median below mean below top quartile below top 10%', () => {
  const d = fuCal.distribution;
  assert.equal(d.n, 400);
  assert.ok(d.p25 < d.p50 && d.p50 < d.p75 && d.p75 < d.topQuartileMean && d.topQuartileMean < d.top10Mean);
  const r = participantRewards(fuCal, 0.01);
  close(r.perRegisteredMember, r.meanParticipant * 0.5);
  assert.ok(r.median < r.topQuartileMean && r.topQuartileMean < r.top10Mean);
  assert.deepEqual(participantDistribution([]), { n: 0, p25: 0, p50: 0, p75: 0, p90: 0, topQuartileMean: 0, top10Mean: 0 });
});

test('scenarios and thresholds: the mature scenario beats the baseline; the required CPM delivers the target', () => {
  const [a, b] = ['A', 'E'].map((k) => scenarioOutcome(fuCal, SCENARIOS_FU.find((s) => s.key === k)));
  assert.equal(SCENARIOS_FU[0].key, 'A');
  assert.deepEqual(SCENARIOS_FU[0].p, {});
  assert.ok(b.rewards.median > a.rewards.median && b.margins[1].margin > a.margins[1].margin);
  assert.ok(scenarioOutcome(fuCal, SCENARIOS_FU.find((s) => s.key === 'B')).rewards.median < a.rewards.median);
  const rel = fuCal.distribution.topQuartileMean;
  const e = requiredEffectiveEcpm(fuCal, 5, rel, { consumption: 2 });
  const c = fullChain({ ...CHAIN_BASE, views: fuCal.qualifiedPerActive, consumption: 2, fill: 0.5, progEcpm: e });
  close(participantRewards(fuCal, c.fanPool).topQuartileMean, 5, 1e-9);
  close(c.eligible, requiredEligiblePerActive(fuCal, 5, rel), 1e-9);
});
