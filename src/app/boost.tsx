import clsx from 'clsx'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ChevronRight, ExternalLink, Rocket } from 'lucide-react'
import { Sheet, buttonClass } from '../components/ui'
import type { BoostOverview, ConnectionProgress, Me, PointsEntry, PointsScheduleItem, UnseenCreator } from './api'
import { useAppApi } from './AppApiContext'
import { CONSOLIDATED_REFERRAL_POINTS, HowPointsWork, REFERRAL_ACTIONS, fmt, qualifyingScore, useConnection } from './connection'
import { actionLabel } from './pointsLabels'
import { PausedNote, PausedTag, PendingNote, useCountUp } from './points'
import { POINTS_COPY } from './pointsCopy'
import { NavBack } from './navigation'

/**
 * Boost your score (SP-UX-001 UX-22). One page that answers, in order:
 *   1. What is my Connection Score?  (the score, the level)
 *   2. Why does it matter?           (one line; the rule behind an expandable)
 *   3. How do I increase it?         (every earning activity, from the server)
 *   4. How close am I to qualifying? (the qualifying score against the target)
 *   5. What should I do next?        (personal, only from existing data)
 *
 * Every figure is the server's rule version: app_boost_overview
 * (20261231500000), falling back to app_connection_progress and
 * app_points_schedule where it isn't deployed (the rules that only the new
 * read returns are then said without numbers). Nothing economic is written
 * in the app. Read only: nothing on this page writes anything. Award
 * confirmations stay where the action happens (RecognitionProvider); this
 * page reads again when points move.
 */
export const BOOST_PATH = '/app/boost'

/** The one "Boost your score" button (My Split, the Score sheet): always the same words and destination. */
export function BoostButton({ className, onClick, tone = 'primary' }: { className?: string; onClick?: () => void; tone?: 'primary' | 'tint' }) {
  return (
    <Link to={BOOST_PATH} onClick={onClick} className={clsx(buttonClass(tone), 'gap-2', className)} data-testid="boost-button">
      <Rocket className="size-4" aria-hidden="true" />
      Boost your score
    </Link>
  )
}

// ---------------------------------------------------------------------------
// The view model: one shape from either read.

export type EarnRow = { action: string; label: string; general: number; clique: number | null; dailyLimit: number | null; leftToday: number | null }
export type BoostView = {
  source: 'overview' | 'fallback'
  paused: boolean
  score: number
  qualifyingScore: number
  target: number
  meets: boolean
  level: number | null
  levelName: string | null
  nextName: string | null
  remaining: number | null
  today: number
  thisMonth: number
  earn: EarnRow[]
  zero: Array<{ action: string; label: string }>
  dailyLimit: number | null
  dailyLeft: number | null
  creatorDailyLimit: number | null
  clique: { multiplier: number; minAgeHours: number | null; ready: number | null; waiting: number | null } | null
  video: { minSeconds: number; requiredShare: number } | null
  shareVerified: boolean | null
  duplicateWindowDays: number | null
  recent: Array<{ action: string; points: number; clique: boolean; status: string; createdAt: string; creator: string | null }>
  /** The legacy handover (20270116000000): the legacy per-action rules are over (withoutLegacyRules). */
  legacyRetired?: boolean
  /**
   * L5: the one-currency economy (app_connection_progress unified_economy), as toQualification reads it. Only then
   * does a points target decide qualifying, so only then are the qualify bar and its sentences shown.
   */
  unified?: boolean
}

const pos = (x: number | null | undefined): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0

