/**
 * SP-UX-002 UX-41: every member-facing sentence about Connection Points
 * feedback, in one place, so the founder can change the wording without
 * touching the screens. The paused wording is pending founder approval
 * (Dec 1): it must never imply that points are building up while paused.
 */
export const POINTS_COPY = {
  /** While rewards are paused: the Score chip (one short line) ... */
  pausedChip: 'Points are paused right now',
  /** ... the Score sheet and the chip's accessible name (the full sentence). */
  pausedScore: 'Points are paused right now. Your activity still counts as engagement, but no points are being recorded.',
  /** ... My Split and Boost your score. */
  pausedPage: "Connection Points are paused. Nothing is being added to your score while they're paused.",
  /** The label beside the rules (ways to earn, limits) while paused: the rules stay visible. */
  pausedRules: 'Paused',
  pausedRulesNote: 'These are the rules when points are on. No points are recorded while they are paused.',
  /** The small counter on the chip: the points confirmed since this visit began. */
  session: (n: string) => `+${n} this session`,
  sessionSpoken: (n: string) => `${n} Connection Points earned this session.`,
  /** Points recorded but not counted yet (referral review, integrity hold): never in the score or progress. */
  pending: (n: string) => `+${n} CP pending review`,
  pendingSpoken: (n: string) => `${n} Connection Points pending review, not counted in your score yet.`,
  pendingReferrals: (n: number) => (n === 1 ? 'A referral is pending review' : `${n} referrals are pending review`),
  pendingDetail: 'Shown separately. Added to your score only if the review confirms it.',
  /** The float beside the action, and what screen readers hear (once, politely). */
  float: (n: string) => `+${n} CP`,
  spoken: (n: string, clique: boolean) => `+${n} Connection Points${clique ? ', Clique' : ''}.`,
  /** An award that arrived later, outside the action (a verified share, an approved referral). */
  delayed: (label: string, n: string) => `${label}: +${n} Connection Points`,
  delayedLabel: {
    external_share: 'Your share was verified',
    qualified_referral: 'Your referral was approved',
    qualified_referral_recognition: 'Your referral was approved',
    own_audience_referral: 'Someone you invited joined',
  } as Record<string, string>,
  delayedDefault: 'Points added',
  /** Brief recognition on the chip, never a modal. */
  levelUp: (name: string) => `${name} reached`,
  levelUpDetail: (level: number, name: string) => `Level ${level}, ${name}. Levels are recognition only.`,
  qualificationReached: (target: string) => `${target} reached. Splitpost reviews your account next.`,
} as const
