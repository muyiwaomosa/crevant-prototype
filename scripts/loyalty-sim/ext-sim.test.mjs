// node --test scripts/loyalty-sim/*.test.mjs
// Tests for the revised loyalty simulation (EA, EB1, EB2, EC, ED). All
// deterministic: fixed seeds, no randomness outside hash01 and mulberry32.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LoyaltyEngine } from './engine.mjs';
import { C } from './configs.mjs';
import { ExtLoyaltyEngine } from './ext-engine.mjs';
import { EA, EB1, EB2, EC, ED, ED_AS_C, ALTERNATIVES, RECOMMENDED, APPROVAL, PROGRESSION_FOUR_WEEKS, EMERGENCY_CEILINGS_BONUS_PAUSE, EMERGENCY_HALF_BASE } from './ext-configs.mjs';
import { buildExtWorld, runExt, RESPONSE_MODERATE } from './ext-world.mjs';
import { summarizeExt, slotValue, PATTERNS } from './ext-metrics.mjs';
import { monetize, MONETIZATION, scaleDistribution, samplesFrom, SPLIT, incremental } from './ext-economics.mjs';
import { SCENARIOS, runScenario } from './ext-scenarios.mjs';
import { project, RANGES, WEIGHTS, growthTable } from './ext-growth.mjs';
import { mulberry32 } from './world.mjs';

const plain = (cfg, over = {}) => new ExtLoyaltyEngine({ ...cfg, integrity: {}, emergency: {}, ...over });

test('alternative ids are distinct from the first-round configurations and marked unapproved', () => {
  const ids = ALTERNATIVES.map((c) => c.id);
  assert.deepEqual(ids, ['EA', 'EB1', 'EB2', 'EC', 'ED']);
  for (const id of ids) assert.ok(!['A-raw', 'A-norm', 'B', 'C'].includes(id));
  for (const c of [...ALTERNATIVES, RECOMMENDED]) {
    assert.equal(c.approval, APPROVAL);
    for (const k of ['base', 'bonus', 'progression', 'integrity', 'emergency']) assert.ok(c[k], `${c.id} configures ${k}`);
  }
});

test('ED reproduces Configuration C award for award (scripted random sequence)', () => {
  const rng = mulberry32(99);
  const a = new LoyaltyEngine(C);
  const b = new ExtLoyaltyEngine({ ...ED_AS_C, emergency: {} });
  const creators = ['c1', 'c2', 'c3', 'c4'];
  for (const cr of creators) {
    a.add('fan', cr, 0);
    b.add('fan', cr, 0);
  }
  let n = 0;
  for (let day = 0; day < 84; day++) {
    for (const cr of creators) {
      const k = Math.floor(rng() * 4);
      for (let i = 0; i < k; i++) {
        const id = `p${n++}`;
        a.publish(id, cr, day);
        b.publish(id, cr, day);
      }
    }
    for (let i = Math.max(0, n - 40); i < n; i++) {
      if (rng() < 0.4) {
        const ra = a.consume('fan', `p${i}`, day);
        const rb = b.consume('fan', `p${i}`, day);
        assert.equal(rb.awarded, ra.awarded);
        if (ra.awarded) assert.equal(rb.entry.cp, ra.entry.cp);
        else assert.equal(rb.reason, ra.reason);
      }
    }
    if (day % 7 === 6) {
      a.endOfWeek(Math.floor(day / 7));
      b.endOfWeek(Math.floor(day / 7));
    }
  }
  assert.equal(b.ledger.reduce((s, l) => s + l.cp, 0), a.ledger.reduce((s, l) => s + l.cp, 0));
  assert.ok(a.ledger.length > 100);
});

// A fan at the top status of one creator: weekly posts for `weeks` weeks, all viewed.
function matured(cfg, weeks = 6) {
  const e = plain(cfg);
  e.add('fan', 'cr', 0);
  for (let w = 0; w < weeks; w++) {
    e.publish(`w${w}`, 'cr', 7 * w + 1);
    e.consume('fan', `w${w}`, 7 * w + 1);
    e.endOfWeek(w);
  }
  return e;
}