export function fromOverview(b: BoostOverview): BoostView {
  const p = b.progress
  return {
    source: 'overview',
    paused: b.rewardsPaused,
    score: p.score,
    qualifyingScore: p.qualifyingScore,
    target: p.qualificationTarget,
    meets: p.meetsQualificationTarget,
    level: p.level,
    levelName: p.levelName,
    nextName: p.nextName,
    remaining: p.remaining,
    today: p.today,
    thisMonth: p.thisMonth,
    earn: b.actions
      .filter((a) => a.earns && a.general > 0)
      .map((a) => ({ action: a.action, label: a.label, general: a.general, clique: a.clique, dailyLimit: a.dailyLimit, leftToday: a.leftToday })),
    zero: b.actions.filter((a) => !a.earns).map((a) => ({ action: a.action, label: a.label })),
    dailyLimit: pos(b.dailyIssuance.limit) ? b.dailyIssuance.limit : null,
    dailyLeft: pos(b.dailyIssuance.limit) ? b.dailyIssuance.leftToday : null,
    creatorDailyLimit: pos(b.creatorDailyLimit) ? b.creatorDailyLimit : null,
    clique: b.clique.multiplier > 1 ? { multiplier: b.clique.multiplier, minAgeHours: pos(b.clique.minAgeHours) ? b.clique.minAgeHours : null, ready: b.clique.ready, waiting: b.clique.waiting } : null,
    video: pos(b.video.minSeconds) || pos(b.video.requiredShare) ? b.video : null,
    shareVerified: b.shareRequiresVerification,
    duplicateWindowDays: pos(b.duplicateWindowDays) ? b.duplicateWindowDays : null,
    recent: b.recent.map((c) => ({ action: c.action, points: c.points, clique: c.clique, status: c.status, createdAt: c.createdAt, creator: c.creator?.displayName ?? null })),
  }
}

/** Before app_boost_overview: the score and the schedule (earning actions only), today's limits unknown. */
export function fromFallback(p: ConnectionProgress, schedule: PointsScheduleItem[] | null, history: PointsEntry[] | null): BoostView {
  const earn = (schedule ?? []).filter((s) => s.general > 0)
  return {
    source: 'fallback',
    unified: p.unifiedEconomy === true,
    paused: false,
    score: p.score,
    qualifyingScore: qualifyingScore(p),
    target: p.qualificationTarget,
    meets: p.meetsQualificationTarget,
    level: p.level,
    levelName: p.levelName,
    nextName: p.nextName,
    remaining: p.remaining,
    today: p.today,
    thisMonth: p.thisMonth,
    earn: earn.map((s) => ({ action: s.action, label: s.label, general: s.general, clique: s.clique, dailyLimit: s.dailyLimit, leftToday: null })),
    // The schedule lists only what earns; a like it doesn't list earns nothing.
    zero: schedule && schedule.length > 0 && !earn.some((s) => s.action === 'like') ? [{ action: 'like', label: 'Like a post' }] : [],
    dailyLimit: pos(p.dailyLimit) ? p.dailyLimit : null,
    dailyLeft: null,
    creatorDailyLimit: null,
    clique: p.cliqueMultiplier > 1 ? { multiplier: p.cliqueMultiplier, minAgeHours: pos(p.cliqueMinAgeHours) ? p.cliqueMinAgeHours! : null, ready: null, waiting: null } : null,
    video: null,
    shareVerified: null,
    duplicateWindowDays: null,
    recent: (history ?? [])
      .filter((h) => h.points > 0)
      .slice(0, 5)
      .map((h) => ({ action: h.action, points: h.points, clique: false, status: h.status, createdAt: h.createdAt, creator: h.creator?.displayName ?? null })),
  }
}

/**
 * The legacy handover (20270116000000): with clique_loyalty on, or once legacy content awards are retired, no legacy
 * per-action way to earn, daily or per-creator limit, Clique multiplier or "left today" is shown; referral rows stay
 * (referral points are in the one balance). The score, today, this month and recent contributions stay the server's.
 */
export function withoutLegacyRules(v: BoostView, consolidated = false): BoostView {
  return {
    ...v,
    // Consolidated (20270117000000): a referral is the one award the server makes (10), whatever the legacy rule says.
    earn: v.earn
      .filter((r) => REFERRAL_ACTIONS.has(r.action))
      .map((r) => ({ ...r, general: consolidated ? (CONSOLIDATED_REFERRAL_POINTS[r.action] ?? r.general) : r.general, clique: null, dailyLimit: null, leftToday: null })),
    zero: [],
    dailyLimit: null,
    dailyLeft: null,
    creatorDailyLimit: null,
    clique: null,
    video: null,
    shareVerified: null,
    duplicateWindowDays: null,
    legacyRetired: true,
  }
}


/**
 * UX-41: one balance everywhere. The figures that move with each award (score, level, today, this month, how close
 * to qualifying) come from the shared store, the same values as the Score chip and My Split; the rules stay the overview's.
 */
