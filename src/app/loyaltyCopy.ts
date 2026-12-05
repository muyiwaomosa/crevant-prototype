import type { EarningStatus, LoyaltyAward, PointsActivityEntry } from './api/loyalty'

/**
 * The loyalty member experience (SP-MVP-EXT-001, 08-UX-PREVIEWS.md screens 09a to 09d and 10a, and
 * 06-LOYALTY-REWARDS.md R11), as plain words and pure functions. Shown only while app_features names
 * clique_loyalty or legacy_content_retired as on; member Production shows none of it. Every figure is the
 * server's: nothing here estimates, converts or adds up points beyond what the server returned.
 */

/** The one-line proposition, the lead on every points surface (founder direction Dec 4: plain words, no rule terms). */
export const POINTS_LEAD = 'Earn points by keeping up with your Clique.'

/** R11: the whole earning experience in three instructions (founder approved, with "eligible" dropped on Dec 4). */
export const HOW_POINTS_WORK: ReadonlyArray<{ key: 'choose' | 'collect' | 'unlock'; title: string; body: string }> = [
  { key: 'choose', title: 'Choose your favourites.', body: 'Add the creators you love to your Clique. You can have up to 25.' },
  {
    key: 'collect',
    title: 'Collect points.',
    body: 'Earn points when you enjoy new posts from your Clique. Every new post counts, however many you enjoy.',
  },
  {
    key: 'unlock',
    title: 'Unlock more.',
    body: 'Stay connected with a creator to unlock a Points boost: a weekly bonus for each creator you keep up with.',
  },
]

/**
 * The detail behind the proposition, kept out of the prominent lines and shown under "How points work" (My Split,
 * Boost your score, Help). Plain words for what the server already applies; no rule or value changes here.
 */
export const POINTS_DETAILS: ReadonlyArray<{ key: string; text: string }> = [
  { key: 'new', text: 'A post counts when a creator in your Clique shares it after you added them, and you read it within 7 days of it being posted.' },
  { key: 'read', text: 'Give it a moment on your screen: a post counts once it has been in view long enough to read. Your own posts never earn.' },
  { key: 'once', text: 'Each post earns once, however many times you open it.' },
  { key: 'boost', text: "Points boosts are a weekly bonus for each creator you keep up with. Once this week's boosts are collected, you still earn on every new post." },
  { key: 'paused', text: 'If earning or Points boosts are paused, your points say so. Points you already have stay safe.' },
  { key: 'pending', text: "Some points are checked before they count. They show as pending and aren't in your balance until the check is done; we'll tell you the outcome." },
  { key: 'slots', text: 'If you remove a creator, that Clique slot starts earning again after a wait. We show you the date.' },
]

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
export const PENDING_DETAIL = "Not in your balance yet. We'll tell you the outcome."

const fmt = (n: number) => n.toLocaleString('en-US')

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
  if (a.pending || a.status === 'pending_review')
    return { tone: 'pending', text: `${fmt(a.pendingPoints > 0 ? a.pendingPoints : a.total)} points pending a check`, extra: PENDING_DETAIL }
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
  if (a.pending || a.status === 'pending_review') return { title: 'Points pending a check', detail: PENDING_DETAIL }
  return null
}

/** L7: the earning status, said only when it is not plain earning. */
export function earningStatusLabel(s: EarningStatus): string | null {
  if (s === 'earning_paused') return 'Earning paused'
  if (s === 'bonus_paused') return 'Points boosts paused'
  return null
}

/** L7: pending points, apart from the balance. */
export const pendingLine = (n: number) => `${fmt(n)} ${n === 1 ? 'point' : 'points'} pending a check`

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
  if (e.source === 'clique_loyalty') return 'Base points'
  return e.explanation
}

/** Its state, in plain words: pending, not counted, or nothing to add. */
export function activityState(e: PointsActivityEntry): string | null {
  if (e.state === 'pending_review' || e.state === 'pending') return 'Pending a check · not in your balance yet'
  if (e.state === 'reversed') return 'Reversed'
  if (e.state === 'rejected' || e.state === 'declined') return 'Not confirmed'
  return null
}
