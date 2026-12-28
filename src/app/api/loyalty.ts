// SP-MVP-EXT-001 C2 foundations: the member app's calls to the configurable
// Clique loyalty engine (migration 20270110000000, switch clique_loyalty,
// created off). Ahead of member Production: each call answers null when the
// function is missing (PGRST202) or the server refuses because the switch is
// off (not_available), so nothing about loyalty appears. Points are simulated
// and not redeemable; the server decides every award and this file only shows
// what it confirmed. Values come from the configuration in force, which stays
// illustrative until the founder approves it.
//
// One currency, one balance (founder decisions round 2): app_points_balance
// gives My Split one Connection Points balance over the legacy gam2-v1 ledger
// (read only, never converted or repriced) and the loyalty ledger, and
// app_points_activity explains every entry of both. Nothing here turns points
// into money: the balance is simulated and never redeemable.
import type { SupabaseClient } from '@supabase/supabase-js'
import { isMissingFunction, toAppError } from '../api'

export type BoostStatus = 'building' | 'introductory' | 'boosted'
export type ReviewStatus = 'none' | 'pending' | 'released' | 'declined'
export type EarningStatus = 'earning' | 'earning_paused' | 'bonus_paused'

/** Member-facing Boost status names (06-LOYALTY-REWARDS.md R10): Connected, Boost, Boost Plus. */
export const BOOST_STATUS_LABELS: Readonly<Record<BoostStatus, string>> = {
  building: 'Connected',
  introductory: 'Boost',
  boosted: 'Boost Plus',
}
export type AwardStatus = 'issued' | 'pending_review' | 'not_awarded' | 'rejected' | 'reversed' | 'refused'

/** Consistency progress with one creator, measured against that creator's own posting cadence. */
export type LoyaltyProgress = {
  status: BoostStatus
  credits: number
  multiplier: number
  nextStatus: BoostStatus | null
  creditsToNext: number | null
  periodDays: number
  thisPeriod: { eligiblePosts: number; enjoyed: number; needed: number; credited: boolean; endsAt: string | null } | null
  creatorQuiet: boolean
}

/** The server-confirmed answer for one post (immediate feedback). */
export type LoyaltyAward = {
  post: string
  status: AwardStatus
  recorded: boolean
  awarded: boolean
  pending: boolean
  base: number
  bonus: number
  total: number
  pendingPoints: number
  reason: string | null
  explanationKey: string
  explanation: string
  boost: { status: BoostStatus; multiplier: number; bonusState: string | null; bonusRemaining: number | null } | null
  progress: LoyaltyProgress | null
  /** An integrity review: pending until it is resolved (with the date it is due), then released or declined. */
  review: { status: ReviewStatus; dueAt: string | null }
  nextSlotAt: string | null
  configApproved: boolean
  replayed: boolean
}

export type LoyaltyCreator = {
  creator: string
  username: string | null
  displayName: string | null
  earning: boolean
  slotReason: string | null
  nextSlotAt: string | null
  progress: LoyaltyProgress | null
  bonusRemaining: number | null
}

export type LoyaltySummary = {
  points: { available: number; pending: number; base: number; bonus: number }
  rewardsPaused: boolean
  /** Emergency controls as they are: an earning pause is not a review and leaves nothing pending. */
  earningStatus: EarningStatus
  earningStatusExplanation: string
  /** While an emergency control is on: the date it lapses unless renewed (20270113000000); null otherwise or before it. */
  earningStatusReviewBy: string | null
  configVersion: string
  configApproved: boolean
  /** The configuration in force: base points per qualifying post (earning.base_points); null where not returned. */
  basePoints?: number | null
  creators: LoyaltyCreator[]
}

export type PointsSource = 'gam2-v1' | 'clique_loyalty'

/** One Points activity entry, from either ledger, with what it is and why. */
export type PointsActivityEntry = {
  source: PointsSource
  id: number
  at: string
  award: number | null
  /** base or bonus for loyalty; the action (like, comment...) for earlier points. */
  component: string
  kind: string
  state: string | null
  points: number
  post: string | null
  creator: string | null
  creatorUsername: string | null
  ruleVersion: string
  fundingClass: string
  financialEligibility: string
  countsInBalance: boolean
  explanationKey: string
  explanation: string
  /**
   * EB2's weekly Points boost (explanation key weekly_points_boost) is its own entry, paid with the member's first
   * eligible post of the week: the post that triggered it (that post keeps its own base entry). Null otherwise.
   */
  triggeredByPost: string | null
}

