import { Fragment, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Link } from 'react-router-dom'
import { ArrowUpRight, BookOpen, CalendarCheck, Check, ChevronRight, CircleCheck, Pause, UserPlus, Users } from 'lucide-react'
import { Card, Sheet, buttonClass } from '../components/ui'
import { SplitpostLogo } from '../logo/SplitpostLogo'
import type { ConnectionProgress, LatestAward, MemberConnection, PointsEntry, PointsScheduleItem, Post, ReferralJourney } from './api'
import { useAppApi, useMaybeMyProfile } from './AppApiContext'
import { initialPoints, pointsReducer, postKey, type AwardTarget, type Float, type Milestone, type Pending, type PointsAction, type PointsState } from './pointsStore'
import { PausedNote, PausedTag, PendingPill, PointsLiveRegion, SessionPill, useCountUp, useGain } from './points'
import { POINTS_COPY } from './pointsCopy'
import { BoostButton } from './boost'
import { BoostStatusPill, BoostStatusSection, toBoostView, type BoostView } from './boostStatus'
import type { EarningStatus, LoyaltyAward, PointsActivityEntry } from './api/loyalty'
import { POINTS_LEAD, POINTS_NO_ENGAGEMENT_LINE, POINTS_PILOT_LINE, POINTS_SIMULATED_LINE, POINTS_TITLE, REWARDS_RULES_HREF, REWARDS_RULES_LINK, earningStatusLabel, howPointsSteps, todayFrom, type HowPointsStep } from './loyaltyCopy'

/**
 * Unified Connection and Rewards Progression (SP-GAM-002), member-facing.
 *
 * One Connection Score, six levels and one points schedule, all read from the
 * server (app_connection_progress, app_points_schedule). Nothing is computed
 * on the device: the score, today's points, the level, the next milestone and
 * the progress are the server's. Points are recognition only: no value per
 * point and no percentage of anything is ever shown. Every surface here shows
 * nothing at all where its function is not deployed yet, so the app looks and
 * works exactly as before.
 */

/**
 * The loyalty member experience (L3, L7): the one Connection Points balance (app_points_balance), pending apart,
 * the earning status (app_loyalty_summary) and the recent activity (app_points_activity). Null while clique_loyalty
 * is off or any of them is missing (member Production today): the surfaces then show exactly what they did before.
 */
export type LoyaltyAccount = {
  balance: number
  pending: number
  earningStatus: EarningStatus
  earningStatusExplanation: string
  /** Confirmed today, from the server's activity entries; null without them. */
  today: number | null
  activity: PointsActivityEntry[] | null
  /**
   * The rewards consolidation (20270117000000), each null before it is applied: lifetime Connection Points (the one
   * cumulative figure, never reduced by settlement), the points counting toward this month's simulated pool, and the
   * simulated earnings (not money, never redeemable).
   */
  lifetime: number | null
  periodEligible: number | null
  simulatedEarningsCents: number | null
  /** The loyalty configuration's base points per qualifying post (How points work); null where not returned. */
  basePoints?: number | null
}

type Ctx = {
  /** Undefined while loading, null where unavailable. */
  progress: ConnectionProgress | null | undefined
  schedule: PointsScheduleItem[] | null | undefined
  refresh: () => Promise<void>
  /** SP-UX-002 UX-41: the shared points store (pointsStore.ts). Rewards paused for everyone: no points indicator anywhere. */
  paused: boolean
  /** Recorded but not counted yet (referral review, integrity hold): never in the score or progress. */
  pending: Pending
  /** Points the server confirmed since this visit began. */
  session: number
  milestone: Milestone | null
  /**
   * SP-MVP-EXT-001 round 3: with clique_loyalty on, each Clique creator's Boost status (Connected, Boost, Boost
   * Plus) replaces the six levels on every surface; null keeps the levels (switch off, or member Production today).
   */
  boost: BoostView | null
  /**
   * The legacy handover (20270116000000): with clique_loyalty on, or once legacy content awards were retired (it stays
   * retired with the switch off again), the legacy per-action rewards are over. progress and schedule then carry no
   * daily limit, no Clique multiplier and no per-action earning (only referral rows stay), and no legacy award text is
   * said. False where app_features names neither (member Production today: exactly as before).
   */
  legacyRetired: boolean
  /** app_features names reading_sessions as on (L1: the reading tracker is mounted only then). */
  readingSessions: boolean
  /**
   * app_features names rewards_consolidated as on (20270117000000): Connection Points is the one cumulative figure,
   * supporter qualification is retired (creators unchanged) and referrals carry no daily limit. False on member
   * Production today: every surface keeps today's behaviour exactly, levels included (founder, Dec 5: the inactive
   * release changes no member-facing rule before its replacement is active).
   */
  rewardsConsolidated: boolean
  /** L3, L7: the one balance while clique_loyalty is on; null otherwise. */
  loyalty: LoyaltyAccount | null
  /** L2: the server's award answer per post, this visit. */
  loyaltyAwards: ReadonlyMap<string, LoyaltyAward>
  /** L2: asks the server for the award of a post whose reading session qualified; the balance is read again after. */
  /**
   * Asks for the post's loyalty award. `fresh`: this visit's own reading session just qualified the post. The
   * server issues the award inside that qualification, so its answer here is a replay of an award the member has
   * not been told about yet: it is shown as new (once, the caller asks once per post per visit).
   */
  loyaltyAward: (postId: string, opts?: { fresh?: boolean }) => Promise<LoyaltyAward | null>
  floats: Float[]
  notice: PointsState['notice']
  spoken: PointsState['spoken']
  /**
   * A server-confirmed award for one of the member's own actions. Counted once
   * (by its ledger row, else the post and action); fresh is false when it was
   * an earlier award (an unsave and save again), so nothing is said.
   * floated: shown beside the action, so no other message is needed.
   */
  confirm: (target: AwardTarget, award: LatestAward, rows: PointsEntry[] | null, options?: { speak?: boolean }) => { fresh: boolean; floated: boolean }
  /** While an action's award is being read, the background read leaves its ledger row to it. */
  begin: (target: AwardTarget) => () => void
  /** A place beside an action where its float can show (PointsFloat). */
  anchor: (key: string) => () => void
  dismissFloat: (id: number) => void
}
const ConnectionCtx = createContext<Ctx | null>(null)

/** Reduced motion: no float, numbers change at once. */
export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Background reconciliation only (delayed awards, other devices): never the primary path, which is the action's own confirmed award. */
export const RECONCILE_MS = 60_000
const FOCUS_THROTTLE_MS = 20_000

/**
 * The members area's one background refresh: `refresh` runs every 60 seconds while the page is visible, and when the
 * member comes back to it (at most every 20 seconds). `last` holds when it last ran (refresh may set it itself; it is
 * set here otherwise). Used by the Connection Score and the Activity Centre's bell (SP-PRODUCT-003 Package E).
 */
export function useBackgroundRefresh(refresh: () => unknown, last?: { current: number }) {
  const own = useRef(0)
  const at = last ?? own
  useEffect(() => {
    const run = () => {
      if (!last) at.current = Date.now()
      void refresh()
    }
    const again = () => {
      if (document.visibilityState === 'visible' && Date.now() - at.current > FOCUS_THROTTLE_MS) run()
    }
    const tick = window.setInterval(() => {
      if (document.visibilityState === 'visible' && Date.now() - at.current >= RECONCILE_MS - 1000) run()
    }, RECONCILE_MS)
    document.addEventListener('visibilitychange', again)
    window.addEventListener('focus', again)
    return () => {
      window.clearInterval(tick)
      document.removeEventListener('visibilitychange', again)
      window.removeEventListener('focus', again)
    }
  }, [refresh, last, at])
}

