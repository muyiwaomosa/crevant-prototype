import clsx from 'clsx'
import { useCallback, useEffect, useId, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, HeartHandshake, Sparkles, Star, Trophy, Users } from 'lucide-react'
import { Spinner, Message } from '../public/auth/AuthUi'
import type { AppApi, ChampionsBoard, ChampionsCategory, ChampionsPeriod, ChampionsPeriodBoard, ChampionsScope, ChampionsWording } from './api'
import { useAppApi } from './AppApiContext'
import { useLoad } from './components'
import { clearLoadCache } from './loadCache'
import { BackButton } from './navigation'
import { useFeaturesState } from './onboarding'
import { AppNotFound } from './pages'
import { colourStyle, personStyle } from './v8/person'
import { useDesignV3On } from './designV2'
import { useAvatarUrl } from './avatars'
// v8 redesign (design_v3): the podium, the rows and the controls in the v8 colours (selectors gated on design_v3).
import './v8/split.css'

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
 *
 * Founder decisions (Dec 18, 2026; 20270129550000): other members' points
 * arrive rounded to the nearest 10 and show as approximate; the member's own
 * are exact. The board stays empty until the founder approves a privacy notice
 * version for the leaderboard and members accept it; the empty state then
 * explains, from the member's own choice only, how to take part.
 *
 * Leaderboard categories (founder decision Dec 18, 2026; 20270130100000): with
 * the period views, Overall, Top Creators and Top Supporters, the same opt-in
 * and safeguards in each. A member can be on both category boards; nobody
 * chooses a role. Referral points count on no board.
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

/**
 * Founder decision (Dec 18, 2026, Q4): the server rounds every other member's points to the nearest 10 CP and sends the
 * member's own exact. Shown as approximate ("≈ 1,230 CP", read as "about 1,230 Connection Points"); a rounded 0 reads
 * "Under 10 CP". The member's own row is exact.
 */
export function pointsText(points: number, exact: boolean): { visible: string; spoken: string } {
  if (exact) return { visible: `${fmt(points)} CP`, spoken: `${fmt(points)} Connection Points` }
  if (points <= 0) return { visible: 'Under 10 CP', spoken: 'under 10 Connection Points' }
  return { visible: `≈ ${fmt(points)} CP`, spoken: `about ${fmt(points)} Connection Points` }
}

/** A row's points: approximate for other members, exact for the member's own row. */
export function RowPoints({ points, exact, className }: { points: number; exact: boolean; className?: string }) {
  const t = pointsText(points, exact)
  return (
    <span className={clsx('whitespace-nowrap tabular-nums', className)} data-testid="champions-row-points" data-exact={exact ? 'true' : 'false'}>
      <span aria-hidden="true">{t.visible}</span>
      <span className="sr-only">{t.spoken}</span>
    </span>
  )
}

/** The founder-approved opt-in copy (Dec 18, 2026, Q7). */
export const SHOW_ME_LABEL = 'Show me on the Splitpost leaderboard'
export const SHOW_ME_DETAIL =
  'Let other members see your display name, ranking, approximate Connection Points and progress. Your private activity and Clique membership stay private. You can turn this off anytime.'
/**
 * The founder-approved opt-in wording of Dec 25, 2026 (premium redesign v8, 20270131400000), shown only when the server
 * reports it as current (so member Production keeps SHOW_ME_DETAIL until its release); turning it on then records it.
 */
export const CURRENT_OPT_IN_WORDING = '2026-12-25'
export const SHOW_ME_DETAIL_V8 =
  'Let other members see your display name, profile photo, main interest, ranking, approximate Connection Points and progress. Your private activity and Clique membership stay private. You can turn this off anytime.'
/** The founder-approved prompt for a member shown under the earlier wording (Dec 25, 2026). */
export const REOPT_IN_PROMPT = 'Turn on again to show your photo'

/** The opt-in wording the server reports (app_champions_opt_in), read again after each choice; null on member Production. */
export function useOptInWording(api: AppApi): { wording: ChampionsWording | null; refresh: () => Promise<void> } {
  const [wording, setWording] = useState<ChampionsWording | null>(null)
  const refresh = useCallback(async () => {
    if (!api.championsOptIn) return
    try {
      setWording(await api.championsOptIn())
    } catch {
      setWording(null)
    }
  }, [api])
  useEffect(() => {
    void refresh()
  }, [refresh])
  return { wording, refresh }
}

