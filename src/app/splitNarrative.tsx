import { useEffect, useRef, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Link } from 'react-router-dom'
import { Bookmark, ChevronDown, Heart, Info, MessageCircle, PenLine, PlayCircle, Repeat2, Share2, Sparkles, UserPlus } from 'lucide-react'
import { Skeleton, buttonClass } from '../components/ui'
import { messageFor, supportAmount, supportLabel, type SupportChoice, type Audience, type ConnectionProgress, type EarningsByState, type MyPoints, type PointsEntry } from './api'
import { useAppApi } from './AppApiContext'
import { HowPointsWork, OnHoldNote, fmt, qualifyingScore, useConnection, type LoyaltyAccount } from './connection'
import { POINTS_PILOT_LINE, activityState, activityTitle, earningStatusLabel, MONTH_CUTOFF_LINE } from './loyaltyCopy'
import { PausedNote, useCountUp } from './points'
import { ENTITLEMENT, StatusPill } from './progression'
import type { Enabled } from './journey'
import { actionLabel, entryTags, recentSources } from './pointsLabels'

/**
 * My Split as one narrative (SP-UX-001 UX-12, frontend F8): Activity →
 * Contribution → Connection Points → Reward eligibility → Earnings. A
 * points-first cobalt hero (no dollar figure), three insight panels (where
 * points came from, reward eligibility, simulated rewards), then the activity
 * history. Every number is the server's; the "Recent" category totals are
 * summed from the history the page already loads and say so. No conversion
 * rate and no value per point anywhere.
 */

export type SplitStage = 'activity' | 'contribution' | 'points' | 'eligibility' | 'earnings'

const STAGES: Array<[SplitStage, string]> = [
  ['activity', 'Activity'],
  ['contribution', 'Contribution'],
  ['points', 'Connection Points'],
  ['eligibility', 'Reward eligibility'],
  ['earnings', 'Earnings'],
]

/** Where the member stands on the narrative, from the server's values only. */
export function splitStage(p: ConnectionProgress | null | undefined, progress: Enabled | null, recognized?: number): SplitStage {
  if (p?.unifiedEconomy) {
    if (p.qualificationState === 'qualified') return 'earnings'
    if (p.qualificationState === 'eligible_awaiting_review' || p.meetsQualificationTarget) return 'eligibility'
    return p.score > 0 ? 'points' : 'activity'
  }
  if (progress) {
    const s = [progress.consumer.status, progress.creator.status]
    if (s.some((x) => x === 'qualified' || x === 'eligibility_paused')) return 'earnings'
    if (s.includes('under_review')) return 'eligibility'
  }
  return (p?.score ?? recognized ?? 0) > 0 ? 'points' : 'activity'
}

/** The step rail: the five steps, with where the member is now. */
/**
 * The step rail (the preview's .flow): one row of pills that scrolls
 * sideways on a phone, with where the member is now in cobalt.
 */