export function withStore(v: BoostView, p: ConnectionProgress | null | undefined, paused: boolean): BoostView {
  const out: BoostView = { ...v, paused: v.paused || paused }
  // SP-UX-002 UX-41 (delegated decision DD-11): while points are paused, nothing pending is shown, so the page
  // never implies points building up; pending items return with their status once points resume.
  if (out.paused) out.recent = out.recent.filter((c) => c.status !== 'pending_review' && c.status !== 'pending')
  if (!p) return out
  return {
    ...out,
    unified: p.unifiedEconomy === true,
    score: p.score,
    qualifyingScore: qualifyingScore(p),
    target: p.qualificationTarget > 0 ? p.qualificationTarget : v.target,
    meets: p.meetsQualificationTarget,
    level: p.level,
    levelName: p.levelName,
    nextName: p.nextName,
    remaining: p.remaining,
    today: p.today,
    thisMonth: p.thisMonth,
    dailyLeft: v.dailyLeft !== null ? Math.max(0, v.dailyLeft - (p.today - v.today)) : null,
  }
}

// ---------------------------------------------------------------------------
// What to do next: only from what the member's own data supports, never a
// prompt to repeat an action for points, never at the daily limit.

export type NextStep = { key: string; title: string; detail: string; to: string }

export function nextSteps(v: BoostView, me: Me | null, unseen: UnseenCreator[] | null): NextStep[] {
  if (v.paused || v.dailyLeft === 0) return []
  const out: NextStep[] = []
  const left = (action: string) => {
    const r = v.earn.find((e) => e.action === action)
    if (!r) return null
    return r.leftToday ?? (r.dailyLimit ?? 1)
  }
  const fresh = (unseen ?? []).find((c) => c.inMyClique && c.unseenCount > 0)
  if (fresh)
    out.push({
      key: 'catch-up',
      title: 'Catch up with your Clique',
      detail: `${fresh.displayName} has new posts you haven’t seen.`,
      to: `/app/catch-up/${encodeURIComponent(fresh.username ?? '')}`,
    })
  if (me && me.cliqueCount === 0 && me.followingCount > 0 && v.clique)
    out.push({
      key: 'clique',
      title: 'Add someone to your Clique',
      detail: `Support for the creators you add counts ${fmt(v.clique.multiplier)}×${v.clique.minAgeHours ? ` after ${fmt(v.clique.minAgeHours)} hours` : ''}.`,
      to: '/app/clique',
    })
  if (me && me.followingCount === 0) out.push({ key: 'follow', title: 'Find people you value', detail: 'Their posts appear on Home, newest first.', to: '/app/discover' })
  const comments = left('meaningful_comment')
  if (comments !== null && comments > 0)
    out.push({ key: 'comment', title: 'Join a conversation', detail: 'Leave a thoughtful comment on a post that interests you.', to: me && me.followingCount > 0 ? '/app' : '/app/discover' })
  const reposts = left('repost')
  if (reposts !== null && reposts > 0) out.push({ key: 'repost', title: 'Repost a post you value', detail: 'Put it in your followers’ Home, credited to its creator.', to: '/app/discover' })
  if (me && me.postCount === 0) out.push({ key: 'create', title: 'Create something', detail: 'Give the people who follow you something to enjoy.', to: '/app/new' })
  const invite = v.earn.find((e) => e.action === 'qualified_referral')
  if (invite) out.push({ key: 'invite', title: 'Invite someone', detail: 'Bring a friend who would enjoy Splitpost.', to: '/app/split#invite' })
  return out.slice(0, 3)
}

// ---------------------------------------------------------------------------

/** What to do for each action (plain words; every number comes from the view). */
const WHAT_TO_DO: Record<string, string> = {
  save: 'Save a post you want to come back to.',
  meaningful_comment: 'Leave a thoughtful comment that adds to the conversation.',
  video_completion: 'Watch a video through on Splitpost.',
  repost: 'Repost a post to your followers’ Home.',
  external_share: 'Share a post outside Splitpost.',
  qualified_referral: 'Invite a friend to Splitpost.',
}
const ZERO_NOTE: Record<string, string> = {
  like: 'Show you enjoyed a post.',
  original_post: 'Your posts give others something to support.',
  post: 'Your posts give others something to support.',
}