/** My Split's one balance: confirmed points of every source, pending apart. Simulated; never redeemable. */
export type PointsBalance = {
  balance: number
  pending: number
  redeemable: false
  /**
   * The rewards consolidation (20270117000000), each null before it is applied (member Production today):
   * lifetime: every confirmed point ever, never reduced by settlement (the one cumulative figure);
   * periodEligible: points counting toward this month's simulated pool;
   * simulatedEarningsCents: simulated earnings, not money and never redeemable;
   * supporterQualificationRetired: the supporter qualification journey is retired (creators unchanged).
   */
  lifetime: number | null
  periodEligible: number | null
  simulatedEarningsCents: number | null
  supporterQualificationRetired: boolean
  sources: Array<{
    source: PointsSource
    confirmed: number
    pending: number
    ruleVersions: string[]
    fundingClass: string
    financialEligibility: string
  }>
}

export interface LoyaltyApi {
  /** null: the functions are missing or the switch is off (show nothing). */
  award(postId: string): Promise<LoyaltyAward | null>
  summary(): Promise<LoyaltySummary | null>
  balance(): Promise<PointsBalance | null>
  activity(before?: string | null, limit?: number): Promise<PointsActivityEntry[] | null>
}

export const LOYALTY_RPCS = ['app_loyalty_award', 'app_loyalty_summary', 'app_points_balance', 'app_points_activity'] as const

/**
 * Member-facing text for the server's explanation keys, in the founder's terms
 * (Connection Points, Points boost, Clique, Next available Clique slot, Points activity).
 */
export const LOYALTY_EXPLANATIONS: Readonly<Record<string, string>> = {
  earned_base_points: 'You earned Connection Points for this post.',
  earned_with_points_boost: 'You earned Connection Points with a Points boost.',
  bonus_used_up_still_earning_base: 'Your Points boost for this creator is used up for now. You are still earning base points.',
  points_pending_review: 'These points are under review and are not in your balance yet. This entry updates when the review ends.',
  points_confirmed: 'These points are confirmed.',
  points_not_confirmed: 'These points were not confirmed after review.',
  points_reversed: 'These points were reversed.',
  points_restored: 'These points were restored.',
  points_released: 'These points were confirmed after a check.',
  not_earned_after_review: 'This post did not earn points: activity on this account did not meet the rules. You can appeal.',
  earning_paused: 'Earning is paused for now. Points you already have are safe, and nothing is waiting to be added later.',
  bonus_paused_still_earning_base: 'Points boosts are paused for now. You are still earning base points on every new post from your Clique.',
  earning: 'You are earning points by keeping up with your Clique.',
  earlier_connection_points: 'Connection Points from your earlier activity.',
  points_settled_simulated: 'These points were settled in the simulation. Nothing was paid.',
  points_boost: 'Points boost',
  weekly_points_boost: 'Points boost: you kept up with this creator last week',
  base_points: 'Base points',
  // SP-PRODUCT-005I: creator-side Connection Points (live_points), one ledger row per source.
  creator_share_points: 'Connection Points from people enjoying your post',
  reaction_share_points: 'Connection Points from people enjoying your take',
  own_posts_do_not_earn: 'Your own posts do not earn Connection Points.',
  already_earned_for_this_post: 'You have already earned points for this post.',
  add_creator_to_clique_to_earn: 'Add this creator to your Clique to earn Connection Points for their new posts.',
  // L6: the screens add the date itself where the server sends one (loyaltyCopy.ts slotNotEarningLine), never a bare reference.
  next_available_clique_slot: 'This Clique slot is not earning yet.',
  clique_earning_limit_reached: 'Only your earliest Clique creators earn points. This creator is beyond your earning limit.',
  creator_not_available: 'This creator is not available.',
  only_new_posts_are_eligible: 'Only new posts earn Connection Points.',
  posted_before_creator_joined_clique: 'This post was published before you added the creator to your Clique.',
  points_limit_reached: 'You have reached the points limit for now.',
  points_temporarily_unavailable: 'Points are temporarily unavailable.',
  points_paused: 'Connection Points are paused.',
  points_not_available: 'Connection Points are not available.',
  accept_updated_terms_to_earn: 'Accept the updated terms to keep earning.',
  keep_enjoying_to_earn: 'Keep enjoying this post to earn.',
  not_eligible: 'This post does not earn Connection Points.',
}