function savedSession(id: string | undefined): Partial<PointsState> | null {
  if (!id) return null
  try {
    const raw = window.sessionStorage.getItem(`splitpost.points.${id}`)
    const v = raw ? (JSON.parse(raw) as { session?: unknown }) : null
    // Only the counter: after a reload the ledger read sets a new starting point, so nothing earlier is counted again.
    return v && typeof v.session === 'number' && Number.isFinite(v.session) && v.session >= 0 ? { session: v.session } : null
  } catch {
    return null
  }
}

export function ConnectionProvider({ children }: { children: ReactNode }) {
  const api = useAppApi()
  const memberId = useMaybeMyProfile()?.profile.id
  const [schedule, setSchedule] = useState<PointsScheduleItem[] | null | undefined>(undefined)
  // One store, changed synchronously so an award's result is known at once (confirm returns it).
  const store = useRef<PointsState | null>(null)
  if (store.current === null) store.current = initialPoints(savedSession(memberId))
  const [state, setState] = useState<PointsState>(store.current)
  const [boost, setBoost] = useState<BoostView | null>(null)
  const [legacyRetired, setLegacyRetired] = useState(false)
  const [readingSessions, setReadingSessions] = useState(false)
  const [rewardsConsolidated, setRewardsConsolidated] = useState(false)
  const [loyalty, setLoyalty] = useState<LoyaltyAccount | null>(null)
  const [loyaltyAwards, setLoyaltyAwards] = useState<ReadonlyMap<string, LoyaltyAward>>(() => new Map())
  const apply = useCallback((a: PointsAction) => {
    const next = pointsReducer(store.current!, a)
    if (next !== store.current) {
      store.current = next
      setState(next)
    }
    return next
  }, [])
  const last = useRef(0)
  const reads = useRef(0)
  const staleBefore = useRef(0)
  const inFlight = useRef<Map<string, number>>(new Map())
  const anchors = useRef<Map<string, number>>(new Map())
  const refresh = useCallback(async () => {
    const id = ++reads.current
    last.current = Date.now()
    const [progress, features, rows] = await Promise.all([
      api.connectionProgress().then(
        (p) => ({ p }),
        () => null,
      ),
      Promise.resolve()
        .then(() => api.features())
        .catch(() => null),
      Promise.resolve()
        .then(() => api.myPointsHistory())
        .catch(() => null),
    ])
    // A read that began before an award was applied would undo it for a moment: the next read is newer.
    if (id < staleBefore.current) return
    // The Boost statuses only while clique_loyalty is on; any failure keeps the levels.
    const loyaltyOn = features?.cliqueLoyalty === true
    const [summary, balance, activity] = await Promise.all([
      loyaltyOn && api.loyaltySummary ? api.loyaltySummary().catch(() => null) : null,
      // L3: the one balance and its activity, only while the switch is on (absent or failing: the legacy surfaces stay).
      loyaltyOn && api.pointsBalance ? api.pointsBalance().catch(() => null) : null,
      loyaltyOn && api.pointsActivity ? api.pointsActivity(null, 50).catch(() => null) : null,
    ])
    if (id < staleBefore.current) return
    setBoost(toBoostView(summary))
    // A failed read keeps what was known.
    if (features) {
      setLegacyRetired(legacyRewardsRetired(features))
      setReadingSessions(features.readingSessions === true)
      setRewardsConsolidated(features.rewardsConsolidated === true)
      setLoyalty(
        loyaltyOn && balance
          ? {
              balance: balance.balance,
              pending: balance.pending,
              earningStatus: summary?.earningStatus ?? 'earning',
              earningStatusExplanation: summary?.earningStatusExplanation ?? '',
              today: todayFrom(activity),
              activity,
              lifetime: features.rewardsConsolidated === true ? balance.lifetime : null,
              periodEligible: features.rewardsConsolidated === true ? balance.periodEligible : null,
              simulatedEarningsCents: features.rewardsConsolidated === true ? balance.simulatedEarningsCents : null,
              basePoints: summary?.basePoints ?? null,
            }
          : null,
      )
    }
    if (!progress) {
      apply({ type: 'unavailable' })
      return
    }
    apply({
      type: 'loaded',
      progress: progress.p,
      paused: features ? features.rewards === false : false,
      rows: Array.isArray(rows) ? rows : null,
      inFlight: [...inFlight.current.keys()],
    })
  }, [api, apply])
  useEffect(() => {
    void refresh()
    let live = true
    api.pointsSchedule().then(
      (s) => live && setSchedule(s && s.length > 0 ? s : null),
      () => live && setSchedule(null),
    )
    return () => {
      live = false
    }
  }, [api, refresh])
  // Background reconciliation: points also move on other pages and devices, and some arrive later (a verified share,
  // an approved referral). Read again when the member comes back (at most every 20 seconds) and every 60 seconds while visible.
  useBackgroundRefresh(refresh, last)
  // "This session" survives a reload of the same tab (the balance itself is always the server's).
  useEffect(() => {
    if (!memberId) return
    try {
      window.sessionStorage.setItem(`splitpost.points.${memberId}`, JSON.stringify({ session: state.session }))
    } catch {
      // A courtesy only.
    }
  }, [memberId, state.session])
  const milestoneId = state.milestone?.id
  useEffect(() => {
    if (milestoneId === undefined) return
    const t = window.setTimeout(() => apply({ type: 'milestone-done', id: milestoneId }), 6000)
    return () => window.clearTimeout(t)
  }, [milestoneId, apply])
  const confirm = useCallback<Ctx['confirm']>(
    (target, award, rows, options) => {
      const before = store.current
      const float = anchors.current.has(postKey(target)) && !prefersReducedMotion() && award.status === 'recognized'
      const after = apply({ type: 'award', target, award, rows, float, speak: float || options?.speak === true })
      const fresh = after !== before
      if (fresh) staleBefore.current = reads.current + 1
      return { fresh, floated: fresh && float }
    },
    [apply],
  )
  const begin = useCallback((target: AwardTarget) => {
    const key = postKey(target)
    inFlight.current.set(key, (inFlight.current.get(key) ?? 0) + 1)
    return () => {
      const n = (inFlight.current.get(key) ?? 1) - 1
      if (n <= 0) inFlight.current.delete(key)
      else inFlight.current.set(key, n)
    }
  }, [])
  const anchor = useCallback((key: string) => {
    anchors.current.set(key, (anchors.current.get(key) ?? 0) + 1)
    return () => {
      const n = (anchors.current.get(key) ?? 1) - 1
      if (n <= 0) anchors.current.delete(key)
      else anchors.current.set(key, n)
    }
  }, [])
  const dismissFloat = useCallback((id: number) => void apply({ type: 'float-done', id }), [apply])
  const loyaltyAward = useCallback<Ctx['loyaltyAward']>(
    async (postId, opts) => {
      if (!api.loyaltyAward) return null
      const answer = await api.loyaltyAward(postId).catch(() => null)
      if (!answer) return null
      const a = opts?.fresh && answer.replayed ? { ...answer, replayed: false } : answer
      setLoyaltyAwards((m) => new Map(m).set(postId, a))
      // Counted once in "this session" when the server issued it now (never a replay of an earlier answer).
      if (a.status === 'issued' && a.awarded && !a.replayed) apply({ type: 'loyalty-award', postId, points: a.total })
      // The balance and pending stay the server's: read them again.
      void refresh()
      return a
    },
    [api, apply, refresh],
  )
  const progress = useMemo(() => (legacyRetired && state.progress ? withoutLegacyLimits(state.progress) : state.progress), [legacyRetired, state.progress])
  const shownSchedule = useMemo(() => {
    const s = legacyRetired && schedule ? withoutLegacySchedule(schedule) : schedule
    // Consolidated: referrals carry no daily, weekly or monthly limit (founder decision, Dec 5), and each is the one
    // award the server makes (sim.referral_award: 10), not the legacy rule's value that app_points_schedule still reads.
    return rewardsConsolidated && s ? s.map((x) => (REFERRAL_ACTIONS.has(x.action) ? { ...x, general: CONSOLIDATED_REFERRAL_POINTS[x.action] ?? x.general, dailyLimit: null } : x)) : s
  }, [legacyRetired, rewardsConsolidated, schedule])
  const value: Ctx = {
    progress,
    schedule: shownSchedule,
    refresh,
    paused: state.paused,
    pending: state.pending,
    session: state.session,
    // No level-up moment while the Boost statuses show, or once consolidated (the six levels are gone; records kept).
    milestone: (boost || rewardsConsolidated) && state.milestone?.key.startsWith('level:') ? null : state.milestone,
    boost,
    legacyRetired,
    readingSessions,
    rewardsConsolidated,
    loyalty,
    loyaltyAwards,
    loyaltyAward,
    floats: state.floats,
    notice: state.notice,
    spoken: state.spoken,
    confirm,
    begin,
    anchor,
    dismissFloat,
  }
  return (
    <ConnectionCtx.Provider value={value}>
      {children}
      <PointsLiveRegion spoken={state.spoken} />
    </ConnectionCtx.Provider>
  )
}

