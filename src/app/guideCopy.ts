import type { EarningRules } from './api'
import type { EarningStatus, LoyaltyAward } from './api/loyalty'
import { explain } from './api/loyalty'
import { APPROVED_BASE_POINTS, APPROVED_REFERRAL_POINTS } from './loyaltyCopy'

/**
 * SP-PRODUCT-005E (guide_v2): every word of the interactive guide and earning awareness, as plain words and pure
 * functions. PROPOSED COPY, SUBJECT TO FOUNDER APPROVAL: change it here.
 *
 * The guide explains the ACTIVE engine only (founder decision 005I):
 *   * live_points off (today's live rules, docs/policies/interim-1.0/REWARDS-RULES.md section 3): viewers earn the
 *     base points (4) for each qualified view of a new post from a creator in their Clique, the weekly Boost (+4) and
 *     Boost Plus (+10) per creator, and 10 points once per qualified referral. Creators and reaction authors earn
 *     nothing. Figures come from the engine's own rows (app_earning_rules) where it sends them, else the approved values.
 *   * live_points on (approved for Staging): progression 4, 6, 8, 10 and 15 CP per qualified view at 1, 2, 4, 8 and 12
 *     active weeks of the pair, replacing the weekly boosts; the viewed post's creator earns an equal creator-side
 *     amount; on a reaction the creator side is shared 50/50 (all of it to the reaction author when the original or
 *     its creator's account was voluntarily deleted; the original creator's half withheld while removed by moderation).
 * Under both: reposts, likes, saves, comments, previews and scrolling earn nothing; no cash value, nothing redeemable.
 */

const fmt = (n: number) => n.toLocaleString('en-US')
const cp = (n: number) => `${fmt(n)} CP`

/** Approved live_points progression (005I): points per qualified view by the pair's active weeks. */
export const LIVE_PROGRESSION: ReadonlyArray<{ weeks: number; points: number }> = [
  { weeks: 1, points: 4 },
  { weeks: 2, points: 6 },
  { weeks: 4, points: 8 },
  { weeks: 8, points: 10 },
  { weeks: 12, points: 15 },
]

/** The approved weekly bonuses of today's rules (REWARDS-RULES.md 3: Boost +4, Boost Plus +10). */
export const APPROVED_BOOST_POINTS = 4
export const APPROVED_BOOST_PLUS_POINTS = 10

export type EarnValues = { base: number; boost: number | null; boostPlus: number | null; referral: number }

const whole = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0

/**
 * The figures of today's rules: the engine's (app_earning_rules, the loyalty summary's base points, the schedule's
 * referral award) where they are sent, else the approved values. A server that says the weekly bonus is off (both
 * bonuses null) gets no Boost line at all.
 */
export function earnValues(input: { rules?: EarningRules | null; basePoints?: number | null; referral?: number | null }): EarnValues {
  const l = input.rules?.loyalty ?? null
  const base = whole(l?.basePoints) ? l!.basePoints : whole(input.basePoints) ? input.basePoints : APPROVED_BASE_POINTS
  const referral = whole(input.referral) ? input.referral : whole(input.rules?.referralPoints) ? input.rules!.referralPoints : APPROVED_REFERRAL_POINTS
  if (l && l.periodicBonusIntro === null && l.periodicBonusBoosted === null) return { base, boost: null, boostPlus: null, referral }
  return {
    base,
    boost: whole(l?.periodicBonusIntro) ? l!.periodicBonusIntro : APPROVED_BOOST_POINTS,
    boostPlus: whole(l?.periodicBonusBoosted) ? l!.periodicBonusBoosted : APPROVED_BOOST_PLUS_POINTS,
    referral,
  }
}

export type GuideRule = { key: string; title: string; body: string; value: string }
export type EarningGuide = { earns: GuideRule[]; nothing: string[]; note: string }

export const NOTHING_LINES = {
  creating: 'Publishing posts or reactions',
  engagement: 'Reposts, likes, saves and comments',
  passive: 'Previews and scrolling',
} as const

export const PILOT_NOTE = 'Connection Points have no cash value and can’t be redeemed during the pilot.'