export function SplitFlow({ stage }: { stage: SplitStage }) {
  return (
    <div role="region" aria-label="How My Split works, step by step" tabIndex={0} className="no-scrollbar -mx-3 relative overflow-x-auto px-3 desk:mx-0 desk:px-0">
      <ol className="flex w-max items-center gap-1 text-caption font-semibold text-ink-500" data-testid="split-flow">
        {STAGES.map(([key, label], i) => (
          <li key={key} className="flex items-center gap-1" aria-current={key === stage ? 'step' : undefined}>
            {i > 0 && (
              <span aria-hidden="true" className="opacity-60">
                →
              </span>
            )}
            <span
              className={clsx(
                'whitespace-nowrap rounded-full border px-[9px] py-1',
                key === stage ? 'border-brand-600 bg-brand-600 text-paper' : 'border-hairline',
              )}
            >
              {label}
              {key === stage && <span className="sr-only"> (you are here)</span>}
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}

// ---------------------------------------------------------------------------
// The hero (the preview's .split-hero): points first, never a dollar figure.

/** How far toward the qualification target, as a whole percentage (server values). */
export function targetPct(p: ConnectionProgress): number {
  if (p.qualificationTarget <= 0) return 0
  if (p.qualified || p.meetsQualificationTarget) return 100
  return Math.max(0, Math.min(100, Math.floor((qualifyingScore(p) / p.qualificationTarget) * 100)))
}

const HERO = 'relative grid gap-2.5 overflow-hidden rounded-[20px] bg-brand-600 p-4 text-paper'

/** SP-UX-001 r2: the score is cumulative; one short help line says so, on request (the label itself stays short). */
export const SCORE_HELP = "Your Connection Score adds up every Connection Point you've earned, after any reversals. It never resets."

function HeroLabel({ children, help }: { children: ReactNode; help?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="grid gap-1">
      <div className="flex items-center gap-1">
        <h2 id="split-hero-title" className="text-caption font-bold uppercase tracking-[0.06em] opacity-85">
          {children}
        </h2>
        {help && (
          <button
            type="button"
            aria-expanded={open}
            aria-controls="split-hero-help"
            onClick={() => setOpen((o) => !o)}
            className="-my-2 grid size-10 place-items-center rounded-full text-on-header/85 hover:bg-white/12 focus-visible:outline-white"
            data-testid="split-score-help-toggle"
          >
            <Info className="size-4" aria-hidden="true" />
            <span className="sr-only">About the Connection Score</span>
          </button>
        )}
      </div>
      {help && (
        <p id="split-hero-help" hidden={!open} className="m-0 text-meta opacity-90" data-testid="split-score-help">
          {help}
        </p>
      )}
    </div>
  )
}

function HeroValue({ value }: { value: number }) {
  // UX-41: counts up to a newly confirmed value (at once with reduced motion).
  const shown = useCountUp(value)
  return (
    <p className="font-display text-hero font-extrabold leading-none tabular-nums" data-testid="split-connection-total" data-value={value}>
      {fmt(shown)}
    </p>
  )
}

/**
 * My Split's first answer (SP-UX-001 r2): the points earned. The Connection
 * Score, then today and this month, as on the Score chip. No seam graphic,
 * no dollar figure; how close to qualifying is the next section.
 */
export function PointsHero({ p, paused = false, consolidated = false }: { p: ConnectionProgress; paused?: boolean; consolidated?: boolean }) {
  const stats: Array<[string, string, string]> = [
    // Points, as on the Score chip ("+18 today"); screen readers hear "points".
    ['today', 'today', `+${fmt(p.today)}`],
    ['month', 'this month', `+${fmt(p.thisMonth)}`],
  ]
  return (
    <section id="connection" aria-labelledby="split-hero-title" className={clsx(HERO, 'scroll-mt-20')} data-testid="split-points-hero">
      <HeroLabel help={SCORE_HELP}>{consolidated ? 'Connection Points' : 'Connection Score'}</HeroLabel>
      <HeroValue value={p.score} />
      {/* UX-41: while points are paused, no points counters: one plain line instead. */}
      {paused ? (
        <PausedNote tone="dark" className="relative" />
      ) : (
        <dl className="relative flex flex-wrap gap-x-[18px] gap-y-1 text-meta" data-testid="split-hero-stats">
          {stats.map(([key, label, value]) => (
            <div key={key} className="flex flex-col-reverse" data-testid={`split-hero-${key}`}>
              <dt>
                {label}
                {(key === 'today' || key === 'month') && <span className="sr-only"> (points earned)</span>}
              </dt>
              <dd className="font-display font-extrabold leading-[1.3] tabular-nums" style={{ fontSize: 18 }}>
                {value}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}

/**
 * My Split's hero with clique_loyalty on (08 screen 10a, L3 and L7): "Connection Points", Simulated, the one
 * balance (app_points_balance: legacy and loyalty points together, never converted), today, the pending points and
 * a paused earning status apart, then R11's line on what points are for today.
 */
export function LoyaltyHero({ account, paused = false }: { account: LoyaltyAccount; paused?: boolean }) {
  const status = earningStatusLabel(account.earningStatus)
  return (
    <section id="connection" aria-labelledby="split-hero-title" className={clsx(HERO, 'scroll-mt-20')} data-testid="split-points-hero" data-loyalty="true">
      <div className="flex items-center justify-between gap-2">
        <HeroLabel>Connection Points</HeroLabel>
        <span className="rounded-full bg-on-header/15 px-2 py-px text-caption font-semibold" data-testid="split-loyalty-simulated">
          Simulated
        </span>
      </div>
      {/* Consolidated: the lifetime total is the one cumulative figure (settlement never reduces it). */}
      <HeroValue value={account.lifetime ?? account.balance} />
      {account.lifetime !== null && (
        <p className="relative m-0 text-caption opacity-90" data-testid="split-loyalty-lifetime">
          Lifetime total. It never resets, and settlement never reduces it.
        </p>
      )}
      {paused ? (
        <PausedNote tone="dark" className="relative" />
      ) : (
        <dl className="relative flex flex-wrap gap-x-[18px] gap-y-1 text-meta" data-testid="split-hero-stats">
          <div className="flex flex-col-reverse" data-testid="split-hero-today">
            <dt>
              today<span className="sr-only"> (points confirmed)</span>
            </dt>
            <dd className="font-display font-extrabold leading-[1.3] tabular-nums" style={{ fontSize: 18 }}>
              +{fmt(account.today ?? 0)}
            </dd>
          </div>
          {account.periodEligible !== null && (
            <div className="flex flex-col-reverse" data-testid="split-hero-period">
              <dt>counting toward this month's simulated pool</dt>
              <dd className="font-display font-extrabold leading-[1.3] tabular-nums" style={{ fontSize: 18 }}>
                {fmt(account.periodEligible)}
              </dd>
            </div>
          )}
          {account.simulatedEarningsCents !== null && (
            <div className="flex flex-col-reverse" data-testid="split-hero-simulated">
              <dt>simulated earnings, not money, not redeemable</dt>
              <dd className="font-display font-extrabold leading-[1.3] tabular-nums" style={{ fontSize: 18 }}>
                {dollars(account.simulatedEarningsCents)}
              </dd>
            </div>
          )}
        </dl>
      )}
      {account.periodEligible !== null && (
        <p className="relative m-0 text-caption opacity-90" data-testid="split-loyalty-cutoff">
          {MONTH_CUTOFF_LINE}
        </p>
      )}
      {status && (
        <p className="relative m-0 flex flex-wrap gap-1.5 text-caption" data-testid="split-loyalty-meta">
          {status && (
            <span className="rounded-full bg-on-header/15 px-2 py-px font-semibold" data-testid="split-loyalty-status" data-status={account.earningStatus}>
              {status}
            </span>
          )}
        </p>
      )}
      {status && account.earningStatusExplanation && (
        <p className="relative m-0 text-meta opacity-90" data-testid="split-loyalty-status-line">
          {account.earningStatusExplanation}
        </p>
      )}
      <p className="relative m-0 text-meta opacity-90" data-testid="split-loyalty-pilot">
        {POINTS_PILOT_LINE}
      </p>
    </section>
  )
}

/** 10a "How points work": D3's four steps and the Rewards Rules link (SP-UX-003 UX-06). */
export function LoyaltyHowItWorks() {
  return (
    <section
      id="how-points-work"
      aria-labelledby="split-how-points-title"
      className="grid scroll-mt-20 gap-2.5 rounded-[18px] border border-hairline bg-card p-3.5"
      data-testid="split-how-points"
    >
      <h2 id="split-how-points-title" className="font-display text-base font-extrabold leading-snug tracking-[-0.01em] text-ink-900">
        How points work
      </h2>
      <HowPointsWork />
    </section>
  )
}

/** 10a "Recent earnings" (L3): the server's activity, base points and Points boosts apart, pending said as pending. */
export function LoyaltyActivity({ entries }: { entries: LoyaltyAccount['activity'] }) {
  if (!entries || entries.length === 0)
    return (
      <p className="rounded-[18px] border border-dashed border-ink-200 p-4 text-center text-sm text-ink-500" data-testid="loyalty-activity-empty">
        Nothing here yet. Points you earn appear here once Splitpost confirms them.
      </p>
    )
  return (
    <ul className="grid" data-testid="loyalty-activity">
      {entries.slice(0, 8).map((e) => {
        const state = activityState(e)
        const boost = e.explanationKey === 'weekly_points_boost' || e.component === 'bonus'
        return (
          <li
            key={`${e.source}-${e.id}-${e.component}`}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2.5 border-b border-hairline py-2.5 text-sm text-ink-900"
            data-testid="loyalty-activity-entry"
            data-kind={boost ? 'boost' : e.source === 'clique_loyalty' ? 'base' : 'earlier'}
          >
            <div className="min-w-0">
              <div className="truncate">{activityTitle(e)}</div>
              <div className="truncate text-meta text-ink-500">
                {[e.creatorUsername ? `@${e.creatorUsername}` : null, state, e.at ? whenLabel(e.at) : null].filter(Boolean).join(' · ')}
              </div>
            </div>
            <span className={clsx('text-right font-bold tabular-nums', e.points < 0 && 'text-danger', state && 'text-ink-500')}>
              {state && state.startsWith('Pending') ? 'Pending' : e.points > 0 ? `+${fmt(e.points)}` : fmt(e.points)}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

/** Before the Connection Score exists on this database: the recognized points alone. */
export function PointsHeroBasic({ points }: { points: MyPoints }) {
  return (
    <section id="connection" aria-labelledby="split-hero-title" className={clsx(HERO, 'scroll-mt-20')} data-testid="split-points-hero">
      <HeroLabel>Connection Points · recognized</HeroLabel>
      <HeroValue value={points.recognized} />
      <p className="relative text-meta">Points are not money and have no cash value.</p>
    </section>
  )
}

export function HeroSkeleton() {
  return (
    <div role="status" aria-label="Loading your Connection Score" className={clsx(HERO, 'h-[157px]')} data-testid="split-loading">
      <Skeleton height={12} width="45%" className="bg-white/20" />
      <Skeleton height={40} width="35%" className="bg-white/20" />
      <Skeleton height={32} width="60%" className="bg-white/20" />
    </div>
  )
}

// ---------------------------------------------------------------------------
// The three insight panels (the preview's .carousel of .panel cards):
// 86% wide on phones, 48% from 900px, scroll-snap, with dots.

export function InsightPanels({ children, testId }: { children: ReactNode[]; testId?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(0)
  const count = children.length
  function onScroll() {
    const el = ref.current
    const first = el?.firstElementChild as HTMLElement | null
    if (!el || !first) return
    const step = first.getBoundingClientRect().width + 12
    setActive(Math.max(0, Math.min(count - 1, Math.round(el.scrollLeft / Math.max(1, step)))))
  }
  return (
    <div id="split" className="scroll-mt-20" data-testid={testId}>
      <div
        ref={ref}
        onScroll={onScroll}
        role="region"
        aria-label="Your insights: swipe for more"
        tabIndex={0}
        className="no-scrollbar -mx-3 grid snap-x snap-mandatory auto-cols-[86%] grid-flow-col gap-3 relative overflow-x-auto scroll-px-3 px-3 pb-1.5 pt-3.5 desk:auto-cols-[48%]"
        data-testid="split-insights"
      >
        {children}
      </div>
      <div aria-hidden="true" className="flex justify-center gap-1.5 pb-2 pt-1" data-testid="split-insight-dots">
        {children.map((_, i) => (
          <span
            key={i}
            className={clsx(
              'h-[7px] transition-all duration-200 ease-out',
              i === active ? 'w-[18px] rounded-[4px] bg-brand-600' : 'w-[7px] rounded-full bg-ink-100',
            )}
          />
        ))}
      </div>
    </div>
  )
}

function Panel({ id, title, extra, children, testId }: { id: string; title: string; extra?: ReactNode; children: ReactNode; testId: string }) {
  // Since SP-UX-001 r2 the panels are My Split's own sections (no carousel), so their titles are h2s.
  return (
    <article aria-labelledby={id} className="grid snap-start content-start gap-2.5 rounded-[18px] border border-hairline bg-card p-3.5" data-testid={testId}>
      <h2 id={id} className="flex flex-wrap items-center gap-x-1.5 gap-y-1 font-display text-base font-extrabold leading-snug tracking-[-0.01em] text-ink-900">
        {title}
        {extra}
      </h2>
      {children}
    </article>
  )
}

/** The small grey label of the preview's ledger (.tag), also used for a panel's state. */
function Tag({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <span
      className="whitespace-nowrap rounded-md border border-hairline px-[5px] font-sans font-bold leading-[1.45] tracking-normal text-ink-500"
      style={{ fontSize: 11 }}
      data-testid={testId}
    >
      {children}
    </span>
  )
}

const FINE = 'text-caption text-ink-500'

/** Panel 1: where the points came from, recent entries only (and said so). */
export function SourcesPanel({ rows }: { rows: PointsEntry[] | undefined }) {
  const sources = rows ? recentSources(rows) : []
  const max = Math.max(1, ...sources.map((s) => s.points))
  return (
    <Panel id="split-sources-title" title="Where your points came from" testId="split-sources">
      {rows === undefined ? (
        <div className="grid gap-2" aria-hidden="true">
          <Skeleton height={8} />
          <Skeleton height={8} width="80%" />
          <Skeleton height={8} width="60%" />
        </div>
      ) : sources.length === 0 ? (
        <div className="grid gap-2" data-testid="split-sources-empty">
          <p className="text-sm text-ink-900">No points yet. Save, comment on or share a post you value, and your first Connection Points show here.</p>
          <Link
            to="/app/discover"
            className="inline-flex min-h-10 w-fit items-center rounded-full bg-sp-secondary-tint px-4 text-sm font-semibold text-brand-600"
          >
            Find posts in Discover
          </Link>
        </div>
      ) : (
        <ul className="grid gap-2" data-testid="split-sources-list">
          {sources.map((s) => (
            <li key={s.label} className="grid grid-cols-[120px_minmax(0,1fr)_44px] items-center gap-2 text-meta text-ink-900" data-testid="split-source">
              <span>{s.label}</span>
              <span aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-ink-100">
                <span className="block h-full rounded-full bg-brand-600" style={{ width: `${(s.points / max) * 100}%` }} />
              </span>
              <span className="text-right font-semibold tabular-nums">{fmt(s.points)}</span>
            </li>
          ))}
        </ul>
      )}
      <p className={FINE} data-testid="split-sources-note">
        Recent: your latest activity only, so it may not add up to your score. Points waiting for review aren't included.
      </p>
    </Panel>
  )
}

const QUALIFICATION_STATE: Record<string, string> = {
  not_eligible: 'Not qualified yet',
  eligible_awaiting_review: 'Under review',
  qualified: 'Qualified',
  not_approved: 'Not approved',
}

function TargetTrack({ p }: { p: ConnectionProgress }) {
  const pct = targetPct(p)
  return (
    <div
      role="progressbar"
      aria-label="Progress to qualification"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      className="h-2.5 overflow-hidden rounded-full bg-ink-100"
    >
      <div className="h-full rounded-full bg-brand-600" style={{ width: `${pct}%` }} />
    </div>
  )
}

function TargetLine({ p }: { p: ConnectionProgress }) {
  return (
    <span className="tabular-nums" data-testid="split-qualification-progress">
      {fmt(Math.min(qualifyingScore(p), p.qualificationTarget))} of {fmt(p.qualificationTarget)}
    </span>
  )
}

/** Panel 2 in the one-currency economy: the target, where qualification stands, and the on-hold note. */
export const QUALIFY_TITLE = 'How close you are to qualifying'
export const CREATOR_QUALIFY_TITLE = 'Creator earnings qualification'

/** The member's level, from the server's progression: "Level 3 of 6, Contributor · 1,260 points to Influencer". */
export function LevelLine({ p }: { p: ConnectionProgress }) {
  // With clique_loyalty on, Boost statuses (per Clique creator) replace the levels; consolidated, the levels are gone.
  const ctx = useConnection()
  if (!p.levelName || ctx?.boost || ctx?.rewardsConsolidated) return null
  const of = p.levels.length > 0 ? ` of ${p.levels.length}` : ''
  const next = p.nextName && p.remaining !== null && p.remaining > 0 ? ` · ${fmt(p.remaining)} points to ${p.nextName}` : ''
  return (
    <p className="text-sm text-ink-900" data-testid="split-level-line">
      <span className="font-semibold">
        Level {p.level}
        {of}, {p.levelName}
      </span>
      {next}
    </p>
  )
}

export function EligibilityPanel({ p, line }: { p: ConnectionProgress; line: string }) {
  const state = p.qualificationState ?? 'not_eligible'
  return (
    <Panel
      id="split-eligibility-title"
      title={QUALIFY_TITLE}
      extra={<Tag testId="unified-qualification-state">{QUALIFICATION_STATE[state]}</Tag>}
      testId="unified-qualification"
    >
      {p.qualificationTarget > 0 && <TargetTrack p={p} />}
      {p.qualificationTarget > 0 && (
        <p className="text-sm text-ink-900">
          <TargetLine p={p} /> Connection Points.
        </p>
      )}
      <LevelLine p={p} />
      <p className="text-sm text-ink-900" data-testid="unified-qualification-line">
        {line}
      </p>
      <OnHoldNote p={p} className="text-caption! text-ink-500!" />
      <p className={FINE} data-testid="split-unsettled">
        {fmt(p.unsettled)} Connection {p.unsettled === 1 ? 'Point' : 'Points'} not yet settled. Points settle monthly.
      </p>
    </Panel>
  )
}

/** Consolidated (Dec 5): the line where the supporter qualification journey was. */
export const SUPPORTER_RETIRED_LINE =
  "Supporters don't need to qualify. Your simulated earnings count from your first qualifying contribution, and nothing is shown as Locked."

/**
 * Panel 2 without the one-currency economy: the score toward the target, and each kind of earnings' own status.
 * Consolidated (Dec 5): supporter qualification is retired, so only the creator status stays, exactly as before.
 */
export function GoalsEligibilityPanel({ p, progress, consolidated = false }: { p: ConnectionProgress | null; progress: Enabled | null; consolidated?: boolean }) {
  const audiences = consolidated ? (['creator'] as const) : (['consumer', 'creator'] as const)
  return (
    <Panel id="split-eligibility-title" title={consolidated ? CREATOR_QUALIFY_TITLE : QUALIFY_TITLE} testId="split-eligibility-panel">
      {consolidated && (
        <p className="text-sm text-ink-900" data-testid="split-supporter-retired">
          {SUPPORTER_RETIRED_LINE}
        </p>
      )}
      {!consolidated && p && p.qualificationTarget > 0 && (
        <>
          <TargetTrack p={p} />
          <p className="text-sm text-ink-900">
            <TargetLine p={p} /> Connection Points.
          </p>
        </>
      )}
      {p && <LevelLine p={p} />}
      {progress ? (
        <ul className="grid gap-1.5">
          {audiences.map((a) => (
            <li key={a} className="flex flex-wrap items-center justify-between gap-2 text-sm text-ink-900" data-testid={`split-eligibility-${a}`}>
              <span>{ENTITLEMENT[a]}</span>
              <StatusPill status={progress[a].status} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-ink-900">Rewards eligibility isn't switched on yet. Your contributions are still recognized.</p>
      )}
      <p className={FINE}>
        {consolidated
          ? "Creator earnings are reviewed on their own. Nothing unlocks until Splitpost's review approves it."
          : "Each kind of earnings is reviewed on its own. Nothing unlocks until Splitpost's review approves it."}
      </p>
    </Panel>
  )
}

/** Cents as dollars; every dollar figure on this page is simulated. */
export function dollars(cents: number) {
  return `$${(cents / 100).toFixed(2)}`
}

/** The preview's Simulated label (.sim): apricot text on its tint. */
export function SimTag() {
  return (
    <span
      className="rounded-[4px] bg-spark-100 px-[5px] py-px font-sans font-extrabold uppercase leading-[1.4] tracking-[0.06em] text-spark-600"
      style={{ fontSize: 10 }}
      data-testid="sim-tag"
    >
      Simulated
    </span>
  )
}

function MoneyRow({ label, cents, testId }: { label: string; cents: number; testId?: string }) {
  return (
    <div className="flex justify-between gap-2 border-b border-dashed border-hairline py-1.5 text-sm text-ink-900" data-testid={testId}>
      <dt>{label}</dt>
      <dd className="font-bold tabular-nums">{dollars(cents)}</dd>
    </div>
  )
}

const REWARDS_NOTE = 'Points have no fixed cash value and nothing is paid during early access.'

/**
 * Panel 3 in the one-currency economy (the preview's Rewards): the settled
 * supporter rewards (locked, unlocked, on hold) and, apart, the creator
 * share (an estimate until the month closes). The heading carries the
 * Simulated label for every figure in it.
 */
export const EARNED_TITLE = "What you've earned"

/**
 * The founder's three distinctions (decision 5, Dec 1): Actual income,
 * Simulated earnings and, apart and collapsed, Potential monthly support.
 * Each is a named group; the rows keep their own sub-headings.
 */
export const ACTUAL_INCOME = 'Actual income'
export const SIMULATED_EARNINGS = 'Simulated earnings'
export const POTENTIAL_SUPPORT = 'Potential monthly support'

/** One kind of earnings, apart from the others: a small heading with its label (Actual, Simulated), then its rows. */
function EarnGroup({ title, tag, children, testId }: { title: string; tag: ReactNode; children: ReactNode; testId: string }) {
  return (
    <div className="grid gap-1.5 rounded-[14px] border border-hairline px-3 py-2.5" data-testid={testId}>
      <h3 className="flex flex-wrap items-center gap-1.5 text-meta font-bold text-ink-900">
        {title}
        {tag}
      </h3>
      {children}
    </div>
  )
}

/** A sub-row inside a group ("Paid to you", "Not settled yet", "Settled"). */
function EarnPart({ title, children, testId }: { title: string; children: ReactNode; testId: string }) {
  return (
    <div className="grid gap-1" data-testid={testId}>
      <h4 className="text-caption font-bold uppercase tracking-[0.04em] text-ink-500">{title}</h4>
      {children}
    </div>
  )
}

/**
 * Potential monthly support (decision 5): what members said they would be
 * willing to give each month (app_my_audience, the same non-binding
 * intentions the founder's views keep). Secondary and collapsed by default,
 * apart from income and earnings: an expression of interest is not money.
 * Nothing shows before the read exists or when it fails.
 */
export function PotentialSupportPanel({ audience }: { audience: Audience | null | undefined }) {
  if (!audience) return null
  // Every option members chose, custom amounts included (Package A), in amount order with "not sure" last.
  const rows = (Object.entries(audience.supportByChoice) as Array<[SupportChoice, number | undefined]>)
    .map(([value, n]) => ({ value, label: supportLabel(value), n: n ?? 0, amount: supportAmount(value) ?? Number.MAX_SAFE_INTEGER }))
    .filter((r) => r.n > 0 && (r.value === 'not_sure' || r.amount !== Number.MAX_SAFE_INTEGER))
    .sort((a, b) => a.amount - b.amount)
  const total = audience.supportIntentCount
  return (
    <details className="group rounded-[14px] border border-dashed border-sp-secondary bg-card px-3 py-1" data-testid="split-potential-support">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 [&::-webkit-details-marker]:hidden">
        <h3 className="flex flex-1 flex-wrap items-center gap-1.5 text-meta font-bold text-ink-900">
          {POTENTIAL_SUPPORT}
          <span className="rounded-full bg-sp-secondary-tint px-2 py-0.5 text-caption font-bold text-sp-secondary-text">Non-binding</span>
        </h3>
        <ChevronDown className="h-4 w-4 shrink-0 text-ink-500 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="grid gap-1.5 pb-2.5 pt-1">
        <p className="text-sm text-ink-800" data-testid="split-potential-support-note">
          Non-binding expressions of interest. Not earnings, a subscription, a commitment or a payment.
        </p>
        {total > 0 ? (
          <dl className="grid gap-1">
            <div className="flex justify-between gap-2 text-sm text-ink-900" data-testid="split-potential-support-total">
              <dt>People who said they would support you</dt>
              <dd className="font-bold tabular-nums">{fmt(total)}</dd>
            </div>
            {rows.map((r) => (
              <div key={r.value} className="flex justify-between gap-2 text-sm text-ink-700" data-testid={`split-potential-support-${r.value}`}>
                <dt>{r.label}</dt>
                <dd className="tabular-nums">{fmt(r.n)}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-sm text-ink-700" data-testid="split-potential-support-none">Nobody has said so yet.</p>
        )}
      </div>
    </details>
  )
}

/**
 * My Split's third answer in the one-currency economy (SP-UX-001 r2): what
 * you've earned, with Actual, Simulated and Settled kept apart. Actual: what
 * was paid (nothing, in the pilot). Simulated, not settled yet: the points
 * still to settle and the creator share estimate. Settled: the monthly
 * statements' simulated rewards (locked, unlocked, on hold). No value per
 * point, no conversion rate.
 */
export function UnifiedRewardsPanel({ p, creatorCents }: { p: ConnectionProgress; creatorCents: number | null }) {
  const nothing = p.settledLockedCents + p.settledUnlockedCents + p.onHoldCents === 0 && !creatorCents
  return (
    <Panel id="split-rewards-title" title={EARNED_TITLE} testId="split-rewards">
      <EarnGroup title={ACTUAL_INCOME} tag={<Tag>Actual</Tag>} testId="split-income-actual">
        <EarnPart title="Paid to you" testId="split-earned-actual">
          <p className="text-sm text-ink-900">Nothing paid. Nothing is paid out during the pilot.</p>
        </EarnPart>
      </EarnGroup>
      <EarnGroup title={SIMULATED_EARNINGS} tag={<SimTag />} testId="split-income-simulated">
        <EarnPart title="Not settled yet" testId="split-earned-simulated">
          <dl className="grid gap-2">
            <div className="flex justify-between gap-2 border-b border-dashed border-hairline py-1.5 text-sm text-ink-900" data-testid="split-unsettled-points">
              <dt>Connection Points waiting to settle</dt>
              <dd className="font-bold tabular-nums">{fmt(p.unsettled)}</dd>
            </div>
            {creatorCents !== null && <MoneyRow label="Creator share, estimated" cents={creatorCents} testId="split-rewards-creator-total" />}
          </dl>
        </EarnPart>
        <EarnPart title="Settled" testId="split-rewards-supporter">
          <dl className="grid gap-2">
            <MoneyRow label="Locked until you qualify" cents={p.settledLockedCents} testId="unified-locked" />
            <MoneyRow label="Unlocked" cents={p.settledUnlockedCents} testId="unified-unlocked" />
            <MoneyRow label="On hold" cents={p.onHoldCents} testId="unified-on-hold" />
          </dl>
        </EarnPart>
      </EarnGroup>
      <p className={FINE} data-testid="split-rewards-note">
        {nothing ? 'Nothing settled yet. ' : ''}Simulated supporter rewards, settled monthly
        {creatorCents !== null ? '; the creator share from ads shown with your posts is estimated until the month closes' : ''}. {REWARDS_NOTE}
      </p>
    </Panel>
  )
}

/** Panel 3 without the one-currency economy: each kind of earnings apart, and the estimate for reward-eligible points. */
export function GoalsRewardsPanel({
  progress,
  points,
  creatorCents,
  consolidated = false,
  supporterCents = null,
}: {
  progress: Enabled | null
  points: MyPoints | null | undefined
  creatorCents: number | null
  /** Consolidated (Dec 5): supporter earnings are one simulated figure, with no Locked or Unlocked state. */
  consolidated?: boolean
  /** app_points_balance's simulated earnings, once consolidated; null before it is applied. */
  supporterCents?: number | null
}) {
  const group = (a: 'consumer' | 'creator', e: EarningsByState) => {
    const who = a === 'consumer' ? 'Supporter' : 'Creator'
    return (
      <dl key={a} className="grid gap-2" data-testid={`split-rewards-${a}`}>
        <MoneyRow label={`${who}, locked`} cents={e.lockedCents} />
        <MoneyRow label={`${who}, unlocked`} cents={e.eligibleCents + e.settledCents} />
        <MoneyRow label={`${who}, on hold`} cents={e.pausedCents} />
      </dl>
    )
  }
  // Consolidated: the supporter's simulated earnings, the server's figure (the accumulated amount before it exists).
  const supporter = consolidated ? (supporterCents ?? (progress ? progress.earnings.consumer.accumulatedCents : null)) : null
  const supporterRow = supporter !== null && (
    <dl key="consumer" className="grid gap-2" data-testid="split-rewards-consumer" data-consolidated="true">
      <MoneyRow label="Supporter, simulated earnings" cents={supporter} testId="split-rewards-supporter-simulated" />
    </dl>
  )
  const total = progress ? (supporter ?? progress.earnings.consumer.accumulatedCents) + progress.earnings.creator.accumulatedCents : (supporter ?? 0)
  // Before the rewards functions exist there is nothing to show: no figure at all, never a $0.00 promise.
  const nothingToShow = !progress && !points && creatorCents === null && supporter === null
  return (
    <Panel id="split-rewards-title" title={EARNED_TITLE} testId="split-rewards">
      <EarnGroup title={ACTUAL_INCOME} tag={<Tag>Actual</Tag>} testId="split-income-actual">
        <EarnPart title="Paid to you" testId="split-earned-actual">
          <p className="text-sm text-ink-900">Nothing paid. Nothing is paid out during the pilot.</p>
        </EarnPart>
      </EarnGroup>
      <EarnGroup title={SIMULATED_EARNINGS} tag={<SimTag />} testId="split-income-simulated">
        <EarnPart title="Accumulated so far" testId="split-earned-simulated">
        {nothingToShow ? (
          <p className="text-sm text-ink-900" data-testid="split-rewards-off">
            Simulated rewards aren't switched on yet. Your contributions are still recognized.
          </p>
        ) : (
          <>
            {progress && [consolidated ? supporterRow : group('consumer', progress.earnings.consumer), group('creator', progress.earnings.creator)]}
            {!progress && supporterRow}
            {/* A creator share only where the server has one: never a $0.00 for a figure that isn't there. */}
            {!progress && creatorCents !== null && (
              <dl className="grid gap-2" data-testid="split-rewards-creator">
                <MoneyRow label="Creator share, estimated" cents={creatorCents} />
              </dl>
            )}
            {points && !consolidated && (
              <dl className="grid gap-2" data-testid="split-rewards-estimate">
                <MoneyRow label="Reward-eligible points, estimated" cents={points.simulatedValueCents} />
              </dl>
            )}
          </>
        )}
        </EarnPart>
      </EarnGroup>
      <p className={FINE} data-testid="split-rewards-note">
        {progress && total === 0 ? 'Nothing yet. Your split grows as you post and as you support the creators you value. ' : ''}
        {consolidated
          ? `Simulated earnings are a calculation, not money: nothing is paid, held or owed, and they can’t be redeemed. Supporter earnings count from your first qualifying contribution. ${MONTH_CUTOFF_LINE} `
          : 'Simulated amounts accumulated so far; estimates are fixed when the month closes. '}
        {REWARDS_NOTE}
      </p>
    </Panel>
  )
}

// ---------------------------------------------------------------------------
// The activity history (the preview's .ledger): plain labels, tags where the data allows.

const ACTION_ICON: Record<string, typeof Bookmark> = {
  like: Heart,
  save: Bookmark,
  meaningful_comment: MessageCircle,
  video_completion: PlayCircle,
  repost: Repeat2,
  external_share: Share2,
  original_post: PenLine,
  qualified_referral_recognition: UserPlus,
  qualified_referral: UserPlus,
  own_audience_referral: UserPlus,
}

/** "Today, 9:12", "Yesterday", "Mon" within the week, then "Nov 20", as in the preview. */
export function whenLabel(iso: string, now = new Date()): string {
  const d = new Date(iso)
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const days = Math.round((day(now) - day(d)) / 86_400_000)
  if (days <= 0) return `Today, ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M$/i, '')}`
  if (days === 1) return 'Yesterday'
  if (days < 7) return d.toLocaleDateString('en-US', { weekday: 'short' })
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

/** The member's points history, loaded once (30 at a time) and shared by the Recent panel and the list. */
export function usePointsHistory() {
  const api = useAppApi()
  const [rows, setRows] = useState<PointsEntry[] | undefined>(undefined)
  const [error, setError] = useState<unknown>(null)
  const [more, setMore] = useState(false)
  const [loadingOlder, setLoadingOlder] = useState(false)
  // UX-41: read again whenever the shared score moves, so the list agrees with the score at the top.
  const progress = useConnection()?.progress
  const score = progress?.score
  const today = progress?.today
  useEffect(() => {
    let live = true
    api.myPointsHistory().then(
      (r) => live && (setRows(r), setMore(r.length >= 30)),
      (e) => live && (setError(e), setRows([])),
    )
    return () => {
      live = false
    }
  }, [api, score, today])
  async function older() {
    if (!rows || rows.length === 0) return
    setLoadingOlder(true)
    try {
      const next = await api.myPointsHistory(rows[rows.length - 1].id)
      setRows([...rows, ...next])
      setMore(next.length >= 30)
    } catch (e) {
      setError(e)
    } finally {
      setLoadingOlder(false)
    }
  }
  return { rows, error, more, loadingOlder, older }
}

export type PointsHistory = ReturnType<typeof usePointsHistory>

export function ActivityHistory({ history }: { history: PointsHistory }) {
  const { rows, error, more, loadingOlder, older } = history
  // The legacy handover (20270116000000): no daily limits to speak of.
  const legacyRetired = useConnection()?.legacyRetired === true
  const [full, setFull] = useState(false)
  if (rows === undefined)
    return (
      <div className="grid" data-testid="points-history-loading">
        <span role="status" className="sr-only">
          Loading your history…
        </span>
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-2.5 border-b border-hairline py-2.5" aria-hidden="true">
            <Skeleton height={34} width={34} />
            <div className="flex-1 space-y-2">
              <Skeleton height={12} width="55%" />
              <Skeleton height={10} width="30%" />
            </div>
          </div>
        ))}
      </div>
    )
  if (rows.length === 0)
    return (
      <div
        className="grid justify-items-center gap-2 rounded-[18px] border border-dashed border-ink-200 p-[22px] text-center"
        data-testid="points-history-empty"
      >
        <h3 className="font-display text-base font-extrabold text-ink-900">Nothing here yet</h3>
        <p className="max-w-[34ch] text-sm text-ink-500">
          Your contributions will be listed here, newest first: thoughtful comments, saves, shares, videos you watch through and qualified referrals.
        </p>
        {error !== null && <p className="text-sm text-ink-500">{messageFor(error)}</p>}
      </div>
    )
  const shown = full ? rows : rows.slice(0, 5)
  return (
    <>
      <ul className="grid" data-testid="points-history">
        {shown.map((r) => {
          const Icon = ACTION_ICON[r.action] ?? Sparkles
          return (
            <li
              key={r.id}
              className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 border-b border-hairline py-2.5 text-sm text-ink-900"
              data-testid="points-entry"
            >
              <span className="grid size-[34px] place-items-center rounded-input bg-sp-secondary-tint text-brand-600" aria-hidden="true">
                <Icon className="size-[18px]" />
              </span>
              <div className="min-w-0">
                <div>
                  {actionLabel(r.action)}
                  {entryTags(r).map((t) => (
                    <span key={t} className="ml-1">
                      <Tag>{t}</Tag>
                    </span>
                  ))}
                </div>
                <div className="truncate text-meta text-ink-500">
                  {r.creator ? `${r.creator.displayName} · ` : ''}
                  {whenLabel(r.createdAt)}
                </div>
              </div>
              <span className={clsx('text-right font-bold tabular-nums', r.points < 0 && 'text-danger')}>
                {r.points > 0 ? `+${fmt(r.points)}` : fmt(r.points)}
              </span>
            </li>
          )
        })}
      </ul>
      <p className="pt-2.5 text-caption text-ink-500">
        {legacyRetired
          ? 'New posts from creators in your Clique that you read or watch earn points, once per post. Likes, posting, following and ad views earn no points.'
          : 'Likes, posting, following and ad views earn no points. Each action earns once, within your daily limits.'}
      </p>
      {!full && rows.length > 5 && (
        <button type="button" onClick={() => setFull(true)} className={clsx(buttonClass('secondary', 'sm'), 'mt-1')}>
          Show full history
        </button>
      )}
      {full && more && (
        <button type="button" disabled={loadingOlder} onClick={() => void older()} className={clsx(buttonClass('secondary', 'sm'), 'mt-1')}>
          {loadingOlder ? 'Loading…' : 'Show older'}
        </button>
      )}
      {error !== null && <p className="mt-2 text-meta text-ink-500">{messageFor(error)}</p>}
    </>
  )
}
