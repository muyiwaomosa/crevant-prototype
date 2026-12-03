// node --test scripts/loyalty-sim/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LoyaltyEngine } from './engine.mjs';
import { A_RAW, A_NORM, B, C } from './configs.mjs';
import { gini, topShare } from './metrics.mjs';
import { report } from './run.mjs';
import { examples } from './examples.mjs';

const cfg = (over = {}) => ({ ...B, caps: {}, freeSwapsPer30Days: 0, ...over });

test('the report is reproducible for a seed and changes with the seed', () => {
  const a = report({ seed: 7, days: 21 });
  assert.equal(a, report({ seed: 7, days: 21 }));
  assert.notEqual(a, report({ seed: 8, days: 21 }));
});

test('one award per member and post; replays and resent events never award', () => {
  const e = new LoyaltyEngine(cfg());
  e.add('fan', 'cr', 0);
  e.publish('p1', 'cr', 0);
  assert.equal(e.consume('fan', 'p1', 0, 'ev1').awarded, true);
  assert.equal(e.consume('fan', 'p1', 0, 'ev1').reason, 'replayed_event');
  assert.equal(e.consume('fan', 'p1', 1, 'ev2').reason, 'already_counted');
  assert.equal(e.ledger.length, 1);
  assert.equal(e.ledger[0].cp, 4);
});

test('own content, creators outside the Clique, stale and pre-join posts earn nothing', () => {
  const e = new LoyaltyEngine(cfg());
  e.publish('old', 'cr', 0);
  e.add('fan', 'cr', 3);
  e.publish('mine', 'fan', 3);
  e.publish('p', 'cr', 3);
  e.publish('other', 'x', 3);
  assert.equal(e.add('fan', 'fan', 3).reason, 'self');
  assert.equal(e.consume('fan', 'mine', 3).reason, 'own_content');
  assert.equal(e.consume('fan', 'other', 3).reason, 'not_in_clique');
  assert.equal(e.consume('fan', 'old', 3).reason, 'published_before_join');
  assert.equal(e.consume('fan', 'p', 11).reason, 'outside_window');
  // The source's literal reading (A) lets a post from before joining count inside its window.
  const a = new LoyaltyEngine(A_RAW);
  a.publish('old', 'cr', 0);
  a.add('fan', 'cr', 3);
  assert.equal(a.consume('fan', 'old', 3).awarded, true);
});

test('Clique capacity is 25', () => {
  const e = new LoyaltyEngine(cfg());
  for (let i = 0; i < 25; i++) assert.equal(e.add('fan', `c${i}`, 0).ok, true);
  assert.equal(e.add('fan', 'c25', 0).reason, 'clique_full');
});

test('removal is always allowed; replacement waits for the cooldown; safety removals have none', () => {
  const e = new LoyaltyEngine(cfg({ cliqueCapacity: 2 }));
  e.add('fan', 'a', 0);
  e.add('fan', 'b', 0);
  assert.equal(e.remove('fan', 'a', 5).cooldown, 'slot_locked');
  assert.equal(e.add('fan', 'c', 6).reason, 'cooldown');
  assert.equal(e.add('fan', 'c', 18).reason, 'cooldown');
  assert.equal(e.add('fan', 'c', 19).ok, true);
  for (const reason of ['block', 'report', 'creator_harm', 'creator_left']) {
    assert.equal(e.remove('fan', 'b', 20, reason).cooldown, 'none');
    assert.equal(e.add('fan', 'b', 20).ok, true);
  }
});

test('free swaps skip the cooldown, then it applies', () => {
  const e = new LoyaltyEngine(cfg({ freeSwapsPer30Days: 2, cliqueCapacity: 1 }));
  e.add('fan', 'a', 0);
  assert.equal(e.remove('fan', 'a', 1).cooldown, 'free_swap');
  e.add('fan', 'b', 1);
  assert.equal(e.remove('fan', 'b', 2).cooldown, 'free_swap');
  e.add('fan', 'c', 2);
  assert.equal(e.remove('fan', 'c', 3).cooldown, 'slot_locked');
  assert.equal(e.add('fan', 'd', 3).reason, 'cooldown');
});

// Publish one post a week on day 7w + 2 for `weeks` weeks; the fan consumes it the same day when `consumeWeek(w)`.
function weekly(config, weeks, consumeWeek = () => true) {
  const e = new LoyaltyEngine(config);
  e.add('fan', 'cr', 0);
  for (let w = 0; w < weeks; w++) {
    e.publish(`p${w}`, 'cr', 7 * w + 2);
    if (consumeWeek(w)) e.consume('fan', `p${w}`, 7 * w + 2);
    e.endOfWeek(w);
  }
  return { e, stint: e.clique('fan').get('cr') };
}

test('cadence normalization: a once a week creator lets a consistent fan advance; a raw count never does', () => {
  const norm = weekly(A_NORM, 4);
  assert.equal(norm.stint.credit, 3); // weeks 0 to 2 judged by the end of week 3
  assert.equal(norm.e.multiplier(norm.stint), 1.5);
  const raw = weekly(A_RAW, 4);
  assert.equal(raw.stint.credit, 0);
  assert.equal(raw.e.multiplier(raw.stint), 1);
});

test('a week without new posts is neutral', () => {
  const e = new LoyaltyEngine(cfg());
  e.add('fan', 'cr', 0);
  e.publish('p0', 'cr', 1);
  e.consume('fan', 'p0', 1);
  for (let w = 0; w < 5; w++) e.endOfWeek(w);
  const s = e.clique('fan').get('cr');
  assert.equal(s.credit, 1);
  assert.deepEqual(s.history.map((h) => h.result), ['qualified', 'neutral_no_posts', 'neutral_no_posts', 'neutral_no_posts']);
});