/** The opt-in text for what the server reports: the new wording only when it is current there. */
export function showMeDetail(w: ChampionsWording | null | undefined): string {
  return w?.optInWording === CURRENT_OPT_IN_WORDING ? SHOW_ME_DETAIL_V8 : SHOW_ME_DETAIL
}
/** The wording to record when turning it on: the current one when the server reports it, else none (the earlier call). */
export function optInWordingToRecord(w: ChampionsWording | null | undefined): string | undefined {
  return w?.optInWording === CURRENT_OPT_IN_WORDING ? CURRENT_OPT_IN_WORDING : undefined
}
/** Whether to offer REOPT_IN_PROMPT: shown, the new wording current on the server, and the member accepted an earlier one. */
export function needsReOptIn(w: (ChampionsWording & { showInChampions: boolean }) | null | undefined): boolean {
  return !!w && w.showInChampions && w.optInWording === CURRENT_OPT_IN_WORDING && w.myOptInWording !== CURRENT_OPT_IN_WORDING
}

/**
 * The empty board (gate not met, too few members, or My Clique under its minimum). Only the caller's own choice decides
 * which words show: never why any other member is missing.
 */
export function EmptyBoard({ joined, clique, when, category = 'overall' }: { joined: boolean; clique: boolean; when: string; category?: BoardCategory }) {
  const reason = !joined ? 'join' : clique ? 'clique' : 'few'
  const title = !joined
    ? 'Your place is waiting'
    : clique
      ? 'Your Clique board is on its way'
      : category === 'creators'
        ? 'Top Creators is warming up'
        : category === 'supporters'
          ? 'Top Supporters is warming up'
          : 'The board is warming up'
  const body = !joined
    ? `Turn on “${SHOW_ME_LABEL}” below, then earn Connection Points by viewing posts from your Clique and sharing posts worth a view. The board fills in as members join.`
    : clique
      ? 'My Clique ranks you with the creators in your own Clique who chose to appear. It shows once enough of them have joined. Keep earning Connection Points in the meantime.'
      : category === 'creators'
        ? `You’re in. Top Creators ${when} shows once enough creators have joined. Post for your Clique: you earn creator points when members engage with your posts and reactions.`
        : category === 'supporters'
          ? `You’re in. Top Supporters ${when} shows once enough members have joined. View and react to posts from creators in your Clique to earn supporter points.`
          : `You’re in. The ranking ${when} shows once enough members have joined. Keep earning Connection Points to start near the top.`
  const Icon = clique && joined ? Users : joined && category === 'creators' ? Star : joined && category === 'supporters' ? HeartHandshake : Trophy
  return (
    <div
      className="v8c-empty grid justify-items-center gap-2 rounded-card border border-card-edge bg-card px-5 py-6 text-center"
      data-testid="champions-empty"
      data-reason={reason}
      data-category={category}
    >
      <span className="grid size-12 place-items-center rounded-full bg-spark-100 text-spark-700" aria-hidden="true">
        <Icon className="size-6" />
      </span>
      <p className="font-display text-base font-extrabold text-ink-900">{title}</p>
      <p className="max-w-[34ch] text-meta leading-normal text-ink-600">{body}</p>
    </div>
  )
}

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

/**
 * The Community Champions entry on My Split (m06): only while the switch is on. With design_v3 (v8.2) the board is a
 * view of My Split of its own (ChampionsStandalone, the "Champions" tab at the top), so this card would repeat it.
 */
