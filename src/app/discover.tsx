import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Compass, Hash, Search, Users } from 'lucide-react'
import { EmptyState, SkeletonCard, buttonClass } from '../components/ui'
import { Message } from '../public/auth/AuthUi'
import {
  PEOPLE_REASON_TEXT,
  discoverPeopleCardsOf,
  discoverTopicPostsOf,
  discoverTopicsOf,
  type AppApi,
  type DiscoverEmptyReason,
  type DiscoverForYou,
  type DiscoverPersonCard,
  type DiscoverTopic,
  type Post,
  type RankedDiscoverPost,
  type TieredPost,
  type Topic,
} from './api'
import { useAppApi, useMaybeMyProfile } from './AppApiContext'
import { ErrorNote, MemberAvatar, PostItem, profilePath } from './components'
import { MemberCover } from './covers'
import { useTopicList } from './content'
import { DiscoverGoalHint } from './journey'
import { InviterCard, useFeaturesState } from './onboarding'
import { TuneDiscoverPrompt } from './progressive'
import { SampleCreatorBadge } from './sampleCreators'
import { SESSION_STORAGE_PREFIX, registerSessionCache } from './sessionCaches'
import { topicIcon } from './topicIcons'
import { openedFromInApp, useListCacheKey, useUx13 } from './navigation'
import { readLoadCache, writeLoadCache } from './loadCache'
import { Discover13Page, useUx13Discover } from './discover13'
import { OUTSIDE_INTERESTS_LABEL, forYouTiers, isActivityReason, matchingTopics, normalizeSearch, searchPostsWithTopics } from './discoverSearch'

/**
 * Discover (SP-DESIGN-001: "find new value"), value and intent based. One
 * layout (SP-UX-003): the header, the search box and three compact tabs,
 * always in the same place; switching tabs or searching changes only the
 * results below. The tab is kept in the URL (?face=) so Back and links work.
 * Nothing about a search or a topic choice is stored.
 *
 * Each tab has one purpose and nothing from the others (UX-004-02):
 *  * For you: posts only, as Home shows them (the same post cards), each with
 *    why it is shown. Eligible posts with or without a topic (founder decision
 *    D7, 20270118100000); without interests, recent posts from across Splitpost.
 *  * People: a grid of people to follow, each with their cover, what they post
 *    about, what they say about themselves and why they are suggested (decided
 *    on the server). No follower counts. A link from a topic (?interest=)
 *    narrows the list, said in one line.
 *  * Topics: a searchable grid of the topics, and the chosen topic's posts
 *    (?topic=), whatever the member's own interests.
 *
 * Home stays relationship driven (people you follow); Discover stays
 * interest driven (people you don't follow yet).
 */
const TABS = [
  { key: 'for-you', label: 'For you', heading: null, purpose: 'Discover what matters to you.', placeholder: 'Find posts.' },
  {
    key: 'creators',
    label: 'People',
    heading: 'Find people worth following.',
    purpose: 'Connect with people who enrich your life.',
    placeholder: 'Find people.',
  },
  {
    key: 'content',
    label: 'Topics',
    heading: 'Explore what matters to you.',
    purpose: 'Find inspiration, knowledge and new possibilities.',
    placeholder: 'Find a topic.',
  },
] as const
type TabKey = (typeof TABS)[number]['key']

/** Discover: the SP-UX-002 v1.3 sections while ux13_discover is on (discover13.tsx), otherwise exactly as before. */
export function DiscoverPage() {
  const { discover } = useUx13Discover()
  return discover ? <Discover13Page /> : <TabbedDiscoverPage />
}