function conditions(r: EarnRow, v: BoostView): string[] {
  const out: string[] = []
  if (r.action === 'video_completion') {
    if (v.video && pos(v.video.requiredShare) && pos(v.video.minSeconds))
      out.push(`Once per video, when at least ${Math.round(v.video.requiredShare * 100)}% of it plays on Splitpost. Videos under ${fmt(v.video.minSeconds)} seconds and your own videos don’t count.`)
    else out.push('Once per video, when nearly all of it plays on Splitpost. Very short videos and your own videos don’t count.')
  }
  if (r.action === 'external_share')
    out.push(v.shareVerified === false ? 'Points come from the share itself.' : 'Sharing a link earns nothing by itself. Points come when a member opens it on Splitpost and engages.')
  if (r.action === 'qualified_referral') out.push('After the person you invited qualifies and Splitpost reviews it.')
  if (r.clique !== null && v.clique)
    out.push(`In your Clique: +${fmt(r.clique)}, once the creator has been in your Clique for ${v.clique.minAgeHours ? `${fmt(v.clique.minAgeHours)} hours` : 'the minimum time'}.`)
  if (r.dailyLimit !== null) out.push(`Counted up to ${fmt(r.dailyLimit)} ${r.dailyLimit === 1 ? 'time' : 'times'} a day.`)
  // Rules v1.1 s.2: each post earns once per activity (undoing and redoing never earns again); the server's
  // duplicate window applies to repeated comment text only, not to the same action on a post.
  if (r.action !== 'qualified_referral') out.push('Counts once per post: undoing it and doing it again doesn’t count again.')
  if (r.action === 'meaningful_comment' && v.duplicateWindowDays)
    out.push(`The same comment text counts once in ${fmt(v.duplicateWindowDays)} ${v.duplicateWindowDays === 1 ? 'day' : 'days'}.`)
  if (v.creatorDailyLimit) out.push(`At most ${fmt(v.creatorDailyLimit)} points a day from any one creator.`)
  out.push('Points for content that is later deleted or removed are reversed.')
  return out
}

// The daily limits the server reports, as one sentence; nothing for a limit it reports as none (observed, SP-UX-002 M5).
function limitsLine(v: BoostView): string {
  const creator = v.creatorDailyLimit !== null ? fmt(v.creatorDailyLimit) : null
  if (v.dailyLimit !== null) return `Up to ${fmt(v.dailyLimit)} points a day${creator !== null ? `, ${creator} from one creator` : ''}. `
  return creator !== null ? `Up to ${creator} points a day from one creator. ` : ''
}

function statusText(s: string): string {
  if (s === 'pending_review' || s === 'pending') return 'Pending review'
  if (s === 'held') return 'On hold for review'
  if (s === 'reversed') return 'Reversed'
  return 'Counted'
}

function useBoostView(): { view: BoostView | null | undefined; me: Me | null; unseen: UnseenCreator[] | null } {
  const api = useAppApi()
  const connection = useConnection()
  const [overview, setOverview] = useState<BoostOverview | null | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const [history, setHistory] = useState<PointsEntry[] | null>(null)
  const [me, setMe] = useState<Me | null>(null)
  const [unseen, setUnseen] = useState<UnseenCreator[] | null>(null)
  const load = useCallback(() => {
    api.boostOverview().then(
      (b) => {
        setOverview(b)
        setFailed(false)
      },
      () => {
        setOverview(null)
        setFailed(true)
      },
    )
  }, [api])
  // Points move after a server-confirmed award (on this page's links or elsewhere): read again when the score changes.
  const score = connection?.progress?.score
  const today = connection?.progress?.today
  useEffect(load, [load, score, today])
  useEffect(() => {
    const again = () => document.visibilityState === 'visible' && load()
    document.addEventListener('visibilitychange', again)
    return () => document.removeEventListener('visibilitychange', again)
  }, [load])
  useEffect(() => {
    let live = true
    api.me().then((m) => live && setMe(m), () => undefined)
    api.unseenCreators().then((u) => live && setUnseen(u), () => undefined)
    return () => {
      live = false
    }
  }, [api])
  const needHistory = overview === null && !failed
  useEffect(() => {
    if (!needHistory) return
    let live = true
    api.myPointsHistory().then((h) => live && setHistory(h), () => live && setHistory([]))
    return () => {
      live = false
    }
  }, [api, needHistory])
  const retired = connection?.legacyRetired === true
  const consolidated = connection?.rewardsConsolidated === true
  const view = useMemo<BoostView | null | undefined>(() => {
    const shown = (v: BoostView) => (retired ? withoutLegacyRules(v, consolidated) : v)
    if (overview) return shown(withStore(fromOverview(overview), connection?.progress, connection?.paused === true))
    if (overview === undefined) return undefined
    if (failed) return null
    const p = connection?.progress
    if (p === undefined) return undefined
    return p ? shown(withStore(fromFallback(p, connection?.schedule ?? null, history), null, connection?.paused === true)) : null
  }, [overview, failed, connection?.progress, connection?.schedule, connection?.paused, history, retired, consolidated])
  return { view, me, unseen }
}