/** The shared Connection Score, or null outside the members area (the surfaces then show nothing). */
export function useConnection(): Ctx | null {
  return useContext(ConnectionCtx)
}

/** One read on mount (and when its inputs change); undefined while loading. Errors read as null. */
function useRead<T>(read: () => Promise<T | null>, deps: unknown[]): T | null | undefined {
  const [value, setValue] = useState<T | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    read().then(
      (v) => live && setValue(v),
      () => live && setValue(null),
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return value
}

export const fmt = (n: number) => n.toLocaleString('en-US')

export const LIMIT_REACHED = "You've reached today's points limit for this. You can keep engaging; points start again tomorrow."

/** The actions that still earn legacy points after the handover (20270116000000): referrals, in the one balance. */
export const REFERRAL_ACTIONS: ReadonlySet<string> = new Set(['qualified_referral', 'qualified_referral_recognition', 'own_audience_referral'])

/** Whether the legacy per-action rewards are over: clique_loyalty on, or legacy content awards retired (20270116000000). */
export function legacyRewardsRetired(f: { cliqueLoyalty?: boolean; legacyContentRetired?: boolean } | null | undefined): boolean {
  return f?.cliqueLoyalty === true || f?.legacyContentRetired === true
}

/** After the handover: no daily limit and no Clique multiplier (legacy rules only); the score and points stay the server's. */
export function withoutLegacyLimits(p: ConnectionProgress): ConnectionProgress {
  return { ...p, dailyLimit: 0, cliqueMultiplier: 1 }
}

/** After the handover: only the referral rows of the schedule, with no daily limit (no per-action earning is offered). */
export function withoutLegacySchedule(s: PointsScheduleItem[]): PointsScheduleItem[] {
  return s.filter((x) => REFERRAL_ACTIONS.has(x.action)).map((x) => ({ ...x, clique: null, dailyLimit: null }))
}

/**
 * The message after a server-confirmed award; null when there is nothing to say. After the handover (legacyRetired)
 * there is no legacy per-action award or daily limit to speak of: always null.
 */
export function awardText(a: LatestAward | null, legacyRetired = false): { title: string; detail: string } | null {
  if (legacyRetired) return null
  if (!a || a.status === 'none') return null
  if (a.status === 'limit_reached') return { title: 'Daily points limit reached', detail: LIMIT_REACHED }
  if (a.points <= 0) return null
  if (a.status === 'held') return { title: `+${fmt(a.points)} Connection Points on hold for review`, detail: 'They count if the review clears them.' }
  if (a.status === 'pending_review')
    return { title: `+${fmt(a.points)} Connection Points pending review`, detail: 'They count once the review is done.' }
  return { title: `+${fmt(a.points)} Connection Points`, detail: a.clique ? 'Thanks for supporting someone in your Clique!' : '' }
}

function ProgressBar({ pct, label, tone = 'brand', size = 'normal' }: { pct: number; label: string; tone?: 'brand' | 'light'; size?: 'normal' | 'thin' }) {
  const v = Math.round(Math.max(0, Math.min(100, pct)))
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={v}
      className={clsx(size === 'thin' ? 'h-1' : 'h-2', 'overflow-hidden rounded-full', tone === 'light' ? 'bg-white/25' : 'bg-ink-100')}
      data-testid="connection-bar"
    >
      <div className={clsx('h-full rounded-full', tone === 'light' ? 'bg-sp-secondary' : size === 'thin' ? 'bg-success' : 'bg-brand-600')} style={{ width: `${v}%` }} />
    </div>
  )
}

/** The score that counts toward qualification: points on integrity hold don't, until the review clears them. */
export const qualifyingScore = (p: ConnectionProgress) => Math.max(0, p.score - p.onHold)

/** Under the one-currency economy, before qualifying: how far to the qualification target. Otherwise null. */
export function toQualification(p: ConnectionProgress): number | null {
  if (!p.unifiedEconomy || p.qualified || p.qualificationTarget <= 0 || p.meetsQualificationTarget) return null
  const left = p.qualificationTarget - qualifyingScore(p)
  return left > 0 ? left : null
}

/** Points on hold, said plainly before qualifying (they don't count toward the target yet). */
export function OnHoldNote({ p, className }: { p: ConnectionProgress; className?: string }) {
  if (!p.unifiedEconomy || p.qualified || p.onHold <= 0) return null
  return (
    <p className={clsx('text-meta text-ink-700', className)} data-testid="connection-on-hold">
      {fmt(p.onHold)} {p.onHold === 1 ? 'point is' : 'points are'} on hold for review. They don't count toward the {fmt(p.qualificationTarget)} until the review clears
      them.
    </p>
  )
}

function nextLine(p: ConnectionProgress) {
  if (p.nextLevel === null || p.nextName === null) return `You've reached ${p.levelName}, the top level. Your score keeps growing as you connect.`
  return `${fmt(p.remaining ?? Math.max(0, (p.nextThreshold ?? 0) - p.score))} points to Level ${p.nextLevel}, ${p.nextName}`
}

/** Consolidated (no levels) there is no next rung: the total simply keeps growing. */
export const GROWS_LINE = 'Your total keeps growing with every confirmed contribution. It never resets.'

/**
 * The line on the chip's seam: the qualification target before qualifying (one-currency economy only, and never once
 * supporter qualification is retired), else Boost status (clique_loyalty on), else the next level; consolidated, the
 * plain lifetime line instead (the six levels are gone).
 */
export function nextMilestone(p: ConnectionProgress, opts: { boost?: boolean; consolidated?: boolean } = {}): { pct: number; label: string; name: string; tail?: string } {
  if (!opts.consolidated && toQualification(p) !== null) {
    const q = qualifyingScore(p)
    // The preview's sub-line: "49% of 2,500 to qualify as a supporter". The chip drops the tail whole when it doesn't fit.
    const head = `${Math.floor(Math.min(100, (q / p.qualificationTarget) * 100))}% of ${fmt(p.qualificationTarget)} to qualify`
    return { pct: (q / p.qualificationTarget) * 100, label: `${head} as a supporter`, tail: 'as a supporter', name: 'Progress to qualification' }
  }
  // With clique_loyalty on: Boost status is per Clique creator.
  if (opts.boost) return { pct: 100, label: 'Boost status grows with each Clique creator', name: 'Boost status, per Clique creator' }
  if (opts.consolidated) return { pct: 100, label: 'Grows with every confirmed contribution', name: 'Lifetime total, never resets' }
  if (p.nextLevel === null || p.nextName === null) return { pct: 100, label: `${p.levelName}, the top level`, name: `${p.levelName}, the top level` }
  return {
    pct: p.progressPct,
    label: `${fmt(p.remaining ?? Math.max(0, (p.nextThreshold ?? 0) - p.score))} to ${p.nextName}`,
    name: `Progress to ${p.nextName}`,
  }
}