test("the founder's example: 4 base, x2 on 3 posts, ten posts earn 52, not 24", () => {
  const e = matured(EB1);
  assert.equal(e.statusName(e.clique('fan').get('cr')), 'Boost Plus');
  const before = e.ledger.reduce((s, l) => s + l.cp, 0);
  for (let i = 0; i < 10; i++) {
    e.publish(`x${i}`, 'cr', 43 + (i % 5));
    const r = e.consume('fan', `x${i}`, 43 + (i % 5));
    assert.equal(r.awarded, true, 'base earning never stops');
    assert.equal(r.entry.base, 4);
    assert.equal(r.entry.bonus, i < 3 ? 4 : 0);
  }
  assert.equal(e.ledger.reduce((s, l) => s + l.cp, 0) - before, 52);
  assert.equal(e.noteCounts().bonus_limit_reached, 7);
});

test('EA boosts every post, EC diminishes the boost, base is the same everywhere', () => {
  const run = (cfg) => {
    const e = matured(cfg);
    const out = [];
    for (let i = 0; i < 15; i++) {
      e.publish(`x${i}`, 'cr', 43);
      out.push(e.consume('fan', `x${i}`, 43).entry);
    }
    return out;
  };
  const ea = run(EA);
  const ec = run(EC);
  assert.ok(ea.every((x) => x.base === 4 && x.bonus === 4));
  // 1st to 3rd full, 4th to 6th half, 7th to 13th a quarter, then none.
  assert.deepEqual(ec.map((x) => x.bonus), [4, 4, 4, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 0, 0]);
  assert.ok(ec.every((x) => x.base === 4));
});

test('EB2: a weekly consistency bonus per creator, independent of frequency, within the member budget', () => {
  const weekly = slotValue(EB2, PATTERNS.weekly);
  const several = slotValue(EB2, PATTERNS.several);
  assert.equal(weekly.bonusPerWeek, 10);
  assert.equal(several.bonusPerWeek, 10);
  assert.equal(weekly.basePerWeek, 4);
  assert.equal(several.basePerWeek, 140);
  // Budget: 12 creators at Boost Plus would give 120 a week; the budget is 100.
  const e = plain(EB2);
  const cs = Array.from({ length: 12 }, (_, i) => `c${i}`);
  for (const c of cs) e.add('fan', c, 0);
  for (let w = 0; w < 8; w++) {
    for (const c of cs) {
      e.publish(`${c}-${w}`, c, 7 * w + 1);
      e.consume('fan', `${c}-${w}`, 7 * w + 1);
    }
    e.endOfWeek(w);
  }
  const bonusWeek7 = e.ledger.filter((l) => l.kind === 'weekly_bonus' && l.day === 55).reduce((s, l) => s + l.cp, 0);
  assert.equal(bonusWeek7, 100);
  assert.ok(e.noteCounts().bonus_limit_reached > 0);
});

test('a week without new posts is neutral; a member absence is paused up to the allowance', () => {
  const e = plain(EB2);
  e.add('fan', 'cr', 0);
  e.add('fan', 'quiet', 0);
  // A daily creator. Weeks 0 to 2 viewed; weeks 3, 4 and 5 absent (no
  // activity at all); creator 'quiet' never posts.
  for (let w = 0; w < 8; w++) {
    for (let d = 0; d < 7; d++) {
      e.publish(`p${w}-${d}`, 'cr', 7 * w + d);
      if (w < 3 || w > 5) e.consume('fan', `p${w}-${d}`, 7 * w + d);
    }
    e.endOfWeek(w);
  }
  const h = e.clique('fan').get('cr').history.map((x) => x.result);
  // Judged weeks 0..6: three credited, two paused absences, then a miss (graced), then credited.
  assert.deepEqual(h, ['qualified', 'qualified', 'qualified', 'neutral_absent', 'neutral_absent', 'missed', 'qualified']);
  assert.equal(e.clique('fan').get('cr').credit, 4);
  assert.ok(e.clique('fan').get('quiet').history.every((x) => x.result === 'neutral_no_posts'));
});

test('introductory benefit after one credited week; four-weeks-only waits for four', () => {
  const intro = matured(EB2, 3);
  assert.equal(intro.statusName(intro.clique('fan').get('cr')), 'Boost');
  const four = matured({ ...EB2, progression: PROGRESSION_FOUR_WEEKS }, 3);
  assert.equal(four.statusName(four.clique('fan').get('cr')), 'Connected');
});