const SECTION = 'font-display text-base font-extrabold leading-snug tracking-[-0.01em] text-ink-900'
const PANEL = 'rounded-[18px] border border-hairline bg-card'

export function BoostPage() {
  const { view, me, unseen } = useBoostView()
  const [open, setOpen] = useState<EarnRow | null>(null)
  const close = useCallback(() => setOpen(null), [])
  return (
    <>
      <NavBack parent="/app/split">
        <Link to="/app/split" className="mb-1 inline-flex min-h-10 items-center gap-1 text-body font-semibold text-brand-700" data-testid="boost-back">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> My Split
        </Link>
      </NavBack>
      <div className="grid gap-1 pb-3" data-testid="boost-page">
        <h1 className="font-display text-title-lg font-extrabold leading-[1.05] tracking-[-0.01em] text-ink-900">Boost your score</h1>
        <p className="text-sm text-ink-500">Earn more points by supporting creators.</p>
      </div>
      {view === undefined ? (
        <div role="status" aria-label="Loading your score" className="h-40 animate-pulse rounded-[20px] bg-brand-600/80" data-testid="boost-loading" />
      ) : view === null ? (
        <p className={clsx(PANEL, 'p-4 text-body text-ink-900')} role="status" data-testid="boost-unavailable">
          We couldn’t load your points right now. Please try again in a moment.
        </p>
      ) : (
        <BoostBody view={view} me={me} unseen={unseen} onOpen={setOpen} />
      )}
      {open && view && <EarnDetail row={open} view={view} onClose={close} />}
    </>
  )
}