function TabbedDiscoverPage() {
  const api = useAppApi()
  const memberId = useMaybeMyProfile()?.profile.id
  const topics = useTopicList()
  const [params, setParams] = useSearchParams()
  // SP-UX-002 v1.3 (ux13_navigation): the tab, the filters and the search (?q=) live in the address, each change a
  // new entry (push), so Back steps through them and a reload restores them. Off: as before (replace, search in state).
  const { navigation } = useUx13()
  const urlQuery = navigation ? (params.get('q') ?? '') : ''
  const [query, setQuery] = useState(urlQuery)
  const [localSubmitted, setSubmitted] = useState('')
  const submitted = navigation ? urlQuery : localSubmitted
  // Back or Forward to another search: the box shows it.
  useEffect(() => {
    if (navigation) setQuery(urlQuery)
  }, [navigation, urlQuery])
  const requested = params.get('face')
  const tab: TabKey = TABS.some((t) => t.key === requested) ? (requested as TabKey) : 'for-you'
  const current = TABS.find((t) => t.key === tab) ?? TABS[0]
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])
  /** Opens a tab. A tab chosen by the member keeps the search (its results, for that tab); a link into a topic starts afresh. */
  function choose(key: TabKey, focus = false, extra?: Record<string, string>, keepSearch = false) {
    if (!keepSearch) {
      setSubmitted('')
      setQuery('')
    }
    const p = new URLSearchParams(params)
    for (const k of ['browse', 'topic', 'interest']) p.delete(k)
    if (navigation && !keepSearch) p.delete('q')
    if (key === 'for-you') p.delete('face')
    else p.set('face', key)
    for (const [k, v] of Object.entries(extra ?? {})) p.set(k, v)
    if (navigation && p.toString() === params.toString()) return
    setParams(p, { replace: !navigation })
    if (focus) tabRefs.current[TABS.findIndex((t) => t.key === key)]?.focus()
  }
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const i = TABS.findIndex((t) => t.key === tab)
    const to = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : null
    if (to === null) return
    e.preventDefault()
    choose(TABS[(to + TABS.length) % TABS.length].key, true, undefined, true)
  }
  function setUrlQuery(q: string) {
    const p = new URLSearchParams(params)
    if (q) p.set('q', q)
    else p.delete('q')
    if (p.toString() !== params.toString()) setParams(p)
  }
  function search(e: FormEvent) {
    e.preventDefault()
    if (navigation) setUrlQuery(query.trim())
    else setSubmitted(query.trim())
  }
  function clear() {
    setQuery('')
    if (navigation) setUrlQuery('')
    else setSubmitted('')
  }
  const openTopic = (id: string) => choose('content', false, { topic: id })
  return (
    <>
      {/* The approved preview's .view-head: the title, and what the open tab is for, 16px from the edge (the column gives 12). */}
      <div className="mb-2 grid gap-1 px-1">
        <h1 className="font-display text-title-lg font-extrabold leading-[1.05] tracking-[-0.01em] text-ink-900">Discover</h1>
        {current.heading && (
          <h2 className="font-display text-subhead font-extrabold tracking-[-0.01em] text-ink-900" data-testid="discover-heading">
            {current.heading}
          </h2>
        )}
        <p className="text-body text-sp-muted" data-testid="discover-purpose">
          {current.purpose}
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
              tab === t.key ? 'border-surface-inverse bg-surface-inverse text-on-header' : 'border-ink-200 bg-transparent text-ink-900 hover:bg-card'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {/* Search, kept open so it is always one step away. Topics filters its grid as you type. */}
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
            placeholder={current.placeholder}
            className="block h-10 w-full rounded-full border border-ink-200 bg-card pl-10 pr-4 text-base text-ink-900 outline-none placeholder:text-sp-muted focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
          />
        </div>
        <button type="submit" className="min-h-10 rounded-full bg-sp-secondary-tint px-4 text-sm font-semibold text-brand-600 transition-colors duration-150 ease-out hover:bg-sp-secondary/40">
          Search
        </button>
      </form>
      <div id="discover-panel" role="tabpanel" aria-labelledby={`discover-tab-${tab}`}>
        {tab === 'content' ? (
          <ByTopic filter={query} onTopic={openTopic} onAll={() => choose('content', false, undefined, true)} />
        ) : submitted ? (
          <SearchResults key={tab} tab={tab} query={submitted} topics={topics} onClear={clear} onTab={(key) => choose(key, false, undefined, true)} api={api} />
        ) : tab === 'creators' ? (
          <Creators topics={topics} />
        ) : (
          <>
            {/* SP-ACT-001 R1.10: first run lands here; who invited the member, then (after a few visits) Tune For you. */}
            {memberId && (
              <div className="mb-3 empty:hidden">
                <InviterCard memberId={memberId} />
              </div>
            )}
            <TuneDiscoverPrompt />
            <ForYou onBrowseTopics={() => choose('content')} />
          </>
        )}
      </div>
    </>
  )
}