/**
 * Home (SP-UX-001 UX-09): the Connection Score chip, the one cobalt component
 * at the top of Home. One tappable row, at most 80px tall at 375px: the split
 * mark, the lifetime score, the level, one labelled apricot seam to the next
 * milestone and the points earned today. Score and points are labelled as
 * different things. Tapping opens a sheet with today, this month, the Clique
 * multiplier and the daily limit (all the server's), and a link to My Split.
 * It sits above the feed and never changes the feed's order.
 */
export function ConnectionScoreChip({ variant = 'card' }: { variant?: ChipVariant } = {}) {
  const ctx = useConnection()
  // L3: with clique_loyalty on and the one balance read, the chip shows that balance (screen 09a's points card).
  if (ctx?.loyalty) return <LoyaltyPointsChip account={ctx.loyalty} variant={variant} />
  return <ScoreChip variant={variant} />
}

/** card: the cobalt card above Home's feed. strip: SP-PRODUCT-004 Phase 2 (design_v2), the header's second row. */
type ChipVariant = 'card' | 'strip'

/** The points disc (half seafoam, half white, as in the approved Home concept); not a logo. */
function PointsDisc() {
  return (
    <svg viewBox="0 0 28 28" className="size-6 shrink-0" aria-hidden="true">
      <path d="M14 1a13 13 0 0 0 0 26z" fill="var(--color-sp-secondary)" />
      <path d="M14 1a13 13 0 0 1 0 26z" fill="#fff" fillOpacity="0.92" />
    </svg>
  )
}

/**
 * The header's Connection Points strip (design_v2, VISUAL-BASELINE.md): one row that opens the same sheet as the card,
 * with the same figure and name and the Simulated label where the card has it. The day's points, pending points and
 * milestones stay in the sheet; a pause still shows on the strip itself.
 */
function PointsStrip({
  name,
  value,
  unit,
  simulated,
  paused,
  onOpen,
  valueTestId,
  dataValue,
  loyalty,
}: {
  name: string
  value: string
  unit: boolean
  simulated: boolean
  paused: boolean
  onOpen: () => void
  valueTestId: string
  dataValue: number
  loyalty?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-haspopup="dialog"
      className="flex w-full min-w-0 items-center gap-2.5 bg-brand-700 px-4 py-2 text-left text-paper transition-colors duration-150 ease-out hover:bg-brand-800 focus-visible:outline-white focus-visible:-outline-offset-4"
      data-testid="score-chip"
      data-variant="strip"
      data-loyalty={loyalty ? 'true' : undefined}
      data-paused={paused ? 'true' : undefined}
    >
      <PointsDisc />
      <span className="flex min-w-0 flex-1 items-baseline gap-2">
        <span className="truncate font-display text-body font-extrabold" data-testid="connection-figure-name">
          {name}
        </span>
        {simulated && (
          <span className="shrink-0 text-caption text-sp-muted-on-dark" data-testid="loyalty-simulated">
            Simulated
          </span>
        )}
      </span>
      <span className="shrink-0 whitespace-nowrap font-display text-subhead font-extrabold tabular-nums" data-testid={valueTestId} data-value={dataValue}>
        {value}
        {unit && ' pts'}
      </span>
      {paused ? (
        <span className="flex items-center" data-testid="connection-paused">
          <Pause className="size-4 shrink-0" aria-hidden="true" />
          <span className="sr-only">{POINTS_COPY.pausedScore}</span>
        </span>
      ) : (
        <ChevronRight className="size-4 shrink-0 opacity-85" aria-hidden="true" />
      )}
    </button>
  )
}

/**
 * The Home points card with clique_loyalty on (08 screens 09a to 09d): "Connection Points", Simulated, the one
 * balance (legacy and loyalty, app_points_balance) and today's confirmed points; pending points and a paused
 * earning status (L7) on their own line, never added to the balance. No level, no daily limit, no multiplier.
 */
function LoyaltyPointsChip({ account, variant = 'card' }: { account: LoyaltyAccount; variant?: ChipVariant }) {
  const ctx = useConnection()
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  // Consolidated: the lifetime total is the one cumulative figure (settlement never reduces it).
  const figure = account.lifetime ?? account.balance
  const shown = useCountUp(figure)
  const paused = ctx?.paused === true
  const status = earningStatusLabel(account.earningStatus)
  if (variant === 'strip')
    return (
      <section aria-label="Your Connection Points" data-testid="connection-card" data-tour="score">
        <PointsStrip
          name="Connection Points"
          value={fmt(shown)}
          unit
          simulated
          paused={paused}
          onOpen={() => setOpen(true)}
          valueTestId="loyalty-balance"
          dataValue={figure}
          loyalty
        />
        <LoyaltySheet account={account} open={open} onClose={close} />
      </section>
    )
  return (
    <section aria-label="Your Connection Points" className="mb-1 mt-3" data-testid="connection-card" data-tour="score">
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className="relative grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 overflow-hidden rounded-[18px] bg-brand-600 px-3 py-[9px] text-left text-paper transition-colors duration-150 ease-out hover:bg-brand-500"
        data-testid="score-chip"
        data-loyalty="true"
        data-paused={paused ? 'true' : undefined}
      >
        <SplitpostLogo className="size-8" />
        <span className="min-w-0">
          <span className="flex min-w-0 items-center gap-2 whitespace-nowrap">
            <span className="min-w-0 truncate text-caption font-bold uppercase tracking-[0.06em] opacity-80">Connection Points</span>
            <span className="shrink-0 rounded-full bg-paper/15 px-2 py-px text-caption font-semibold" data-testid="loyalty-simulated">
              Simulated
            </span>
          </span>
          <span className="mt-0.5 block font-display text-title font-extrabold leading-none tabular-nums" data-testid="loyalty-balance" data-value={figure}>
            {fmt(shown)}
          </span>
          {(status || (ctx?.session ?? 0) > 0) && (
            <span className="mt-1.5 flex flex-wrap gap-1.5" data-testid="connection-chip-meta">
              {status && (
                <span className="inline-flex items-center gap-1 rounded-full bg-paper/15 px-2 py-px text-caption font-semibold" data-testid="loyalty-earning-status" data-status={account.earningStatus}>
                  <Pause className="size-3" aria-hidden="true" />
                  {status}
                </span>
              )}
              {!paused && <SessionPill n={ctx?.session ?? 0} />}
            </span>
          )}
        </span>
        <span className="text-right text-caption" data-testid="loyalty-today">
          <b className="block font-display text-subhead font-extrabold tabular-nums">+{fmt(account.today ?? 0)}</b>
          today<span className="sr-only"> (points confirmed today)</span>
        </span>
      </button>
      <LoyaltySheet account={account} open={open} onClose={close} />
    </section>
  )
}