/** What earns and what earns nothing, for the engine in force. */
export function earningGuide(live: boolean, v: EarnValues): EarningGuide {
  if (live) {
    const first = LIVE_PROGRESSION[0].points
    const top = LIVE_PROGRESSION[LIVE_PROGRESSION.length - 1].points
    return {
      earns: [
        {
          key: 'view',
          title: 'View new posts from your Clique',
          body: `Each qualified view earns ${LIVE_PROGRESSION.map((s) => s.points).join(', ')} CP as you stay connected: weeks ${LIVE_PROGRESSION.map((s) => s.weeks).join(', ')}.`,
          value: `${first}–${top}`,
        },
        { key: 'create', title: 'Create posts people view', body: 'The creator earns the same amount for each qualified view.', value: '=' },
        { key: 'react', title: 'React to a post', body: 'The creator side is shared 50/50 with the original creator.', value: '50/50' },
        { key: 'invite', title: 'Invite a friend', body: `${cp(v.referral)} once, when they qualify.`, value: `+${fmt(v.referral)}` },
      ],
      nothing: [NOTHING_LINES.engagement, NOTHING_LINES.passive],
      note: PILOT_NOTE,
    }
  }
  const earns: GuideRule[] = [
    { key: 'view', title: 'View new posts from your Clique', body: `${cp(v.base)} for each qualified view of a new post.`, value: `+${fmt(v.base)}` },
  ]
  if (v.boost !== null && v.boostPlus !== null)
    earns.push({
      key: 'boost',
      title: 'Keep up each week',
      body: `Boost adds ${cp(v.boost)} and Boost Plus ${cp(v.boostPlus)}, once a week per creator.`,
      value: `+${fmt(v.boostPlus)}`,
    })
  earns.push({ key: 'invite', title: 'Invite a friend', body: `${cp(v.referral)} once, when they qualify.`, value: `+${fmt(v.referral)}` })
  return { earns, nothing: [NOTHING_LINES.creating, NOTHING_LINES.engagement, NOTHING_LINES.passive], note: PILOT_NOTE }
}

/** Reaction attribution, said simply, for the engine in force. */
export function reactionAttribution(live: boolean): { lead: string; lines: string[] } {
  if (live)
    return {
      lead: 'A reaction credits both creators.',
      lines: [
        'When someone views a reaction, the creator side is shared 50/50 between the reaction author and the original creator.',
        'If the original creator deleted the post or their account, the reaction author receives all of it.',
        'While the original is removed by moderation, its creator’s half is withheld.',
      ],
    }
  return {
    lead: 'A reaction is its author’s own post, linked to the original.',
    lines: ['Splitpost always shows who reacted to whom.', 'Under today’s rules, creators and reaction authors don’t earn Connection Points.'],
  }
}

/** The reasons a view can earn nothing, as the engine names them (api/loyalty.ts LOYALTY_EXPLANATIONS). */
export const WHY_NO_POINTS_KEYS = [
  'add_creator_to_clique_to_earn',
  'only_new_posts_are_eligible',
  'posted_before_creator_joined_clique',
  'already_earned_for_this_post',
  'own_posts_do_not_earn',
  'next_available_clique_slot',
  'clique_earning_limit_reached',
  'points_limit_reached',
  'earning_paused',
] as const

export function whyNoPointsReasons(): Array<{ key: string; text: string }> {
  return WHY_NO_POINTS_KEYS.map((key) => ({ key, text: explain(key) }))
}

/** The full reason for an award that earned nothing (the card's short reason expands to this). Null when it earned. */
export function whyNotDetail(a: LoyaltyAward): string | null {
  if (a.awarded && a.total > 0) return null
  if (a.pending || a.status === 'pending_review') return null
  return a.explanation?.trim() ? a.explanation : explain(a.explanationKey)
}

const firstName = (name: string | null | undefined) => (name ?? '').trim().split(/\s+/)[0] || null

/**
 * Award feedback (guide_v2): one wording on the toast and the card, "+N Connection Points", with what it was for, and
 * the Boost apart when the server paid one. Null for a replay or anything but a confirmed award (an award under review
 * says nothing, as before: PTS-1).
 */
export function awardFeedback(a: LoyaltyAward, creator?: string | null): { title: string; detail: string; card: string } | null {
  if (a.replayed || !(a.awarded && a.total > 0 && a.status === 'issued')) return null
  const name = firstName(creator)
  const what = name ? `For viewing ${name}’s post` : 'For viewing a post from your Clique'
  const split = a.bonus > 0 && a.base > 0 ? ` · ${fmt(a.base)} + ${fmt(a.bonus)} Boost` : ''
  return { title: `+${fmt(a.total)} Connection Points`, detail: `${what}${split} · confirmed`, card: `+${fmt(a.total)} Connection Points · confirmed` }
}

// ---------------------------------------------------------------------------
// Personalized earning suggestions.

export type Suggestion = { key: string; title: string; body: string; to: string }

export type SuggestionInput = {
  live: boolean
  values: EarnValues
  /** The loyalty engine answered for this member (clique_loyalty on, balance read). Without it nothing is suggested. */
  engine: boolean
  earningStatus: EarningStatus | null
  cliqueCount: number | null
  postCount: number | null
  /** Today's rules: each Clique creator's Boost status and this week's progress. */
  creators: Array<{ name: string; status: 'building' | 'introductory' | 'boosted'; earning: boolean; enjoyed: number | null; needed: number | null }>
  /** live_points: each pair's progression from the server (pilot split), when it is sent. */
  relationships: Array<{ name: string; weeksToNext: number | null; nextPointsPerRead: number | null }> | null
}

/**
 * Up to three next steps that the rules in force would actually reward for this member, from data the app already
 * loads. Nothing when the engine hasn't answered (never a promise the server wouldn't keep); only the pause when
 * earning is paused.
 */