test('grace: one miss is forgiven, a second within the window decays; A resets the streak', () => {
  // Rolling coverage is off here so each week stands alone.
  const one = { ...cfg(), consistency: { mode: 'coverage', coverage: 0.5, rollingWeeks: 1 } };
  const graced = weekly(one, 6, (w) => w !== 3);
  // judged weeks 0..4: q q q miss(graced) q -> credit 4
  assert.equal(graced.stint.credit, 4);
  const decayed = weekly(one, 7, (w) => w !== 3 && w !== 4);
  // judged 0..5: q q q miss(graced) miss(decay 2) q -> 3 - 2 + 1 = 2
  assert.equal(decayed.stint.credit, 2);
  const reset = weekly(A_NORM, 6, (w) => w !== 3);
  // judged 0..4: q q q miss(reset) q -> 1
  assert.equal(reset.stint.credit, 1);
});

test('rejoining starts at the first tier: no multiplier transfer', () => {
  const { e } = weekly(cfg(), 6);
  assert.ok(e.clique('fan').get('cr').tier >= 1);
  e.remove('fan', 'cr', 42, 'block');
  e.add('fan', 'cr', 42);
  const fresh = e.clique('fan').get('cr');
  assert.equal(fresh.credit, 0);
  assert.equal(e.multiplier(fresh), 1);
});

test('caps refuse the award but the consumption still counts for consistency and is never rewarded later', () => {
  const e = new LoyaltyEngine(cfg({ caps: { pairPerDay: 2, pairPerWeek: 3, memberPerDay: 10 } }));
  e.add('fan', 'cr', 0);
  e.add('fan', 'cr2', 0);
  for (let i = 0; i < 5; i++) e.publish(`p${i}`, 'cr', 0);
  e.publish('q0', 'cr2', 0);
  assert.equal(e.consume('fan', 'p0', 0).awarded, true);
  assert.equal(e.consume('fan', 'p1', 0).awarded, true);
  assert.equal(e.consume('fan', 'p2', 0).reason, 'pair_daily_cap');
  assert.equal(e.consume('fan', 'q0', 0).reason, 'member_daily_cap'); // 8 + 4 > 10
  assert.equal(e.consume('fan', 'p3', 1).awarded, true);
  assert.equal(e.consume('fan', 'p4', 1).reason, 'pair_weekly_cap');
  assert.equal(e.consume('fan', 'p2', 2).reason, 'already_counted');
  assert.equal(e.consumedByStint.get(e.clique('fan').get('cr').id).size, 5);
  const w = new LoyaltyEngine(cfg({ caps: { memberPerWeek: 8 } }));
  w.add('fan', 'cr', 0);
  for (let i = 0; i < 3; i++) w.publish(`p${i}`, 'cr', i);
  w.consume('fan', 'p0', 0);
  w.consume('fan', 'p1', 1);
  assert.equal(w.consume('fan', 'p2', 2).reason, 'member_weekly_cap');
});

test('awards use the tier multiplier and whole points', () => {
  const { e } = weekly(B, 4); // credit 3: tier x1.25
  e.publish('n', 'cr', 29);
  assert.equal(e.consume('fan', 'n', 29).entry.cp, 5);
  const c = weekly(C, 6); // credit 5: x2
  c.e.publish('n', 'cr', 43);
  assert.equal(c.e.consume('fan', 'n', 43).entry.cp, 8);
});

test('concentration measures', () => {
  assert.equal(gini([1, 1, 1, 1]), 0);
  assert.ok(Math.abs(gini([0, 0, 0, 10]) - 0.75) < 1e-9);
  assert.equal(topShare([10, 0, 0, 0, 0, 0, 0, 0, 0, 0]), 1);
  assert.equal(topShare([1, 1, 1, 1, 1, 1, 1, 1, 1, 1]), 0.1);
});

test('the latest-posts window: a busy creator is judged on this week, a weekly creator on the last 3 posts', () => {
  const e = new LoyaltyEngine(cfg()); // B rules: windowPosts 3
  e.add('fan', 'busy', 0);
  e.add('fan', 'weekly', 0);
  for (let w = 0; w < 4; w++) {
    for (let d = 0; d < 7; d++) e.publish(`b${w}-${d}`, 'busy', 7 * w + d);
    e.publish(`w${w}`, 'weekly', 7 * w + 2);
    // Week 2: away. Otherwise views every busy post and the weekly post.
    if (w !== 2) {
      for (let d = 0; d < 7; d++) e.consume('fan', `b${w}-${d}`, 7 * w + d);
      e.consume('fan', `w${w}`, 7 * w + 2);
    }
    e.endOfWeek(w);
  }
  const busy = e.clique('fan').get('busy').history.map((h) => h.result);
  const weekly = e.clique('fan').get('weekly').history.map((h) => [h.result, Math.round(h.rollingShare * 100)]);
  assert.deepEqual(busy, ['qualified', 'qualified', 'missed']);
  // Weekly creator, week 2 judged on weeks 0 to 2 (3 posts, 2 viewed): still consistent.
  assert.deepEqual(weekly, [['qualified', 100], ['qualified', 100], ['qualified', 67]]);
});

test('worked examples are reproducible', () => {
  assert.equal(examples(), examples());
});