/** The chip's sheet with clique_loyalty on: the balance, pending apart, the earning status and D3's four steps (How points work). */
function LoyaltySheet({ account, open, onClose }: { account: LoyaltyAccount; open: boolean; onClose: () => void }) {
  const status = earningStatusLabel(account.earningStatus)
  return (
    <Sheet open={open} onClose={onClose} title="Connection Points" description={POINTS_PILOT_LINE}>
      <div className="grid gap-3" data-testid="connection-card-body">
        <dl className="grid grid-cols-2 gap-2.5">
          {account.lifetime !== null ? (
            <ScoreStat label="Lifetime total" value={fmt(account.lifetime)} testId="loyalty-sheet-balance" />
          ) : (
            <ScoreStat label="Your balance" value={fmt(account.balance)} testId="loyalty-sheet-balance" />
          )}
          <ScoreStat label="Confirmed today" value={`+${fmt(account.today ?? 0)}`} testId="loyalty-sheet-today" />
          {account.periodEligible !== null && (
            <ScoreStat label="Counting toward this month's simulated pool" value={fmt(account.periodEligible)} testId="loyalty-sheet-period" />
          )}
          {account.simulatedEarningsCents !== null && (
            <ScoreStat label="Simulated earnings, not money" value={`$${(account.simulatedEarningsCents / 100).toFixed(2)}`} testId="loyalty-sheet-simulated" />
          )}
        </dl>
        {account.simulatedEarningsCents !== null && (
          <p className="m-0 text-caption text-sp-muted" data-testid="loyalty-sheet-simulated-note">
            Simulated earnings are a calculation, not money. Nothing is paid or owed, and they can't be redeemed.
          </p>
        )}
        {status && (
          <p className="m-0 text-caption font-semibold text-sp-ink" data-testid="loyalty-sheet-status">
            {account.earningStatusExplanation || status}
          </p>
        )}
        <HowPointsWork compact onNavigate={onClose} />
        <Link to="/app/split#connection" onClick={onClose} className={clsx(buttonClass('tint'), 'w-full')}>
          Open My Split
        </Link>
      </div>
    </Sheet>
  )
}

/** Each step's icon and its tinted circle (D3 preview 08). */
const STEP_LOOK: Record<HowPointsStep['key'], { Icon: typeof Users; tint: string }> = {
  clique: { Icon: Users, tint: 'bg-brand-50 text-brand-700' },
  posts: { Icon: BookOpen, tint: 'bg-success-tint text-success' },
  consistent: { Icon: CalendarCheck, tint: 'bg-sp-secondary-tint text-sp-secondary-text' },
  invite: { Icon: UserPlus, tint: 'bg-spark-50 text-spark-700' },
}

/**
 * D3 "How points work" (SP-UX-003 UX-06): the lead, four steps with their values, no like or comment needed, the
 * simulated line and the Rewards Rules link, always visible. One component everywhere points are explained (the
 * chip's sheet, My Split, Boost your score, Help, setup); the detailed rules are the Rewards Rules, not repeated
 * here. The two figures are the server's where it sends them (the configuration's base points, the schedule's
 * referral award), else the approved 4 and 10. Compact (the sheet, setup) carries its own heading.
 */
export function HowPointsWork({ compact = false, onNavigate }: { compact?: boolean; onNavigate?: () => void }) {
  const ctx = useConnection()
  const referral = ctx?.schedule?.find((x) => x.action === 'qualified_referral')?.general ?? null
  const steps = howPointsSteps({ base: ctx?.loyalty?.basePoints ?? null, referral })
  return (
    <div className={clsx('grid', compact ? 'gap-2.5' : 'gap-3')} data-testid="how-points-work" data-variant={compact ? 'compact' : 'full'}>
      {compact && (
        <h3 className="m-0 font-display text-base font-extrabold leading-snug text-ink-900" data-testid="points-title">
          {POINTS_TITLE}
        </h3>
      )}
      <p className={clsx('m-0 text-sp-muted', compact ? 'text-meta' : 'text-body')} data-testid="points-lead">
        {POINTS_LEAD}
      </p>
      <ol className="m-0 grid list-none divide-y divide-hairline rounded-[16px] border border-hairline bg-card p-0">
        {steps.map((s, i) => {
          const { Icon, tint } = STEP_LOOK[s.key]
          return (
            <li
              key={s.key}
              className={clsx('grid grid-cols-[auto_minmax(0,1fr)_auto] items-center', compact ? 'gap-2.5 px-3 py-2.5' : 'gap-3 px-3.5 py-3')}
              data-testid="how-points-step"
              data-step={s.key}
            >
              <span className={clsx('grid shrink-0 place-items-center rounded-full', tint, compact ? 'size-9' : 'size-11')} aria-hidden="true">
                <Icon className={compact ? 'size-[18px]' : 'size-5'} />
              </span>
              <span className="min-w-0">
                <b className={clsx('block font-semibold text-ink-900', compact ? 'text-meta' : 'text-body')} data-testid="how-points-step-title">
                  {i + 1}. {s.title}
                </b>
                <span className={clsx('block text-ink-700', compact ? 'text-caption' : 'text-meta')} data-testid="how-points-step-body">
                  {s.body}
                </span>
              </span>
              {s.value ? (
                s.key === 'consistent' ? (
                  <span className="rounded-full bg-sp-secondary-tint px-2.5 py-1 text-caption font-bold text-sp-secondary-text" data-testid="how-points-value">
                    {s.value}
                  </span>
                ) : (
                  <span className="grid justify-items-center text-center" data-testid="how-points-value">
                    <b className={clsx('font-display font-extrabold leading-none tabular-nums text-spark-700', compact ? 'text-title' : 'text-title-lg')}>{s.value}</b>
                    <span className="text-caption font-semibold uppercase tracking-[0.08em] text-sp-muted">points</span>
                  </span>
                )
              ) : (
                <span aria-hidden="true" />
              )}
            </li>
          )
        })}
      </ol>
      <p
        className={clsx('m-0 flex items-center gap-2 rounded-[14px] bg-success-tint font-semibold text-ink-900', compact ? 'px-3 py-2 text-meta' : 'px-3.5 py-2.5 text-body')}
        data-testid="points-no-engagement"
      >
        <CircleCheck className="size-5 shrink-0 text-success" aria-hidden="true" />
        {POINTS_NO_ENGAGEMENT_LINE}
      </p>
      <p className="m-0 text-center text-caption text-sp-muted" data-testid="points-simulated">
        {POINTS_SIMULATED_LINE}
      </p>
      <a
        href={REWARDS_RULES_HREF}
        target="_blank"
        rel="noreferrer"
        onClick={onNavigate}
        className="inline-flex min-h-10 items-center justify-center gap-1 justify-self-center text-meta font-semibold text-brand-700 underline underline-offset-2"
        data-testid="points-rules-link"
      >
        {REWARDS_RULES_LINK}
        <ArrowUpRight className="size-4" aria-hidden="true" />
      </a>
    </div>
  )
}