/**
 * cacheKey (SP-UX-002 v1.3, ux13_navigation only; src/app/loadCache.ts): the last answer is shown at once on the way
 * back and refreshed behind it. Without one, exactly as before.
 */
function useAsync<T>(load: () => Promise<T>, deps: unknown[], initial?: T, cacheKey?: string) {
  const scope = useAppApi()
  const keyRef = useRef(cacheKey)
  keyRef.current = cacheKey
  const [data, setData] = useState<T | undefined>(() => (initial !== undefined ? initial : readLoadCache<T>(scope, cacheKey)?.value))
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
    const key = keyRef.current
    setData(readLoadCache<T>(scope, key)?.value)
    setError(null)
    load().then(
      (d) => {
        if (!live) return
        setData(d)
        writeLoadCache(scope, key, d)
      },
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

/** Posts as Home shows them (the same post cards), each under the server's reason. */
function PostResults({ posts, empty, onOpen }: { posts: Post[]; empty: ReactNode; onOpen?: () => void }) {
  if (posts.length === 0) return <>{empty}</>
  return (
    <ul className="space-y-3" data-testid="discover-posts" onClickCapture={(e) => onOpen && (e.target as HTMLElement).closest('a') && onOpen()}>
      {posts.map((p) => (
        <li key={p.id} data-testid="discover-post" data-reason={p.reason ?? ''}>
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
          <PostItem post={p} linkState={{ from: 'discover', reason: p.reason ?? null }} />
        </li>
      ))}
    </ul>
  )
}

/**
 * For you. While the goal_discover switch is on (SP-MVP-EXT-001 FR-01,
 * 16-DISCOVER-RANKING.md), the intentional ranking with the server's
 * explanation for each post; otherwise (also while the switches load, and
 * whenever the ranking is unavailable) the progressive For you.
 */
function ForYou({ onBrowseTopics }: { onBrowseTopics: () => void }) {
  const api = useAppApi()
  const features = useFeaturesState()
  // The switches load once per page load (usually already in): until then, the first frame, fetching nothing.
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

/** UX-38: Back from a post shows the same feed (no refetch, so nothing moves) at the same place. */
function useKeepPlace(cached: unknown) {
  const location = useLocation()
  const scrollKey = `${SESSION_STORAGE_PREFIX}discover.scroll.${location.key}`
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
  return () => writeScroll(scrollKey, window.scrollY)
}

/**
 * For you as the intentional ranking (FR-01): the posts in the server's order,
 * each with its explanation ("Because you're into Leadership"). No ranking
 * happens here. Without declarations the server answers in fallback mode,
 * said with a prompt to choose interests. Missing function or the switch
 * turned off since: the progressive For you.
 */
function RankedForYou({ onBrowseTopics }: { onBrowseTopics: () => void }) {
  const api = useAppApi()
  const back = useNavigationType() === 'POP'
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
  const keepPlace = useKeepPlace(cached)
  if (feed.data === null || (feed.data && !feed.data.available)) return <TieredForYou onBrowseTopics={onBrowseTopics} />
  const posts = feed.data ? feed.data.items.map(withExplanation) : null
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
      {posts && (
        <PostResults
          posts={posts}
          onOpen={keepPlace}
          empty={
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
          }
        />
      )}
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

/** A ranked item as a post: the server's explanation is the reason shown above it. */
function withExplanation(p: RankedDiscoverPost): TieredPost {
  return { ...p, reason: p.explanation.text || p.reason }
}

/** The last ranked For you this tab loaded: for this account (api) and this UTC day only; cleared on sign-out. */
let rankedCache: { api: AppApi; day: string; data: DiscoverForYou | null } | null = null
registerSessionCache(() => {
  rankedCache = null
})
function rememberRanked(api: AppApi, data: DiscoverForYou | null) {
  rankedCache = { api, day: utcDay(), data }
}
function cachedRanked(api: AppApi): DiscoverForYou | null | undefined {
  return rankedCache && rankedCache.api === api && rankedCache.day === utcDay() ? rankedCache.data : undefined
}

/**
 * For you (SP-UX-001 UX-11), progressive: posts in the member's interests,
 * then new posts outside them under a labelled divider, each with the
 * server's reason. Since D7 (20270118100000) posts without a topic are
 * eligible too, so a member without interests sees every eligible post. An
 * empty For you says the server's real reason. Before 20261231400000 (null),
 * the first For you.
 */
function TieredForYou({ onBrowseTopics }: { onBrowseTopics: () => void }) {
  const api = useAppApi()
  const back = useNavigationType() === 'POP'
  const [cached] = useState(() => (back ? cachedForYou(api) : undefined))
  const feed = useAsync(
    async () => {
      const [posts, reason, settings] = await Promise.all([api.discoverFeed(), api.discoverEmptyReason().catch(() => null), api.discoverSettings().catch(() => null)])
      // SP-UX-002 M6: while discover_affinity is on, the server mixes exploration posts in at fixed places (7, 14, 21, 28),
      // so its order is shown as returned; while it is off (or before 20261231900000), the tiers.
      const data = posts === null ? null : { posts, reason, serverOrder: settings?.available === true }
      rememberForYou(api, data)
      return data
    },
    [api],
    cached,
  )
  const keepPlace = useKeepPlace(cached)
  const mine = useAsync(async () => (await api.myDetails().catch(() => null))?.topics ?? null, [api])
  if (feed.data === null) return <LegacyForYou onBrowseTopics={onBrowseTopics} />
  const tiers = feed.data ? forYouTiers(feed.data.posts) : null
  const noInterests = Array.isArray(mine.data) && mine.data.length === 0
  const reason = feed.data?.reason ?? null
  const empty = !!tiers && tiers.inInterests.length + tiers.outside.length === 0
  return (
    <div data-testid="for-you" data-version="tiers">
      <DiscoverGoalHint />
      {feed.error !== null && <Failed error={feed.error} onRetry={feed.retry} />}
      {feed.data === undefined && feed.error === null && <PostsLoading label="Finding posts for you…" />}
      {tiers && noInterests && !empty && <ChooseInterests />}
      {tiers && empty && <ForYouEmpty reason={reason} noInterests={noInterests} onBrowseTopics={onBrowseTopics} />}
      {tiers && feed.data?.serverOrder && !empty && <PostResults posts={feed.data.posts} onOpen={keepPlace} empty={null} />}
      {tiers && !feed.data?.serverOrder && tiers.inInterests.length > 0 && <PostResults posts={tiers.inInterests} onOpen={keepPlace} empty={null} />}
      {tiers && !feed.data?.serverOrder && tiers.outside.length > 0 && (
        <section aria-labelledby="for-you-outside" className={tiers.inInterests.length > 0 ? 'mt-6' : undefined} data-testid="for-you-outside">
          {/* Without interests every post is outside them: no divider then, the prompt above says why. */}
          {!(noInterests && tiers.inInterests.length === 0) && <TierDivider id="for-you-outside">{OUTSIDE_INTERESTS_LABEL}</TierDivider>}
          <PostResults posts={tiers.outside} onOpen={keepPlace} empty={null} />
        </section>
      )}
    </div>
  )
}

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

/**
 * The server's reason For you is empty (app_discover_empty_reason), in the
 * approved words. no_topics is answered only by a database before D7
 * (20270118100000), which left posts without a topic out.
 */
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
      {noInterests && posts.data && posts.data.length > 0 && <ChooseInterests />}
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

// ---------------------------------------------------------------------------
// People (SP-UX-003 D7, 20270118100000).

/**
 * People not followed yet first, in the server's order (why they are
 * suggested, then shared interests and recent posting); people already
 * followed after them. The order is fixed when the list first loads, so a
 * follow doesn't move the card away.
 */
function useNotFollowedFirst<T extends { id: string; followedByMe: boolean }>(people: T[] | null | undefined, key: string) {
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
  const rank = (m: T) => {
    const i = ids.indexOf(m.id)
    return i === -1 ? ids.length : i
  }
  return [...people].sort((a, b) => rank(a) - rank(b))
}

/**
 * People: a grid of people to follow, those who match your interests first.
 * People only: topics are on Topics. A topic's "People into" link opens it
 * narrowed to that interest (?interest=), said in one line with a way back
 * to everyone.
 */
function Creators({ topics }: { topics: Topic[] | null }) {
  const api = useAppApi()
  const [params, setParams] = useSearchParams()
  const topic = params.get('interest') ?? ''
  const { navigation } = useUx13()
  const list = useAsync(() => discoverPeopleCardsOf(api, '', topic || undefined), [api, topic], undefined, useListCacheKey(`discover:people:${topic}`))
  const people = useNotFollowedFirst(list.data, topic)
  const topicLabel = topics?.find((t) => t.slug === topic)?.label
  function everyone() {
    const p = new URLSearchParams(params)
    p.delete('interest')
    setParams(p, { replace: !navigation })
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
      {people && people.length > 0 && <PeopleGrid people={people} onChange={(id, next) => list.setData((xs) => xs?.map((x) => (x.id === id ? { ...x, ...next } : x)))} />}
    </div>
  )
}

/** The People grid: 2 across on a phone, 3 on a tablet, up to 4 on a wide screen. */
function PeopleGrid({
  people,
  onChange,
  source = 'discover',
  onOpen,
}: {
  people: DiscoverPersonCard[]
  onChange: (id: string, next: { followedByMe: boolean; inMyClique: boolean }) => void
  source?: 'discover' | 'search'
  onOpen?: () => void
}) {
  return (
    <ul
      className="grid grid-cols-2 gap-3 md:grid-cols-3 wide:grid-cols-4"
      data-testid="people-grid"
      onClickCapture={(e) => onOpen && (e.target as HTMLElement).closest('a') && onOpen()}
    >
      {people.map((m) => (
        <li key={m.id}>
          <PersonCard person={m} source={source} onChange={(next) => onChange(m.id, next)} />
        </li>
      ))}
    </ul>
  )
}

/**
 * A person: their cover (or the branded default) with the picture over its
 * lower edge, their name, up to two topics they post about, what they say
 * about themselves (why follow, else bio) and why they are suggested; Follow.
 * The whole card opens the profile; Follow only follows.
 */
function PersonCard({ person, source, onChange }: { person: DiscoverPersonCard; source: 'discover' | 'search'; onChange: (next: { followedByMe: boolean; inMyClique: boolean }) => void }) {
  const api = useAppApi()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const following = person.followedByMe
  const to = profilePath(person)
  const shown = person.postingTopics.slice(0, 2)
  const more = person.postingTopics.length - shown.length
  async function toggle(e: MouseEvent<HTMLButtonElement>) {
    // Following never opens the profile.
    e.preventDefault()
    e.stopPropagation()
    if (busy) return
    setBusy(true)
    setError(false)
    try {
      if (following) await api.unfollow(person.id)
      else await api.follow(person.id, source)
      onChange({ followedByMe: !following, inMyClique: following ? false : person.inMyClique })
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <article
      className="relative flex h-full flex-col overflow-hidden rounded-[18px] border border-hairline bg-card text-center transition-shadow duration-150 ease-out focus-within:ring-2 focus-within:ring-brand-300 hover:shadow-sm"
      data-testid="person-row"
      data-reason={person.reason}
    >
      {/* A short strip of the cover, so the words below have room. */}
      <div className="h-14 w-full overflow-hidden" aria-hidden="true">
        <MemberCover id={person.id} name={person.displayName} />
      </div>
      <div className="-mt-7 flex justify-center">
        <span className="rounded-full bg-card p-[3px]">
          <MemberAvatar member={person} size={52} />
        </span>
      </div>
      <div className="flex flex-1 flex-col items-center gap-1.5 px-3 pb-3 pt-1">
        <h3 className="max-w-full truncate text-sm font-semibold text-ink-900">
          {to ? (
            <Link to={to} className="after:absolute after:inset-0 after:content-[''] focus:outline-none" data-testid="person-link">
              {person.displayName}
            </Link>
          ) : (
            person.displayName
          )}
        </h3>
        {/* SP-ACT-001 R2.5: short on the narrow card; the accessible name keeps "run by Splitpost". */}
        <SampleCreatorBadge memberId={person.id} short />
        {shown.length > 0 && (
          <ul className="flex max-w-full flex-wrap justify-center gap-1" aria-label="Posts about" data-testid="person-topics">
            {shown.map((t) => {
              const Icon = topicIcon(t.id)
              return (
                <li key={t.id} className="inline-flex max-w-full items-center gap-1 truncate rounded-full bg-sp-secondary-tint px-2 py-0.5 text-caption font-semibold text-brand-700">
                  <Icon className="size-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">{t.label}</span>
                </li>
              )
            })}
            {more > 0 && (
              <li className="rounded-full bg-ink-100 px-2 py-0.5 text-caption font-semibold text-ink-700" aria-label={`and ${more} more`}>
                +{more}
              </li>
            )}
          </ul>
        )}
        {person.statement && (
          <p className="line-clamp-4 text-caption text-ink-700 break-words" data-testid="person-statement" data-source={person.statementSource ?? ''}>
            {person.statement}
          </p>
        )}
        <p className="mt-auto flex items-center justify-center gap-1 pt-1 text-caption text-sp-muted" data-testid="person-reason">
          <ReasonSpark />
          <span>{PEOPLE_REASON_TEXT[person.reason]}</span>
        </p>
        <button
          type="button"
          onClick={(e) => void toggle(e)}
          disabled={busy}
          aria-pressed={following}
          aria-label={following ? `Following ${person.displayName}, tap to unfollow` : `Follow ${person.displayName}`}
          className={`relative z-10 min-h-[38px] w-full rounded-full px-3.5 py-1.5 text-sm font-semibold transition-colors duration-200 ease-out disabled:opacity-60 ${
            following ? 'bg-sp-secondary-tint text-brand-700 hover:bg-sp-secondary/40' : 'bg-brand-600 text-paper hover:bg-brand-700'
          }`}
          data-testid="person-follow"
        >
          {following ? 'Following' : 'Follow'}
        </button>
        {error && (
          <p role="alert" className="relative z-10 text-caption text-danger">
            Try again
          </p>
        )}
      </div>
    </article>
  )
}

// ---------------------------------------------------------------------------
// Topics (SP-UX-003 D7, 20270118100000).

/** The topic a link names: by its id, or by its legacy slug (links from before the taxonomy). */
function findTopic(topics: DiscoverTopic[] | null | undefined, wanted: string): DiscoverTopic | undefined {
  if (!wanted || !topics) return undefined
  return topics.find((t) => t.id === wanted) ?? topics.find((t) => t.legacySlug === wanted)
}

/**
 * Topics: a searchable grid of the topics (the taxonomy's subjects, or the
 * 17 legacy topics before it), and the chosen topic's posts (?topic=) from
 * people you don't follow yet, whatever your own interests. Choosing a topic
 * is counted (no member, no words).
 */
function ByTopic({ filter, onTopic, onAll }: { filter: string; onTopic: (id: string) => void; onAll: () => void }) {
  const api = useAppApi()
  const [params] = useSearchParams()
  const list = useAsync(() => discoverTopicsOf(api), [api], undefined, useListCacheKey('discover:topics'))
  const topics = list.data
  const current = findTopic(topics, params.get('topic') ?? '')
  const posts = useAsync(async () => (current ? discoverTopicPostsOf(api, current) : undefined), [api, current?.id], undefined, useListCacheKey(current ? `discover:topic:${current.id}` : null))
  const words = normalizeSearch(filter)
  // SP-UX-002 v1.3 (ux13_navigation): opened from the topics grid, All topics goes back to it (where it was).
  const { navigation } = useUx13()
  const location = useLocation()
  const navigate = useNavigate()
  const allTopics = () => {
    const from = navigation ? openedFromInApp(location) : null
    if (from && /^\/app\/discover\?(.*&)?face=content(&|$)/.test(from) && !/[?&]topic=/.test(from)) navigate(-1)
    else onAll()
  }
  // Measurement (20261204000000): one count per topic chosen, with whether it found anything (legacy topics only).
  useEffect(() => {
    if (current && posts.data) void api.noteSearch('focus', posts.data.length > 0, current.legacySlug ?? undefined).catch(() => undefined)
  }, [api, current, posts.data])
  if (list.error !== null) return <Failed error={list.error} onRetry={list.retry} />
  if (topics === undefined) return <Loading>Loading topics…</Loading>
  if (!topics || topics.length === 0) return <Message tone="info">Topics aren't available yet.</Message>
  if (current && !words)
    return (
      <section aria-labelledby="topic-posts-title" data-testid="topic-posts">
        <button type="button" onClick={allTopics} className={`${buttonClass('ghost', 'sm')} mb-2 -ml-2`}>
          <ArrowLeft className="size-4" aria-hidden="true" /> All topics
        </button>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="topic-posts-title" className="flex items-center gap-2 text-body font-bold text-ink-900">
            <TopicGlyph id={current.id} /> Latest in {current.label}
          </h2>
          {current.legacySlug && (
            <Link to={`/app/discover?face=creators&interest=${current.legacySlug}`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 underline">
              <Users className="h-4 w-4" aria-hidden="true" /> People into {current.label}
            </Link>
          )}
        </div>
        {posts.error !== null && <Failed error={posts.error} onRetry={posts.retry} />}
        {posts.data === undefined && posts.error === null && <Loading>Finding posts in {current.label}…</Loading>}
        {posts.data === null && <Message tone="info">Browsing posts by topic isn't available yet.</Message>}
        {posts.data && (
          <PostResults
            posts={posts.data}
            onOpen={() => void api.noteSearchSelection('focus', current.legacySlug ?? undefined).catch(() => undefined)}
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
    )
  const shown = words ? topics.filter((t) => normalizeSearch(t.label).includes(words)) : topics
  return (
    <div data-testid="topics">
      {shown.length === 0 ? (
        <EmptyState icon={<Search className="h-7 w-7" />} title="No topic found" body={`No topic matches "${filter.trim()}". Try another word.`} />
      ) : (
        <ul className="grid grid-cols-2 gap-2.5 md:grid-cols-3" aria-label="Topics" data-testid="topic-grid">
          {shown.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                aria-pressed={current?.id === t.id}
                onClick={() => onTopic(t.id)}
                className="flex min-h-[56px] w-full items-center gap-2.5 rounded-[14px] border border-hairline bg-card px-3 py-2.5 text-left text-sm font-semibold text-ink-900 transition-colors duration-150 ease-out hover:bg-ink-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
                data-testid="topic-card"
              >
                <TopicGlyph id={t.id} />
                <span className="min-w-0 flex-1 break-words">{t.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function TopicGlyph({ id }: { id: string }) {
  const Icon = topicIcon(id)
  return (
    <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-sp-secondary-tint text-brand-700" aria-hidden="true">
      <Icon className="size-4" />
    </span>
  )
}

/**
 * Search results for the open tab only (SP-GAM-002 section 10): For you,
 * posts (by their words, or every eligible post of a topic the words name);
 * People, people as cards. Topics filters its own grid. Switching tabs keeps
 * the search. One count per search and tab (no words, no member), with the
 * approved topic it matched.
 */
function SearchResults({
  tab,
  query,
  topics,
  onClear,
  onTab,
  api,
}: {
  tab: Exclude<TabKey, 'content'>
  query: string
  topics: Topic[] | null
  onClear: () => void
  onTab: (key: TabKey) => void
  api: AppApi
}) {
  const matched = matchingTopics(topics, query)
  const topicKey = matched.map((t) => t.slug).join(',')
  const wantsPeople = tab === 'creators'
  const people = useAsync(async () => (wantsPeople ? discoverPeopleCardsOf(api, query) : []), [api, query, wantsPeople], undefined, useListCacheKey(`discover:search:people:${wantsPeople}:${query}`))
  const posts = useAsync(async () => (wantsPeople ? [] : searchPostsWithTopics(api, query, matched)), [api, query, tab, topicKey], undefined, useListCacheKey(`discover:search:posts:${tab}:${topicKey}:${query}`))
  const done = people.data !== undefined && posts.data !== undefined
  // Measurement (20261204000000): the approved topic it matched, when exactly one.
  const topicSlug = matched.length === 1 ? matched[0].slug : undefined
  const found = (people.data?.length ?? 0) + (posts.data?.length ?? 0) > 0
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
          {wantsPeople ? 'People' : 'Posts'} for <strong>“{query}”</strong>
        </p>
        <button type="button" onClick={onClear} className={buttonClass('ghost', 'sm')}>
          Clear search
        </button>
      </div>
      {!done && !failed && <Loading>Searching…</Loading>}
      {people.error !== null && <ErrorNote error={people.error} />}
      {posts.error !== null && <ErrorNote error={posts.error} />}
      {posts.data === null && <Message tone="info">Searching posts isn't available yet. Try People.</Message>}
      {nothing && wantsPeople && (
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
      {nothing && !wantsPeople && (
        <EmptyState
          icon={<Search className="h-7 w-7" />}
          title="Nothing found"
          body={`No posts match "${query}". Try another word, or search People.`}
          action={
            <button type="button" onClick={() => onTab('creators')} className={buttonClass('secondary')}>
              Search people
            </button>
          }
        />
      )}
      {wantsPeople && people.data && people.data.length > 0 && (
        <section aria-labelledby="results-people">
          <h2 id="results-people" className="sr-only">
            People
          </h2>
          <PeopleGrid
            people={people.data}
            source="search"
            onOpen={opened}
            onChange={(id, next) => people.setData((xs) => xs?.map((x) => (x.id === id ? { ...x, ...next } : x)))}
          />
        </section>
      )}
      {!wantsPeople && posts.data && posts.data.length > 0 && (
        <section aria-labelledby="results-posts">
          <h2 id="results-posts" className="sr-only">
            Posts
          </h2>
          <PostResults posts={posts.data} empty={null} onOpen={opened} />
        </section>
      )}
    </div>
  )
}