test('no award for own posts, repeats, replays or posts outside the Clique', () => {
  const e = plain(EB2);
  e.add('fan', 'cr', 0);
  e.publish('mine', 'fan', 1);
  e.publish('p', 'cr', 1);
  e.publish('o', 'other', 1);
  assert.equal(e.consume('fan', 'mine', 1).reason, 'own_content');
  assert.equal(e.consume('fan', 'o', 1).reason, 'not_in_clique');
  assert.equal(e.consume('fan', 'p', 1, 'ev').awarded, true);
  assert.equal(e.consume('fan', 'p', 1, 'ev').reason, 'replayed_event');
  assert.equal(e.consume('fan', 'p', 2, 'ev2').reason, 'already_counted');
  assert.equal(e.ledger.length, 1);
});

test('near duplicates and fragments are one canonical post; undetected ones still earn', () => {
  const integ = { nearDuplicate: { detectRate: 1 }, fragmentation: { detectRate: 1 } };
  const e = new ExtLoyaltyEngine({ ...EB2, integrity: integ, emergency: {} });
  e.add('fan', 'cr', 0);
  e.publish('orig', 'cr', 1);
  e.publish('dup', 'cr', 1, { dupOf: 'orig' });
  e.publish('f1', 'cr', 2);
  e.publish('f2', 'cr', 2, { fragmentOf: 'f1' });
  e.publish('f3', 'cr', 2, { fragmentOf: 'f1' });
  assert.equal(e.consume('fan', 'orig', 1).awarded, true);
  assert.equal(e.consume('fan', 'dup', 1).reason, 'not_new_content');
  // Viewing a fragment first counts once, as the canonical post.
  assert.equal(e.consume('fan', 'f2', 2).awarded, true);
  assert.equal(e.consume('fan', 'f1', 2).reason, 'already_counted');
  assert.equal(e.consume('fan', 'f3', 2).reason, 'not_new_content');
  // Fragments and duplicates do not inflate the creator's cadence.
  assert.equal((e.postsByCreatorWeek.get('cr|0') || []).length, 2);
  const miss = new ExtLoyaltyEngine({ ...EB2, integrity: { nearDuplicate: { detectRate: 0 } }, emergency: {} });
  miss.add('fan', 'cr', 0);
  miss.publish('orig', 'cr', 1);
  miss.publish('dup', 'cr', 1, { dupOf: 'orig' });
  miss.consume('fan', 'orig', 1);
  assert.equal(miss.consume('fan', 'dup', 1).awarded, true);
});

test('technical rate limit refuses views faster than a person can make', () => {
  const e = new ExtLoyaltyEngine({ ...EB2, integrity: { rateLimitPerHour: 5 }, emergency: {} });
  e.add('fan', 'cr', 0);
  for (let i = 0; i < 7; i++) e.publish(`p${i}`, 'cr', 1);
  const r = Array.from({ length: 7 }, (_, i) => e.consume('fan', `p${i}`, 1, undefined, { hour: 3 }));
  assert.equal(r.filter((x) => x.awarded).length, 5);
  assert.equal(r[5].reason, 'rate_limited');
  // A refused view is not counted: the same posts qualify in a later hour.
  assert.equal(e.consume('fan', 'p5', 1, undefined, { hour: 4 }).awarded, true);
  assert.equal(e.consume('fan', 'p6', 1, undefined, { hour: 4 }).awarded, true);
});

test('review holds: pending points are not confirmed; confirmed abuse is reversed and stops earning; cleared accounts are released', () => {
  const mk = () => {
    const e = plain(EB2);
    e.add('fan', 'cr', 0);
    for (let i = 0; i < 4; i++) e.publish(`p${i}`, 'cr', i);
    e.consume('fan', 'p0', 0);
    e.consume('fan', 'p1', 1);
    e.hold('fan', 1, 'collusion');
    assert.equal(e.consume('fan', 'p2', 2).held, true);
    return e;
  };
  const bad = mk();
  assert.equal(bad.pointsBy('fan').get('fan'), 8);
  bad.resolve('fan', 3, true);
  assert.equal(bad.pointsBy('fan').get('fan'), 0);
  assert.equal(bad.pointsBy('fan', { mode: 'gross' }).get('fan'), 12);
  assert.equal(bad.ledger.filter((l) => l.kind === 'reversal').length, 3);
  assert.equal(bad.consume('fan', 'p3', 3).reason, 'account_suspended');
  const good = mk();
  good.resolve('fan', 3, false);
  assert.equal(good.pointsBy('fan').get('fan'), 12);
  assert.equal(good.consume('fan', 'p3', 3).awarded, true);
});

