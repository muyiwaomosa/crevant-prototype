import clsx from 'clsx'
import { useEffect, useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Sparkles, Trophy } from 'lucide-react'
import { Spinner, Message } from '../public/auth/AuthUi'
import type { AppApi, ChampionsBoard, ChampionsPeriod, ChampionsPeriodBoard, ChampionsScope } from './api'
import { useAppApi } from './AppApiContext'
import { useLoad } from './components'
import { clearLoadCache } from './loadCache'
import { BackButton } from './navigation'
import { useFeaturesState } from './onboarding'
import { AppNotFound } from './pages'

/**
 * SP-UX-002 v1.3, stream S7 (04-TECHNICAL-IMPACT §9; pack §3; baseline m06,
 * m07, d06): Community Champions, reached from My Split. Rendered only while
 * the community_champions switch is on (app_features; absent means off).
 *
 * Privacy (amendment P1, AC-7.3-P7): the ranking is never cached. Every load
 * bypasses the short-lived list cache (useLoad with cache: false), the cache is
 * cleared under 'champions' on opt-out, block and unblock, and the server marks
 * each answer Cache-Control: no-store. The server applies the member's choice
 * and blocks on every read, so what shows here is always the current state.
 */

/** Cleared on opt-out, block and unblock (nothing is stored under it today: every Champions load uses cache: false). */
export const CHAMPIONS_CACHE_PREFIX = 'champions'
export function clearChampionsCache() {
  clearLoadCache(CHAMPIONS_CACHE_PREFIX)
}

const PERIODS: Array<{ id: ChampionsPeriod; label: string; when: string; sub: string }> = [
  { id: 'week', label: 'Weekly', when: 'this week', sub: 'this week' },
  { id: 'month', label: 'Monthly', when: 'this month', sub: 'this month' },
  { id: 'all', label: 'All-time', when: 'since launch', sub: 'in total' },
]

/** The baseline's four avatar tints, in turn. */
const TINTS = ['bg-brand-50 text-brand-700', 'bg-sp-secondary-tint text-sp-secondary-text', 'bg-spark-50 text-spark-700', 'bg-ink-50 text-ink-700']

const fmt = (n: number) => n.toLocaleString('en-CA')
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase()

/** Whether Community Champions is on here (undefined while loading). */
export function useChampionsOn(): boolean | undefined {
  const api = useAppApi()
  const f = useFeaturesState()
  if (f === undefined) return undefined
  return f?.communityChampions === true && typeof api.champions === 'function'
}

/** One period's ranking, always read fresh from the server. */
function useBoard(period: ChampionsPeriod) {
  const api = useAppApi()
  return useLoad<ChampionsBoard | null>(
    () => (api.champions ? api.champions(period) : Promise.resolve(null)),
    [api, period],
    // Never cached (P1): an opt-out or a block shows on the next read, without a reload.
    { cacheKey: `${CHAMPIONS_CACHE_PREFIX}:${period}`, cache: false },
  )
}

/** The Community Champions entry on My Split (m06): only while the switch is on. */
export function ChampionsEntry() {
  const on = useChampionsOn()
  if (!on) return null
  return <ChampionsEntryCard />
}

function ChampionsEntryCard() {
  const { data } = useBoard('week')
  const teaser = data?.showInChampions && data.me ? `You’re #${fmt(data.me.position)} this week` : 'See who’s helping the community most'
  return (
    <Link
      to="/app/split/champions"
      className="flex items-center gap-3 rounded-card border border-card-edge bg-card p-3.5 text-left transition-colors hover:bg-ink-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500"
      data-testid="split-champions-entry"
    >
      <span className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-spark-100 text-spark-700" aria-hidden="true">
        <Trophy className="size-[22px]" />
      </span>
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="text-body font-semibold text-ink-900">Community Champions</span>
        <span className="text-meta text-muted" data-testid="split-champions-teaser">
          {teaser}
        </span>
      </span>
      <ChevronRight className="size-[18px] shrink-0 text-ink-400" aria-hidden="true" />
    </Link>
  )
}