function ScoreChip({ variant = 'card' }: { variant?: ChipVariant }) {
  const ctx = useConnection()
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  const p = ctx?.progress
  const consolidated = ctx?.rewardsConsolidated === true
  const m = p ? nextMilestone(p, { boost: !!ctx?.boost, consolidated }) : null
  const pct = m ? Math.round(Math.max(0, Math.min(100, m.pct))) : 0
  // UX-41: the score counts up to the confirmed value, the bar extends with a brief seafoam segment.
  const shownScore = useCountUp(p?.score ?? undefined)
  const gain = useGain(pct)
  if (!p || !m || !ctx) return null
  const paused = ctx.paused
  const milestone = paused ? null : ctx.milestone
  const meta = !paused && (ctx.session > 0 || ctx.pending.points > 0 || ctx.pending.referrals > 0)
  if (variant === 'strip')
    return (
      <section aria-label={consolidated ? 'Your Connection Points' : 'Your Connection Score'} data-testid="connection-card" data-tour="score">
        <PointsStrip
          name={consolidated ? 'Connection Points' : 'Connection Score'}
          value={fmt(shownScore)}
          unit={consolidated}
          simulated={false}
          paused={paused}
          onOpen={() => setOpen(true)}
          valueTestId="connection-score"
          dataValue={p.score}
        />
        <ConnectionSheet p={p} paused={paused} pending={ctx.pending} session={ctx.session} boost={ctx.boost} consolidated={consolidated} open={open} onClose={close} />
      </section>
    )
  return (
    <section aria-label={consolidated ? 'Your Connection Points' : 'Your Connection Score'} className="mb-1 mt-3" data-testid="connection-card" data-tour="score">
      {/* The preview's .score: cobalt, radius 18, 9px 12px; mark | label, value, level, seam, sub | today. */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className={clsx(
          'relative grid w-full items-center gap-3 overflow-hidden rounded-[18px] bg-brand-600 px-3 py-[9px] text-left text-paper transition-colors duration-150 ease-out hover:bg-brand-500',
          paused ? 'grid-cols-[auto_minmax(0,1fr)]' : 'grid-cols-[auto_minmax(0,1fr)_auto]',
        )}
        data-testid="score-chip"
        data-paused={paused ? 'true' : undefined}
        data-milestone={milestone ? milestone.key : undefined}
      >
        {milestone && (
          <span
            key={milestone.id}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 hidden bg-[linear-gradient(100deg,transparent_30%,rgb(255_255_255/.22)_50%,transparent_70%)] motion-safe:block motion-safe:animate-shimmer"
            data-testid="score-shimmer"
          />
        )}
        <SplitpostLogo className="size-8" />
        <span className="min-w-0">
          <span className="flex min-w-0 items-baseline gap-2 whitespace-nowrap">
            {/* Consolidated: one cumulative figure, named Connection Points everywhere (never beside a second "score"). */}
            <span className="min-w-0 truncate text-caption font-bold uppercase tracking-[0.06em] opacity-80" data-testid="connection-figure-name">
              {consolidated ? 'Connection Points' : 'Connection Score'}
            </span>
            <span className="font-display text-title font-extrabold leading-none tabular-nums" data-testid="connection-score" data-value={p.score}>
              {fmt(shownScore)}
            </span>
            {!ctx.boost && !consolidated && (
              <span
                className={clsx('shrink-0 rounded-full px-2 py-0.5 text-caption font-semibold', milestone?.key.startsWith('level:') ? 'bg-sp-accent text-ink-900' : 'bg-sp-accent/20 text-white')}
                data-testid="connection-level"
              >
                <span className="sr-only">Level {p.level}, </span>
                {milestone?.key.startsWith('level:') ? milestone.title : p.levelName}
              </span>
            )}
          </span>
          <span
            role="progressbar"
            aria-label={m.name}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
            aria-valuetext={m.label}
            className="relative mt-[7px] block h-1.5 overflow-hidden rounded-full bg-paper/15"
            data-testid="connection-bar"
          >
            <span className="absolute inset-y-0 left-0 rounded-full bg-sp-accent motion-safe:transition-[width] motion-safe:duration-[600ms] motion-safe:ease-out" style={{ width: `${pct}%` }} />
            {gain && !paused && (
              <span
                key={gain.id}
                aria-hidden="true"
                className="absolute inset-y-0 rounded-full bg-sp-secondary motion-safe:animate-gain"
                style={{ left: `${gain.from}%`, width: `max(4px, ${pct - gain.from}%)` }}
                data-testid="connection-gain"
              />
            )}
          </span>
          {paused ? (
            <span className="mt-1 flex items-center gap-1 truncate text-caption font-semibold" data-testid="connection-paused">
              <Pause className="size-3 shrink-0" aria-hidden="true" />
              <span className="truncate" aria-hidden="true">
                {POINTS_COPY.pausedChip}
              </span>
              <span className="sr-only">{POINTS_COPY.pausedScore}</span>
            </span>
          ) : milestone ? (
            <span className="mt-1 block truncate text-caption font-semibold" data-testid="connection-milestone">
              {milestone.detail}
            </span>
          ) : (
            // One line: when the tail doesn't fit it wraps onto a hidden second line, so it never cuts mid-word.
            <span className="mt-1 flex h-[1lh] flex-wrap gap-x-[0.3em] overflow-hidden text-caption opacity-85" data-testid="connection-bar-label">
              <span className="min-w-0 truncate">{m.tail ? m.label.slice(0, -m.tail.length - 1) : m.label}</span>
              {m.tail && (
                <>
                  {' '}
                  <span className="whitespace-nowrap">{m.tail}</span>
                </>
              )}
            </span>
          )}
          {meta && (
            <span className="mt-1.5 flex flex-wrap gap-1.5" data-testid="connection-chip-meta">
              <SessionPill n={ctx.session} />
              <PendingPill pending={ctx.pending} />
            </span>
          )}
        </span>
        {!paused && (
          <span className="text-right text-caption" data-testid="connection-today-chip">
            <b className="block font-display text-subhead font-extrabold tabular-nums">+{fmt(p.today)}</b>
            today<span className="sr-only"> (points earned today)</span>
          </span>
        )}
      </button>
      <ConnectionSheet p={p} paused={paused} pending={ctx.pending} session={ctx.session} boost={ctx.boost} consolidated={consolidated} open={open} onClose={close} />
    </section>
  )
}

function ConnectionSheet({
  p,
  paused,
  pending,
  session,
  boost,
  consolidated,
  open,
  onClose,
}: {
  p: ConnectionProgress
  paused: boolean
  pending: Pending
  session: number
  boost: BoostView | null
  consolidated: boolean
  open: boolean
  onClose: () => void
}) {
  const toQualify = consolidated ? null : toQualification(p)
  const limitReached = !paused && p.dailyLimit > 0 && p.today >= p.dailyLimit
  const name = consolidated ? 'Connection Points' : 'Connection Score'
  const levels = p.levels.length
  // The preview's score sheet: lede, a 2 x 2 .stat-grid, fine print, then "Open My Split".
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={name}
      description="All the points you keep, added up. It never resets."
    >
      <div className="grid gap-3" data-testid="connection-card-body">
        {paused && <PausedNote text={POINTS_COPY.pausedScore} testId="connection-sheet-paused" />}
        <dl className="grid grid-cols-2 gap-2.5">
          <ScoreStat label={consolidated ? 'Connection Points, lifetime' : 'Connection Score'} value={fmt(p.score)} />
          {!paused && (
            <ScoreStat label={p.dailyLimit > 0 ? `Points today, of ${fmt(p.dailyLimit)}` : 'Points today'} value={`+${fmt(p.today)}`} testId="connection-today" />
          )}
          {!paused && <ScoreStat label="Points this month" value={`+${fmt(p.thisMonth)}`} testId="connection-month" />}
          {boost ? (
            <ScoreStat label="Boost status" value={boostCounts(boost)} testId="connection-boost-status" />
          ) : consolidated ? (
            <ScoreStat label="Points under review" value={fmt(pending.points)} testId="connection-pending-stat" />
          ) : (
            <ScoreStat label={levels > 0 ? `Level ${p.level} of ${levels}` : `Level ${p.level}`} value={p.levelName} />
          )}
        </dl>
        {!paused && (session > 0 || pending.points > 0 || pending.referrals > 0) && (
          <p className="m-0 flex flex-wrap gap-1.5" data-testid="connection-sheet-session">
            {session > 0 && (
              <span className="inline-flex items-center rounded-full bg-sp-secondary-tint px-2 py-px text-caption font-semibold text-sp-secondary-text">{POINTS_COPY.session(fmt(session))}</span>
            )}
            <PendingPill pending={pending} tone="light" />
          </p>
        )}
        <p className="m-0 text-caption text-sp-muted" data-testid="connection-next">
          {toQualify !== null
            ? `${fmt(toQualify)} points to ${fmt(p.qualificationTarget)}, not counting points under review. Then, in good standing, Splitpost reviews your account before it qualifies.`
            : boost
              ? 'Your Boost status is with each creator in your Clique: see it in My Split.'
              : consolidated
                ? GROWS_LINE
                : nextLine(p)}
        </p>
        {!paused && <OnHoldNote p={p} className="m-0 text-caption text-sp-muted" />}
        {limitReached && (
          <p className="m-0 text-caption font-semibold text-sp-ink" data-testid="connection-limit">
            You've reached today's points limit. You can keep engaging; points start again tomorrow.
          </p>
        )}
        {/* The rules stay visible; while paused they are labelled so nothing reads as points building up. */}
        <div className="grid gap-1" data-testid="connection-rules" data-paused={paused ? 'true' : undefined}>
          {paused && (
            <p className="m-0 text-caption text-sp-muted">
              <PausedTag /> {POINTS_COPY.pausedRulesNote}
            </p>
          )}
          {p.cliqueMultiplier > 1 && (
            <p className="m-0 text-caption text-sp-muted" data-testid="connection-clique-tip">
              Clique ×{p.cliqueMultiplier} after {fmt(p.cliqueMinAgeHours && p.cliqueMinAgeHours > 0 ? p.cliqueMinAgeHours : 24)} hours.
            </p>
          )}
          {p.dailyLimit > 0 && (
            <p className="m-0 text-caption text-sp-muted" data-testid="connection-daily-limit">
              At most {fmt(p.dailyLimit)} Connection Points a day in all.
            </p>
          )}
        </div>
        <p className="m-0 text-caption text-sp-muted">{boost ? 'Boost status is recognition only. ' : consolidated ? '' : 'Levels are recognition only. '}Connection Points are not money and have no cash value.</p>
        {/* SP-UX-001 r2: the chip offers what to do next first. */}
        <BoostButton onClick={onClose} className="w-full" />
        <Link to="/app/split#connection" onClick={onClose} className={clsx(buttonClass('tint'), 'w-full')}>
          Open My Split
        </Link>
      </div>
    </Sheet>
  )
}

