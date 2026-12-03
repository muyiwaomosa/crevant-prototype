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
});
