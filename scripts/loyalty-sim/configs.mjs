// Configurations compared by the simulation. ILLUSTRATIVE ONLY: none of these
// values is approved (founder decision D04 is open).

const common = {
  cliqueCapacity: 25,
  eligibilityDays: 7, // a post can be counted up to 7 days after publication
  evaluationLagWeeks: 1, // week w is judged at the end of week w + 1
};

// A: the source document's illustrative configuration, read literally.
// Base 4; x1, x1.5, x2, x3 after 0, 2, 4, 8 weeks; 14 day cooldown. The source
// leaves caps, grace, decay, cadence normalization and the new-content rule
// open, so A has no caps, no grace (a missed week restarts the streak), and
// counts any post still inside its 7 day window, even one published before the
// creator joined the Clique. Two readings of "consistency":
//   A-raw:  a week counts when the member consumed at least 3 of the creator's posts;
//   A-norm: a week counts when the member consumed at least half of the creator's
//           new posts that week (a week with no new posts is neutral).
const tiersA = [
  { weeks: 0, multiplier: 1 },
  { weeks: 2, multiplier: 1.5 },
  { weeks: 4, multiplier: 2 },
  { weeks: 8, multiplier: 3 },
];

export const A_RAW = {
  ...common,
  name: 'A-raw',
  label: 'A, source illustrative, raw weekly count',
  base: 4,
  tiers: tiersA,
  cooldownDays: 14,
  freeSwapsPer30Days: 0,
  requirePublishedAfterJoin: false,
  consistency: { mode: 'raw', minPerWeek: 3 },
  grace: { mode: 'reset' },
  caps: {},
};

export const A_NORM = {
  ...A_RAW,
  name: 'A-norm',
  label: 'A, source illustrative, cadence normalized',
  consistency: { mode: 'coverage', coverage: 0.5 },
};

// B: balanced (recommended starting point for staging). Flatter tiers (top x2),
// cadence normalized (coverage of the creator's latest posts, at least 3), credit that accumulates
// rather than a fragile streak, one graced miss per 4 judged weeks then one
// tier of decay per further miss, only posts published after joining, per
// relationship caps of 2 a day and 5 a week, a member cap of 60 CP a day,
// 2 free swaps a month.
export const B = {
  ...common,
  name: 'B',
  label: 'B, balanced',
  base: 4,
  tiers: [
    { weeks: 0, multiplier: 1 },
    { weeks: 2, multiplier: 1.25 },
    { weeks: 4, multiplier: 1.5 },
    { weeks: 8, multiplier: 2 },
  ],
  cooldownDays: 14,
  freeSwapsPer30Days: 2,
  requirePublishedAfterJoin: true,
  consistency: { mode: 'coverage', coverage: 0.5, windowPosts: 3, maxWeeks: 6 },
  grace: { mode: 'decay', allowedMisses: 1, windowWeeks: 4, decayCredit: 2 },
  caps: { pairPerDay: 2, pairPerWeek: 5, memberPerDay: 60 },
};

// C: simple. Two tiers (x1, then x2 after 4 consistent weeks), cadence
// normalized (coverage of the creator's latest posts, at least 3), two graced misses per 6 judged
// weeks, at most 3 rewarded posts a week from one creator and 250 CP a week
// in all, no daily caps, no free swaps.
export const C = {
  ...common,
  name: 'C',
  label: 'C, simple weekly',
  base: 4,
  tiers: [
    { weeks: 0, multiplier: 1 },
    { weeks: 4, multiplier: 2 },
  ],
  cooldownDays: 14,
  freeSwapsPer30Days: 0,
  requirePublishedAfterJoin: true,
  consistency: { mode: 'coverage', coverage: 0.5, windowPosts: 3, maxWeeks: 6 },
  grace: { mode: 'decay', allowedMisses: 2, windowWeeks: 6, decayCredit: 2 },
  caps: { pairPerWeek: 3, memberPerWeek: 250 },
};

export const CONFIGS = [A_RAW, A_NORM, B, C];