test('emergency controls: bonus pause keeps base; half base; ceilings refuse only above the ceiling', () => {
  const e1 = new ExtLoyaltyEngine({ ...EA, integrity: {}, emergency: EMERGENCY_CEILINGS_BONUS_PAUSE });
  e1.add('fan', 'cr', 0);
  e1.publish('p', 'cr', 0);
  const r = e1.consume('fan', 'p', 0);
  assert.equal(r.entry.base, 4);
  assert.equal(r.entry.bonus, 0);
  const half = new ExtLoyaltyEngine({ ...EB2, integrity: {}, emergency: EMERGENCY_HALF_BASE });
  half.add('fan', 'cr', 0);
  half.publish('p', 'cr', 0);
  assert.equal(half.consume('fan', 'p', 0).entry.base, 2);
  const ceil = new ExtLoyaltyEngine({ ...EB2, integrity: {}, emergency: { memberWeeklyCeiling: 10 } });
  ceil.add('fan', 'cr', 0);
  for (let i = 0; i < 3; i++) ceil.publish(`p${i}`, 'cr', 0);
  assert.equal(ceil.consume('fan', 'p0', 0).awarded, true);
  assert.equal(ceil.consume('fan', 'p1', 0).awarded, true);
  assert.equal(ceil.consume('fan', 'p2', 0).reason, 'emergency_member_ceiling');
});

test('replacement cooldown at 0, 7 and 14 days; safety removals never wait', () => {
  for (const cd of [0, 7, 14]) {
    const e = plain(EB2, { cooldownDays: cd, cliqueCapacity: 1 });
    e.add('fan', 'a', 0);
    e.remove('fan', 'a', 10);
    const at = (d) => e.add('fan', `x${d}`, d);
    if (cd === 0) assert.equal(at(10).ok, true);
    else {
      assert.equal(at(10 + cd - 1).reason, 'cooldown');
      assert.equal(at(10 + cd).ok, true);
    }
    const s = plain(EB2, { cooldownDays: cd, cliqueCapacity: 1 });
    s.add('fan', 'a', 0);
    s.remove('fan', 'a', 10, 'block');
    assert.equal(s.add('fan', 'b', 10).ok, true);
  }
});

test('the community simulation is reproducible for a seed and changes with the seed', () => {
  const key = (seed) => {
    const w = buildExtWorld({ seed, members: 120 });
    const s = summarizeExt(runExt(w, EB2, 21));
    return [s.total, s.base, s.bonus, s.held, s.reversed, s.flow.waccc].join(',');
  };
  assert.equal(key(5), key(5));
  assert.notEqual(key(5), key(6));
});

test('community: uncapped base never refuses genuine members, ED does; no duplicate awards; abuse is reversed', () => {
  const w = buildExtWorld({ seed: 11, members: 200 });
  const eb2 = summarizeExt(runExt(w, EB2, 35));
  const ed = summarizeExt(runExt(w, ED, 35));
  assert.equal(eb2.genuineLimited, 0);
  assert.ok(ed.genuineLimited > 0);
  assert.equal(eb2.duplicateAwards, 0);
  assert.ok(eb2.reversed > 0);
  assert.ok(eb2.abusiveShare < eb2.abusiveShareGross);
  assert.ok(eb2.total > ed.total);
});

test('creator response: more authentic posts, manufactured posts mostly caught, more connections', () => {
  const base = summarizeExt(runExt(buildExtWorld({ seed: 3, members: 150 }), EB2, 28));
  const resp = summarizeExt(runExt(buildExtWorld({ seed: 3, members: 150, response: RESPONSE_MODERATE }), EB2, 28));
  assert.ok(resp.flow.authenticPosts30 > base.flow.authenticPosts30);
  assert.ok(resp.flow.manufacturedPosts30 > 0);
  assert.ok(resp.flow.manufacturedCaught > 0.6);
  assert.ok(resp.flow.qualified30 > base.flow.qualified30);
  assert.equal(base.flow.manufacturedPosts30, 0);
});

