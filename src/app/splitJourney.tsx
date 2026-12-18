import { useEffect, useId, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Link, useLocation } from 'react-router-dom'
import { Award, Check, ChevronRight } from 'lucide-react'
import type { AppApi, Features, MyMilestone, MyPoints, PointsBySource, PointsSourceSide } from './api'
import { useAppApi } from './AppApiContext'
import { ChampionsAlongside } from './champions'
import { fmt, prefersReducedMotion, qualifyingScore, useConnection } from './connection'
import { HowToEarn, useEarningRules } from './earningRules'
import { PausedNote, useCountUp } from './points'
import { CreatorBreakdownPanel } from './splitByCreator'
import { ActivityHistory, HeroSkeleton, LoyaltyActivity, type PointsHistory } from './splitNarrative'
import {
  LIVE_PROGRESSION,
  LIVE_REFERRAL_POINTS,
  SIDE_LABELS,
  goalSentence,
  journeyBalance,
  journeyGoal,
  journeyLevels,
  nextActions,
  sourceLabel,
  type JourneyGoal,
  type JourneyLevels,
  type NextAction,
} from './splitJourneyModel'

/**
 * SP-PRODUCT-005 005D: My Split, redesigned as a journey (switch split_journey; off: My Split exactly as today). One
 * calm scroll, no tabs, that answers within seconds:
 *   Where am I?                       the ring, the Connection Points balance and the membership level;
 *   Where am I going?                 qualification (the server's target, else 2,500 provisionally) or the next level,
 *                                     and the journey from Member to Champion;
 *   How do I get there?               personalised next steps, only what the rules in force would award;
 *   Who is progressing alongside me?  the Champions board in brief (opt-in, prize-free).
 * Then where the points came from (by source, as audience and as creator, and by creator), achievements, and the
 * detail folded away. Points only: never a money figure.
 */
export function SplitJourneyPage({
  features,
  points,
  history,
  referrals,
  footer,
}: {
  features: Features
  points: MyPoints | null | undefined
  history: PointsHistory
  referrals: ReactNode
  footer: ReactNode
}) {
  const connection = useConnection()
  const livePoints = features.livePoints === true
  const rules = useEarningRules(true)
  const { hash } = useLocation()
  const ready = connection === null || connection.progress !== undefined
  const p = connection?.progress ?? null
  const loyalty = connection?.loyalty ?? null
  const consolidated = connection?.rewardsConsolidated === true
  const paused = connection?.paused === true
  const balance = journeyBalance(loyalty, p, points)
  const counted = balance === null ? 0 : loyalty ? balance : p ? qualifyingScore(p) : balance
  const levels = journeyLevels(p?.levels, balance)
  const goal = balance === null ? null : journeyGoal({ p, balance, counted, livePoints, consolidated, levels })
  const actions = goal
    ? nextActions({
        livePoints,
        paused,
        cliqueLoyalty: loyalty !== null || rules?.cliqueLoyalty === true || features.cliqueLoyalty === true,
        rules,
        loyalty,
        boost: connection?.boost ?? null,
        schedule: connection?.schedule,
        cliqueSize: connection?.boost ? connection.boost.creators.length : null,
        goal,
      })
    : []
  const target = hash.replace('#', '')
  useEffect(() => {
    if (!ready || !target) return
    const el = document.getElementById(target)
    const fold = el?.closest('details')
    if (fold && !fold.open) fold.open = true
    el?.scrollIntoView?.({ block: 'start' })
  }, [ready, target])

  return (
    <>
      <div className="grid gap-1 pb-1.5">
        <h1 className="font-display text-title-lg font-extrabold leading-[1.05] tracking-[-0.01em] text-ink-900">My Split</h1>
        <p className="text-sm text-ink-500" data-testid="split-subtitle">
          Where you are, where you’re heading, and how to get there.
        </p>
      </div>
      {!ready ? (
        <HeroSkeleton />
      ) : (
        <div className="grid gap-3" data-testid="split-journey" data-live-points={livePoints ? 'on' : 'off'}>
          {goal && balance !== null ? (
            <JourneyHero goal={goal} balance={balance} levels={levels} today={loyalty ? loyalty.today : (p?.today ?? null)} pending={loyalty?.pending ?? p?.onHold ?? 0} paused={paused} />
          ) : (
            <p className="rounded-[18px] border border-hairline bg-card p-3.5 text-sm text-ink-700" data-testid="split-journey-empty">
              Your Connection Points will show here.
            </p>
          )}
          {levels && <LevelJourney levels={levels} />}
          <NextSteps actions={actions} paused={paused} livePoints={livePoints} />
          <ChampionsAlongside />
          <SourcesSection />
          <div data-testid="split-journey-creators">
            <CreatorBreakdownPanel rows={history.rows} />
          </div>
          <AchievementsSection />
          <div className="divide-y divide-hairline overflow-hidden rounded-[18px] border border-hairline bg-card" data-testid="split-journey-more">
            <Fold id="activity" title="Recent activity" testId="split-journey-activity">
              {loyalty ? <LoyaltyActivity entries={loyalty.activity} /> : <ActivityHistory history={history} />}
            </Fold>
            <Fold id="referrals" title="Invite friends" testId="split-journey-referrals">
              {referrals}
            </Fold>
            <Fold id="how-points-work" title="How points work" testId="split-journey-how">
              {livePoints ? <LiveRules /> : <HowToEarn rules={rules} />}
            </Fold>
          </div>
          {footer}
        </div>
      )}
    </>
  )
}

