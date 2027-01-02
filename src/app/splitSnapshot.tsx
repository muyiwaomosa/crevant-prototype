import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Check, ChevronRight } from 'lucide-react'
import type { EarningRules, PointsEntry, UnseenCreator } from './api'
import type { PointsActivityEntry } from './api/loyalty'
import { useAppApi } from './AppApiContext'
import { MemberAvatar } from './components'
import { qualifyingScore } from './connection'
import { useEarningRules } from './earningRules'
import { useFeaturesState } from './onboarding'
import { useDesignV3On } from './designV2'
import { fmt, useConnection, type LoyaltyAccount } from './connection'
import type { BoostView } from './boostStatus'
import {
  QUALIFICATION_GOAL_PENDING,
  journeyBalance,
  journeyGoal,
  journeyLevels,
  goalSentence,
  pointsDayZone,
  snapshotNextAction,
  todayByCliqueMember,
  zoneCity,
  type CliqueMember,
  type DayEntry,
  type EarnEngine,
  type JourneyGoal,
  type JourneyLevels,
} from './splitJourneyModel'

/**
 * SP-PRODUCT-007G (Porcelain, design_v2): the My Split snapshot, at the top of whichever My Split page is active. At a
 * glance: the milestone and a thin bar to it, one next action (only when it can be calculated exactly), and today's
 * points per Clique member. Every figure is the server's: the goal is journeyGoal over the same reads as the header, the
 * action is snapshotNextAction, the breakdown adds up the server's own ledger entries of the points day.
 *
 * The balance: with design_v2 the header already shows it (HeaderPoints, the same journeyBalance), so the snapshot does
 * not repeat it. `showBalance` draws it as the page's large figure only for a page with no header balance.
 */

/** A points activity entry (app_points_activity, both ledgers) as the breakdown reads it. */
export function dayEntryFromActivity(e: PointsActivityEntry): DayEntry {
  const pending = e.state === 'pending_review' || e.state === 'pending'
  return {
    at: e.at,
    points: e.points,
    creatorId: e.creator,
    creatorUsername: e.creatorUsername,
    postId: e.post,
    state: e.countsInBalance ? 'confirmed' : pending ? 'pending' : 'excluded',
  }
}

/** A history entry (app_my_points_history, the Connection Score ledger) as the breakdown reads it. */
export function dayEntryFromHistory(r: PointsEntry): DayEntry {
  return {
    at: r.createdAt,
    points: r.points,
    creatorId: null,
    creatorUsername: r.creator?.username ?? null,
    postId: r.postId,
    state: r.status === 'pending_review' ? 'pending' : r.status === 'rejected' ? 'excluded' : 'confirmed',
  }
}

type Props = {
  goal: JourneyGoal | null
  levels: JourneyLevels | null
  balance: number | null
  paused: boolean
  /** Recorded but not counted yet. */
  pending: number
  engine: EarnEngine
  rules: EarningRules | null | undefined
  loyalty: LoyaltyAccount | null
  boost: BoostView | null
  /** The Connection Score ledger's entries (usePointsHistory), read when the loyalty activity is not available. */
  historyRows: PointsEntry[] | undefined
  /** Where "History" goes on this page. */
  historyHref: string
  /** Draw the balance as the page's large figure (only where no header shows it). */
  showBalance: boolean
  /** The section's anchor (#connection on the journey, where it stands in for the hero); none where a hero keeps it. */
  anchorId?: string
  /**
   * My Split restructure (design_v3): hands the two parts (the milestone with its next action, and Today's breakdown) to
   * the caller to place apart, from one read of the Clique and its points. Unset: the snapshot as one section, as today.
   */
  renderParts?: (parts: { milestone: ReactNode; today: ReactNode | null }) => ReactNode
}

