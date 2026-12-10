import clsx from 'clsx'
import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, ChevronRight, Trophy } from 'lucide-react'
import { Spinner, Message } from '../public/auth/AuthUi'
import type { ChampionsBoard, ChampionsPeriod } from './api'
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

/** /app/split/champions (m07, d06). */
export function ChampionsPage() {
  const on = useChampionsOn()
  if (on === undefined) return <Spinner label="Loading Community Champions…" />
  if (!on) return <AppNotFound />
  return <ChampionsView />
}

function ChampionsView() {
  const api = useAppApi()
  const [period, setPeriod] = useState<ChampionsPeriod>('week')
  const { data, error, loading, reload, setData } = useBoard(period)
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState<unknown>(null)
  const [how, setHow] = useState(false)
  const labelId = useId()
  const howId = useId()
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
          <div className="flex items-center gap-3 rounded-[18px] border border-card-edge bg-card px-3.5 py-3">
            <span className="grid flex-1 gap-0.5">
              <span id={labelId} className="text-body font-semibold text-ink-900">
                Show me in Community Champions
              </span>
              <span className="text-meta leading-snug text-muted">Only your display name and points are shown. Turn this off any time.</span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={data.showInChampions}
              aria-labelledby={labelId}
              disabled={busy || !api.setShowInChampions}
              onClick={() => void toggle()}
              className={clsx(
                'flex h-[30px] w-[50px] shrink-0 rounded-full p-[3px] transition-colors disabled:opacity-60 motion-reduce:transition-none',
                data.showInChampions ? 'justify-end bg-brand-600' : 'justify-start bg-ink-300',
              )}
              data-testid="champions-show"
            >
              <span className="size-6 rounded-full bg-white shadow-sm" />
            </button>
          </div>
          {saveError ? <Message tone="error">Your choice wasn’t saved. Please try again.</Message> : null}
        </>
      ) : (
        <Message tone="error">Community Champions isn’t available right now.</Message>
      )}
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
          <li>Sample, test and team accounts never appear.</li>
          <li>Accounts under review for unusual activity are held back until the review ends.</li>
          <li>Members who switch this off are skipped, and the ranks close up.</li>
        </ul>
      )}
    </div>
  )
}