export function earningSuggestions(i: SuggestionInput): Suggestion[] {
  if (!i.engine) return []
  if (i.earningStatus === 'earning_paused')
    return [{ key: 'paused', title: 'Earning is paused for now', body: 'Points you already have are safe.', to: '/app/split' }]
  const out: Suggestion[] = []
  const firstStep = i.live ? LIVE_PROGRESSION[0].points : i.values.base
  if (i.cliqueCount === 0)
    out.push({ key: 'clique', title: 'Add a creator to your Clique', body: `Their new posts earn you ${cp(firstStep)} per qualified view.`, to: '/app/clique' })
  if (i.live) {
    const next = (i.relationships ?? [])
      .filter((r) => whole(r.weeksToNext) && whole(r.nextPointsPerRead))
      .sort((a, b) => a.weeksToNext! - b.weeksToNext!)[0]
    if (next)
      out.push({
        key: 'progress',
        title: `Stay connected with ${firstName(next.name) ?? next.name}`,
        body: `${next.weeksToNext} more active ${next.weeksToNext === 1 ? 'week' : 'weeks'} to reach ${cp(next.nextPointsPerRead!)} per view.`,
        to: '/app/clique',
      })
    if (i.postCount === 0) out.push({ key: 'create', title: 'Share your first post', body: 'You earn the creator side when your Clique members view it.', to: '/app/new' })
  } else if (i.earningStatus !== 'bonus_paused' && i.values.boost !== null) {
    const c = i.creators
      .filter((x) => x.earning && x.status === 'building' && whole(x.needed) && (x.enjoyed ?? 0) < x.needed!)
      .sort((a, b) => a.needed! - (a.enjoyed ?? 0) - (b.needed! - (b.enjoyed ?? 0)))[0]
    if (c) {
      const left = c.needed! - (c.enjoyed ?? 0)
      out.push({
        key: 'boost',
        title: `Keep up with ${firstName(c.name) ?? c.name}`,
        body: `View ${left} more new ${left === 1 ? 'post' : 'posts'} this week to reach Boost (+${fmt(i.values.boost)} CP a week).`,
        to: '/app/clique',
      })
    }
  }
  out.push({ key: 'invite', title: 'Invite a friend', body: `${cp(i.values.referral)} once they qualify.`, to: '/app/split#invite' })
  return out.slice(0, 3)
}

// ---------------------------------------------------------------------------
// Milestones (recognition only, once each).

export const CP_MILESTONES: ReadonlyArray<number> = [100, 500, 1000, 2500]

export function milestoneText(points: number): { title: string; detail: string } {
  return { title: `${fmt(points)} Connection Points`, detail: 'Milestone reached. Thanks for staying connected.' }
}

export function boostMilestoneText(name: string, status: 'introductory' | 'boosted'): { title: string; detail: string } {
  return { title: status === 'boosted' ? 'Boost Plus' : 'Boost', detail: `You reached ${status === 'boosted' ? 'Boost Plus' : 'Boost'} with ${firstName(name) ?? name}.` }
}

// ---------------------------------------------------------------------------
// First-use explanations (each once, in the shared store, education.tsx).

export const FIRST_USE = {
  clique: {
    off: (v: EarnValues) => `New posts from your Clique earn you ${cp(v.base)} per qualified view.`,
    live: () => `New posts from your Clique earn you ${LIVE_PROGRESSION[0].points} to ${LIVE_PROGRESSION[LIVE_PROGRESSION.length - 1].points} CP per qualified view, more as you stay connected.`,
  },
  split: 'Your Connection Points live here. The guide explains what earns.',
} as const

export const GUIDE_COPY = {
  title: 'Splitpost guide',
  subtitle: 'Short answers. Come back any time.',
  entry: 'Guide',
  entryHint: 'What earns, what doesn’t, and your next step',
  replay: 'Replay the tour',
  welcome: 'The welcome cards',
  forYou: 'For you',
  earns: 'What earns',
  nothing: 'Earns no points',
  reactions: 'Reactions',
  why: 'Why something didn’t earn',
  milestones: 'Milestones',
  rules: 'Full Rewards Rules',
  gotIt: 'Got it',
} as const

/** The guide tour's stops (guide_v2): four, the points stop worded for the engine in force. */
export const GUIDE_TOUR_COPY = {
  home: { title: 'Home', body: 'Posts from the people you follow, with your Clique first.' },
  discover: { title: 'Discover', body: 'New creators and posts matched to your interests.' },
  engage: { title: 'Respond and react', body: 'Like, comment or repost. Or react with Splitpost: your own post, linked to the original.' },
  split: {
    title: 'Connection Points',
    off: 'View new posts from creators in your Clique to earn. Likes, comments and reposts don’t earn. Find the guide in My Split.',
    live: 'View new posts from your Clique to earn, more each week you stay connected. Creators earn the same. Likes, comments and reposts don’t.',
  },
  offerTitle: 'New here?',
  offerLine: 'A four-stop tour. Nothing is posted.',
  offerStart: 'Start',
} as const
