// SP-MVP-EXT-001 C2 foundations: the member app's calls to the configurable
// Clique loyalty engine (migration 20270110000000, switch clique_loyalty,
// created off). Ahead of member Production: each call answers null when the
// function is missing (PGRST202) or the server refuses because the switch is
// off (not_available), so nothing about loyalty appears. Points are simulated
// and not redeemable; the server decides every award and this file only shows
// what it confirmed. Values come from the configuration in force, which stays
// illustrative until the founder approves it.
import type { SupabaseClient } from '@supabase/supabase-js'
import { isMissingFunction, toAppError } from '../api'

export type BoostStatus = 'building' | 'introductory' | 'boosted'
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
  configVersion: string
  configApproved: boolean
  creators: LoyaltyCreator[]
}

export type LoyaltyActivityEntry = {
  id: number
  at: string
  award: number
  component: 'base' | 'bonus'
  kind: string
  state: string | null
  points: number
  post: string | null
  creator: string | null
  creatorUsername: string | null
  explanationKey: string
  explanation: string
}

export interface LoyaltyApi {
  /** null: the functions are missing or the switch is off (show nothing). */
  award(postId: string): Promise<LoyaltyAward | null>
  summary(): Promise<LoyaltySummary | null>
  activity(before?: number | null, limit?: number): Promise<LoyaltyActivityEntry[] | null>
}

export const LOYALTY_RPCS = ['app_loyalty_award', 'app_loyalty_summary', 'app_loyalty_activity'] as const

/**
 * Member-facing text for the server's explanation keys, in the founder's terms
 * (Connection Points, Points boost, Clique, Next available Clique slot, Points activity).
 */
export const LOYALTY_EXPLANATIONS: Readonly<Record<string, string>> = {
  earned_base_points: 'You earned Connection Points for this post.',
  earned_with_points_boost: 'You earned Connection Points with a Points boost.',
  bonus_used_up_still_earning_base: 'Your Points boost for this creator is used up for now. You are still earning base points.',
  points_pending_review: 'These points are pending review.',
  points_confirmed: 'These points are confirmed.',
  points_not_confirmed: 'These points were not confirmed after review.',
  points_reversed: 'These points were reversed.',
  points_restored: 'These points were restored.',
  points_boost: 'Points boost',
  base_points: 'Base points',
  own_posts_do_not_earn: 'Your own posts do not earn Connection Points.',
  already_earned_for_this_post: 'You have already earned points for this post.',
  add_creator_to_clique_to_earn: 'Add this creator to your Clique to earn Connection Points for their new posts.',
  next_available_clique_slot: 'This Clique slot is not earning yet. See your Next available Clique slot.',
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
    configVersion: s(r.config_version) ?? '',
    configApproved: r.config_approved === true,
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

export function toLoyaltyActivity(raw: unknown): LoyaltyActivityEntry[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((e): LoyaltyActivityEntry[] => {
    const r = obj(e)
    if (!r || typeof r.id !== 'number') return []
    const key = s(r.explanation_key) ?? 'not_eligible'
    return [{
      id: r.id,
      at: s(r.at) ?? '',
      award: n(r.award),
      component: r.component === 'bonus' ? 'bonus' : 'base',
      kind: s(r.kind) ?? '',
      state: s(r.state),
      points: n(r.points),
      post: s(r.post),
      creator: s(r.creator),
      creatorUsername: s(r.creator_username),
      explanationKey: key,
      explanation: explain(key),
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
    async activity(before = null, limit = 50) {
      const r = await client.rpc('app_loyalty_activity', { p_before: before, p_limit: limit })
      return answer('app_loyalty_activity', r, toLoyaltyActivity)
    },
  }
}