export const explain = (key: string): string => LOYALTY_EXPLANATIONS[key] ?? LOYALTY_EXPLANATIONS.not_eligible

const STATUSES: ReadonlySet<string> = new Set(['issued', 'pending_review', 'not_awarded', 'rejected', 'reversed', 'refused'])
const BOOSTS: ReadonlySet<string> = new Set(['building', 'introductory', 'boosted'])

type Raw = Record<string, unknown>
const obj = (v: unknown): Raw | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : null)
const n = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
const nOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const s = (v: unknown): string | null => (typeof v === 'string' ? v : null)
const boost = (v: unknown): BoostStatus => (BOOSTS.has(String(v)) ? (v as BoostStatus) : 'building')

export function toLoyaltyProgress(raw: unknown): LoyaltyProgress | null {
  const r = obj(raw)
  if (!r || r.in_clique === false) return null
  const p = obj(r.this_period)
  return {
    status: boost(r.status),
    credits: n(r.credits),
    multiplier: n(r.multiplier, 1),
    nextStatus: BOOSTS.has(String(r.next_status)) ? (r.next_status as BoostStatus) : null,
    creditsToNext: nOrNull(r.credits_to_next),
    periodDays: n(r.period_days),
    thisPeriod: p
      ? { eligiblePosts: n(p.eligible_posts), enjoyed: n(p.enjoyed), needed: n(p.needed), credited: p.credited === true, endsAt: s(p.ends_at) }
      : null,
    creatorQuiet: r.creator_quiet === true,
  }
}

export function toLoyaltyAward(raw: unknown): LoyaltyAward | null {
  const r = obj(raw)
  if (!r || typeof r.post !== 'string') return null
  const b = obj(r.boost)
  const key = s(r.explanation_key) ?? 'not_eligible'
  return {
    post: r.post,
    status: (STATUSES.has(String(r.status)) ? r.status : 'not_awarded') as AwardStatus,
    recorded: r.recorded === true,
    awarded: r.awarded === true,
    pending: r.pending === true,
    base: n(r.base),
    bonus: n(r.bonus),
    total: n(r.total),
    pendingPoints: n(r.pending_points),
    reason: s(r.reason),
    explanationKey: key,
    explanation: explain(key),
    boost: b ? { status: boost(b.status), multiplier: n(b.multiplier, 1), bonusState: s(b.bonus_state), bonusRemaining: nOrNull(b.bonus_remaining) } : null,
    progress: toLoyaltyProgress(r.progress),
    review: {
      status: (['none', 'pending', 'released', 'declined'].includes(String(obj(r.review)?.status)) ? obj(r.review)?.status : 'none') as ReviewStatus,
      dueAt: s(obj(r.review)?.due_at),
    },
    nextSlotAt: s(r.next_slot_at),
    configApproved: r.config_approved === true,
    replayed: r.replayed === true,
  }
}

export function toLoyaltySummary(raw: unknown): LoyaltySummary | null {
  const r = obj(raw)
  if (!r || r.available !== true) return null
  const p = obj(r.points) ?? {}
  const creators = Array.isArray(r.creators) ? r.creators : []
  return {
    points: { available: n(p.available), pending: n(p.pending), base: n(p.base), bonus: n(p.bonus) },
    rewardsPaused: r.rewards_paused === true,
    earningStatus: (['earning_paused', 'bonus_paused'].includes(String(r.earning_status)) ? r.earning_status : 'earning') as EarningStatus,
    earningStatusExplanation: explain(s(r.earning_status_explanation_key) ?? 'earning'),
    earningStatusReviewBy: s(r.earning_status_review_by),
    configVersion: s(r.config_version) ?? '',
    configApproved: r.config_approved === true,
    basePoints: nOrNull(obj(r.earning)?.base_points),
    creators: creators.flatMap((c): LoyaltyCreator[] => {
      const x = obj(c)
      if (!x || typeof x.creator !== 'string') return []
      const slot = obj(x.slot) ?? {}
      return [{
        creator: x.creator,
        username: s(x.username),
        displayName: s(x.display_name),
        earning: slot.earning === true,
        slotReason: s(slot.reason),
        nextSlotAt: s(slot.next_slot_at),
        progress: toLoyaltyProgress(x.progress),
        bonusRemaining: nOrNull(x.bonus_remaining),
      }]
    }),
  }
}