export function ChampionsEntry() {
  const on = useChampionsOn()
  const v3 = useDesignV3On()
  if (!on || v3) return null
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

/**
 * v8 redesign (design_v3): the page's head (Back on its own line, then the big Archivo title) and the period tabs as the
 * v8 segmented control. With design_v3 off, exactly today's head and tabs.
 */
function ChampionsHead({ v3, embedded = false }: { v3: boolean; embedded?: boolean }) {
  // The calmer look: inside My Split the tab names the board, so its title is for screen readers.
  if (v3 && embedded)
    return (
      <h1 className="sr-only" data-testid="v8-champions-head" data-embedded="true">
        Community Champions
      </h1>
    )
  return v3 ? (
    <div className="v8c-head" data-testid="v8-champions-head">
      <BackButton parent="/app/split" className="v8c-back" />
      <h1 className="v8-title v8c-title">Community Champions</h1>
    </div>
  ) : (
    <div className="-mx-1 flex items-center gap-1">
      <BackButton parent="/app/split" />
      <h1 className="font-display text-wordmark font-extrabold text-brand-900">Community Champions</h1>
    </div>
  )
}

/**
 * v8 (design_v3): the first three rows stand on a podium (2nd, 1st, 3rd: seafoam, saffron and coral pedestals) and the
 * rest follow as rows, all in the one list, so the order a screen reader hears, the places and the rounded points stay
 * the page's own. Off: no podium, today's rows.
 */
function rowLook(i: number, v3: boolean): { className?: string; place?: number } {
  if (!v3) return {}
  return i < 3 ? { className: 'v8c-row v8c-pod', place: i + 1 } : { className: 'v8c-row' }
}

/**
 * v8 (design_v3; founder decisions Dec 25, 2026, 20270131400000): a row's picture. The member's public profile photo,
 * signed through avatarLinks (the shared avatar cache), when the board sent their id (only for members who opted in
 * under the current wording), else their initials, as today. Decorative: the name says who.
 */
function ChampionFace({ v3, memberId, name, tint }: { v3: boolean; memberId?: string; name: string; tint: string }) {
  const className = clsx('grid size-[34px] shrink-0 place-items-center rounded-full font-display text-xs font-extrabold', tint, v3 && 'v8c-av')
  if (v3 && memberId) return <ChampionPhoto memberId={memberId} name={name} className={className} />
  return (
    <span aria-hidden="true" className={className}>
      {initials(name)}
    </span>
  )
}

function ChampionPhoto({ memberId, name, className }: { memberId: string; name: string; className: string }) {
  const url = useAvatarUrl(memberId)
  const [failed, setFailed] = useState<string | null>(null)
  const show = url && failed !== url ? url : null
  return (
    <span aria-hidden="true" className={clsx(className, show && 'v8c-av-photo')} data-testid="champions-row-face" data-photo={show ? 'true' : 'false'}>
      {show ? <img src={show} alt="" className="v8c-av-img" loading="lazy" decoding="async" onError={() => setFailed(show)} /> : initials(name)}
    </span>
  )
}

/** v8 (design_v3): the member's public interest, under the name, only when the board sent one. */
function ChampionInterest({ v3, interest }: { v3: boolean; interest?: string }) {
  if (!v3 || !interest) return null
  return (
    <span className="v8c-interest truncate" data-testid="champions-row-interest">
      {interest}
    </span>
  )
}

/**
 * v8, the calmer look: the first three on the podium, the member's own place, then everyone else in one quiet card. Two
 * ordered lists, the second counting on from the first.
 */
function ChampionRows({ count, row, me }: { count: number; row: (i: number) => ReactNode; me: ReactNode }) {
  const at = Array.from({ length: count }, (_, i) => i)
  return (
    <div className="v8c-board" data-testid="champions-list">
      <ol className="v8c-podium">{at.slice(0, 3).map(row)}</ol>
      {me}
      {count > 3 && (
        <ol className="v8c-list" start={4}>
          {at.slice(3).map(row)}
        </ol>
      )}
    </div>
  )
}

/** v8, the calmer look: the periods in plain words, as chips. */
const PERIOD_CHIP: Record<ChampionsScope, string> = { week: 'This week', month: 'This month', all: 'All time', clique: 'My Clique' }

/** The podium's pedestal (decorative: the place is said by the row's own number). */
function Pedestal({ show, position }: { show: boolean; position: number }) {
  if (!show) return null
  return (
    <span aria-hidden="true" className="v8c-ped" data-testid="v8-champions-pedestal">
      {position}
    </span>
  )
}

/** design_v3 (v8.2): My Split with its Champions view open. */
export const CHAMPIONS_VIEW_PATH = '/app/split?view=champions'

/**
 * v8.2 (founder, Dec 25: "the champions leaderboard to show as a standalone in My Split"): the full board as My
 * Split's own Champions view, design_v3 only, while community_champions is on and the read exists (the caller checks
 * useChampionsOn). The same board, opt-in with the founder-approved wording, "Turn on again to show your photo", the
 * empty states and privacy as /app/split/champions (never cached); only Back is left out.
 */
export function ChampionsStandalone() {
  // One read of the switches, so the board never draws today's view first and then the periods.
  const f = useFeaturesState()
  if (f === undefined) return <Spinner label="Loading Community Champions…" />
  return f?.championsPeriods === true ? <ChampionsPeriodsView embedded /> : <ChampionsView embedded />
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

/** The leaderboard categories (founder decision Dec 18, 2026). Overall is today's board. */
export type BoardCategory = 'overall' | ChampionsCategory
export const CATEGORIES: Array<{ id: BoardCategory; label: string; lede: string; points: string; none: string }> = [
  { id: 'overall', label: 'Overall', lede: 'Ranked by verified Connection Points earned', points: 'verified points', none: 'No verified points' },
  {
    id: 'creators',
    label: 'Top Creators',
    lede: 'Ranked by creator points: what members earn when their Clique engages with their posts and reactions,',
    points: 'creator points',
    none: 'No creator points',
  },
  {
    id: 'supporters',
    label: 'Top Supporters',
    lede: 'Ranked by supporter points: what members earn engaging with creators in their Clique,',
    points: 'supporter points',
    none: 'No supporter points',
  },
]
const CATEGORY_ICON = { overall: Trophy, creators: Star, supporters: HeartHandshake } as const

/**
 * One view of the board in a category: Overall reads exactly as before (readPeriodBoard); Top Creators and Top Supporters
 * read app_champions_category for Weekly, Monthly or All-time. null where the category is unavailable (the function
 * missing or the switch off), so the page offers Overall only.
 */
export async function readCategoryBoard(api: AppApi, scope: ChampionsScope, category: BoardCategory): Promise<PeriodBoardAnswer | null> {
  if (category === 'overall') return readPeriodBoard(api, scope)
  if (scope === 'clique' || !api.championsCategory) return null
  const board = await api.championsCategory(scope, category)
  return board ? { board, fallback: false } : null
}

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

function usePeriodBoard(scope: ChampionsScope, category: BoardCategory) {
  const api = useAppApi()
  return useLoad<PeriodBoardAnswer | null>(() => readCategoryBoard(api, scope, category), [api, scope, category], {
    cacheKey: `${CHAMPIONS_CACHE_PREFIX}:p:${category}:${scope}`,
    cache: false,
  })
}

/**
 * Overall | Top Creators | Top Supporters: a segmented control (tabs) above the period tabs. Arrow keys move between
 * them; only the selected one is in the tab order.
 */
function CategoryTabs({ value, onChange, panelId, v3 = false }: { value: BoardCategory; onChange: (c: BoardCategory) => void; panelId: string; v3?: boolean }) {
  function onKey(e: React.KeyboardEvent<HTMLDivElement>) {
    const i = CATEGORIES.findIndex((c) => c.id === value)
    const n = e.key === 'ArrowRight' ? (i + 1) % CATEGORIES.length : e.key === 'ArrowLeft' ? (i + CATEGORIES.length - 1) % CATEGORIES.length : -1
    if (n < 0) return
    e.preventDefault()
    onChange(CATEGORIES[n].id)
    ;(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[n] as HTMLButtonElement | undefined)?.focus()
  }
  return (
    <div role="tablist" aria-label="Leaderboard" onKeyDown={onKey} className={clsx('grid grid-cols-3 gap-1.5', v3 && 'v8c-cats')} data-testid="champions-categories">
      {CATEGORIES.map((c) => {
        const Icon = CATEGORY_ICON[c.id]
        const on = value === c.id
        return (
          <button
            key={c.id}
            id={`${panelId}-tab-${c.id}`}
            role="tab"
            type="button"
            aria-selected={on}
            aria-controls={panelId}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(c.id)}
            data-category={c.id}
            className={clsx(
              'flex min-h-[52px] flex-col items-center justify-center gap-0.5 rounded-[16px] border px-1 py-1.5 text-meta font-semibold leading-tight transition-colors motion-reduce:transition-none',
              'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500',
              on ? 'border-brand-600 bg-brand-600 text-white shadow-sm' : 'border-card-edge bg-card text-ink-700 hover:bg-ink-50',
            )}
          >
            <Icon className={clsx('size-[18px]', on ? 'text-white' : 'text-brand-600')} aria-hidden="true" />
            <span>{c.label}</span>
          </button>
        )
      })}
    </div>
  )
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

function ChampionsPeriodsView({ embedded = false }: { embedded?: boolean }) {
  const api = useAppApi()
  const [scope, setScope] = useState<ChampionsScope>('week')
  const [category, setCategory] = useState<BoardCategory>('overall')
  // Set once a category board is unavailable here (the function missing, or the switch off): Overall only from then on.
  const [categoriesUnavailable, setCategoriesUnavailable] = useState(false)
  const { data, error, loading, reload, setData } = usePeriodBoard(scope, category)
  const v3 = useDesignV3On()
  const panelId = useId()
  const [busy, setBusy] = useState(false)
  const optIn = useOptInWording(api)
  const [saveError, setSaveError] = useState<unknown>(null)
  // My Clique is offered once the period board answered (never on the fallback).
  const [periodsLive, setPeriodsLive] = useState(false)
  useEffect(() => {
    if (data && !data.fallback) setPeriodsLive(true)
  }, [data])
  // Also true in the very render the period board first answers, before the effect above runs.
  const live = periodsLive || (data != null && !data.fallback)
  const categoriesOn = live && !categoriesUnavailable && typeof api.championsCategory === 'function'
  // My Clique ranks on Overall only.
  const scopes = live ? SCOPES.filter((x) => x.id !== 'clique' || category === 'overall') : SCOPES.filter((x) => x.id !== 'clique')
  const p = SCOPES.find((x) => x.id === scope)!
  const cat = CATEGORIES.find((x) => x.id === category)!
  const board = data?.board ?? null
  useEffect(() => {
    if (category !== 'overall' && !loading && !error && data === null) {
      setCategoriesUnavailable(true)
      setCategory('overall')
    }
  }, [category, loading, error, data])

  function chooseCategory(c: BoardCategory) {
    setCategory(c)
    if (c !== 'overall' && scope === 'clique') setScope('week')
  }

  async function toggle() {
    if (!data || !api.setShowInChampions) return
    const next = !data.board.showInChampions
    setBusy(true)
    setSaveError(null)
    try {
      const wording = next ? optInWordingToRecord(optIn.wording) : undefined
      await (wording ? api.setShowInChampions(next, wording) : api.setShowInChampions(next))
      clearChampionsCache()
      if (!next) setData({ ...data, board: { ...data.board, showInChampions: false, me: null } })
      await Promise.all([reload(), optIn.refresh()])
    } catch (e) {
      setSaveError(e)
    } finally {
      setBusy(false)
    }
  }

  async function reOptIn() {
    if (!data || !api.setShowInChampions) return
    setBusy(true)
    setSaveError(null)
    try {
      await api.setShowInChampions(true, CURRENT_OPT_IN_WORDING)
      clearChampionsCache()
      await Promise.all([reload(), optIn.refresh()])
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

  type Board = NonNullable<typeof board>
  const lede = (
        <p className={clsx('text-meta leading-normal text-ink-600', v3 && 'v8c-lede')} data-testid="champions-lede">
          {cat.lede} {p.when}. Recognition only, no prizes.
        </p>
  )
  const me = (board: Board) => (
            <div className={clsx('flex items-center gap-3 rounded-[18px] bg-brand-50 px-3.5 py-3 text-brand-900', v3 && 'v8c-me')} data-testid="champions-me">
              <span className="min-w-10 font-display text-xl font-extrabold">{board.showInChampions && board.me ? `#${fmt(board.me.position)}` : '—'}</span>
              <span className="grid flex-1 gap-0.5">
                <span className="text-body font-semibold">{board.showInChampions ? 'You' : 'You’re hidden from rankings'}</span>
                <span className="text-meta text-ink-700">
                  {!board.showInChampions
                    ? 'Your points still count for you. Only the public list skips you.'
                    : board.me
                      ? `${fmt(board.me.points)} ${cat.points} ${p.sub}`
                      : `${cat.none} ${p.sub} yet`}
                </span>
              </span>
              {board.showInChampions && board.me && <Movement movement={board.me.movement} since={p.since} testId="champions-me-movement" />}
            </div>
  )
  const rising = (board: Board) =>
    board.rising.length > 0 && (
  <p className={clsx('flex items-start gap-2 rounded-[18px] bg-spark-50 px-3.5 py-2.5 text-meta text-ink-800', v3 && 'v8c-rising')} data-testid="champions-rising">
    <Sparkles className="mt-0.5 size-4 shrink-0 text-spark-700" aria-hidden="true" />
    <span>
      <b className="font-semibold">Rising {p.sub}:</b> {board.rising.map((r) => `${r.displayName} (up ${fmt(r.gained)})`).join(', ')}
    </span>
  </p>
)
  const row = (r: Board['rows'][number], i: number) => {
                  const look = rowLook(i, v3)
                  return (
                    <li key={r.position} className={clsx('flex min-h-[54px] items-center gap-3 px-3.5', i > 0 && 'border-t border-card-edge', look.className)} data-place={look.place} style={v3 ? (r.memberId ? personStyle(r.memberId) : colourStyle(i)) : undefined}>
                      <span className={clsx('w-[26px] font-display text-body font-extrabold', r.position <= 3 ? 'text-brand-600' : 'text-muted', v3 && 'v8c-rank')}>{r.position}</span>
                      <ChampionFace v3={v3} memberId={r.memberId} name={r.displayName} tint={TINTS[i % 4]} />
                      <span className={clsx('grid min-w-0 flex-1', v3 && 'v8c-name')}>
                        <span className="truncate text-body font-semibold text-ink-900">{r.displayName}</span>
                        <ChampionInterest v3={v3} interest={r.interest} />
                        {r.rising && (
                          <span className="text-caption font-semibold text-spark-700" data-testid="champions-row-rising">
                            Rising
                          </span>
                        )}
                      </span>
                      <Movement movement={r.movement} since={p.since} />
                      <RowPoints
                        points={r.points}
                        exact={board!.showInChampions && board!.me?.position === r.position}
                        className={clsx('text-sm font-semibold text-brand-900', v3 && 'v8c-pts')}
                      />
                      <Pedestal show={look.place !== undefined} position={r.position} />
                    </li>
                  )
                }

  return (
    <div className={clsx('grid gap-3', v3 && 'v8-champs')} data-testid="champions-page" data-periods="true">
      <ChampionsHead v3={v3} embedded={embedded} />
      {!v3 && categoriesOn && <CategoryTabs value={category} onChange={chooseCategory} panelId={panelId} />}
      <div role="tablist" aria-label="Ranking period" onKeyDown={onKey} className={v3 ? 'v8c-periods' : 'flex gap-1 rounded-full bg-ink-100 p-1'} data-testid="champions-periods">
        {scopes.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={scope === t.id}
            tabIndex={scope === t.id ? 0 : -1}
            onClick={() => setScope(t.id)}
            className={
              v3
                ? undefined
                : clsx(
                    'min-h-[38px] flex-1 whitespace-nowrap rounded-full px-1 text-meta font-semibold transition-colors motion-reduce:transition-none sm:text-sm',
                    scope === t.id ? 'bg-card text-brand-900 shadow-sm' : 'text-ink-600 hover:text-ink-900',
                  )
            }
          >
            {v3 ? PERIOD_CHIP[t.id] : t.label}
          </button>
        ))}
      </div>
      {v3 && categoriesOn && <CategoryTabs value={category} onChange={chooseCategory} panelId={panelId} v3 />}
      <div
        id={panelId}
        className="grid gap-3"
        {...(categoriesOn ? { role: 'tabpanel', 'aria-labelledby': `${panelId}-tab-${category}` } : {})}
        data-testid="champions-board"
        data-category={category}
      >
        {!v3 && lede}
        {error ? (
          <Message tone="error">We couldn’t load the ranking. Please try again.</Message>
        ) : loading && !data ? (
          <Spinner label="Loading the ranking…" />
        ) : board ? (
          <>
            {!v3 && me(board)}
            {!v3 && rising(board)}
            {board.rows.length > 0 ? (
              v3 ? (
                <ChampionRows count={board.rows.length} row={(i) => row(board.rows[i], i)} me={me(board)} />
              ) : (
                <ol className="overflow-hidden rounded-card border border-card-edge bg-card" data-testid="champions-list">
                  {board.rows.map(row)}
                </ol>
              )
            ) : (
              <>
                {v3 && me(board)}
                <EmptyBoard joined={board.showInChampions} clique={scope === 'clique'} when={p.when} category={category} />
              </>
            )}
            {v3 && rising(board)}
            {v3 && lede}
            <ShowToggle show={board.showInChampions} wording={optIn.wording} disabled={busy || !api.setShowInChampions} onToggle={() => void toggle()} onReOptIn={() => void reOptIn()} />
            {saveError ? <Message tone="error">Your choice wasn’t saved. Please try again.</Message> : null}
          </>
        ) : category !== 'overall' ? (
          <Spinner label="Loading the ranking…" />
        ) : (
          <Message tone="error">Community Champions isn’t available right now.</Message>
        )}
      </div>
      <HowRankings periods={live} categories={categoriesOn} />
    </div>
  )
}

function ChampionsView({ embedded = false }: { embedded?: boolean }) {
  const api = useAppApi()
  const [period, setPeriod] = useState<ChampionsPeriod>('week')
  const { data, error, loading, reload, setData } = useBoard(period)
  const v3 = useDesignV3On()
  const [busy, setBusy] = useState(false)
  const optIn = useOptInWording(api)
  const [saveError, setSaveError] = useState<unknown>(null)
  const p = PERIODS.find((x) => x.id === period)!

  async function toggle() {
    if (!data || !api.setShowInChampions) return
    const next = !data.showInChampions
    setBusy(true)
    setSaveError(null)
    try {
      const wording = next ? optInWordingToRecord(optIn.wording) : undefined
      await (wording ? api.setShowInChampions(next, wording) : api.setShowInChampions(next))
      // The choice is committed: nothing kept from before may show, and the next read reflects it.
      clearChampionsCache()
      if (!next) setData({ ...data, showInChampions: false, me: null })
      await Promise.all([reload(), optIn.refresh()])
    } catch (e) {
      setSaveError(e)
    } finally {
      setBusy(false)
    }
  }

  async function reOptIn() {
    if (!data || !api.setShowInChampions) return
    setBusy(true)
    setSaveError(null)
    try {
      await api.setShowInChampions(true, CURRENT_OPT_IN_WORDING)
      clearChampionsCache()
      await Promise.all([reload(), optIn.refresh()])
    } catch (e) {
      setSaveError(e)
    } finally {
      setBusy(false)
    }
  }

  type Board = NonNullable<typeof data>
  const me = (data: Board) => (
          <div className={clsx('flex items-center gap-3 rounded-[18px] bg-brand-50 px-3.5 py-3 text-brand-900', v3 && 'v8c-me')} data-testid="champions-me">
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
  )
  const row = (r: Board['rows'][number], i: number) => {
                const look = rowLook(i, v3)
                return (
                  <li key={r.position} className={clsx('flex min-h-[54px] items-center gap-3 px-3.5', i > 0 && 'border-t border-card-edge', look.className)} data-place={look.place} style={v3 ? (r.memberId ? personStyle(r.memberId) : colourStyle(i)) : undefined}>
                    <span className={clsx('w-[26px] font-display text-body font-extrabold', r.position <= 3 ? 'text-brand-600' : 'text-muted', v3 && 'v8c-rank')}>{r.position}</span>
                    <ChampionFace v3={v3} memberId={r.memberId} name={r.displayName} tint={TINTS[i % 4]} />
                    {v3 ? (
                      <span className="v8c-name grid min-w-0 flex-1">
                        <span className="truncate text-body font-semibold text-ink-900">{r.displayName}</span>
                        <ChampionInterest v3={v3} interest={r.interest} />
                      </span>
                    ) : (
                      <span className="min-w-0 flex-1 truncate text-body font-semibold text-ink-900">{r.displayName}</span>
                    )}
                    <RowPoints points={r.points} exact={data!.showInChampions && data!.me?.position === r.position} className={clsx('text-sm font-semibold text-brand-900', v3 && 'v8c-pts')} />
                    <Pedestal show={look.place !== undefined} position={r.position} />
                  </li>
                )
              }

  return (
    <div className={clsx('grid gap-3', v3 && 'v8-champs')} data-testid="champions-page">
      <ChampionsHead v3={v3} embedded={embedded} />
      <div role="tablist" aria-label="Ranking period" className={v3 ? 'v8c-periods' : 'flex gap-1 rounded-full bg-ink-100 p-1'} data-testid="champions-periods">
        {PERIODS.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={period === t.id}
            onClick={() => setPeriod(t.id)}
            className={
              v3
                ? undefined
                : clsx('min-h-[38px] flex-1 rounded-full text-sm font-semibold transition-colors motion-reduce:transition-none', period === t.id ? 'bg-white text-brand-900 shadow-sm' : 'text-ink-600 hover:text-ink-900')
            }
          >
            {v3 ? PERIOD_CHIP[t.id] : t.label}
          </button>
        ))}
      </div>
      <p className={clsx('text-meta leading-normal text-ink-600', v3 && 'v8c-lede')}>Ranked by verified Connection Points earned {p.when}. Recognition only, no prizes.</p>
      {error ? (
        <Message tone="error">We couldn’t load the ranking. Please try again.</Message>
      ) : loading && !data ? (
        <Spinner label="Loading the ranking…" />
      ) : data ? (
        <>
          {!v3 && me(data)}
          {data.rows.length > 0 ? (
            v3 ? (
              <ChampionRows count={data.rows.length} row={(i) => row(data.rows[i], i)} me={me(data)} />
            ) : (
              <ol className="overflow-hidden rounded-card border border-card-edge bg-card" data-testid="champions-list">
                {data.rows.map(row)}
              </ol>
            )
          ) : (
            <>
              {v3 && me(data)}
              <EmptyBoard joined={data.showInChampions} clique={false} when={p.when} />
            </>
          )}
          <ShowToggle show={data.showInChampions} wording={optIn.wording} disabled={busy || !api.setShowInChampions} onToggle={() => void toggle()} onReOptIn={() => void reOptIn()} />
          {saveError ? <Message tone="error">Your choice wasn’t saved. Please try again.</Message> : null}
        </>
      ) : (
        <Message tone="error">Community Champions isn’t available right now.</Message>
      )}
      <HowRankings />
    </div>
  )
}