function BoostBody({ view: v, me, unseen, onOpen }: { view: BoostView; me: Me | null; unseen: UnseenCreator[] | null; onOpen: (r: EarnRow) => void }) {
  // Consolidated (Dec 5): supporter qualification is retired, and the one cumulative figure is Connection Points.
  const consolidated = useConnection()?.rewardsConsolidated === true
  // While active points count, a comment and a Clique addition earn, so neither is listed among what doesn't.
  const activeEarning = useConnection()?.active?.earning === true
  const zero = activeEarning ? v.zero.filter((z) => !/comment|clique/.test(z.action)) : v.zero
  // L5: the qualify bar and its sentences only under the one-currency economy (as toQualification), never from a bare target.
  const qualifyByPoints = !consolidated && v.unified === true && v.target > 0
  const pct = v.target > 0 ? Math.max(0, Math.min(100, (v.qualifyingScore / v.target) * 100)) : 0
  const toGo = Math.max(0, v.target - v.qualifyingScore)
  const steps = nextSteps(v, me, unseen)
  const atLimit = v.dailyLeft === 0
  const shownScore = useCountUp(v.score)
  // With clique_loyalty on the levels are not shown (Boost status is per Clique creator, in My Split); consolidated, they are gone.
  const boostOn = useConnection()?.boost != null
  return (
    <div className="grid gap-3" data-testid="boost-body" data-source={v.source}>
      {/* 1 and 4: the score, the level (not once consolidated), and how close to qualifying. */}
      <section aria-labelledby="boost-score-title" className="relative grid gap-2.5 overflow-hidden rounded-[20px] bg-brand-600 p-4 text-paper" data-testid="boost-hero">
        <h2 id="boost-score-title" className="text-caption font-bold uppercase tracking-[0.06em] opacity-85">
          {consolidated ? 'Your Connection Points' : 'Your Connection Score'}
        </h2>
        <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="font-display text-display font-extrabold leading-none tabular-nums" data-testid="boost-score" data-value={v.score}>
            {fmt(shownScore)}
          </span>
          {v.levelName && !boostOn && !consolidated && (
            <span className="rounded-full bg-sp-accent/25 px-2 py-0.5 text-caption font-semibold" data-testid="boost-level">
              {v.level !== null && <span className="sr-only">Level {v.level}, </span>}
              {v.levelName}
            </span>
          )}
        </p>
        {qualifyByPoints && (
          <div className="grid gap-1" data-testid="boost-qualify">
            <div
              role="progressbar"
              aria-label="Progress to qualifying"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.floor(pct)}
              aria-valuetext={`${fmt(v.qualifyingScore)} of ${fmt(v.target)}`}
              className="h-2 overflow-hidden rounded-full bg-on-header/20"
            >
              <div className="h-full rounded-full bg-sp-accent" style={{ width: `${pct}%` }} />
            </div>
            <p className="text-meta" data-testid="boost-qualify-line">
              {v.meets
                ? `You’ve reached ${fmt(v.target)}. Next, Splitpost reviews your account.`
                : `${fmt(v.qualifyingScore)} of ${fmt(v.target)} to qualify · ${fmt(toGo)} to go, then a review.`}
            </p>
            {v.qualifyingScore < v.score && (
              <p className="text-caption opacity-85" data-testid="boost-on-review">
                {fmt(v.score - v.qualifyingScore)} points under review don’t count toward the {fmt(v.target)} yet.
              </p>
            )}
          </div>
        )}
        {v.paused && <PausedNote tone="dark" testId="boost-hero-paused" />}
        {!v.paused && (
          <dl className="flex flex-wrap gap-x-5 gap-y-1 text-meta">
            <div className="flex flex-col-reverse" data-testid="boost-today">
              <dt>
                points today
                {v.dailyLimit !== null && v.dailyLeft !== null && `, ${fmt(v.dailyLeft)} of ${fmt(v.dailyLimit)} left`}
              </dt>
              <dd className="font-display text-lg font-extrabold tabular-nums">+{fmt(v.today)}</dd>
            </div>
            <div className="flex flex-col-reverse" data-testid="boost-month">
              <dt>points this month</dt>
              <dd className="font-display text-lg font-extrabold tabular-nums">+{fmt(v.thisMonth)}</dd>
            </div>
          </dl>
        )}
      </section>
      {/* UX-41: recorded but not counted yet, apart from the score. */}
      <PendingNote />

      {/* 2: why it matters, in one line; the rule behind an expandable. */}
      <Fold title="Why your score matters" testId="boost-why">
        <p>
          Your score adds up the points you keep for supporting creators, and it never resets.{consolidated ? '' : ' Levels are recognition.'}
          {qualifyByPoints && (
            <span data-testid="boost-why-target">
              {' '}
              Supporters qualify for rewards at {fmt(v.target)} points, counting only points that aren’t under review, while in good standing and after an
              integrity review by Splitpost.
            </span>
          )}
        </p>
        <p className="mt-2">
          Rewards in early access are simulated. Connection Points are not money and have no cash value.{' '}
          <a href="/rewards-rules" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-brand-700 underline underline-offset-2" data-testid="boost-rules-link">
            Rewards Rules <ExternalLink className="size-3.5" aria-hidden="true" />
          </a>
        </p>
      </Fold>

      {/* 5: what to do next. */}
      <section aria-labelledby="boost-next-title" className="grid gap-2" data-testid="boost-next">
        <h2 id="boost-next-title" className={SECTION}>
          What to do next
        </h2>
        {v.paused ? (
          <p className={clsx(PANEL, 'p-3.5 text-meta text-ink-900')} data-testid="boost-paused">
            {POINTS_COPY.pausedPage}
          </p>
        ) : atLimit ? (
          <p className={clsx(PANEL, 'p-3.5 text-meta text-ink-900')} data-testid="boost-limit">
            Daily limit reached. Points restart tomorrow.
          </p>
        ) : steps.length === 0 ? (
          <p className={clsx(PANEL, 'p-3.5 text-meta text-ink-900')}>Keep supporting the posts you value.</p>
        ) : (
          <ul className={clsx(PANEL, 'divide-y divide-hairline overflow-hidden')}>
            {steps.map((s) => (
              <li key={s.key}>
                <Link to={s.to} className="flex min-h-14 items-center gap-3 px-3.5 py-2.5 hover:bg-ink-50" data-testid="boost-next-step" data-step={s.key}>
                  <span className="min-w-0 flex-1">
                    <span className="block text-body font-semibold text-ink-900">{s.title}</span>
                    <span className="block text-meta text-sp-muted">{s.detail}</span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-ink-400" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 3: how to increase it, every earning activity from the server. */}
      <section aria-labelledby="boost-earn-title" className="grid gap-2" data-testid="boost-earn">
        <h2 id="boost-earn-title" className={SECTION}>
          {/* L4: after the handover the legacy schedule is over; D3's four steps (How points work) take its place. */}
          {v.legacyRetired ? 'How points work' : 'Ways to earn'}
          {v.paused && <PausedTag />}
        </h2>
        {v.paused && <p className="text-meta text-sp-muted" data-testid="boost-earn-paused">{POINTS_COPY.pausedRulesNote}</p>}
        {v.legacyRetired && (
          <div className={clsx(PANEL, 'p-3.5')} data-testid="boost-earn-loyalty">
            <HowPointsWork />
          </div>
        )}
        {v.legacyRetired && v.earn.length === 0 ? null : v.earn.length === 0 ? (
          <p className={clsx(PANEL, 'p-3.5 text-meta text-ink-900')}>The ways to earn aren’t available right now.</p>
        ) : (
          <ul className={clsx(PANEL, 'divide-y divide-hairline overflow-hidden')}>
            {v.earn.map((r) => (
              <li key={r.action}>
                <button
                  type="button"
                  onClick={() => onOpen(r)}
                  aria-haspopup="dialog"
                  className="grid min-h-14 w-full grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 px-3.5 py-2.5 text-left hover:bg-ink-50"
                  data-testid="boost-earn-row"
                  data-action={r.action}
                >
                  <span className="min-w-0">
                    <span className="block text-body font-semibold text-ink-900">{r.label}</span>
                    <span className="block text-meta text-sp-muted">
                      {r.clique !== null && v.clique ? `+${fmt(r.clique)} in your Clique` : WHAT_TO_DO[r.action] ?? ''}
                      {r.leftToday !== null && r.dailyLimit !== null && (
                        <span className="whitespace-nowrap" data-testid="boost-left">
                          {' · '}
                          {r.leftToday === 0 ? 'done for today' : `${fmt(r.leftToday)} of ${fmt(r.dailyLimit)} left today`}
                        </span>
                      )}
                    </span>
                  </span>
                  <span className="rounded-full bg-sp-secondary-tint px-2.5 py-1 font-display text-body font-extrabold tabular-nums text-brand-700" data-testid="boost-points">
                    +{fmt(r.general)}
                  </span>
                  <ChevronRight className="size-4 text-ink-400" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {v.clique && (
          <p className="text-meta text-ink-900" data-testid="boost-clique">
            Your Clique: {fmt(v.clique.multiplier)}× points{v.clique.minAgeHours ? ` after ${fmt(v.clique.minAgeHours)} hours` : ''}.
            {v.clique.waiting ? ` ${fmt(v.clique.waiting)} ${v.clique.waiting === 1 ? 'creator starts' : 'creators start'} counting soon.` : ''}
          </p>
        )}
        <p className="text-meta text-sp-muted" data-testid="boost-limits">
          {limitsLine(v)}
          Only what Splitpost records counts.
        </p>
      </section>

      {/* Familiar actions that earn nothing, kept apart. */}
      {zero.length > 0 && (
        <section aria-labelledby="boost-zero-title" className="grid gap-2" data-testid="boost-zero">
          <h2 id="boost-zero-title" className={SECTION}>
            Doesn’t earn points
          </h2>
          <ul className={clsx(PANEL, 'divide-y divide-hairline overflow-hidden')}>
            {zero.map((z) => (
              <li key={z.action} className="flex min-h-12 items-center justify-between gap-3 px-3.5 py-2.5" data-testid="boost-zero-row" data-action={z.action}>
                <span className="min-w-0">
                  <span className="block text-body font-semibold text-ink-900">{z.label}</span>
                  {ZERO_NOTE[z.action] && <span className="block text-meta text-sp-muted">{ZERO_NOTE[z.action]}</span>}
                </span>
                <span className="rounded-full bg-ink-100 px-2.5 py-1 font-display text-body font-extrabold tabular-nums text-ink-700">0</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Recent qualifying contributions, as the server recorded them. */}
      <section aria-labelledby="boost-recent-title" className="grid gap-2" data-testid="boost-recent">
        <h2 id="boost-recent-title" className={SECTION}>
          Recent contributions
        </h2>
        {v.recent.length === 0 ? (
          <p className={clsx(PANEL, 'p-3.5 text-meta text-ink-900')}>Nothing yet. Your contributions appear here once Splitpost records them.</p>
        ) : (
          <ul className={clsx(PANEL, 'divide-y divide-hairline overflow-hidden')}>
            {v.recent.map((c, i) => (
              <li key={`${c.createdAt}-${i}`} className="flex items-center justify-between gap-3 px-3.5 py-2.5" data-testid="boost-recent-row">
                <span className="min-w-0">
                  <span className="block truncate text-body font-semibold text-ink-900">{actionLabel(c.action)}</span>
                  <span className="block truncate text-meta text-sp-muted">
                    {[c.creator, c.clique ? 'Clique' : null, statusText(c.status)].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <span className="font-display text-body font-extrabold tabular-nums text-ink-900">+{fmt(c.points)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Fold title="How qualifying works" testId="boost-qualifying">
        {qualifyByPoints && (
        <p data-testid="boost-qualifying-target">
          Supporters qualify at {v.target > 0 ? `${fmt(v.target)} points` : 'the qualification target'}. Points under review don’t count until the review clears them.
          You also need to be in good standing, and Splitpost reviews every account for integrity before it qualifies.
        </p>
        )}
        <p className={qualifyByPoints ? 'mt-2' : undefined}>
          {v.legacyRetired ? 'Points can be reversed if the content is removed.' : 'Daily and per-creator limits apply, and points can be reversed if the content is removed.'} See the{' '}
          <a href="/rewards-rules" target="_blank" rel="noreferrer" className="font-semibold text-brand-700 underline underline-offset-2">
            Rewards Rules
          </a>
          , or{' '}
          <Link to="/app/help" className="font-semibold text-brand-700 underline underline-offset-2">
            Help
          </Link>
          .
        </p>
      </Fold>
    </div>
  )
}

function Fold({ title, testId, children }: { title: string; testId: string; children: ReactNode }) {
  return (
    <details className={clsx(PANEL, 'group')} data-testid={testId}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-3.5 py-2.5 text-body font-semibold text-ink-900 [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronRight className="size-4 text-ink-400 transition-transform duration-150 group-open:rotate-90 motion-reduce:transition-none" aria-hidden="true" />
      </summary>
      <div className="px-3.5 pb-3.5 text-meta leading-relaxed text-ink-900">{children}</div>
    </details>
  )
}

/** One earning activity in full: a sheet (swipe down, Escape or Close to leave). */
function EarnDetail({ row, view, onClose }: { row: EarnRow; view: BoostView; onClose: () => void }) {
  return (
    <Sheet open onClose={onClose} title={row.label} description={WHAT_TO_DO[row.action]}>
      <div className="grid gap-3" data-testid="boost-detail" data-action={row.action}>
        <dl className="grid grid-cols-2 gap-2.5">
          <div className="flex flex-col-reverse rounded-[14px] border border-hairline px-3 py-2.5">
            <dt className="text-caption text-sp-muted">Points</dt>
            <dd className="font-display text-title font-extrabold tabular-nums text-sp-ink">+{fmt(row.general)}</dd>
          </div>
          <div className="flex flex-col-reverse rounded-[14px] border border-hairline px-3 py-2.5">
            <dt className="text-caption text-sp-muted">{row.clique !== null && view.clique ? 'In your Clique' : 'Left today'}</dt>
            <dd className="font-display text-title font-extrabold tabular-nums text-sp-ink">
              {row.clique !== null && view.clique ? `+${fmt(row.clique)}` : row.leftToday !== null ? fmt(row.leftToday) : '—'}
            </dd>
          </div>
        </dl>
        {row.clique !== null && view.clique && row.leftToday !== null && row.dailyLimit !== null && (
          <p className="m-0 text-meta text-ink-900" data-testid="boost-detail-left">
            {row.leftToday === 0 ? 'Done for today. Points restart tomorrow.' : `${fmt(row.leftToday)} of ${fmt(row.dailyLimit)} left today.`}
          </p>
        )}
        <ul className="m-0 grid list-disc gap-1.5 pl-5 text-meta text-ink-900" data-testid="boost-detail-conditions">
          {conditions(row, view).map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      </div>
    </Sheet>
  )
}