/** A non-negative whole number from a bigint the server may send as a number or a numeric string; null otherwise. */
function count(v: unknown): number | null {
  const x = typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v) : NaN
  return Number.isFinite(x) && x >= 0 ? Math.floor(x) : null
}

const SOURCES: ReadonlySet<string> = new Set(['gam2-v1', 'clique_loyalty'])

export function toPointsBalance(raw: unknown): PointsBalance | null {
  const r = obj(raw)
  if (!r || r.available !== true) return null
  const sources = Array.isArray(r.sources) ? r.sources : []
  return {
    balance: n(r.balance),
    pending: n(r.pending),
    lifetime: count(r.lifetime),
    periodEligible: count(r.period_eligible),
    simulatedEarningsCents: count(r.simulated_earnings_cents),
    supporterQualificationRetired: r.supporter_qualification === 'retired',
    // Never redeemable, whatever the server says: the unified display never converts points into value.
    redeemable: false,
    sources: sources.flatMap((x) => {
      const o = obj(x)
      if (!o || !SOURCES.has(String(o.source))) return []
      return [{
        source: o.source as PointsSource,
        confirmed: n(o.confirmed),
        pending: n(o.pending),
        ruleVersions: Array.isArray(o.rule_versions) ? o.rule_versions.filter((v): v is string => typeof v === 'string') : [],
        fundingClass: s(o.funding_class) ?? '',
        financialEligibility: s(o.financial_eligibility) ?? '',
      }]
    }),
  }
}

export function toPointsActivity(raw: unknown): PointsActivityEntry[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((e): PointsActivityEntry[] => {
    const r = obj(e)
    if (!r || typeof r.id !== 'number' || !SOURCES.has(String(r.source))) return []
    const key = s(r.explanation_key) ?? 'not_eligible'
    const creatorUsername = s(r.creator_username)
    return [{
      source: r.source as PointsSource,
      id: r.id,
      at: s(r.at) ?? '',
      award: nOrNull(r.award),
      component: s(r.component) ?? '',
      kind: s(r.kind) ?? '',
      state: s(r.state),
      points: n(r.points),
      post: s(r.post),
      creator: s(r.creator),
      creatorUsername,
      ruleVersion: s(r.rule_version) ?? '',
      fundingClass: s(r.funding_class) ?? '',
      financialEligibility: s(r.financial_eligibility) ?? '',
      countsInBalance: r.counts_in_balance === true,
      explanationKey: key,
      // EB2's weekly bonus is its own entry, named for the creator the member kept up with (integration 2).
      explanation: key === 'weekly_points_boost' && creatorUsername ? `Points boost: you kept up with ${creatorUsername} last week` : explain(key),
      triggeredByPost: s(obj(r.triggered_by)?.post) ?? null,
    }]
  })
}

type Rpc = Pick<SupabaseClient, 'rpc'>
type PgError = { code?: string; message?: string; details?: string } | null

/** The switch is off on the server: the same answer as a missing function. */
const isOff = (error: PgError): boolean => !!error && error.message === 'not_available'

export function createLoyaltyApi(client: Rpc): LoyaltyApi {
  // Each call names its function literally (scripts/check-rpc-compat.mjs checks them against member Production).
  function answer<T>(fn: (typeof LOYALTY_RPCS)[number], { data, error }: { data: unknown; error: PgError }, map: (raw: unknown) => T | null): T | null {
    if (error) {
      if (isMissingFunction(error, fn) || isOff(error)) return null
      throw toAppError(error)
    }
    return map(data)
  }
  return {
    async award(postId) {
      const r = await client.rpc('app_loyalty_award', { p_post: postId })
      return answer('app_loyalty_award', r, toLoyaltyAward)
    },
    async summary() {
      const r = await client.rpc('app_loyalty_summary')
      return answer('app_loyalty_summary', r, toLoyaltySummary)
    },
    async balance() {
      const r = await client.rpc('app_points_balance')
      return answer('app_points_balance', r, toPointsBalance)
    },
    async activity(before = null, limit = 50) {
      const r = await client.rpc('app_points_activity', { p_before: before, p_limit: limit })
      return answer('app_points_activity', r, toPointsActivity)
    },
  }
}