/**
 * The member's own choice to appear (the same switch and the founder-approved copy in both boards). The copy is the
 * wording the server reports as current (showMeDetail); a member shown under an earlier wording is offered
 * REOPT_IN_PROMPT, which records the current one.
 */
function ShowToggle({
  show,
  wording,
  disabled,
  onToggle,
  onReOptIn,
}: {
  show: boolean
  wording?: ChampionsWording | null
  disabled: boolean
  onToggle: () => void
  onReOptIn?: () => void
}) {
  const labelId = useId()
  const reOpt = !!onReOptIn && needsReOptIn(wording ? { ...wording, showInChampions: show } : null)
  return (
    <div className="v8c-show flex items-center gap-3 rounded-[18px] border border-card-edge bg-card px-3.5 py-3">
      <span className="grid flex-1 gap-0.5">
        <span id={labelId} className="text-body font-semibold text-ink-900">
          {SHOW_ME_LABEL}
        </span>
        <span className="text-meta leading-snug text-muted" data-testid="champions-show-detail">
          {showMeDetail(wording)}
        </span>
        {reOpt && (
          <button
            type="button"
            disabled={disabled}
            onClick={onReOptIn}
            className="justify-self-start text-meta font-semibold text-brand-600 underline-offset-2 hover:underline disabled:opacity-60"
            data-testid="champions-reoptin"
          >
            {REOPT_IN_PROMPT}
          </button>
        )}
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
          'v8c-switch',
        )}
        data-testid="champions-show"
      >
        <span className="size-6 rounded-full bg-white shadow-sm" />
      </button>
    </div>
  )
}