function ScoreStat({ label, value, testId }: { label: string; value: string; testId?: string }) {
  // The preview's .stat: the number above a 12px muted label (dt first, in the list's order).
  return (
    <div className="flex min-w-0 flex-col-reverse justify-end rounded-[14px] border border-hairline px-3 py-2.5" data-testid={testId}>
      <dt className="text-caption text-sp-muted">{label}</dt>
      <dd className="truncate font-display text-title font-extrabold tabular-nums text-sp-ink">{value}</dd>
    </div>
  )
}

const ENGAGE_LABEL: Record<string, string> = {
  like: 'Like',
  save: 'Save',
  meaningful_comment: 'Comment',
  repost: 'Repost',
  external_share: 'Share',
  video_completion: 'Watch',
}

/** The schedule's actions that earn something (an action worth 0 is never shown as a way to earn). */
export function earning(schedule: PointsScheduleItem[]): PointsScheduleItem[] {
  return schedule.filter((s) => s.general > 0 || (s.clique ?? 0) > 0)
}

/**
 * On someone else's post: what each engagement can earn, from the server's
 * schedule, Clique figures for a creator in the member's Clique. One quiet
 * line; the points themselves come only from the server after the action.
 */
export function PotentialPoints({ post }: { post: Post }) {
  const ctx = useConnection()
  const schedule = ctx?.schedule
  // UX-41: while points are paused, no amounts are offered on posts. After the legacy handover (L4) none either.
  if (!schedule || post.isMine || ctx?.paused || ctx?.legacyRetired) return null
  const clique = post.authorInMyClique
  const video = post.media?.kind === 'video'
  const items = earning(schedule)
    .filter((s) => ENGAGE_LABEL[s.action] && (s.action !== 'video_completion' || video))
    .map((s) => {
      const n = clique && s.clique !== null ? s.clique : s.general
      return { key: s.action, text: `${ENGAGE_LABEL[s.action]} +${fmt(n)}${clique && s.clique !== null ? ' Clique' : ''}` }
    })
  if (items.length === 0) return null
  return (
    <p className="mt-1 text-caption leading-snug text-ink-600" data-testid="potential-points">
      <span className="sr-only">Connection Points you can earn on this post: </span>
      {/* Each figure stays on one line; the line wraps between them. */}
      {items.map((i, n) => (
        <Fragment key={i.key}>
          {n > 0 && <span aria-hidden="true"> · </span>}
          <span className="whitespace-nowrap">{i.text}</span>
        </Fragment>
      ))}
    </p>
  )
}

/** The member's Boost statuses at a glance: "2 Boost Plus, 1 Boost" ("Connected" with nothing boosted yet). */
export function boostCounts(b: BoostView): string {
  const plus = b.creators.filter((c) => c.status === 'boosted').length
  const boost = b.creators.filter((c) => c.status === 'introductory').length
  const parts = [plus > 0 ? `${plus} Boost Plus` : '', boost > 0 ? `${boost} Boost` : ''].filter(Boolean)
  return parts.length > 0 ? parts.join(', ') : 'Connected'
}

/** My Split (2): score, level and next milestone (with clique_loyalty on: score and Boost statuses; consolidated: no level). */
export function ConnectionScoreSection() {
  const ctx = useConnection()
  const p = ctx?.progress
  if (!p) return null
  const consolidated = ctx.rewardsConsolidated
  if (ctx.boost)
    return (
      <section id="connection" aria-labelledby="connection-title" className="scroll-mt-20" data-testid="split-connection-score">
        <h2 id="connection-title" className="mb-2 mt-2 font-display text-lg font-bold text-ink-900">
          Connection Score
        </h2>
        <Card className="space-y-3 p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <p className="font-display text-display font-extrabold leading-none tabular-nums text-ink-900" data-testid="split-connection-total">
              {fmt(p.score)}
            </p>
            <p className="text-body font-semibold text-ink-800" data-testid="split-boost-counts">
              {boostCounts(ctx.boost)}
            </p>
          </div>
          <p className="text-meta text-ink-700">+{fmt(p.today)} earned today</p>
          <p className="text-meta text-ink-600">Connection Points recognize how you help creators grow. They are not money and have no cash value.</p>
        </Card>
      </section>
    )
  return (
    <section id="connection" aria-labelledby="connection-title" className="scroll-mt-20" data-testid="split-connection-score">
      <h2 id="connection-title" className="mb-2 mt-2 font-display text-lg font-bold text-ink-900">
        Connection Score
      </h2>
      <Card className="space-y-3 p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <p className="font-display text-display font-extrabold leading-none tabular-nums text-ink-900" data-testid="split-connection-total">
            {fmt(p.score)}
          </p>
          {!consolidated && (
            <p className="text-body font-semibold text-ink-800" data-testid="split-connection-level">
              Level {p.level}, {p.levelName}
            </p>
          )}
        </div>
        <p className="text-meta text-ink-700">+{fmt(p.today)} earned today</p>
        {!consolidated && (
          <ProgressBar pct={p.nextLevel === null ? 100 : p.progressPct} label={p.nextLevel === null ? `${p.levelName}, the top level` : `Progress to ${p.nextName ?? 'the next level'}`} />
        )}
        <p className="text-meta text-ink-700" data-testid="split-connection-next">
          {consolidated ? GROWS_LINE : p.nextLevel === null ? nextLine(p) : `Next milestone: ${nextLine(p)}.`}
        </p>
        <p className="text-meta text-ink-600">Connection Points recognize how you help creators grow. They are not money and have no cash value.</p>
      </Card>
    </section>
  )
}

