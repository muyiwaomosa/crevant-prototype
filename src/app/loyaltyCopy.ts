import type { EarningStatus, LoyaltyAward, PointsActivityEntry } from './api/loyalty'

/**
 * The loyalty member experience (SP-MVP-EXT-001, 08-UX-PREVIEWS.md screens 09a to 09d and 10a, and
 * 06-LOYALTY-REWARDS.md R11), as plain words and pure functions. Shown only while app_features names
 * clique_loyalty or legacy_content_retired as on; member Production shows none of it. Every figure is the
 * server's: nothing here estimates, converts or adds up points beyond what the server returned.
 */

const fmt = (n: number) => n.toLocaleString('en-US')

/** D3 "How points work" (SP-UX-003 UX-06, approved wording): the title and its one-line lead. */
export const POINTS_TITLE = 'How points work'
export const POINTS_LEAD = 'Stay connected. Earn points.'

/** The approved values, used only where the server sends none (base points per post, points per referral). */
export const APPROVED_BASE_POINTS = 4
export const APPROVED_REFERRAL_POINTS = 10

export type HowPointsStep = {
  key: 'clique' | 'posts' | 'consistent' | 'invite'
  title: string
  body: string
  /** The prominent value beside the step ("+4", "Bonus", "+10"); null for none. */
  value: string | null
}

const pointsWord = (n: number) => `${fmt(n)} ${n === 1 ? 'point' : 'points'}`
/** A whole positive figure from the server, else the approved value. */
const figure = (n: number | null | undefined, approved: number) => (typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : approved)

/**
 * D3: the four steps, in the approved words. The two figures are the server's (the loyalty configuration's base
 * points and the schedule's referral award) where it sends them, else the approved 4 and 10. Nothing here states a
 * reading time: the Rewards Rules hold the detail.
 */
export function howPointsSteps(values: { base?: number | null; referral?: number | null } = {}): HowPointsStep[] {
  const base = figure(values.base, APPROVED_BASE_POINTS)
  const referral = figure(values.referral, APPROVED_REFERRAL_POINTS)
  return [
    { key: 'clique', title: 'Build your Clique', body: 'Add your favourite creators.', value: null },
    { key: 'posts', title: 'Keep up with their posts', body: `Earn ${pointsWord(base)} for each qualifying post you read, watch or view.`, value: `+${fmt(base)}` },
    { key: 'consistent', title: 'Stay consistent', body: 'Earn bonus points for regularly keeping up with a creator.', value: 'Bonus' },
    { key: 'invite', title: 'Invite friends', body: `Earn ${pointsWord(referral)} for each qualifying referral.`, value: `+${fmt(referral)}` },
  ]
}

/** The four steps with the approved values. */
export const HOW_POINTS_WORK: ReadonlyArray<HowPointsStep> = howPointsSteps()

export const POINTS_NO_ENGAGEMENT_LINE = 'No need to like or comment to earn.'
export const POINTS_SIMULATED_LINE = 'During early access, earnings are simulated and points have no monetary value.'
/** The full rules, linked in every variant (the detail is no longer repeated inline). */
export const REWARDS_RULES_LINK = 'View full Rewards Rules'
export const REWARDS_RULES_HREF = '/rewards-rules'

/** R11 "What points are for today", on the My Split hero (10a). */
export const POINTS_PILOT_LINE = "Points are part of the Splitpost pilot. They are simulated, have no cash value and can't be redeemed yet."

/**
 * The rewards consolidation (Dec 5): the monthly eligibility cutoff is not the moment the month is closed. Points
 * confirmed by the cutoff count toward that month; the simulated settlement is calculated later.
 */
export const MONTH_CUTOFF_LINE =
  'Points confirmed by midnight on the 1st, Toronto time, count toward that month. The month’s simulated settlement may be calculated a few days later; points confirmed after the cutoff count toward the next month.'

/** 09c and R11 "Weekly bonus budget used". */
export const BUDGET_USED_LINE = "You've collected this week's Points boost. You're still earning points on every new post from your Clique."

/** 09d. */

/** "18 December": the day and month, as R11 writes the next available Clique slot. Null for a date it can't read. */
export function dayMonth(iso: string): string | null {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return null
  return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })
}

/**
 * L6, R11 "Removing a creator": the date of the next available Clique slot, or null when the server sent none
 * (the reference to it is then dropped, never left without its date).
 */
export function nextSlotLine(iso: string | null | undefined): string | null {
  const d = iso ? dayMonth(iso) : null
  return d ? `Your next available Clique slot opens on ${d}.` : null
}