/** "How rankings work", folded. With the period views, two more lines say how movement and My Clique work. */
function HowRankings({ periods = false, categories = false }: { periods?: boolean; categories?: boolean }) {
  const [how, setHow] = useState(false)
  const howId = useId()
  return (
    <>
      <button
        type="button"
        aria-expanded={how}
        aria-controls={howId}
        onClick={() => setHow((x) => !x)}
        className="v8c-how-toggle flex min-h-11 items-center justify-between px-1 text-sm font-semibold text-brand-600"
        data-testid="champions-how-toggle"
      >
        How rankings work
        <ChevronDown className={clsx('size-[18px] transition-transform motion-reduce:transition-none', how && 'rotate-180')} aria-hidden="true" />
      </button>
      {how && (
        <ul id={howId} className="v8c-how grid list-disc gap-1.5 pl-[18px] text-meta leading-normal text-ink-700" data-testid="champions-how">
          {/* Founder decision (Dec 18): referral points count on no board; weekly Boosts are removed in the revised model, so
              the copy names neither. */}
          <li data-testid="champions-counts">
            Counts: confirmed Clique points from qualified views, creator points once they are live, and feedback recognition points once issued.
          </li>
          <li>Referral points never count on any board, so nobody can tell who you invited. They still count in your own balance.</li>
          <li>
            Doesn’t count: points waiting for review, unverified, reversed or fraudulent points, and points from earlier rule versions. Sample, test and team accounts never
            appear.
          </li>
          <li>Counting recognition points here doesn’t make them redeemable. They stay under Recognized.</li>
          <li>Weekly runs Monday to Sunday, Toronto time. Monthly runs by calendar month.</li>
          <li>Accounts under review for unusual activity are held back until the review ends.</li>
          <li>Members who switch this off are skipped, and the ranks close up.</li>
          <li>Other members’ points are shown rounded to the nearest 10 (≈). Your own are exact. Places always use the exact points.</li>
          {periods && <li>Movement compares your place with the previous week or month. Rising marks members who climbed the most.</li>}
          {periods && <li>My Clique ranks you with the creators in your own Clique only, and only those who chose to appear.</li>}
          {categories && (
            <li>
              Overall combines every counted point. Top Creators counts the points you earn when members engage with your posts and reactions. Top Supporters counts the points
              you earn engaging with creators in your Clique. You can appear on both, and one choice covers every board.
            </li>
          )}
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
  const v3 = useDesignV3On()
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
              <RowPoints points={r.points} exact={board.showInChampions && board.me?.position === r.position} className="text-ink-700" />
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
      <Link to={v3 ? CHAMPIONS_VIEW_PATH : '/app/split/champions'} className="inline-flex min-h-10 items-center gap-1 justify-self-start text-sm font-semibold text-brand-600 hover:underline" data-testid="split-alongside-link">
        {board.showInChampions ? 'See Community Champions' : 'See the board'}
        <ChevronRight className="size-4" aria-hidden="true" />
      </Link>
    </section>
  )
}
