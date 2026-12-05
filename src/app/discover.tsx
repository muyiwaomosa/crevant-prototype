import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Link, useLocation, useNavigationType, useSearchParams } from 'react-router-dom'
import { Compass, Hash, Search, Users } from 'lucide-react'
import { EmptyState, SkeletonCard, buttonClass } from '../components/ui'
import { Message } from '../public/auth/AuthUi'
import { hueFor, type AppApi, type DiscoverEmptyReason, type DiscoverForYou, type DiscoverMember, type Post, type RankedDiscoverPost, type TieredPost, type Topic } from './api'
import { useAppApi } from './AppApiContext'
import { ErrorNote, MemberAvatarLink, PostItem } from './components'
import { PersonSummary } from './profileDetails'
import { useTopicList } from './content'
import { DiscoverGoalHint } from './journey'
import { useFeaturesState } from './onboarding'
import { PhotoThumb } from './media'
import { VideoThumb } from './video'
import { formatDuration } from './videoPrep'
import { excerpt } from './tiles'
import { SESSION_STORAGE_PREFIX, registerSessionCache } from './sessionCaches'
import { OUTSIDE_INTERESTS_LABEL, creatorsToDiscover, forYouTiers, isActivityReason, matchingTopics, searchPostsWithTopics } from './discoverSearch'

/**
 * Discover (SP-DESIGN-001: "find new value"), value and intent based
 * (20261203000000). One layout (SP-UX-003): the header, the search box and
 * three compact tabs, always in the same place; switching tabs or searching
 * changes only the results below. The tab is kept in the URL (?face=) so Back
 * and links work. Nothing about a search or a topic choice is stored.
 *
 * A search shows the open tab's kind of result only (SP-GAM-002 section 10),
 * and switching tabs keeps it: For you finds posts (by their words or their
 * topic, every eligible post of a topic the words name), People finds
 * members, Topics finds topics and their posts.
 *
 * Each tab has one purpose and nothing from the others (UX-004-02):
 *  * For you: posts only, recommended by the server from the member's
 *    interests (relevance, recency and fair creator rotation; no popularity),
 *    each with why it is shown. Without interests: recent posts from across
 *    Splitpost, with a prompt to choose interests.
 *  * People: members to follow, those not followed yet first. No topics:
 *    a link from a topic (?interest=) narrows the list, said in one line.
 *  * Topics: the topics, and the chosen topic's posts (?topic=).
 *
 * Home stays relationship driven (people you follow); Discover stays
 * interest driven (people you don't follow yet).
 */
const TABS = [
  { key: 'for-you', label: 'For you', purpose: 'Discover content that matches your interests.' },
  { key: 'creators', label: 'People', purpose: 'People to follow. Those who share your interests come first.' },
  { key: 'content', label: 'Topics', purpose: 'Choose a topic to see its latest posts.' },
] as const
type TabKey = (typeof TABS)[number]['key']