/** A slot that is not earning yet: its date when the server sent one, else the plain fact. */
export function slotNotEarningLine(iso: string | null | undefined): string {
  const next = nextSlotLine(iso)
  return next ? `This Clique slot is not earning yet. ${next}` : 'This Clique slot is not earning yet.'
}

export type CardFeedback = { tone: 'confirmed' | 'pending' | 'none'; text: string; extra?: string }
export type ToastFeedback = { title: string; detail: string }

const first = (name: string | null | undefined) => (name ?? '').trim().split(/\s+/)[0] || null

/** The short reason on a post card (R11 "Post card, not eligible"), else the server's explanation. */
function whyNoPoints(a: LoyaltyAward, creator: string | null): string {
  switch (a.explanationKey) {
    case 'already_earned_for_this_post':
      return 'Already earned'
    case 'posted_before_creator_joined_clique':
      return creator ? `Posted before you added ${creator}` : a.explanation
    case 'own_posts_do_not_earn':
      return 'Your own post'
    case 'only_new_posts_are_eligible':
      return 'Only new posts earn points'
    case 'next_available_clique_slot':
      return slotNotEarningLine(a.nextSlotAt)
    default:
      return a.explanation
  }
}

/**
 * What the post card says once the server answered (09a, 09c, 09d, "why no points"). Null when there is nothing to
 * say on this card: a creator outside the member's Clique (the post was never offered as earning).
 */
export function cardFeedback(a: LoyaltyAward, opts: { inClique: boolean; creator?: string | null }): CardFeedback | null {
  if (a.awarded && a.total > 0 && a.status === 'issued')
    return { tone: 'confirmed', text: `+${fmt(a.total)} points · confirmed`, extra: a.explanationKey === 'bonus_used_up_still_earning_base' ? BUDGET_USED_LINE : undefined }
  // PTS-1 (founder, Dec 11): an award under review says nothing on the card; it reaches the balance once confirmed,
  // and the member's Points activity shows the review.
  if (a.pending || a.status === 'pending_review') return null
  if (!opts.inClique) return null
  return { tone: 'none', text: whyNoPoints(a, first(opts.creator)) }
}

/** The toast after a fresh award (09a, 09c, 09d); null when nothing is said (a replay, or no points). */
export function toastFeedback(a: LoyaltyAward, creator?: string | null): ToastFeedback | null {
  if (a.replayed) return null
  if (a.awarded && a.total > 0 && a.status === 'issued') {
    if (a.explanationKey === 'bonus_used_up_still_earning_base') return { title: `+${fmt(a.total)} Connection Points`, detail: 'Still earning on every new post' }
    const name = first(creator)
    return { title: `+${fmt(a.total)} Connection Points`, detail: name ? `For keeping up with ${name} · confirmed` : 'For keeping up with your Clique · confirmed' }
  }
  return null
}

/** L7: the earning status, said only when it is not plain earning. */
export function earningStatusLabel(s: EarningStatus): string | null {
  if (s === 'earning_paused') return 'Earning paused'
  if (s === 'bonus_paused') return 'Points boosts paused'
  return null
}


/**
 * Points confirmed today, from the activity the server returned (its entries that count in the balance). The
 * server's own entries, only added up: never an estimate. Null without activity.
 */
export function todayFrom(activity: PointsActivityEntry[] | null, now = new Date()): number | null {
  if (!activity) return null
  const day = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
  const today = day(now)
  return activity.filter((e) => e.countsInBalance && e.at && day(new Date(e.at)) === today).reduce((n, e) => n + e.points, 0)
}

/** One activity entry's title: the Points boost apart from base points (10a "Recent earnings"). */
export function activityTitle(e: PointsActivityEntry): string {
  if (e.explanationKey === 'weekly_points_boost' || e.component === 'bonus') return e.explanation.startsWith('Points boost') ? e.explanation : 'Points boost'
  if (e.explanationKey === 'creator_share_points' || e.explanationKey === 'reaction_share_points') return e.explanation
  if (e.source === 'clique_loyalty') return 'Base points'
  return e.explanation
}

const REFERRAL_COMPONENTS = new Set(['qualified_referral', 'qualified_referral_recognition', 'own_audience_referral'])

/** Its state, in plain words: under review (a referral being verified, or a held award), not counted, or nothing to add. */
export function activityState(e: PointsActivityEntry): string | null {
  if (e.state === 'pending_review' || e.state === 'pending')
    return REFERRAL_COMPONENTS.has(e.component) ? 'Referral being verified · not in your balance yet' : 'Under review · not in your balance yet'
  if (e.state === 'reversed') return 'Reversed'
  if (e.state === 'rejected' || e.state === 'declined') return 'Not confirmed'
  return null
}