/** /app/split/champions (m07, d06). With champions_periods on, the four views with movement (SP-PRODUCT-005 005D). */
export function ChampionsPage() {
  const api = useAppApi()
  // One read of the switches for both answers, so the page never draws today's board first and then the periods.
  const f = useFeaturesState()
  const on = f === undefined ? undefined : f?.communityChampions === true && typeof api.champions === 'function'
  const periods = f?.championsPeriods === true
  if (on === undefined) return <Spinner label="Loading Community Champions…" />
  if (!on) return <AppNotFound />
  return periods ? <ChampionsPeriodsView /> : <ChampionsView />
}

// ---------------------------------------------------------------------------
// SP-PRODUCT-005 005D (champions_periods): Weekly (default), Monthly, All-time and My Clique, the member's own place
// and movement, and the members rising. Read from app_champions_period; where it is missing (or answers
// not_available) the board falls back to today's app_champions for the same period and My Clique is not offered.
// Still opt-in (the same switch), prize-free and never cached; no money anywhere.

const SCOPES: Array<{ id: ChampionsScope; label: string; when: string; sub: string; since: string }> = [
  { id: 'week', label: 'Weekly', when: 'this week', sub: 'this week', since: 'since last week' },
  { id: 'month', label: 'Monthly', when: 'this month', sub: 'this month', since: 'since last month' },
  { id: 'all', label: 'All-time', when: 'since launch', sub: 'in total', since: 'recently' },
  { id: 'clique', label: 'My Clique', when: 'in your Clique this week', sub: 'this week', since: 'since last week' },
]

export type PeriodBoardAnswer = { board: ChampionsPeriodBoard; fallback: boolean }

/** Today's board in the period shape (no movement, nobody marked rising). */
export function fromTodayBoard(b: ChampionsBoard): ChampionsPeriodBoard {
  return {
    scope: b.period,
    showInChampions: b.showInChampions,
    me: b.me ? { ...b.me, movement: null } : null,
    rows: b.rows.map((r) => ({ ...r, movement: null, rising: false })),
    rising: [],
  }
}

/** One view of the board: app_champions_period, else today's app_champions for the same period (null for My Clique). */
export async function readPeriodBoard(api: AppApi, scope: ChampionsScope): Promise<PeriodBoardAnswer | null> {
  const board = api.championsPeriod ? await api.championsPeriod(scope) : null
  if (board) return { board, fallback: false }
  if (scope === 'clique' || !api.champions) return null
  const today = await api.champions(scope)
  return today ? { board: fromTodayBoard(today), fallback: true } : null
}

function usePeriodBoard(scope: ChampionsScope) {
  const api = useAppApi()
  return useLoad<PeriodBoardAnswer | null>(() => readPeriodBoard(api, scope), [api, scope], { cacheKey: `${CHAMPIONS_CACHE_PREFIX}:p:${scope}`, cache: false })
}

/** Places moved, in words and an arrow (the words are what a screen reader hears). */
export function Movement({ movement, since, testId }: { movement: number | null; since: string; testId?: string }) {
  if (movement === null) return null
  if (movement === 0)
    return (
      <span className="text-caption text-muted" data-testid={testId} data-movement="0">
        No change<span className="sr-only"> {since}</span>
      </span>
    )
  const up = movement > 0
  const n = Math.abs(movement)
  return (
    <span className={clsx('inline-flex items-center gap-0.5 text-caption font-semibold', up ? 'text-success' : 'text-ink-500')} data-testid={testId} data-movement={movement}>
      {up ? <ArrowUp className="size-3" aria-hidden="true" /> : <ArrowDown className="size-3" aria-hidden="true" />}
      <span aria-hidden="true">{fmt(n)}</span>
      <span className="sr-only">
        {up ? 'Up' : 'Down'} {fmt(n)} {n === 1 ? 'place' : 'places'} {since}
      </span>
    </span>
  )
}

