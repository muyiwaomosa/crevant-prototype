// Alternative earning structures for the revised loyalty strategy (founder
// direction of December 3, second message, section 7.3). ILLUSTRATIVE ONLY:
// UNAPPROVED values for comparing structures. The ids EA, EB1, EB2, EC and
// ED are deliberately distinct from the first-round configurations (A-raw,
// A-norm, B, C in configs.mjs). ED reproduces Configuration C exactly and is
// kept as the comparison baseline, not as the approved structure.
//
// Every config separates the five things the engine must configure on its
// own (section 7.12): base earning, bonus earning, relationship progression,
// ordinary limits and emergency controls.

export const APPROVAL = 'unapproved-illustrative';

// Relationship progression ("Boost status"). Credits are consistent weeks
// with one creator, judged against that creator's own cadence.
export const PROGRESSION_INTRO = {
  name: 'intro-1-then-4',
  levels: [
    { credits: 0, name: 'Connected', multiplier: 1, weeklyBonus: 0 },
    { credits: 1, name: 'Boost', multiplier: 1.5, weeklyBonus: 4 },
    { credits: 4, name: 'Boost Plus', multiplier: 2, weeklyBonus: 10 },
  ],
};
export const PROGRESSION_INTRO2 = {
  name: 'intro-2-then-4',
  levels: [
    { credits: 0, name: 'Connected', multiplier: 1, weeklyBonus: 0 },
    { credits: 2, name: 'Boost', multiplier: 1.5, weeklyBonus: 4 },
    { credits: 4, name: 'Boost Plus', multiplier: 2, weeklyBonus: 10 },
  ],
};
export const PROGRESSION_FOUR_WEEKS = {
  name: 'four-weeks-only',
  levels: [
    { credits: 0, name: 'Connected', multiplier: 1, weeklyBonus: 0 },
    { credits: 4, name: 'Boost', multiplier: 2, weeklyBonus: 10 },
  ],
};

// Abuse-targeted integrity (section 7.4). Detection rates are assumptions,
// not measurements: real rates come from staging and the pilot.
export const INTEGRITY_ON = {
  name: 'abuse-targeted',
  nearDuplicate: { detectRate: 0.8 },
  fragmentation: { detectRate: 0.9 },
  rateLimitPerHour: 120, // a qualified view every 30 seconds for an hour
  accountIntegrity: { minAgeDays: 7, weeklyDetectRate: 0.35, falsePositiveWeekly: 0.002 },
  collusion: { maxAudience: 15, clusterShare: 0.6, minWeeks: 2 },
  reviewLagDays: 7,
  reversalLookbackDays: 365, // a confirmed fake or colluding account loses every award
};
// Core rules only (one award per member and post, replay protection, own
// content, new content, Clique), no abuse-targeted detection.
export const INTEGRITY_CORE = { name: 'core-only' };

export const EMERGENCY_OFF = { name: 'normal' };
// Emergency controls are for operational and economic protection, applied by
// an audited operator action, not routine limits on genuine members.
// Ceilings sit above what the simulated genuine members ordinarily earn
// (genuine median about 250 a week, high activity about 1,100); they bound
// an outlier, a creator-member pair or the platform's weekly issuance.
export const EMERGENCY_CEILINGS = { name: 'ceilings', memberWeeklyCeiling: 1500, relationshipWeeklyCeiling: 300 };
export const EMERGENCY_CEILINGS_BONUS_PAUSE = { ...EMERGENCY_CEILINGS, name: 'ceilings+bonus-pause', bonusSuspended: true };
export const EMERGENCY_HALF_BASE = { name: 'half-base', baseFactor: 0.5 };

const common = {
  approval: APPROVAL,
  cliqueCapacity: 25,
  eligibilityDays: 7,
  evaluationLagWeeks: 1,
  requirePublishedAfterJoin: true,
  consistency: { mode: 'coverage', coverage: 0.5, windowPosts: 3, maxWeeks: 6 },
  // Creator silence is always neutral (a week with no new posts). Member
  // absence: up to 2 weeks with no activity at all per 12 are paused; other
  // misses: 2 forgiven per 6 weeks, then 2 credits of decay each.
  grace: { mode: 'decay', allowedMisses: 2, windowWeeks: 6, decayCredit: 2, absenceWeeks: 2, absenceWindowWeeks: 12 },
  cooldownDays: 14,
  freeSwapsPer30Days: 0,
  progression: PROGRESSION_INTRO,
  integrity: INTEGRITY_ON,
  emergency: EMERGENCY_OFF,
};

// EA: uncapped base, uncapped bonus (the boost applies to every post).
export const EA = {
  ...common,
  id: 'EA',
  label: 'EA uncapped base, uncapped boost',
  base: { points: 4 },
  bonus: { mode: 'multiplier' },
};

// EB1: uncapped base, boost limited to a number of eligible posts per creator
// per week (the founder's worked example: 4 base, x2 on 3 posts).
export const EB1 = {
  ...common,
  id: 'EB1',
  label: 'EB1 uncapped base, boost on 3 posts per creator a week',
  base: { points: 4 },
  bonus: { mode: 'boost_limited', boostedPostsPerWeek: 3 },
};

// EB2: uncapped base, periodic consistency bonus: a fixed bonus per creator
// for each consistent week (Boost +4, Boost Plus +10), independent of how
// often the creator posts, within a weekly bonus budget of 100 per member.
export const EB2 = {
  ...common,
  id: 'EB2',
  label: 'EB2 uncapped base, weekly consistency bonus (budget 100)',
  base: { points: 4 },
  bonus: { mode: 'weekly_bonus', memberWeeklyBudget: 100 },
};

// EC: uncapped base, diminishing boost: full on the first 3 posts per
// creator a week, half on the 4th to 6th, a quarter on the 7th to 13th,
// none after.
export const EC = {
  ...common,
  id: 'EC',
  label: 'EC uncapped base, diminishing boost',
  base: { points: 4 },
  bonus: {
    mode: 'diminishing',
    schedule: [
      { from: 1, factor: 1 },
      { from: 4, factor: 0.5 },
      { from: 7, factor: 0.25 },
      { from: 14, factor: 0 },
    ],
  },
};

// ED: capped base and capped bonus = Configuration C (configs.mjs), exactly:
// x1, then x2 after 4 consistent weeks, multiplier on the total, 3 rewarded
// posts per creator a week, 250 CP a member a week, no absence allowance.
export const ED = {
  ...common,
  id: 'ED',
  label: 'ED capped base and bonus (= Configuration C)',
  base: { points: 4, caps: { pairPerWeek: 3, memberPerWeek: 250 } },
  bonus: { mode: 'tier_total' },
  progression: PROGRESSION_FOUR_WEEKS,
  grace: { mode: 'decay', allowedMisses: 2, windowWeeks: 6, decayCredit: 2 },
};

export const ALTERNATIVES = [EA, EB1, EB2, EC, ED];

// ED with integrity off and the first-round progression: must give exactly
// the same awards as configuration C in the first-round engine.
export const ED_AS_C = { ...ED, id: 'ED-as-C', integrity: INTEGRITY_CORE };

// Recommended engine configuration (section 7 of 06-LOYALTY-REWARDS.md).
// Values are illustrative and UNAPPROVED.
export const RECOMMENDED = {
  ...EB2,
  id: 'REC',
  label: 'Recommended: EB2 structure (uncapped base, weekly consistency bonus)',
};