// ---------------------------------------------------------------------------
// Where am I? The ring, the balance and where it is heading.

const RING = 112
const STROKE = 10

/** The progress ring. Decorative for assistive technology: the sentence beside it says the same in words. */
export function ProgressRing({ pct, size = RING }: { pct: number; size?: number }) {
  const r = (size - STROKE) / 2
  const c = 2 * Math.PI * r
  // Draws in from empty once (at once with reduced motion).
  const [shown, setShown] = useState(() => (prefersReducedMotion() ? pct : 0))
  useEffect(() => {
    const t = window.setTimeout(() => setShown(pct), 0)
    return () => window.clearTimeout(t)
  }, [pct])
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" className="shrink-0 -rotate-90" data-testid="split-ring" data-pct={pct}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeOpacity={0.18} strokeWidth={STROKE} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="currentColor"
        strokeWidth={STROKE}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - Math.max(0, Math.min(100, shown)) / 100)}
        className="transition-[stroke-dashoffset] duration-700 ease-out motion-reduce:transition-none"
      />
    </svg>
  )
}

function JourneyHero({
  goal,
  balance,
  levels,
  today,
  pending,
  paused,
}: {
  goal: JourneyGoal
  balance: number
  levels: JourneyLevels | null
  today: number | null
  pending: number
  paused: boolean
}) {
  const shown = useCountUp(balance)
  const pct = goal.kind === 'none' ? 0 : goal.pct
  const sentence = goalSentence(goal)
  return (
    <section id="connection" aria-labelledby="split-journey-hero-title" className="relative grid scroll-mt-20 gap-3 overflow-hidden rounded-[22px] bg-brand-600 p-4 text-paper" data-testid="split-journey-hero">
      <div className="flex items-center gap-4">
        <div className="relative grid place-items-center">
          <ProgressRing pct={pct} />
          <span className="absolute grid place-items-center text-center" aria-hidden="true">
            <span className="font-display text-xl font-extrabold leading-none tabular-nums" data-testid="split-ring-pct">
              {goal.kind === 'none' ? '' : goal.kind === 'qualify' && goal.qualified ? <Check className="size-7" /> : `${pct}%`}
            </span>
          </span>
        </div>
        <div className="grid min-w-0 flex-1 gap-1">
          <h2 id="split-journey-hero-title" className="text-caption font-bold uppercase tracking-[0.06em] opacity-85">
            Connection Points
          </h2>
          <p className="break-words font-display text-display font-extrabold leading-none tabular-nums" data-testid="split-journey-balance" data-value={balance}>
            {fmt(shown)}
          </p>
          {levels && (
            <p className="m-0 text-meta font-semibold opacity-95" data-testid="split-journey-level">
              {levels.current.name}
            </p>
          )}
          {!paused && today !== null && today > 0 && (
            <p className="m-0 text-caption opacity-90" data-testid="split-journey-today">
              +{fmt(today)} today
            </p>
          )}
        </div>
      </div>
      {/* The ring's text equivalent: the same answer in words, for everyone. */}
      <p className="m-0 text-meta" data-testid="split-journey-goal">
        {goal.kind === 'qualify' ? (
          goal.qualified ? (
            <>You’ve reached the {fmt(goal.target)} needed to qualify.</>
          ) : (
            <>
              <b className="font-semibold">{fmt(goal.remaining)} CP</b> to qualify ({fmt(goal.value)} of {fmt(goal.target)})
            </>
          )
        ) : goal.kind === 'level' ? (
          <>
            <b className="font-semibold">{fmt(goal.remaining)} CP</b> to {goal.name}
          </>
        ) : (
          'Every confirmed point adds up here. It never resets.'
        )}
        <span className="sr-only" data-testid="split-ring-text">
          {' '}
          {sentence}
        </span>
      </p>
      {goal.kind === 'qualify' && goal.provisional && !goal.qualified && (
        <p className="m-0 text-caption opacity-85" data-testid="split-journey-provisional">
          The {fmt(goal.target)} threshold is provisional during the pilot.
        </p>
      )}
      {pending > 0 && (
        <p className="m-0 text-caption opacity-85" data-testid="split-journey-pending">
          {fmt(pending)} more {pending === 1 ? 'point is' : 'points are'} being checked and will count once confirmed.
        </p>
      )}
      {paused && <PausedNote tone="dark" className="relative" />}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Where am I going? Member to Champion.

function LevelJourney({ levels }: { levels: JourneyLevels }) {
  return (
    <section aria-labelledby="split-levels-title" className="grid gap-3 rounded-[18px] border border-hairline bg-card p-3.5" data-testid="split-journey-levels">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <h2 id="split-levels-title" className="font-display text-base font-extrabold leading-snug tracking-[-0.01em] text-ink-900">
          Your journey
        </h2>
        <p className="m-0 text-meta text-ink-700" data-testid="split-levels-next">
          {levels.next ? (
            <>
              Next: <b className="font-semibold text-ink-900">{levels.next.name}</b> · {fmt(levels.remaining ?? 0)} CP to go
            </>
          ) : (
            <>You’ve reached {levels.current.name}, the top level.</>
          )}
        </p>
      </div>
      <ol className="m-0 flex list-none gap-0 overflow-x-auto p-0 [scrollbar-width:none]" aria-label="Membership levels" data-testid="split-levels-list">
        {levels.levels.map((l, i) => {
          const state = i < levels.index ? 'reached' : i === levels.index ? 'current' : 'ahead'
          return (
            <li key={l.level} className="relative grid min-w-[64px] flex-1 justify-items-center gap-1.5 text-center" data-state={state} data-testid="split-level">
              {i > 0 && (
                <span aria-hidden="true" className={clsx('absolute right-1/2 top-[11px] h-0.5 w-full', i <= levels.index ? 'bg-brand-600' : 'bg-ink-100')} />
              )}
              <span
                aria-hidden="true"
                className={clsx(
                  'relative grid size-6 place-items-center rounded-full border-2',
                  state === 'reached' && 'border-brand-600 bg-brand-600 text-paper',
                  state === 'current' && 'border-brand-600 bg-card ring-4 ring-brand-100',
                  state === 'ahead' && 'border-ink-200 bg-card',
                )}
              >
                {state === 'reached' ? <Check className="size-3.5" /> : state === 'current' ? <span className="size-2 rounded-full bg-brand-600" /> : null}
              </span>
              <span className={clsx('px-0.5 text-micro leading-tight', state === 'current' ? 'font-bold text-ink-900' : state === 'reached' ? 'text-ink-700' : 'text-ink-500')}>
                {l.name}
              </span>
              <span className="sr-only">
                {state === 'reached' ? ' (reached)' : state === 'current' ? ' (your level)' : ` (from ${fmt(l.threshold)} CP)`}
              </span>
            </li>
          )
        })}
      </ol>
      {levels.next && (
        <div
          role="progressbar"
          aria-label={`Progress to ${levels.next.name}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={levels.pct}
          aria-valuetext={`${levels.pct}% of the way from ${levels.current.name} to ${levels.next.name}`}
          className="h-1.5 overflow-hidden rounded-full bg-ink-100"
          data-testid="split-levels-progress"
        >
          <div className="h-full rounded-full bg-brand-600 transition-[width] duration-700 motion-reduce:transition-none" style={{ width: `${levels.pct}%` }} />
        </div>
      )}
      <p className="m-0 text-caption text-ink-500">Levels are recognition only.</p>
    </section>
  )
}

// ---------------------------------------------------------------------------
// How do I get there?

function NextSteps({ actions, paused, livePoints }: { actions: NextAction[]; paused: boolean; livePoints: boolean }) {
  if (paused)
    return (
      <p className="rounded-[18px] border border-hairline bg-card p-3.5 text-sm text-ink-700" data-testid="split-next-paused">
        Earning is paused right now. Points you already have are never touched by a pause.
      </p>
    )
  if (actions.length === 0) return null
  const [first, ...rest] = actions
  return (
    <section aria-labelledby="split-next-title" className="grid gap-2.5 rounded-[18px] bg-sp-secondary-tint p-3.5" data-testid="split-next">
      <h2 id="split-next-title" className="font-display text-base font-extrabold leading-snug tracking-[-0.01em] text-ink-900">
        Your next steps
      </h2>
      <ActionLink action={first} primary />
      {rest.length > 0 && (
        <ul className="m-0 grid list-none gap-0 divide-y divide-hairline overflow-hidden rounded-[14px] bg-card p-0">
          {rest.map((a) => (
            <li key={a.key}>
              <ActionLink action={a} />
            </li>
          ))}
        </ul>
      )}
      {livePoints && (
        <p className="m-0 text-caption text-ink-600" data-testid="split-next-zero">
          Likes, comments, saves, reposts and scrolling past previews don’t earn points.
        </p>
      )}
    </section>
  )
}

function ActionLink({ action, primary = false }: { action: NextAction; primary?: boolean }) {
  return (
    <Link
      to={action.to}
      className={clsx(
        'flex min-h-12 items-center gap-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500',
        primary ? 'rounded-[14px] bg-brand-600 px-3.5 py-3 text-paper hover:bg-brand-700' : 'px-3.5 py-2.5 hover:bg-ink-50',
      )}
      data-testid="split-next-action"
      data-action={action.key}
      data-primary={primary ? 'true' : undefined}
    >
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className={clsx('text-body font-semibold', primary ? 'text-paper' : 'text-ink-900')}>{action.title}</span>
        <span className={clsx('text-meta', primary ? 'text-paper opacity-90' : 'text-ink-600')}>{action.detail}</span>
      </span>
      {action.value && (
        <span className={clsx('shrink-0 rounded-full px-2 py-0.5 text-caption font-bold tabular-nums', primary ? 'bg-white/15 text-paper' : 'bg-brand-50 text-brand-700')}>{action.value}</span>
      )}
      <ChevronRight className={clsx('size-4 shrink-0', primary ? 'text-paper' : 'text-ink-400')} aria-hidden="true" />
    </Link>
  )
}

/** With live_points on, the rules in force in brief (the earning rules read today's engine, so they are not shown). */
function LiveRules() {
  return (
    <ul className="m-0 grid list-disc gap-1.5 pl-[18px] text-meta leading-normal text-ink-700" data-testid="split-live-rules">
      <li>
        Each qualified view of a new post from a creator in your Clique earns {LIVE_PROGRESSION[0]} CP. Keep coming back week after week and it rises to{' '}
        {LIVE_PROGRESSION.slice(1, -1).join(', ')} and {LIVE_PROGRESSION[LIVE_PROGRESSION.length - 1]} CP.
      </li>
      <li>As a creator, you earn when members give your new posts qualified views.</li>
      <li>A reaction shares eligible creator points 50/50 between the reaction’s creator and the original creator.</li>
      <li>A friend you invite earns you {LIVE_REFERRAL_POINTS} CP once, when they qualify.</li>
      <li>Likes, comments, saves, reposts, passive scrolling and previews earn nothing.</li>
      <li>Points are part of the pilot: they have no cash value and can’t be redeemed.</li>
    </ul>
  )
}

// ---------------------------------------------------------------------------
// Where the points came from, and achievements: optional reads that show nothing until the server has them.

/** One read of an optional method on mount; null until it answers, and null when it is absent or fails. */
function useOptionalRead<K extends 'myPointsBySource' | 'myAchievements'>(key: K): Awaited<ReturnType<NonNullable<AppApi[K]>>> | null {
  const api = useAppApi()
  const [value, setValue] = useState<Awaited<ReturnType<NonNullable<AppApi[K]>>> | null>(null)
  useEffect(() => {
    let live = true
    const read = api[key] as (() => Promise<Awaited<ReturnType<NonNullable<AppApi[K]>>>>) | undefined
    if (typeof read !== 'function') return
    read.call(api).then(
      (v) => live && setValue(v),
      () => live && setValue(null),
    )
    return () => {
      live = false
    }
  }, [api, key])
  return value
}

const SIDE_TONE: Record<PointsSourceSide, string> = { audience: 'bg-brand-600', creator: 'bg-sp-secondary-text', other: 'bg-ink-300' }

function SourcesSection() {
  const data: PointsBySource | null = useOptionalRead('myPointsBySource')
  if (!data || data.total <= 0) return null
  const sides = (['audience', 'creator', 'other'] as const).filter((s) => data[s] > 0)
  return (
    <section aria-labelledby="split-sources-title" className="grid gap-2.5 rounded-[18px] border border-hairline bg-card p-3.5" data-testid="split-journey-sources">
      <h2 id="split-sources-title" className="font-display text-base font-extrabold leading-snug tracking-[-0.01em] text-ink-900">
        Where your points came from
      </h2>
      <div className="flex h-2.5 overflow-hidden rounded-full bg-ink-100" aria-hidden="true">
        {sides.map((s) => (
          <span key={s} className={SIDE_TONE[s]} style={{ width: `${(data[s] / data.total) * 100}%` }} />
        ))}
      </div>
      <dl className="m-0 flex flex-wrap gap-x-4 gap-y-1 text-meta" data-testid="split-sources-sides">
        {sides.map((s) => (
          <div key={s} className="flex items-center gap-1.5" data-side={s}>
            <span aria-hidden="true" className={clsx('size-2.5 rounded-full', SIDE_TONE[s])} />
            <dt className="text-ink-600">{SIDE_LABELS[s]}</dt>
            <dd className="m-0 font-semibold tabular-nums text-ink-900">{fmt(data[s])} CP</dd>
          </div>
        ))}
      </dl>
      <ul className="m-0 grid list-none gap-1 p-0" data-testid="split-sources-list">
        {data.sources.map((x) => (
          <li key={`${x.side}:${x.key}`} className="flex items-center justify-between gap-3 text-meta" data-source={x.key}>
            <span className="text-ink-700">{sourceLabel(x.key, x.label)}</span>
            <span className="font-semibold tabular-nums text-ink-900">{fmt(x.points)}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

const day = new Intl.DateTimeFormat('en-CA', { month: 'short', day: 'numeric' })

function AchievementsSection() {
  const data: MyMilestone[] | null = useOptionalRead('myAchievements')
  if (!data || data.length === 0) return null
  const achieved = data.filter((m) => m.achievedAt).slice(0, 3)
  const ahead = data.find((m) => !m.achievedAt) ?? null
  return (
    <section aria-labelledby="split-achievements-title" className="grid gap-2.5 rounded-[18px] border border-hairline bg-card p-3.5" data-testid="split-journey-achievements">
      <h2 id="split-achievements-title" className="font-display text-base font-extrabold leading-snug tracking-[-0.01em] text-ink-900">
        Achievements
      </h2>
      <ul className="m-0 grid list-none gap-2 p-0">
        {achieved.map((m) => (
          <li key={m.key} className="flex items-center gap-2.5 text-meta" data-testid="split-achievement" data-reached="true">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-spark-100 text-spark-700" aria-hidden="true">
              <Award className="size-4" />
            </span>
            <span className="min-w-0 flex-1 font-semibold text-ink-900">{m.title}</span>
            <span className="text-caption text-ink-500">{day.format(new Date(m.achievedAt!))}</span>
          </li>
        ))}
        {ahead && (
          <li className="flex items-center gap-2.5 text-meta" data-testid="split-achievement" data-reached="false">
            <span className="grid size-7 shrink-0 place-items-center rounded-full border border-dashed border-ink-300 text-ink-400" aria-hidden="true">
              <Award className="size-4" />
            </span>
            <span className="min-w-0 flex-1 text-ink-700">
              Next: {ahead.title}
              {ahead.points !== null && <span className="text-ink-500"> · {fmt(ahead.points)} CP</span>}
            </span>
          </li>
        )}
      </ul>
    </section>
  )
}

/** A folded section; a link to its id opens it. */
function Fold({ id, title, testId, children }: { id: string; title: string; testId: string; children: ReactNode }) {
  const titleId = useId()
  return (
    <details id={`${id}-fold`} className="group" data-testid={testId}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between px-3.5 text-body font-semibold text-ink-900 hover:bg-ink-50">
        <span id={titleId}>{title}</span>
        <ChevronRight className="size-4 text-ink-400 transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden="true" />
      </summary>
      <section id={id} aria-labelledby={titleId} className="scroll-mt-20 px-3.5 pb-3.5">
        {children}
      </section>
    </details>
  )
}