function ChampionsPeriodsView() {
  const api = useAppApi()
  const [scope, setScope] = useState<ChampionsScope>('week')
  const { data, error, loading, reload, setData } = usePeriodBoard(scope)
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState<unknown>(null)
  // My Clique is offered once the period board answered (never on the fallback).
  const [periodsLive, setPeriodsLive] = useState(false)
  useEffect(() => {
    if (data && !data.fallback) setPeriodsLive(true)
  }, [data])
  // Also true in the very render the period board first answers, before the effect above runs.
  const live = periodsLive || (data != null && !data.fallback)
  const scopes = live ? SCOPES : SCOPES.filter((x) => x.id !== 'clique')
  const p = SCOPES.find((x) => x.id === scope)!
  const board = data?.board ?? null

  async function toggle() {
    if (!data || !api.setShowInChampions) return
    const next = !data.board.showInChampions
    setBusy(true)
    setSaveError(null)
    try {
      await api.setShowInChampions(next)
      clearChampionsCache()
      if (!next) setData({ ...data, board: { ...data.board, showInChampions: false, me: null } })
      await reload()
    } catch (e) {
      setSaveError(e)
    } finally {
      setBusy(false)
    }
  }

  function onKey(e: React.KeyboardEvent<HTMLDivElement>) {
    const i = scopes.findIndex((t) => t.id === scope)
    const n = e.key === 'ArrowRight' ? (i + 1) % scopes.length : e.key === 'ArrowLeft' ? (i + scopes.length - 1) % scopes.length : -1
    if (n < 0) return
    e.preventDefault()
    setScope(scopes[n].id)
  }

  return (
    <div className="grid gap-3" data-testid="champions-page" data-periods="true">
      <div className="-mx-1 flex items-center gap-1">
        <BackButton parent="/app/split" />
        <h1 className="font-display text-wordmark font-extrabold text-brand-900">Community Champions</h1>
      </div>
      <div role="tablist" aria-label="Ranking period" onKeyDown={onKey} className="flex gap-1 rounded-full bg-ink-100 p-1" data-testid="champions-periods">
        {scopes.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={scope === t.id}
            tabIndex={scope === t.id ? 0 : -1}
            onClick={() => setScope(t.id)}
            className={clsx(
              'min-h-[38px] flex-1 whitespace-nowrap rounded-full px-1 text-meta font-semibold transition-colors motion-reduce:transition-none sm:text-sm',
              scope === t.id ? 'bg-card text-brand-900 shadow-sm' : 'text-ink-600 hover:text-ink-900',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      <p className="text-meta leading-normal text-ink-600">Ranked by verified Connection Points earned {p.when}. Recognition only, no prizes.</p>
      {error ? (
        <Message tone="error">We couldn’t load the ranking. Please try again.</Message>
      ) : loading && !data ? (
        <Spinner label="Loading the ranking…" />
      ) : board ? (
        <>
          <div className="flex items-center gap-3 rounded-[18px] bg-brand-50 px-3.5 py-3 text-brand-900" data-testid="champions-me">
            <span className="min-w-10 font-display text-xl font-extrabold">{board.showInChampions && board.me ? `#${fmt(board.me.position)}` : '—'}</span>
            <span className="grid flex-1 gap-0.5">
              <span className="text-body font-semibold">{board.showInChampions ? 'You' : 'You’re hidden from rankings'}</span>
              <span className="text-meta text-ink-700">
                {!board.showInChampions
                  ? 'Your points still count for you. Only the public list skips you.'
                  : board.me
                    ? `${fmt(board.me.points)} verified points ${p.sub}`
                    : `No verified points ${p.sub} yet`}
              </span>
            </span>
            {board.showInChampions && board.me && <Movement movement={board.me.movement} since={p.since} testId="champions-me-movement" />}
          </div>
          {board.rising.length > 0 && (
            <p className="flex items-start gap-2 rounded-[18px] bg-spark-50 px-3.5 py-2.5 text-meta text-ink-800" data-testid="champions-rising">
              <Sparkles className="mt-0.5 size-4 shrink-0 text-spark-700" aria-hidden="true" />
              <span>
                <b className="font-semibold">Rising {p.sub}:</b> {board.rising.map((r) => `${r.displayName} (up ${fmt(r.gained)})`).join(', ')}
              </span>
            </p>
          )}
          {board.rows.length > 0 ? (
            <ol className="overflow-hidden rounded-card border border-card-edge bg-card" data-testid="champions-list">
              {board.rows.map((r, i) => (
                <li key={r.position} className={clsx('flex min-h-[54px] items-center gap-3 px-3.5', i > 0 && 'border-t border-card-edge')}>
                  <span className={clsx('w-[26px] font-display text-body font-extrabold', r.position <= 3 ? 'text-brand-600' : 'text-muted')}>{r.position}</span>
                  <span aria-hidden="true" className={clsx('grid size-[34px] shrink-0 place-items-center rounded-full font-display text-xs font-extrabold', TINTS[i % 4])}>
                    {initials(r.displayName)}
                  </span>
                  <span className="grid min-w-0 flex-1">
                    <span className="truncate text-body font-semibold text-ink-900">{r.displayName}</span>
                    {r.rising && (
                      <span className="text-caption font-semibold text-spark-700" data-testid="champions-row-rising">
                        Rising
                      </span>
                    )}
                  </span>
                  <Movement movement={r.movement} since={p.since} />
                  <span className="text-sm font-semibold tabular-nums text-brand-900">{fmt(r.points)}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="rounded-card border border-card-edge bg-card px-3.5 py-4 text-meta text-ink-600" data-testid="champions-empty">
              No one is ranked {p.when} yet.
            </p>
          )}
          <ShowToggle show={board.showInChampions} disabled={busy || !api.setShowInChampions} onToggle={() => void toggle()} periods={live} />
          {saveError ? <Message tone="error">Your choice wasn’t saved. Please try again.</Message> : null}
        </>
      ) : (
        <Message tone="error">Community Champions isn’t available right now.</Message>
      )}
      <HowRankings periods={live} />
    </div>
  )
}

function ChampionsView() {
  const api = useAppApi()
  const [period, setPeriod] = useState<ChampionsPeriod>('week')
  const { data, error, loading, reload, setData } = useBoard(period)
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState<unknown>(null)
  const p = PERIODS.find((x) => x.id === period)!

  async function toggle() {
    if (!data || !api.setShowInChampions) return
    const next = !data.showInChampions
    setBusy(true)
    setSaveError(null)
    try {
      await api.setShowInChampions(next)
      // The choice is committed: nothing kept from before may show, and the next read reflects it.
      clearChampionsCache()
      if (!next) setData({ ...data, showInChampions: false, me: null })
      await reload()
    } catch (e) {
      setSaveError(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid gap-3" data-testid="champions-page">
      <div className="-mx-1 flex items-center gap-1">
        <BackButton parent="/app/split" />
        <h1 className="font-display text-wordmark font-extrabold text-brand-900">Community Champions</h1>
      </div>
      <div role="tablist" aria-label="Ranking period" className="flex gap-1 rounded-full bg-ink-100 p-1" data-testid="champions-periods">
        {PERIODS.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={period === t.id}
            onClick={() => setPeriod(t.id)}
            className={clsx(
              'min-h-[38px] flex-1 rounded-full text-sm font-semibold transition-colors motion-reduce:transition-none',
              period === t.id ? 'bg-white text-brand-900 shadow-sm' : 'text-ink-600 hover:text-ink-900',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      <p className="text-meta leading-normal text-ink-600">Ranked by verified Connection Points earned {p.when}. Recognition only, no prizes.</p>
      {error ? (
        <Message tone="error">We couldn’t load the ranking. Please try again.</Message>
      ) : loading && !data ? (
        <Spinner label="Loading the ranking…" />
      ) : data ? (
        <>
          <div className="flex items-center gap-3 rounded-[18px] bg-brand-50 px-3.5 py-3 text-brand-900" data-testid="champions-me">
            <span className="min-w-10 font-display text-xl font-extrabold">{data.showInChampions && data.me ? `#${fmt(data.me.position)}` : '—'}</span>
            <span className="grid flex-1 gap-0.5">
              <span className="text-body font-semibold">{data.showInChampions ? 'You' : 'You’re hidden from rankings'}</span>
              <span className="text-meta text-ink-700">
                {!data.showInChampions
                  ? 'Your points still count for you. Only the public list skips you.'
                  : data.me
                    ? `${fmt(data.me.points)} verified points ${p.sub}`
                    : `No verified points ${p.sub} yet`}
              </span>
            </span>
          </div>
          {data.rows.length > 0 ? (
            <ol className="overflow-hidden rounded-card border border-card-edge bg-card" data-testid="champions-list">
              {data.rows.map((r, i) => (
                <li key={r.position} className={clsx('flex min-h-[54px] items-center gap-3 px-3.5', i > 0 && 'border-t border-card-edge')}>
                  <span className={clsx('w-[26px] font-display text-body font-extrabold', r.position <= 3 ? 'text-brand-600' : 'text-muted')}>{r.position}</span>
                  <span aria-hidden="true" className={clsx('grid size-[34px] shrink-0 place-items-center rounded-full font-display text-xs font-extrabold', TINTS[i % 4])}>
                    {initials(r.displayName)}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-body font-semibold text-ink-900">{r.displayName}</span>
                  <span className="text-sm font-semibold text-brand-900">{fmt(r.points)}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="rounded-card border border-card-edge bg-card px-3.5 py-4 text-meta text-ink-600" data-testid="champions-empty">
              No one is ranked {p.when} yet.
            </p>
          )}
          <ShowToggle show={data.showInChampions} disabled={busy || !api.setShowInChampions} onToggle={() => void toggle()} />
          {saveError ? <Message tone="error">Your choice wasn’t saved. Please try again.</Message> : null}
        </>
      ) : (
        <Message tone="error">Community Champions isn’t available right now.</Message>
      )}
      <HowRankings />
    </div>
  )
}

/** The member's own choice to appear (the same switch in both boards). */
function ShowToggle({ show, disabled, onToggle, periods = false }: { show: boolean; disabled: boolean; onToggle: () => void; periods?: boolean }) {
  const labelId = useId()
  return (
    <div className="flex items-center gap-3 rounded-[18px] border border-card-edge bg-card px-3.5 py-3">
      <span className="grid flex-1 gap-0.5">
        <span id={labelId} className="text-body font-semibold text-ink-900">
          Show me in Community Champions
        </span>
        {/* COPY PENDING FOUNDER APPROVAL (LEADERBOARD-PRIVACY-ASSESSMENT.md Q7): with the period views, what other members see. */}
        <span className="text-meta leading-snug text-muted" data-testid="champions-show-detail">
          {periods
            ? 'Other members see your display name, your position, your points and how your position changes. Turn this off any time.'
            : 'Only your display name and points are shown. Turn this off any time.'}
        </span>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={show}
        aria-labelledby={labelId}
        disabled={disabled}
        onClick={onToggle}
        className={clsx(
          'flex h-[30px] w-[50px] shrink-0 rounded-full p-[3px] transition-colors disabled:opacity-60 motion-reduce:transition-none',
          show ? 'justify-end bg-brand-600' : 'justify-start bg-ink-300',
        )}
        data-testid="champions-show"
      >
        <span className="size-6 rounded-full bg-white shadow-sm" />
      </button>
    </div>
  )
}

/** "How rankings work", folded. With the period views, two more lines say how movement and My Clique work. */
function HowRankings({ periods = false }: { periods?: boolean }) {
  const [how, setHow] = useState(false)
  const howId = useId()
  return (
    <>
      <button
        type="button"
        aria-expanded={how}
        aria-controls={howId}
        onClick={() => setHow((x) => !x)}
        className="flex min-h-11 items-center justify-between px-1 text-sm font-semibold text-brand-600"
        data-testid="champions-how-toggle"
      >
        How rankings work
        <ChevronDown className={clsx('size-[18px] transition-transform motion-reduce:transition-none', how && 'rotate-180')} aria-hidden="true" />
      </button>
      {how && (
        <ul id={howId} className="grid list-disc gap-1.5 pl-[18px] text-meta leading-normal text-ink-700" data-testid="champions-how">
          <li>Counts: confirmed Clique points from qualified views, eligible confirmed Boost points, approved referral points, and feedback recognition points once issued.</li>
          <li>
            Doesn’t count: points waiting for review, unverified, reversed or fraudulent points, and points from earlier rule versions. Sample, test and team accounts never
            appear.
          </li>
          <li>Counting recognition points here doesn’t make them redeemable. They stay under Recognized.</li>
          <li>Weekly runs Monday to Sunday, Toronto time. Monthly runs by calendar month.</li>
          <li>Accounts under review for unusual activity are held back until the review ends.</li>
          <li>Members who switch this off are skipped, and the ranks close up.</li>
          {periods && <li>Movement compares your place with the previous week or month. Rising marks members who climbed the most.</li>}
          {/* COPY PENDING FOUNDER APPROVAL (LEADERBOARD-PRIVACY-ASSESSMENT.md Q1, option A, the most private): My Clique never lists other fans. */}
          {periods && <li>My Clique ranks you with the creators in your own Clique only, and only those who chose to appear.</li>}
        </ul>
      )}
    </>
  )
}

/**
 * SP-PRODUCT-005 005D: "Who is progressing alongside me?" on the My Split journey. This week's board in brief: the
 * member's own place and movement (only while they chose to appear), the top three and the members rising, and one
 * quiet link to the board. Only while community_champions is on; nothing at all otherwise. Never cached.
 */
export function ChampionsAlongside() {
  const api = useAppApi()
  // Read the switches once, here, and hand them down: a second read in the card starts out unknown, which would fetch
  // (and briefly show) the old board before switching to the period board.
  const f = useFeaturesState()
  const on = f?.communityChampions === true && typeof api.champions === 'function'
  const periods = f?.championsPeriods === true
  if (!on) return null
  return <AlongsideCard periods={periods} />
}

function AlongsideCard({ periods }: { periods: boolean }) {
  const api = useAppApi()
  const { data } = useLoad<PeriodBoardAnswer | null>(
    async () => {
      if (periods) return readPeriodBoard(api, 'week')
      const today = api.champions ? await api.champions('week') : null
      return today ? { board: fromTodayBoard(today), fallback: true } : null
    },
    [api, periods],
    { cacheKey: `${CHAMPIONS_CACHE_PREFIX}:alongside:${periods}`, cache: false },
  )
  const board = data?.board
  if (!board) return null
  const top = board.rows.slice(0, 3)
  return (
    <section aria-labelledby="split-alongside-title" className="grid gap-2.5 rounded-[18px] border border-hairline bg-card p-3.5" data-testid="split-alongside">
      <div className="flex items-center justify-between gap-2">
        <h2 id="split-alongside-title" className="font-display text-base font-extrabold leading-snug tracking-[-0.01em] text-ink-900">
          Progressing alongside you
        </h2>
        <span className="text-caption text-muted">This week</span>
      </div>
      <p className="flex flex-wrap items-center gap-x-2 text-meta text-ink-700" data-testid="split-alongside-me">
        {board.showInChampions && board.me ? (
          <>
            <span>
              You’re <b className="font-semibold text-ink-900">#{fmt(board.me.position)}</b> with {fmt(board.me.points)} verified points
            </span>
            <Movement movement={board.me.movement} since="since last week" testId="split-alongside-movement" />
          </>
        ) : board.showInChampions ? (
          'No verified points this week yet.'
        ) : (
          'You’re not on the board. Joining is your choice and there are no prizes.'
        )}
      </p>
      {top.length > 0 && (
        <ol className="m-0 grid list-none gap-1.5 p-0" data-testid="split-alongside-top">
          {top.map((r, i) => (
            <li key={r.position} className="flex items-center gap-2.5 text-meta">
              <span className="w-4 font-display font-extrabold text-brand-600">{r.position}</span>
              <span aria-hidden="true" className={clsx('grid size-7 shrink-0 place-items-center rounded-full font-display text-micro font-extrabold', TINTS[i % 4])}>
                {initials(r.displayName)}
              </span>
              <span className="min-w-0 flex-1 truncate font-semibold text-ink-900">{r.displayName}</span>
              <span className="tabular-nums text-ink-700">{fmt(r.points)}</span>
            </li>
          ))}
        </ol>
      )}
      {board.rising.length > 0 && (
        <p className="m-0 flex items-center gap-1.5 text-meta text-ink-700" data-testid="split-alongside-rising">
          <Sparkles className="size-4 shrink-0 text-spark-700" aria-hidden="true" />
          <span>
            Rising: {board.rising.map((r) => `${r.displayName} (up ${fmt(r.gained)})`).join(', ')}
          </span>
        </p>
      )}
      <Link to="/app/split/champions" className="inline-flex min-h-10 items-center gap-1 justify-self-start text-sm font-semibold text-brand-600 hover:underline" data-testid="split-alongside-link">
        {board.showInChampions ? 'See Community Champions' : 'See the board'}
        <ChevronRight className="size-4" aria-hidden="true" />
      </Link>
    </section>
  )
}