test('economics: zero revenue funds nothing; the split is 40:20:40; abusive views earn no revenue', () => {
  const flow = { qualified30: 100000, activeAuthentic: 500, totalPoints30: 400000, authenticPoints30: 380000, waccc: 2000 };
  const zero = monetize(flow, MONETIZATION.zero);
  assert.equal(zero.gross, 0);
  assert.equal(zero.fanPool, 0);
  assert.equal(zero.byValue[1].shortfall, 400000 * 0.001);
  const m = monetize(flow, MONETIZATION.moderate);
  assert.ok(Math.abs(m.creators + m.fanPool + (m.splitpost - m.general) - m.eligible) < 1e-9);
  assert.equal(m.fanPool / m.eligible, SPLIT.fanPool);
  // Revenue depends on authentic qualified views only, never on points.
  const morePoints = monetize({ ...flow, totalPoints30: 800000 }, MONETIZATION.moderate);
  assert.equal(morePoints.eligible, m.eligible);
  assert.ok(morePoints.fanPoolPer1000Points < m.fanPoolPer1000Points);
  const inc = incremental(m, morePoints, 0.001);
  assert.equal(inc.dRevenue, 0);
  assert.equal(inc.ratio, 0);
});

test('scaling to platform sizes is deterministic and keeps per-member rates', () => {
  const sim = { genuine: [100, 200, 300], high: [2000], abusive: [5000], highShare: 0.1 };
  const a = scaleDistribution(sim, 10000, { participation: 0.5, abusivePrevalence: 0.04 });
  assert.deepEqual(a, scaleDistribution(sim, 10000, { participation: 0.5, abusivePrevalence: 0.04 }));
  assert.equal(a.active, 5000);
  assert.ok(a.top1 > 0 && a.top1 < a.top10 && a.top10 < 1);
  const w = buildExtWorld({ seed: 2, members: 100 });
  const s = summarizeExt(runExt(w, EB2, 21));
  const samp = samplesFrom(s, w);
  assert.ok(samp.genuine.length > 0);
});

test('scenarios: bonus limit leaves base intact; repeated opening earns once; fake accounts are reversed', () => {
  const sc12 = SCENARIOS.find((s) => s.n === 12);
  const eb1 = runScenario(sc12, EB1);
  const ea = runScenario(sc12, EA);
  assert.equal(eb1.base, ea.base);
  assert.ok(eb1.notes.bonus_limit_reached > 0);
  const sc8 = runScenario(SCENARIOS.find((s) => s.n === 8), EB2);
  const sc1like = runScenario(SCENARIOS.find((s) => s.n === 1), EB2);
  assert.ok(sc8.rejections.already_counted > 0 && sc8.rejections.replayed_event > 0);
  assert.equal(sc8.base, 3 * sc1like.base);
  const sc11 = runScenario(SCENARIOS.find((s) => s.n === 11), EB2);
  assert.ok(sc11.total <= 0 + 1e-9 || sc11.suspended === 1);
  assert.ok(sc11.gross > 0);
  assert.equal(SCENARIOS.length, 12);
});

test('growth sensitivity: no uplift changes nothing; uplifts raise activity monotonically; ED is the reference', () => {
  const flow = { qualified30: 300000, activeAuthentic: 900, totalPoints30: 1400000, authenticPoints30: 1360000, waccc: 8000 };
  const none = project(flow, 1, RANGES.none);
  assert.deepEqual(none, project(flow, 0, RANGES.high));
  const seq = ['low', 'central', 'high'].map((k) => project(flow, 1, RANGES[k]));
  for (let i = 1; i < seq.length; i++) {
    assert.ok(seq[i].active > seq[i - 1].active);
    assert.ok(seq[i].qualified30 > seq[i - 1].qualified30);
    assert.ok(seq[i].waccc > seq[i - 1].waccc);
  }
  assert.equal(WEIGHTS.ED, 0);
  const t = growthTable([
    { id: 'ED', flow: { ...flow, totalPoints30: 500000 } },
    { id: 'EB2', flow },
  ]);
  const eb2None = t.rows.find((r) => r.range === 'none' && r.id === 'EB2');
  const eb2High = t.rows.find((r) => r.range === 'high' && r.id === 'EB2');
  assert.equal(eb2None.dRev, 0);
  assert.ok(eb2High.dRev > 0 && eb2High.ratio > 0);
});