/** One read on mount and whenever `key` changes; undefined while loading, null on failure or when missing. */
function useReread<T>(read: (() => Promise<T | null>) | null, key: unknown): T | null | undefined {
  const [value, setValue] = useState<T | null | undefined>(undefined)
  useEffect(() => {
    if (!read) {
      setValue(null)
      return
    }
    let live = true
    Promise.resolve()
      .then(read)
      .then(
        (v) => live && setValue(v ?? null),
        () => live && setValue(null),
      )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return value
}

export function SplitSnapshot({ goal, levels, balance, paused, pending, engine, rules, loyalty, boost, historyRows, historyHref, showBalance, anchorId, renderParts }: Props) {
  const api = useAppApi()
  const id = useId()
  const v3 = useDesignV3On()
  const ctx = useConnection()
  const score = ctx?.progress?.score
  const today = ctx?.progress?.today
  const moved = `${score ?? ''}:${today ?? ''}:${loyalty?.balance ?? ''}:${loyalty?.pending ?? ''}`
  // Refresh on return: a fresh read of the points each time the page opens (the background refresh covers coming back
  // to the tab). On a confirmed award the shared store moves the score: then the loyalty activity is read again too
  // (the history re-reads itself on the same change), and so are the Clique's new posts.
  const refresh = ctx?.refresh
  useEffect(() => {
    void refresh?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const first = useRef(moved)
  useEffect(() => {
    if (first.current === moved || !loyalty || !refresh) return
    first.current = moved
    const t = window.setTimeout(() => void refresh(), 1200)
    return () => window.clearTimeout(t)
  }, [moved, loyalty, refresh])

  const relationships = useReread(() => api.relationships(), 'once')
  const unseen = useReread<UnseenCreator[]>(() => api.unseenCreators(), moved)
  // The points day's zone: the loyalty engine's (app_earning_rules) where it is in force, else the Connection Score
  // rules' (app_boost_overview, read only when needed).
  const loyaltyEngine = loyalty !== null || rules?.cliqueLoyalty === true
  const loyaltyZone = rules?.loyalty?.timeZone ?? null
  const needRulesZone = rules !== undefined && !(loyaltyEngine && loyaltyZone)
  const overview = useReread(needRulesZone ? () => api.boostOverview() : null, needRulesZone)
  const zone = rules === undefined ? undefined : pointsDayZone({ loyaltyEngine, loyaltyZone, rulesZone: overview?.timeZone ?? null })

  const clique: CliqueMember[] | null | undefined = relationships === undefined ? undefined : relationships ? relationships.filter((r) => r.inMyClique).map((r) => ({ id: r.id, username: r.username, displayName: r.displayName })) : null
  const cliqueSize = clique ? clique.length : null
  const fresh = (unseen ?? []).filter((u) => u.inMyClique && u.unseenCount > 0)
  const entries: DayEntry[] | undefined = loyalty?.activity ? loyalty.activity.map(dayEntryFromActivity) : historyRows?.map(dayEntryFromHistory)
  const rows = useMemo(() => (clique && zone && entries ? todayByCliqueMember(entries, clique, zone) : null), [clique, zone, entries])

  // The weekly bonus: in force when the rules name one, paused when the server says so; unknown without rules.
  const bonusInForce =
    boost?.earningStatus === 'bonus_paused' ? false : rules?.loyalty ? rules.loyalty.periodicBonusIntro !== null || rules.loyalty.periodicBonusBoosted !== null : null
  const basePoints = rules?.loyalty?.basePoints ?? loyalty?.basePoints ?? null
  // Drawn once the Clique and its new posts are known, so the action never changes under the member's eyes.
  const action = clique === undefined || unseen === undefined ? null : snapshotNextAction({ engine, paused, goal, basePoints, bonusInForce, cliqueSize })
  const isNew = balance === 0 && (entries?.length ?? 0) === 0

  const reached = goal?.kind === 'qualify' && goal.qualified
  const target = goal && (goal.kind === 'qualify' || goal.kind === 'level') ? goal : null
  const start = goal?.kind === 'level' && levels ? levels.current.threshold : 0
  const sentence = goal ? goalSentence(goal) : null

  const todayPart = (
    <>
      {/* Today's breakdown: the points day's entries per Clique member. Hidden when the day or the Clique is unknown. */}
      {zone !== null && clique !== null && (
        <section aria-labelledby={`${id}-today`} className="grid gap-1.5" data-testid="split-snapshot-today">
          <div className="flex items-baseline justify-between gap-3">
            <h3 id={`${id}-today`} className="font-display text-subhead font-extrabold text-ink-900">
              Today’s breakdown
            </h3>
            <Link to={historyHref} className="inline-flex min-h-11 items-center gap-0.5 text-meta font-semibold text-brand-700 hover:underline" data-testid="split-snapshot-history">
              History <ChevronRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
          {rows === null || zone === undefined || clique === undefined ? (
            <span role="status" className="text-caption text-ink-500">
              Loading today…
            </span>
          ) : clique.length === 0 ? (
            <p className="m-0 text-sm text-ink-700" data-testid="split-snapshot-today-empty-clique">
              Once you add creators to your Clique, the points you earn on their posts each day show here.
            </p>
          ) : rows.length === 0 ? (
            <p className="m-0 text-sm text-ink-700" data-testid="split-snapshot-today-empty">
              Nothing from your Clique yet today.
            </p>
          ) : (
            <ul className="divide-y divide-hairline" data-testid="split-snapshot-today-rows">
              {rows.map((r) => {
                const max = Math.max(...rows.map((x) => x.confirmed + x.pending), 1)
                return (
                  <li key={r.member.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 py-2" data-testid="split-snapshot-today-row" data-member={r.member.username} data-confirmed={r.confirmed} data-pending={r.pending}>
                    <MemberAvatar member={r.member} size={36} />
                    <span className="grid min-w-0 gap-1">
                      <span className="flex min-w-0 items-baseline gap-2">
                        <b className="truncate font-display text-body font-extrabold text-ink-900">{r.member.displayName}</b>
                        {r.posts > 0 && (
                          <span className="shrink-0 text-caption text-ink-500">
                            {r.posts} {r.posts === 1 ? 'post' : 'posts'}
                          </span>
                        )}
                      </span>
                      <span className="h-1 overflow-hidden rounded-full bg-sp-secondary-tint" aria-hidden="true">
                        <span className="block h-full rounded-full bg-brand-600" style={{ width: `${Math.round((Math.max(0, r.confirmed) / max) * 100)}%` }} />
                      </span>
                    </span>
                    <span className="grid justify-items-end text-right">
                      <b className="font-bold tabular-nums text-brand-700">{r.confirmed >= 0 ? `+${fmt(r.confirmed)}` : fmt(r.confirmed)} CP</b>
                      {r.pending > 0 && (
                        <span className="text-caption text-ink-500" data-testid="split-snapshot-today-pending">
                          +{fmt(r.pending)} pending
                        </span>
                      )}
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
          {zone && (
            <p className="m-0 text-caption text-ink-500" data-testid="split-snapshot-day">
              Today runs midnight to midnight, {zoneCity(zone)} time, as the points day does. Confirmed points only; pending points are marked.
            </p>
          )}
        </section>
      )}
    </>
  )
  const topParts = (
    <>
      <h2 id={`${id}-title`} className="sr-only">
        Your snapshot
      </h2>
      {showBalance && balance !== null && (
        <div className="flex flex-wrap items-end justify-between gap-2" data-testid="split-snapshot-balance-row">
          <div className="grid gap-0.5">
            <span className="flex items-center gap-2 text-meta font-semibold text-ink-700">
              Connection Points
              <span className="rounded-full bg-ink-100 px-2 py-px text-caption font-semibold text-ink-700" data-testid="split-snapshot-simulated">
                Simulated
              </span>
            </span>
            <span className="font-display text-display font-extrabold leading-none tabular-nums text-ink-900 max-[359px]:text-title-lg" data-testid="split-snapshot-balance" data-value={balance}>
              {fmt(balance)} CP
            </span>
          </div>
        </div>
      )}

      {/* The milestone and a thin bar to it (no ring); its sentence is the bar's text equivalent. */}
      <div className="grid gap-1.5 border-y border-hairline py-3" data-testid="split-snapshot-milestone">
        <div className="flex items-baseline justify-between gap-3">
          <span className="font-display text-subhead font-extrabold text-ink-900">
            {reached ? 'Goal reached' : goal?.kind === 'qualify' ? 'Qualifying' : goal?.kind === 'level' ? 'Next milestone' : 'Your milestone'}
          </span>
          {target && (
            <span className="font-display text-subhead font-extrabold tabular-nums text-ink-900" data-testid="split-snapshot-target" data-value={target.target}>
              {goal?.kind === 'level' ? `${goal.name} · ` : ''}
              {fmt(target.target)} CP
            </span>
          )}
        </div>
        {target && !paused && (
          <div
            role="progressbar"
            aria-label={goal?.kind === 'qualify' ? 'Progress toward qualifying' : `Progress to ${goal?.kind === 'level' ? goal.name : 'the next milestone'}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={target.pct}
            aria-valuetext={sentence ?? undefined}
            className="h-1.5 overflow-hidden rounded-full bg-sp-secondary-tint"
            data-testid="split-snapshot-bar"
            data-pct={target.pct}
          >
            <div className="h-full rounded-full bg-brand-600 transition-[width] duration-700 motion-reduce:transition-none" style={{ width: `${target.pct}%` }} />
          </div>
        )}
        <p className="m-0 flex flex-wrap justify-between gap-x-3 text-caption text-ink-700" data-testid="split-journey-goal">
          {paused ? (
            <span data-testid="split-snapshot-paused">Earning is paused right now. Points you already have are never touched by a pause.</span>
          ) : goal?.kind === 'qualify' ? (
            goal.qualified ? (
              <span>
                {/* PR B (design_v3): no tick; the words say it. */}
                {!v3 && <Check className="mr-1 inline size-3.5 align-[-2px]" aria-hidden="true" />}
                You’ve reached the {fmt(goal.target)} needed to qualify.
              </span>
            ) : (
              <>
                <span className="tabular-nums">{fmt(goal.value)} of {fmt(goal.target)} to qualify</span>
                <span className="font-semibold tabular-nums">{fmt(goal.remaining)} CP to go</span>
              </>
            )
          ) : goal?.kind === 'level' ? (
            <>
              <span className="tabular-nums">{fmt(start)}</span>
              <span className="font-semibold tabular-nums">
                {fmt(goal.remaining)} CP to {goal.name}
              </span>
            </>
          ) : goal?.kind === 'qualify-pending' ? (
            <span data-testid="split-journey-goal-pending">{QUALIFICATION_GOAL_PENDING}.</span>
          ) : (
            <span>Every confirmed point adds up here. It never resets.</span>
          )}
          {sentence && (
            <span className="sr-only" data-testid="split-ring-text">
              {sentence}
            </span>
          )}
        </p>
        <p className="m-0 text-caption text-ink-500" data-testid="split-snapshot-labels">
          Simulated points. No cash value.
          {pending > 0 && (
            <span data-testid="split-snapshot-pending"> {fmt(pending)} CP pending, not counted yet.</span>
          )}
        </p>
      </div>

      {isNew && !paused && (
        <p className="m-0 rounded-[18px] border border-hairline bg-card p-3.5 text-sm text-ink-700" data-testid="split-snapshot-new">
          Welcome to My Split. Your first Connection Points arrive when you give a new post from a creator in your Clique a qualified view.
        </p>
      )}

      {action?.kind === 'clique' && (
        <div className="grid gap-2.5 rounded-[18px] bg-sp-secondary-tint p-4" data-testid="split-snapshot-action" data-kind="clique">
          <p className="m-0 font-display text-title font-extrabold leading-tight text-ink-900">Add creators to your Clique</p>
          <p className="m-0 text-sm text-ink-700">New posts from creators in your Clique are the ones that earn.</p>
          <Link to="/app/clique" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-brand-600 px-4 text-sm font-bold text-white">
            Build your Clique <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
      )}
      {action?.kind === 'views' && (
        <div className="grid gap-2.5 rounded-[18px] bg-sp-secondary-tint p-4" data-testid="split-snapshot-action" data-kind="views" data-views={action.views}>
          <div className="grid gap-0.5">
            <p className="m-0 font-display text-title font-extrabold leading-tight text-ink-900">
              {fmt(action.views)} more qualified {action.views === 1 ? 'view' : 'views'}
            </p>
            <p className="m-0 text-meta text-ink-700" data-testid="split-snapshot-action-detail">
              {fmt(action.each)} CP each · {fmt(action.total)} CP total
            </p>
          </div>
          {fresh.length > 0 && (
            <ul className="flex gap-3 overflow-x-auto" aria-label="Creators with new posts" data-testid="split-snapshot-fresh">
              {fresh.slice(0, 3).map((c) => (
                <li key={c.id} className="grid w-16 shrink-0 justify-items-center gap-1 text-caption font-semibold text-ink-900">
                  <MemberAvatar member={c} size={48} />
                  <span className="w-full truncate text-center">{c.displayName.split(/\s+/)[0]}</span>
                </li>
              ))}
            </ul>
          )}
          {fresh.length > 0 ? (
            <Link to="/app" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-brand-600 px-4 text-sm font-bold text-white" data-testid="split-snapshot-action-link">
              View new Clique posts <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          ) : (
            <p className="m-0 text-sm text-ink-700" data-testid="split-snapshot-no-posts">
              Your Clique has nothing new right now. Their next posts will show on Home.
            </p>
          )}
        </div>
      )}

    </>
  )
  const wrap = (children: ReactNode) => (
    <section id={anchorId} aria-labelledby={`${id}-title`} className="grid scroll-mt-20 gap-3" data-testid="split-snapshot" data-goal={goal?.kind ?? 'none'} data-paused={paused ? 'true' : undefined}>
      {children}
    </section>
  )
  if (renderParts) return <>{renderParts({ milestone: wrap(topParts), today: zone !== null && clique !== null ? todayPart : null })}</>
  return wrap(
    <>
      {topParts}
      {todayPart}
    </>,
  )
}

/**
 * The snapshot on the classic My Split (split_journey off) with design_v2: the same goal as the header (journeyBalance
 * and journeyGoal over the same reads, app_my_qualification only while live_points is on), above the page's own panels.
 * Without the revised engine's answers the engine is read as live (no "N more") while live_points is on.
 */
export function ClassicSplitSnapshot({ historyRows, historyHref }: { historyRows: PointsEntry[] | undefined; historyHref: string }) {
  const api = useAppApi()
  const ctx = useConnection()
  const features = useFeaturesState()
  const rules = useEarningRules(true)
  const livePoints = features?.livePoints === true
  const qualification = useReread(livePoints && typeof api.myQualification === 'function' ? () => api.myQualification!() : null, livePoints)
  if (!ctx || features === undefined || features?.livePointsPending === true || (livePoints && qualification === undefined)) return null
  const p = ctx.progress ?? null
  const loyalty = ctx.loyalty ?? null
  const balance = journeyBalance(loyalty, p, null)
  // Active points are in the balance, never in a level, the goal or qualification.
  const own = balance === null ? null : balance - (loyalty?.active ?? 0)
  const counted = own === null ? 0 : loyalty ? own : p ? qualifyingScore(p) : own
  const levels = journeyLevels(p?.levels, own)
  const goal = own === null ? null : journeyGoal({ p, balance: own, counted, livePoints, consolidated: ctx.rewardsConsolidated === true, levels, qualification: qualification ?? null })
  const cliqueLoyalty = loyalty !== null || rules?.cliqueLoyalty === true || features?.cliqueLoyalty === true
  const engine: EarnEngine = livePoints ? 'live' : cliqueLoyalty ? 'today' : 'legacy'
  return (
    <SplitSnapshot
      goal={goal}
      levels={levels}
      balance={balance}
      paused={ctx.paused}
      pending={loyalty?.pending ?? p?.onHold ?? 0}
      engine={engine}
      rules={rules}
      loyalty={loyalty}
      boost={ctx.boost}
      historyRows={historyRows}
      historyHref={historyHref}
      showBalance={false}
    />
  )
}