/** My Split (3): the six levels, with where the member stands. */
export function ConnectionJourneySection() {
  const ctx = useConnection()
  const p = ctx?.progress
  // With clique_loyalty on: the three Boost statuses, per Clique creator, instead of the six levels.
  if (ctx?.boost) return <BoostStatusSection view={ctx.boost} />
  // Consolidated: the six levels are gone from the member experience (their records are kept).
  if (!p || p.levels.length === 0 || ctx?.rewardsConsolidated) return null
  return (
    <section id="journey" aria-labelledby="journey-title" className="scroll-mt-20" data-testid="split-connection-journey">
      <h2 id="journey-title" className="mb-2 mt-2 font-display text-lg font-bold text-ink-900">
        Connection Journey
      </h2>
      {/* SP-UX-001: the level and the next milestone, here now that My Split's hero shows the score once. */}
      <p className="mb-2 text-sm text-ink-500">
        <span className="font-semibold text-ink-900" data-testid="split-connection-level">
          Level {p.level}, {p.levelName}
        </span>
        {' · '}
        <span data-testid="split-connection-next">{nextLine(p)}</span>
      </p>
      <Card className="p-0">
        <ol className="divide-y divide-ink-100">
          {p.levels.map((l) => {
            const reached = p.score >= l.threshold && l.level <= p.level
            const current = l.level === p.level
            return (
              <li
                key={l.level}
                className={clsx('flex items-center gap-3 px-5 py-3 text-body', current && 'bg-brand-50')}
                data-testid="journey-level"
                data-state={current ? 'current' : reached ? 'reached' : 'ahead'}
                aria-current={current ? 'step' : undefined}
              >
                <span
                  className={clsx(
                    'grid h-7 w-7 shrink-0 place-items-center rounded-full text-caption font-bold',
                    reached ? 'bg-success text-white' : 'bg-ink-100 text-ink-700',
                  )}
                  aria-hidden="true"
                >
                  {reached ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : l.level}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-ink-900">
                    Level {l.level}, {l.name}
                    {current && <span className="ml-1.5 rounded-full bg-brand-600 px-2 py-0.5 text-caption font-bold text-white">You are here</span>}
                  </span>
                  <span className="block text-meta text-ink-600">{l.threshold === 0 ? 'Where everyone starts' : `From ${fmt(l.threshold)} points`}</span>
                </span>
              </li>
            )
          })}
        </ol>
      </Card>
    </section>
  )
}

/** My Split (6): the referral stages, counts only. Never names the people referred. */
export function ReferralStages() {
  const api = useAppApi()
  const j = useRead<ReferralJourney>(() => api.myReferralJourney(), [api])
  const referral = useReferralPoints()
  const ownAudience = useReferralPoints('own_audience_referral')
  const consolidated = useConnection()?.rewardsConsolidated === true
  if (!j) return null
  const stages: Array<{ key: string; label: string; count: number; note?: string }> = [
    { key: 'registered', label: 'Registered', count: j.registered },
    { key: 'email_verified', label: 'Email verified', count: j.emailVerified },
    { key: 'pending_qualification', label: 'Pending qualification', count: j.pendingQualification },
    { key: 'qualified', label: 'Qualified', count: j.qualifiedPendingReview, note: 'Waiting for review' },
    { key: 'points_awarded', label: 'Points awarded', count: j.pointsAwarded },
    ...(j.rejected > 0 ? [{ key: 'rejected', label: 'Not approved', count: j.rejected }] : []),
  ]
  return (
    <div data-testid="referral-journey">
      <Card className="p-5">
        <h3 className="font-display text-subhead font-extrabold text-ink-900">Your referrals</h3>
        <ol className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {stages.map((s) => (
            <li key={s.key} className="rounded-2xl bg-paper px-3 py-2.5" data-testid="referral-stage" data-stage={s.key}>
              <span className="block text-meta text-ink-600">{s.label}</span>
              <span className="block font-display text-title font-extrabold tabular-nums text-ink-900">{fmt(s.count)}</span>
              {s.note && <span className="block text-caption text-ink-600">{s.note}</span>}
            </li>
          ))}
        </ol>
        <p className="mt-3 text-meta leading-relaxed text-ink-700" data-testid="referral-rule">
          {consolidated
            ? referralRuleConsolidated(referral, ownAudience)
            : `Registering or verifying an email alone earns nothing. A referral qualifies when the person you invited completes the qualification steps, and every qualified referral is reviewed by Splitpost before its points are awarded${referral !== null ? ` (+${fmt(referral)} Connection Points)` : ''}.`}
        </p>
      </Card>
    </div>
  )
}

/** A referral's points from the schedule (the qualified referral by default), or null. */
function useReferralPoints(action = 'qualified_referral'): number | null {
  const s = useConnection()?.schedule
  return s?.find((x) => x.action === action)?.general ?? null
}

/** The approved referral values (Dec 5): the server's schedule decides, these are what it carries once consolidated. */
export const REFERRAL_POINTS = 10
export const OWN_AUDIENCE_POINTS = 10
/** Once consolidated, what each referral action awards (one award per person who joins). */
export const CONSOLIDATED_REFERRAL_POINTS: Readonly<Record<string, number>> = {
  qualified_referral: REFERRAL_POINTS,
  qualified_referral_recognition: REFERRAL_POINTS,
  own_audience_referral: OWN_AUDIENCE_POINTS,
}

/**
 * The referral rule once consolidated (Dec 5): 10 points per qualified referral and 10 per own-audience referral,
 * no volume limit, one award per person who joins, and enjoying your Clique stays the main way to earn.
 */
export function referralRuleConsolidated(referral: number | null, ownAudience: number | null): string {
  const r = fmt(referral ?? REFERRAL_POINTS)
  const o = fmt(ownAudience ?? OWN_AUDIENCE_POINTS)
  return (
    `Registering or verifying an email alone earns nothing. A referral qualifies when the person you invited completes the qualification steps and Splitpost reviews it; each qualified referral earns ${r} Connection Points, with no daily limit. ` +
    `When your own audience joins through your link, you earn ${o} points per person, outside the simulated fan pool. Each person who joins counts once. ` +
    'Recruiting is never required: enjoying new posts from your Clique is the main way to earn.'
  )
}

/**
 * Profiles: a compact level beside the member's name, and their score, level
 * and progress, only when the server returns them (profile scores on, and the
 * viewer allowed). Never earnings, eligibility, allocations or reviews.
 */
export function useMemberConnection(memberId: string | undefined): MemberConnection | null {
  const api = useAppApi()
  const inApp = useConnection() !== null
  return useRead<MemberConnection>(async () => (memberId && inApp ? api.memberConnection(memberId) : null), [api, memberId, inApp]) ?? null
}

/**
 * Beside a member's name: their level; with clique_loyalty on, instead, the viewer's own Boost status with that
 * creator when they are in the viewer's Clique (nothing otherwise: other members' levels are not shown).
 */
export function LevelBadge({ c, memberId }: { c: MemberConnection | null; memberId?: string }) {
  const boost = useConnection()?.boost
  const consolidated = useConnection()?.rewardsConsolidated === true
  if (boost) {
    const status = memberId ? boost.byCreator.get(memberId) : undefined
    return status ? <BoostStatusPill status={status} testId="profile-boost-status" /> : null
  }
  // Consolidated: the six levels are gone from the member experience, so nothing beside the name.
  if (!c || consolidated) return null
  return (
    <span className="inline-flex shrink-0 items-center rounded-full bg-brand-50 px-2 py-0.5 text-caption font-bold text-brand-800" data-testid="profile-level-badge">
      Level {c.level}, {c.levelName}
    </span>
  )
}

export function MemberConnectionPanel({ c, name }: { c: MemberConnection | null; name: string }) {
  const ctx = useConnection()
  const boost = ctx?.boost
  const consolidated = ctx?.rewardsConsolidated === true
  if (!c) return null
  // With clique_loyalty on, or consolidated: the score only, no level or progress to a level.
  if (boost || consolidated)
    return (
      <div className="mt-3 max-w-md rounded-2xl bg-paper px-3 py-2.5" data-testid="profile-connection">
        <p className="text-meta text-ink-700">
          {consolidated ? 'Connection Points' : 'Connection Score'} <strong className="tabular-nums text-ink-900">{fmt(c.score)}</strong>
        </p>
      </div>
    )
  return (
    <div className="mt-3 max-w-md rounded-2xl bg-paper px-3 py-2.5" data-testid="profile-connection">
      <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-meta text-ink-700">
        <span>
          Connection Score <strong className="tabular-nums text-ink-900">{fmt(c.score)}</strong>
        </span>
        <span className="font-semibold text-ink-800">{c.levelName}</span>
      </p>
      <div className="mt-1.5">
        <ProgressBar pct={c.nextThreshold === null ? 100 : c.progressPct} label={`${name}'s progress to the next level`} />
      </div>
    </div>
  )
}