export function DiscoverPage() {
  const api = useAppApi()
  const topics = useTopicList()
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState('')
  const [submitted, setSubmitted] = useState('')
  const requested = params.get('face')
  const tab: TabKey = TABS.some((t) => t.key === requested) ? (requested as TabKey) : 'for-you'
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])
  /** Opens a tab. A tab chosen by the member keeps the search (its results, for that tab); a link into a topic starts afresh. */
  function choose(key: TabKey, focus = false, extra?: Record<string, string>, keepSearch = false) {
    if (!keepSearch) {
      setSubmitted('')
      setQuery('')
    }
    const p = new URLSearchParams(params)
    for (const k of ['browse', 'topic', 'interest']) p.delete(k)
    if (key === 'for-you') p.delete('face')
    else p.set('face', key)
    for (const [k, v] of Object.entries(extra ?? {})) p.set(k, v)
    setParams(p, { replace: true })
    if (focus) tabRefs.current[TABS.findIndex((t) => t.key === key)]?.focus()
  }
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const i = TABS.findIndex((t) => t.key === tab)
    const to = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : null
    if (to === null) return
    e.preventDefault()
    choose(TABS[(to + TABS.length) % TABS.length].key, true, undefined, true)
  }
  function search(e: FormEvent) {
    e.preventDefault()
    setSubmitted(query.trim())
  }
  function clear() {
    setQuery('')
    setSubmitted('')
  }
  const openTopic = (slug: string) => choose('content', false, { topic: slug })
  return (
    <>
      {/* The approved preview's .view-head: the title, and what the open tab is for, 16px from the edge (the column gives 12). */}
      <div className="mb-2 grid gap-1 px-1">
        <h1 className="font-display text-title-lg font-extrabold leading-[1.05] tracking-[-0.01em] text-ink-900">Discover</h1>
        <p className="text-body text-sp-muted" data-testid="discover-purpose">
          {TABS.find((t) => t.key === tab)?.purpose}
        </p>
      </div>
      {/* The preview's .tabs: pills, the open one filled with ink; scrolls to the column's edge, the first pill 16px in. */}
      <div role="tablist" aria-label="Discover views" onKeyDown={onKeyDown} className="no-scrollbar -mx-3 flex gap-1.5 relative overflow-x-auto px-4 py-2" data-testid="discover-tabs">
        {TABS.map((t, i) => (
          <button
            key={t.key}
            ref={(el) => {
              tabRefs.current[i] = el
            }}
            type="button"
            role="tab"
            id={`discover-tab-${t.key}`}
            aria-selected={tab === t.key}
            aria-controls="discover-panel"
            tabIndex={tab === t.key ? 0 : -1}
            onClick={() => choose(t.key, false, undefined, true)}
            className={`relative min-h-[34px] shrink-0 whitespace-nowrap rounded-full border px-3.5 py-[7px] text-sm font-semibold transition-colors duration-150 ease-out before:absolute before:-inset-y-1 before:inset-x-0 before:content-[''] ${
              tab === t.key ? 'border-ink-900 bg-ink-900 text-paper' : 'border-ink-200 bg-transparent text-ink-900 hover:bg-card'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {/* Search (an approved feature the preview shows only as a pill): the same pill language, kept open so it is always one step away. */}
      <form onSubmit={search} role="search" className="mb-3 mt-1 flex gap-2">
        <label htmlFor="discover-search" className="sr-only">
          Search people, posts and topics
        </label>
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-sp-muted" aria-hidden="true" />
          <input
            id="discover-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="People, posts or topics"
            className="block h-10 w-full rounded-full border border-ink-200 bg-card pl-10 pr-4 text-base text-ink-900 outline-none placeholder:text-sp-muted focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
          />
        </div>
        <button type="submit" className="min-h-10 rounded-full bg-sp-secondary-tint px-4 text-sm font-semibold text-brand-600 transition-colors duration-150 ease-out hover:bg-sp-secondary/40">
          Search
        </button>
      </form>
      <div id="discover-panel" role="tabpanel" aria-labelledby={`discover-tab-${tab}`}>
        {submitted ? (
          <SearchResults
            key={tab}
            tab={tab}
            query={submitted}
            topics={topics}
            onClear={clear}
            onTopic={openTopic}
            onTab={(key) => choose(key, false, undefined, true)}
            api={api}
          />
        ) : (
          <>
            {tab === 'creators' ? (
              <Creators topics={topics} />
            ) : tab === 'content' ? (
              <ByTopic onTopic={openTopic} />
            ) : (
              <ForYou onBrowseTopics={() => choose('content')} />
            )}
          </>
        )}
      </div>
    </>
  )
}

function useAsync<T>(load: () => Promise<T>, deps: unknown[], initial?: T) {
  const [data, setData] = useState<T | undefined>(initial)
  const [error, setError] = useState<unknown>(null)
  const [attempt, setAttempt] = useState(0)
  // A starting value (For you on Back) is shown as it is: nothing is fetched until a retry.
  const skip = useRef(initial !== undefined)
  useEffect(() => {
    if (skip.current) {
      skip.current = false
      return
    }
    let live = true
    setData(undefined)
    setError(null)
    load().then(
      (d) => live && setData(d),
      (e) => live && setError(e),
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, attempt])
  return {
    data,
    error,
    setData,
    /** Refreshes in place (after a follow): what is shown stays until the new data is in. */
    reload: () => load().then(setData, setError),
    /** Starts again after an error, showing the loading state. */
    retry: () => setAttempt((n) => n + 1),
  }
}

function Loading({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="text-sm text-ink-600" data-testid="discover-loading">
      {children}
    </p>
  )
}

function Failed({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div className="space-y-2" data-testid="discover-error">
      <ErrorNote error={error} />
      <button type="button" onClick={onRetry} className={buttonClass('secondary', 'sm')}>
        Try again
      </button>
    </div>
  )
}

/** The preview's spark: eight short rays. */
function ReasonSpark() {
  return (
    <svg viewBox="0 0 24 24" className="size-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6" />
    </svg>
  )
}

function PostResults({ posts, empty, onOpen }: { posts: Post[]; empty: ReactNode; onOpen?: () => void }) {
  if (posts.length === 0) return <>{empty}</>
  return (
    <ul className="space-y-3" onClickCapture={(e) => onOpen && (e.target as HTMLElement).closest('a') && onOpen()}>
      {posts.map((p) => (
        <li key={p.id}>
          {/* Why you're seeing this, from the server's own rule (no invented signal). */}
          {p.reason && (
            <p className="mb-2 flex items-center gap-1.5 px-1 text-caption text-sp-muted" data-testid="discover-reason">
              <ReasonSpark /> <span>{p.reason}</span>
              {/* SP-UX-002 M6: a post chosen from the member's own activity says where to change that. */}
              {isActivityReason(p.reason) && (
                <Link to="/app/settings/discover" className="font-semibold text-brand-700 underline underline-offset-2" data-testid="discover-reason-why">
                  Why am I seeing this?
                </Link>
              )}
            </p>
          )}
          <PostItem post={p} />
        </li>
      ))}
    </ul>
  )
}

/**
 * For you. While the goal_discover switch is on (SP-MVP-EXT-001 FR-01,
 * 16-DISCOVER-RANKING.md), the intentional ranking with the server's
 * explanation for each post; otherwise (also while the switches load, and
 * whenever the ranking is unavailable) today's For you, unchanged.
 */
function ForYou({ onBrowseTopics }: { onBrowseTopics: () => void }) {
  const api = useAppApi()
  const features = useFeaturesState()
  // The switches load once per page load (usually already in): until then, today's first frame, fetching nothing.
  if (features === undefined)
    return (
      <div data-testid="for-you">
        <DiscoverGoalHint />
        <PostsLoading label="Finding posts for you…" />
      </div>
    )
  if (features?.goalDiscover === true && api.discoverForYou) return <RankedForYou onBrowseTopics={onBrowseTopics} />
  return <TieredForYou onBrowseTopics={onBrowseTopics} />
}

/**
 * For you as the intentional ranking (FR-01): the posts in the server's order,
 * each carrying its explanation ("Because you're into Leadership") to the
 * tile's name and the post page. No ranking happens here. Without
 * declarations the server answers in fallback mode (today's Discover with
 * today's reasons), said with a prompt to choose interests. Missing function
 * or the switch turned off since: today's For you.
 */
function RankedForYou({ onBrowseTopics }: { onBrowseTopics: () => void }) {
  const api = useAppApi()
  const location = useLocation()
  const back = useNavigationType() === 'POP'
  const scrollKey = `${SESSION_STORAGE_PREFIX}discover.scroll.${location.key}`
  const [cached] = useState(() => (back ? cachedRanked(api) : undefined))
  const feed = useAsync(
    async () => {
      const data = (await api.discoverForYou?.()) ?? null
      rememberRanked(api, data)
      return data
    },
    [api],
    cached,
  )
  const restored = useRef(false)
  useLayoutEffect(() => {
    if (restored.current || cached === undefined) return
    restored.current = true
    const y = readScroll(scrollKey)
    if (y !== null) {
      try {
        window.scrollTo(0, y)
      } catch {
        /* scrolling is a nicety */
      }
    }
  }, [cached, scrollKey])
  const keepPlace = () => writeScroll(scrollKey, window.scrollY)
  if (feed.data === null || (feed.data && !feed.data.available)) return <TieredForYou onBrowseTopics={onBrowseTopics} />
  const posts = feed.data ? feed.data.items.map(asTile) : null
  const fallback = feed.data?.mode === 'fallback'
  return (
    <div data-testid="for-you" data-version="ranked" data-mode={feed.data?.mode ?? ''}>
      <DiscoverGoalHint />
      {feed.error !== null && <Failed error={feed.error} onRetry={feed.retry} />}
      {feed.data === undefined && feed.error === null && <PostsLoading label="Finding posts for you…" />}
      {posts && fallback && posts.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-card bg-brand-50 px-4 py-3 text-meta text-brand-800 ring-1 ring-brand-100" data-testid="for-you-fallback">
          <span className="min-w-0 flex-1">These are recent posts from across Splitpost. Choose your interests and For you starts from what matters to you.</span>
          <Link to="/app/profile?edit=1" className={buttonClass('secondary', 'sm')}>
            Choose your interests
          </Link>
        </div>
      )}
      {posts && posts.length === 0 && (
        <div data-testid="for-you-empty" data-reason="">
          <EmptyState
            icon={<Compass className="size-7" />}
            title="Nothing new for you yet"
            body="No recent posts from people you don’t follow match what you chose yet. Browse a topic, or add more interests."
            action={
              <button type="button" onClick={onBrowseTopics} className={buttonClass('primary')}>
                Browse topics
              </button>
            }
          />
        </div>
      )}
      {posts && posts.length > 0 && <PostGrid posts={posts} onOpen={keepPlace} />}
      {feed.data && (
        <p className="mt-4 px-1 text-meta text-ink-600" data-testid="for-you-choices">
          {!fallback && 'Picked from what you chose, never from likes, views or points. '}
          <Link to="/app/settings/discover" className="font-semibold text-brand-700 underline underline-offset-2">
            Your Discover choices
          </Link>
        </p>
      )}
    </div>
  )
}

/** A ranked item as a grid tile: the server's explanation is the reason the tile and the post page show. */
function asTile(p: RankedDiscoverPost): TieredPost {
  return { ...p, reason: p.explanation.text || p.reason }
}

/** The last ranked For you this tab loaded: for this account (api) and this UTC day only; cleared on sign-out. */
let rankedCache: { api: AppApi; day: string; data: DiscoverForYou | null } | null = null
registerSessionCache(() => {
  rankedCache = null
})
function rememberRanked(api: AppApi, data: DiscoverForYou | null) {
  rankedCache = { api, day: new Date().toISOString().slice(0, 10), data }
}
function cachedRanked(api: AppApi): DiscoverForYou | null | undefined {
  return rankedCache && rankedCache.api === api && rankedCache.day === new Date().toISOString().slice(0, 10) ? rankedCache.data : undefined
}

/**
 * For you (SP-UX-001 UX-11), progressive: posts in the member's interests,
 * then, while those are fewer than 6, new posts outside them under a labelled
 * divider, each with the server's reason; then, while both together are
 * fewer than 6, creators to discover. An empty For you says the server's real
 * reason. Before the migration (null), today's For you.
 */
function TieredForYou({ onBrowseTopics }: { onBrowseTopics: () => void }) {
  const api = useAppApi()
  // UX-38: Back from a post shows the same grid (no refetch, so nothing moves) at the same place.
  const location = useLocation()
  const back = useNavigationType() === 'POP'
  const scrollKey = `${SESSION_STORAGE_PREFIX}discover.scroll.${location.key}`
  const [cached] = useState(() => (back ? cachedForYou(api) : undefined))
  const feed = useAsync(
    async () => {
      const [posts, reason, settings] = await Promise.all([api.discoverFeed(), api.discoverEmptyReason().catch(() => null), api.discoverSettings().catch(() => null)])
      // SP-UX-002 M6: while discover_affinity is on, the server mixes exploration posts in at fixed places (7, 14, 21, 28),
      // so its order is shown as returned; while it is off (or before 20261231900000), the tiers as before.
      const data = posts === null ? null : { posts, reason, serverOrder: settings?.available === true }
      rememberForYou(api, data)
      return data
    },
    [api],
    cached,
  )
  const restored = useRef(false)
  useLayoutEffect(() => {
    if (restored.current || cached === undefined) return
    restored.current = true
    const y = readScroll(scrollKey)
    if (y !== null) {
      try {
        window.scrollTo(0, y)
      } catch {
        /* scrolling is a nicety */
      }
    }
  }, [cached, scrollKey])
  const keepPlace = () => writeScroll(scrollKey, window.scrollY)
  const mine = useAsync(async () => (await api.myDetails().catch(() => null))?.topics ?? null, [api])
  if (feed.data === null) return <LegacyForYou onBrowseTopics={onBrowseTopics} />
  const noInterests = Array.isArray(mine.data) && mine.data.length === 0
  const tiers = feed.data ? forYouTiers(feed.data.posts) : null
  const reason = feed.data?.reason ?? null
  const empty = !!tiers && tiers.inInterests.length + tiers.outside.length === 0
  return (
    <div data-testid="for-you" data-version="tiers">
      <DiscoverGoalHint />
      {feed.error !== null && <Failed error={feed.error} onRetry={feed.retry} />}
      {feed.data === undefined && feed.error === null && <PostsLoading label="Finding posts for you…" />}
      {tiers && noInterests && !empty && <ChooseInterests />}
      {tiers && empty && <ForYouEmpty reason={reason} noInterests={noInterests} onBrowseTopics={onBrowseTopics} />}
      {tiers && feed.data?.serverOrder && !empty && <PostGrid posts={feed.data.posts} onOpen={keepPlace} />}
      {tiers && !feed.data?.serverOrder && tiers.inInterests.length > 0 && <PostGrid posts={tiers.inInterests} onOpen={keepPlace} />}
      {tiers && !feed.data?.serverOrder && tiers.outside.length > 0 && (
        <section aria-labelledby="for-you-outside" className={tiers.inInterests.length > 0 ? 'mt-6' : undefined} data-testid="for-you-outside">
          <TierDivider id="for-you-outside">{OUTSIDE_INTERESTS_LABEL}</TierDivider>
          <PostGrid posts={tiers.outside} onOpen={keepPlace} />
        </section>
      )}
      {tiers && tiers.wantsPeople && <CreatorsToDiscover spaced={!empty} />}
    </div>
  )
}

// ---------------------------------------------------------------------------
// UX-38: For you as a grid.

type ForYouData = { posts: TieredPost[]; reason: DiscoverEmptyReason | null; serverOrder?: boolean } | null
/** The last For you this tab loaded: for this account (api) and this UTC day only; cleared on sign-out. */
let forYouCache: { api: AppApi; day: string; data: ForYouData } | null = null
registerSessionCache(() => {
  forYouCache = null
})
const utcDay = () => new Date().toISOString().slice(0, 10)
function rememberForYou(api: AppApi, data: ForYouData) {
  forYouCache = { api, day: utcDay(), data }
}
function cachedForYou(api: AppApi): ForYouData | undefined {
  return forYouCache && forYouCache.api === api && forYouCache.day === utcDay() ? forYouCache.data : undefined
}
function readScroll(key: string): number | null {
  try {
    const v = window.sessionStorage.getItem(key)
    return v === null ? null : Number(v) || 0
  } catch {
    return null
  }
}
function writeScroll(key: string, y: number) {
  try {
    window.sessionStorage.setItem(key, String(Math.round(y)))
  } catch {
    /* storage blocked: Back starts at the top */
  }
}

/** Text tiles in the brand's three grounds, each with the ink that reads on it (WCAG AA and better). */
export const TEXT_TILE_TONES = [
  { name: 'cobalt', bg: '#2447a6', fg: '#faf7f1', edge: undefined },
  { name: 'ivory', bg: '#faf7f1', fg: '#1b2430', edge: '#e4ddcf' },
  { name: 'seafoam', bg: '#e7f4f1', fg: '#1f5c50', edge: undefined },
] as const
export const textTileTone = (id: string) => TEXT_TILE_TONES[hueFor(id) % TEXT_TILE_TONES.length]

/**
 * The For you grid (UX-38): square tiles, 2px apart, three across on a phone
 * and more as the column widens. Photos show their feed copy, videos their
 * poster (or first frame) with the play mark and length, text posts their
 * first lines and the creator on a branded ground. Each tile opens the full
 * post with its actions; the server's reason travels with it.
 */
function PostGrid({ posts, onOpen }: { posts: TieredPost[]; onOpen: () => void }) {
  return (
    <div className="@container -mx-3 desk:mx-0">
      <ul className="grid grid-cols-3 gap-0.5 overflow-hidden @[36rem]:grid-cols-4 @[44rem]:grid-cols-5 desk:rounded-card" data-testid="discover-grid" onClickCapture={(e) => (e.target as HTMLElement).closest('a') && onOpen()}>
        {posts.map((p) => (
          <li key={p.id}>
            <DiscoverTile post={p} />
          </li>
        ))}
      </ul>
    </div>
  )
}

function DiscoverTile({ post }: { post: TieredPost }) {
  const kind = post.media?.kind
  const tone = textTileTone(post.id)
  const name = post.author.displayName
  const text = kind ? '' : excerpt(post.body, 160)
  // The tile's name holds what it shows (WCAG 2.5.3), then why it is here.
  const length = post.media?.kind === 'video' ? `, ${formatDuration(post.media.durationMs)}` : ''
  const shown = kind ? `${kind === 'photo' ? 'Photo post' : 'Video post'}${length} by ${name}${post.body ? `: ${excerpt(post.body, 80)}` : ''}` : `${text} ${name}`
  const label = post.reason ? `${shown}. ${post.reason}` : shown
  return (
    <Link
      to={`/app/post/${post.id}`}
      state={{ from: 'discover', reason: post.reason ?? null }}
      aria-label={label}
      data-testid="discover-tile"
      data-kind={kind ?? 'text'}
      data-reason={post.reason ?? ''}
      className="@container relative block aspect-square overflow-hidden bg-ink-100 focus:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-spark-400"
      style={kind ? undefined : { background: tone.bg, color: tone.fg, boxShadow: tone.edge ? `inset 0 0 0 1px ${tone.edge}` : undefined }}
    >
      {kind === 'photo' && <PhotoThumb post={post} />}
      {kind === 'video' && <VideoThumb post={post} />}
      {!kind && (
        <span aria-hidden="true" className="absolute inset-0 flex flex-col justify-between gap-1 overflow-hidden p-2.5 @[10rem]:p-3.5" data-tone={tone.name}>
          <span data-testid="tile-text" className="line-clamp-4 font-display text-meta font-bold leading-[1.28] break-words @[8.5rem]:line-clamp-5 @[8.5rem]:text-sm @[11rem]:line-clamp-6 @[11rem]:text-body">
            {text}
          </span>
          {/* A space between the text and the name, so the visible text reads as the tile's name does (WCAG 2.5.3); flex drops it from the layout. */}{' '}
          <span className="truncate text-caption font-semibold opacity-90 @[11rem]:text-meta">{name}</span>
        </span>
      )}
    </Link>
  )
}

/** A labelled divider between the tiers: the label is the section's heading. */
function TierDivider({ id, children }: { id: string; children: ReactNode }) {
  return (
    <div className="mb-3 flex items-center gap-3">
      <span aria-hidden="true" className="h-px flex-1 bg-ink-200" />
      <h2 id={id} className="shrink-0 text-meta font-semibold text-sp-muted">
        {children}
      </h2>
      <span aria-hidden="true" className="h-px flex-1 bg-ink-200" />
    </div>
  )
}

/** Fixed-height placeholders while posts load (no layout shift), said once. */
function PostsLoading({ label }: { label: string }) {
  return (
    <div className="space-y-3" data-testid="discover-loading-posts">
      <p role="status" className="sr-only" data-testid="discover-loading">
        {label}
      </p>
      <SkeletonCard media={false} label={label} />
      <SkeletonCard label={label} />
    </div>
  )
}

function ChooseInterests() {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-card bg-brand-50 px-4 py-3 text-meta text-brand-800 ring-1 ring-brand-100" data-testid="for-you-no-interests">
      <span className="min-w-0 flex-1">You haven’t chosen any interests yet, so these are recent posts from across Splitpost.</span>
      <Link to="/app/profile?edit=1" className={buttonClass('secondary', 'sm')}>
        Choose your interests
      </Link>
    </div>
  )
}

/** The server's reason For you is empty (app_discover_empty_reason), in the approved words. */
export const EMPTY_REASON_TEXT: Record<Exclude<DiscoverEmptyReason, 'outside_interests_only'>, { title: string; body: string }> = {
  follows_everyone: { title: 'You’re all caught up', body: 'You follow everyone on Splitpost so far. Their posts are in Home.' },
  no_recent_posts: { title: 'Quiet for now', body: 'Nobody you don’t follow has posted in the last 30 days.' },
  no_topics: { title: 'No topics yet', body: 'New posts haven’t been given a topic yet.' },
}

function ForYouEmpty({ reason, noInterests, onBrowseTopics }: { reason: DiscoverEmptyReason | null; noInterests: boolean; onBrowseTopics: () => void }) {
  const known = reason && reason !== 'outside_interests_only' ? EMPTY_REASON_TEXT[reason] : null
  if (known)
    return (
      <div data-testid="for-you-empty" data-reason={reason}>
        <EmptyState
          icon={reason === 'follows_everyone' ? <Users className="size-7" /> : reason === 'no_topics' ? <Hash className="size-7" /> : <Compass className="size-7" />}
          title={known.title}
          body={known.body}
          action={
            reason === 'follows_everyone' ? (
              <Link to="/app" className={buttonClass('primary')}>
                Go to Home
              </Link>
            ) : reason === 'no_topics' ? (
              <Link to="/app/new" className={buttonClass('secondary')}>
                Write a post with a topic
              </Link>
            ) : undefined
          }
        />
      </div>
    )
  return (
    <div data-testid="for-you-empty" data-reason="">
      <EmptyState
        icon={<Compass className="size-7" />}
        title="Nothing new for you yet"
        body={
          noInterests
            ? 'There are no recent posts from people you don’t follow yet. Choose your interests, or browse a topic.'
            : 'No recent posts in your interests from people you don’t follow yet. Browse a topic, or add more interests to your profile.'
        }
        action={
          <button type="button" onClick={onBrowseTopics} className={buttonClass('primary')}>
            Browse topics
          </button>
        }
      />
    </div>
  )
}

/**
 * Creators to discover (UX-11 tier 3): people the member doesn't follow
 * (app_discover_people), those who share their interests first, each with the
 * reason and Follow. The list is fixed once loaded, so a follow doesn't move
 * the row away; it shows "Following" in place.
 */
function CreatorsToDiscover({ spaced }: { spaced: boolean }) {
  const api = useAppApi()
  const topics = useTopicList()
  const list = useAsync(async () => creatorsToDiscover(await api.discover('')), [api])
  const mine = useAsync(async () => (await api.myDetails().catch(() => null))?.topics ?? [], [api])
  if (list.error !== null || !list.data || list.data.length === 0) return null
  return (
    <section aria-labelledby="for-you-creators" className={spaced ? 'mt-6' : 'mt-4'} data-testid="for-you-creators">
      <h2 id="for-you-creators" className="pt-2 font-display text-subhead font-extrabold tracking-[-0.01em] text-ink-900">
        Creators to discover
      </h2>
      {/* The preview's .creator-row: 150px cards that scroll sideways and snap. */}
      <ul className="no-scrollbar -mx-3 flex snap-x snap-mandatory gap-2.5 relative overflow-x-auto px-3 pb-3 pt-1.5 desk:mx-0 desk:px-0">
        {list.data.map((m) => (
          <li key={m.id} className="w-[150px] flex-none snap-start">
            <CreatorCard member={m} reason={creatorReason(m, topics, mine.data)} onChange={(next) => list.setData((xs) => xs?.map((x) => (x.id === m.id ? { ...x, ...next } : x)))} />
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Why this creator: an interest you share, else what they post about, else that they are new. */
export function creatorReason(m: DiscoverMember, topics: Topic[] | null | undefined, mine: string[] | undefined): string {
  const label = (slug: string) => topics?.find((t) => t.slug === slug)?.label
  const theirs = m.details?.topics ?? []
  const shared = theirs.find((t) => mine?.includes(t))
  const pick = (shared && label(shared)) || (theirs[0] && label(theirs[0]))
  if (pick) return `Posts about ${pick}`
  return m.postCount === 0 ? 'New to Splitpost' : `${m.postCount} ${m.postCount === 1 ? 'post' : 'posts'}`
}

/** The preview's .creator card: picture, name, the reason and Follow, which turns to Following. */
function CreatorCard({ member, reason, onChange }: { member: DiscoverMember; reason: string; onChange: (next: { followedByMe: boolean; inMyClique: boolean }) => void }) {
  const api = useAppApi()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const following = member.followedByMe
  async function toggle() {
    if (busy) return
    setBusy(true)
    setError(false)
    try {
      if (following) await api.unfollow(member.id)
      else await api.follow(member.id, 'discover')
      onChange({ followedByMe: !following, inMyClique: following ? false : member.inMyClique })
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="grid h-full justify-items-center gap-1.5 rounded-[18px] border border-hairline bg-card px-3 py-3.5 text-center" data-testid="person-row">
      <MemberAvatarLink member={member} size={56} />
      <div className="min-w-0 max-w-full">
        <p className="truncate text-sm font-semibold text-ink-900">
          <Link to={`/app/u/${member.username}`} className="hover:underline">
            {member.displayName}
          </Link>
        </p>
        <p className="line-clamp-2 text-caption text-sp-muted" data-testid="person-reason">
          {reason}
        </p>
      </div>
      <button
        type="button"
        onClick={() => void toggle()}
        disabled={busy}
        aria-pressed={following}
        aria-label={following ? `Following ${member.displayName}, tap to unfollow` : `Follow ${member.displayName}`}
        className={`relative min-h-[34px] rounded-full px-3.5 py-1.5 text-meta font-semibold transition-colors duration-200 ease-out before:absolute before:-inset-y-1 before:inset-x-0 before:content-[''] disabled:opacity-60 ${
          following ? 'bg-brand-600 text-paper' : 'bg-sp-secondary-tint text-brand-600 hover:bg-sp-secondary/40'
        }`}
      >
        {following ? 'Following' : 'Follow'}
      </button>
      {error && (
        <p role="alert" className="text-caption text-danger">
          Try again
        </p>
      )}
    </div>
  )
}

/** For you before the progressive feed (20261231400000): recommended posts only. */
function LegacyForYou({ onBrowseTopics }: { onBrowseTopics: () => void }) {
  const api = useAppApi()
  const posts = useAsync(() => api.discoverPosts(), [api])
  // null: profile details aren't available, so whether interests are set is unknown.
  const mine = useAsync(async () => (await api.myDetails().catch(() => null))?.topics ?? null, [api])
  const noInterests = Array.isArray(mine.data) && mine.data.length === 0
  return (
    <div data-testid="for-you">
      <DiscoverGoalHint />
      {noInterests && posts.data && posts.data.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-brand-50 px-4 py-3 text-meta text-brand-900 ring-1 ring-brand-100" data-testid="for-you-no-interests">
          <span className="min-w-0 flex-1">You haven’t chosen any interests yet, so these are recent posts from across Splitpost.</span>
          <Link to="/app/profile?edit=1" className={buttonClass('secondary', 'sm')}>
            Choose your interests
          </Link>
        </div>
      )}
      {posts.error !== null && <Failed error={posts.error} onRetry={posts.retry} />}
      {posts.data === undefined && posts.error === null && <Loading>Finding posts for you…</Loading>}
      {posts.data === null && <Message tone="info">Suggested posts aren't available yet. Try People or Topics.</Message>}
      {posts.data && (
        <PostResults
          posts={posts.data}
          empty={
            <EmptyState
              icon={<Compass className="h-7 w-7" />}
              title="Nothing new for you yet"
              body={
                noInterests
                  ? 'There are no recent posts from people you don’t follow yet. Choose your interests, or browse a topic.'
                  : 'No recent posts in your interests from people you don’t follow yet. Browse a topic, or add more interests to your profile.'
              }
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <button type="button" onClick={onBrowseTopics} className={buttonClass('primary')}>
                    Browse topics
                  </button>
                  <Link to="/app/profile?edit=1" className={buttonClass('secondary')}>
                    Choose your interests
                  </Link>
                </div>
              }
            />
          }
        />
      )}
    </div>
  )
}

function chip(on: boolean) {
  // No colour transition: a chip just chosen is measured (and read) in its final colours at once.
  return `inline-flex h-9 items-center rounded-full px-3.5 text-sm font-semibold ring-1 ${
    on ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-ink-800 ring-ink-200 hover:bg-ink-50'
  }`
}

/**
 * People not followed yet first, in the server's order (shared interests,
 * then recent posting); people already followed after them. The order is
 * fixed when the list first loads, so a follow doesn't move the row away.
 */
function useNotFollowedFirst(people: DiscoverMember[] | null | undefined, key: string) {
  const order = useRef<{ key: string; ids: string[] } | null>(null)
  if (!people) {
    // Loading (a new interest): the next list sets the order afresh.
    order.current = null
    return people
  }
  if (order.current?.key !== key) {
    order.current = { key, ids: [...people.filter((m) => !m.followedByMe), ...people.filter((m) => m.followedByMe)].map((m) => m.id) }
  }
  const ids = order.current.ids
  const rank = (m: DiscoverMember) => {
    const i = ids.indexOf(m.id)
    return i === -1 ? ids.length : i
  }
  return [...people].sort((a, b) => rank(a) - rank(b))
}

/**
 * People: members to follow, those who share your interests first. People
 * only: topics are on Topics (SP-GAM-002 section 10). Getting started on Home
 * and a topic's "People into" link open it narrowed to that interest
 * (?interest=), said in one line with a way back to everyone.
 */
function Creators({ topics }: { topics: Topic[] | null }) {
  const api = useAppApi()
  const [params, setParams] = useSearchParams()
  const topic = params.get('interest') ?? ''
  const list = useAsync(() => api.discover('', topic || undefined), [api, topic])
  const mine = useAsync(async () => (await api.myDetails().catch(() => null))?.topics ?? [], [api])
  const people = useNotFollowedFirst(list.data, topic)
  const topicLabel = topics?.find((t) => t.slug === topic)?.label
  function everyone() {
    const p = new URLSearchParams(params)
    p.delete('interest')
    setParams(p, { replace: true })
  }
  return (
    <div data-testid="people">
      <DiscoverGoalHint />
      {topic && topicLabel && people && people.length > 0 && (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-meta text-ink-700" data-testid="people-narrowed">
          <span>People into {topicLabel}</span>
          <button type="button" onClick={everyone} className={buttonClass('ghost', 'sm')}>
            Show everyone
          </button>
        </div>
      )}
      {list.error !== null && <Failed error={list.error} onRetry={list.retry} />}
      {list.data === undefined && list.error === null && <Loading>Finding people…</Loading>}
      {people && people.length === 0 && (
        <EmptyState
          icon={<Search className="h-7 w-7" />}
          title="Nobody found"
          body={topicLabel ? `Nobody has chosen ${topicLabel} yet. Try another interest.` : 'No other members yet. Invited members will appear here.'}
          action={
            topic ? (
              <button type="button" onClick={everyone} className={buttonClass('secondary')}>
                Show everyone
              </button>
            ) : undefined
          }
        />
      )}
      {people && people.length > 0 && <People people={people} topics={topics} myTopics={mine.data} onChange={list.reload} />}
    </div>
  )
}

function People({
  people,
  topics,
  myTopics,
  onChange,
  fromSearch = false,
  onOpen,
}: {
  people: DiscoverMember[]
  topics: Topic[] | null
  myTopics?: string[]
  onChange: () => void
  fromSearch?: boolean
  onOpen?: () => void
}) {
  return (
    <ul className="divide-y divide-ink-100" onClickCapture={(e) => onOpen && (e.target as HTMLElement).closest('a') && onOpen()}>
      {people.map((m) => (
        <li key={m.id}>
          <PersonSummary member={m} topics={topics} myTopics={myTopics} onChange={onChange} source={fromSearch ? 'search' : 'discover'} variant="row" />
        </li>
      ))}
    </ul>
  )
}

/**
 * Topics: every topic, and the chosen topic's posts (?topic=), from people you
 * don't follow yet (Home has the people you follow), with the same fair
 * rotation as For you. Choosing a topic is counted (no member, no words).
 */
function ByTopic({ onTopic }: { onTopic: (slug: string) => void }) {
  const api = useAppApi()
  const [params] = useSearchParams()
  const list = useAsync(() => api.topics(), [api])
  const topics = list.data
  const requested = params.get('topic') ?? ''
  const current = topics?.find((t) => t.slug === requested)
  const topic = current?.slug ?? ''
  const posts = useAsync(async () => (topic ? api.discoverPosts(topic) : undefined), [api, topic])
  // Measurement (20261204000000): one count per topic chosen, with whether it found anything.
  useEffect(() => {
    if (topic && posts.data) void api.noteSearch('focus', posts.data.length > 0, topic).catch(() => undefined)
  }, [api, topic, posts.data])
  if (list.error !== null) return <Failed error={list.error} onRetry={list.retry} />
  if (topics === undefined) return <Loading>Loading topics…</Loading>
  if (!topics || topics.length === 0) return <Message tone="info">Topics aren't available yet.</Message>
  return (
    <div data-testid="topics">
      <fieldset className="mb-4">
        <legend className="mb-2 text-sm font-semibold text-ink-800">Choose a topic</legend>
        <div className="flex flex-wrap gap-2">
          {topics.map((t) => (
            <button key={t.slug} type="button" aria-pressed={topic === t.slug} onClick={() => onTopic(t.slug)} className={chip(topic === t.slug)}>
              {t.label}
            </button>
          ))}
        </div>
      </fieldset>
      {!current && (
        <EmptyState
          icon={<Hash className="h-7 w-7" />}
          title="Pick a topic"
          body="Pick a topic to see its latest posts from people you don’t follow yet."
        />
      )}
      {current && (
        <section aria-labelledby="topic-posts-title">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 id="topic-posts-title" className="text-body font-bold text-ink-900">
              Latest in {current.label}
            </h2>
            <Link to={`/app/discover?face=creators&interest=${current.slug}`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 underline">
              <Users className="h-4 w-4" aria-hidden="true" /> People into {current.label}
            </Link>
          </div>
          {posts.error !== null && <Failed error={posts.error} onRetry={posts.retry} />}
          {posts.data === undefined && posts.error === null && <Loading>Finding posts in {current.label}…</Loading>}
          {posts.data === null && <Message tone="info">Browsing posts by topic isn't available yet.</Message>}
          {posts.data && (
            <PostResults
              posts={posts.data}
              onOpen={() => void api.noteSearchSelection('focus', topic).catch(() => undefined)}
              empty={
                <EmptyState
                  icon={<Compass className="h-7 w-7" />}
                  title={`Nothing new in ${current.label}`}
                  body={`No recent posts in ${current.label} from people you don’t follow yet. Posts from people you follow are on Home. Try another topic.`}
                />
              }
            />
          )}
        </section>
      )}
    </div>
  )
}

/**
 * Search results for the open tab only (SP-GAM-002 section 10): For you,
 * posts (by their words, or every eligible post of a topic the words name);
 * People, members; Topics, the topics the words name and their posts.
 * Switching tabs keeps the search. One count per search and tab (no words,
 * no member), with the approved topic it matched.
 */
function SearchResults({
  tab,
  query,
  topics,
  onClear,
  onTopic,
  onTab,
  api,
}: {
  tab: TabKey
  query: string
  topics: Topic[] | null
  onClear: () => void
  onTopic: (slug: string) => void
  onTab: (key: TabKey) => void
  api: ReturnType<typeof useAppApi>
}) {
  const matched = matchingTopics(topics, query)
  const topicKey = matched.map((t) => t.slug).join(',')
  const wantsPeople = tab === 'creators'
  const people = useAsync(async () => (wantsPeople ? api.discover(query) : []), [api, query, wantsPeople])
  const posts = useAsync(async () => {
    if (wantsPeople) return []
    const found = await searchPostsWithTopics(api, query, matched)
    // Topics: the named topics' posts only.
    return tab === 'content' && found ? found.filter((p) => !!p.topic && matched.some((t) => t.slug === p.topic)) : found
  }, [api, query, tab, topicKey])
  const mine = useAsync(async () => (wantsPeople ? ((await api.myDetails().catch(() => null))?.topics ?? []) : []), [api, wantsPeople])
  const done = people.data !== undefined && posts.data !== undefined
  // Measurement (20261204000000): the approved topic it matched, when exactly one.
  const topicSlug = matched.length === 1 ? matched[0].slug : undefined
  const shownTopics = tab === 'content' ? matched : []
  const peopleFound = people.data?.length ?? 0
  const postsFound = posts.data?.length ?? 0
  const found = peopleFound + postsFound + shownTopics.length > 0
  const counted = useRef('')
  useEffect(() => {
    // Once per search and tab, when its results are in.
    if (!done || counted.current === `${tab}|${query}`) return
    counted.current = `${tab}|${query}`
    void api.noteSearch('search', found, topicSlug).catch(() => undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, query, tab])
  const opened = () => void api.noteSearchSelection('search', topicSlug).catch(() => undefined)
  const failed = people.error !== null || posts.error !== null
  const nothing = done && !found && posts.data !== null
  return (
    <div className="space-y-6" data-testid={`search-${tab}`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-ink-700" aria-live="polite">
          {tab === 'creators' ? 'People' : tab === 'content' ? 'Topics' : 'Posts'} for <strong>“{query}”</strong>
        </p>
        <button type="button" onClick={onClear} className={buttonClass('ghost', 'sm')}>
          Clear search
        </button>
      </div>
      {!done && !failed && <Loading>Searching…</Loading>}
      {people.error !== null && <ErrorNote error={people.error} />}
      {posts.error !== null && <ErrorNote error={posts.error} />}
      {posts.data === null && <Message tone="info">Searching posts isn't available yet. Try People.</Message>}
      {nothing && tab === 'creators' && (
        <EmptyState
          icon={<Search className="h-7 w-7" />}
          title="Nothing found"
          body={`Nothing matches "${query}". Try a different name, username or word.`}
          action={
            <button type="button" onClick={onClear} className={buttonClass('secondary')}>
              Show everyone
            </button>
          }
        />
      )}
      {nothing && tab !== 'creators' && (
        <EmptyState
          icon={<Search className="h-7 w-7" />}
          title="Nothing found"
          body={
            tab === 'content'
              ? `No topic matches "${query}". Try a topic's name, or search posts in For you.`
              : `No posts match "${query}". Try another word, or search People.`
          }
          action={
            <button type="button" onClick={() => onTab(tab === 'content' ? 'for-you' : 'creators')} className={buttonClass('secondary')}>
              {tab === 'content' ? 'Search posts' : 'Search people'}
            </button>
          }
        />
      )}
      {shownTopics.length > 0 && (
        <section aria-labelledby="results-topics">
          <h2 id="results-topics" className="mb-2 font-display text-body font-bold text-ink-900">
            Topics
          </h2>
          <ul className="flex flex-wrap gap-2">
            {shownTopics.map((t) => (
              <li key={t.slug}>
                <button type="button" onClick={() => onTopic(t.slug)} className={chip(false)}>
                  {t.label}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {tab === 'creators' && people.data && people.data.length > 0 && (
        <section aria-labelledby="results-people">
          <h2 id="results-people" className="mb-2 font-display text-body font-bold text-ink-900">
            People
          </h2>
          <People people={people.data} topics={topics} myTopics={mine.data} onChange={people.reload} fromSearch onOpen={opened} />
        </section>
      )}
      {tab !== 'creators' && posts.data && posts.data.length > 0 && (
        <section aria-labelledby="results-posts">
          <h2 id="results-posts" className="mb-2 font-display text-body font-bold text-ink-900">
            Posts
          </h2>
          <PostResults posts={posts.data} empty={null} onOpen={opened} />
        </section>
      )}
      {tab === 'content' && done && shownTopics.length > 0 && postsFound === 0 && posts.data !== null && (
        <p className="text-sm text-ink-600" data-testid="search-topics-no-posts">
          No posts in {shownTopics.length === 1 ? shownTopics[0].label : 'these topics'} yet.
        </p>
      )}
    </div>
  )
}
