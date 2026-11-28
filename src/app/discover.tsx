import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Compass, Hash, Search, Sparkles, Users } from 'lucide-react'
import { EmptyState, PageHeader, buttonClass } from '../components/ui'
import { Message } from '../public/auth/AuthUi'
import { type DiscoverMember, type Post, type Topic } from './api'
import { useAppApi } from './AppApiContext'
import { ErrorNote, PostItem } from './components'
import { PersonSummary } from './profileDetails'
import { useTopicList } from './content'
import { DiscoverGoalHint } from './journey'

/**
 * Discover (SP-DESIGN-001: "find new value"), value and intent based
 * (20261203000000). One layout (SP-UX-003): the header, the search box and
 * three compact tabs, always in the same place; switching tabs or searching
 * changes only the results below. The tab is kept in the URL (?face=) so Back
 * and links work. Nothing about a search or a topic choice is stored.
 *
 * Each tab has one purpose and nothing from the others (UX-004-02):
 *  * For you: posts only, recommended by the server from the member's
 *    interests (relevance, recency and fair creator rotation; no popularity),
 *    each with why it is shown. Without interests: recent posts from across
 *    Splitpost, with a prompt to choose interests.
 *  * People: members to follow, those not followed yet first.
 *  * Topics: the topics, and the chosen topic's posts (?topic=).
 *
 * Home stays relationship driven (people you follow); Discover stays
 * interest driven (people you don't follow yet).
 */
const TABS = [
  { key: 'for-you', label: 'For you', purpose: 'Posts picked from your interests, from people you don’t follow yet.' },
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
  function choose(key: TabKey, focus = false, extra?: Record<string, string>) {
    setSubmitted('')
    setQuery('')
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
    choose(TABS[(to + TABS.length) % TABS.length].key, true)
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
      <PageHeader title="Discover" subtitle="What are you looking for today?" />
      <form onSubmit={search} role="search" className="mb-3 flex gap-2">
        <label htmlFor="discover-search" className="sr-only">
          Search people, posts and topics
        </label>
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" aria-hidden="true" />
          <input
            id="discover-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="People, posts or topics"
            className="block h-12 w-full rounded-2xl border border-ink-200 bg-white pl-10 pr-4 text-base text-ink-900 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
          />
        </div>
        <button type="submit" className={buttonClass('secondary')}>
          Search
        </button>
      </form>
      <div role="tablist" aria-label="Discover views" onKeyDown={onKeyDown} className="mb-4 flex border-b border-ink-200" data-testid="discover-tabs">
        {TABS.map((t, i) => (
          <button
            key={t.key}
            ref={(el) => {
              tabRefs.current[i] = el
            }}
            type="button"
            role="tab"
            id={`discover-tab-${t.key}`}
            aria-selected={!submitted && tab === t.key}
            aria-controls="discover-panel"
            tabIndex={tab === t.key ? 0 : -1}
            onClick={() => choose(t.key)}
            className={`-mb-px min-h-11 flex-1 border-b-2 px-2 text-[15px] font-semibold transition ${
              !submitted && tab === t.key ? 'border-brand-600 text-ink-900' : 'border-transparent text-ink-500 hover:text-ink-800'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div id="discover-panel" role="tabpanel" aria-labelledby={submitted ? undefined : `discover-tab-${tab}`} aria-label={submitted ? 'Search results' : undefined}>
        {submitted ? (
          <SearchResults query={submitted} topics={topics} onClear={clear} onTopic={openTopic} api={api} />
        ) : (
          <>
            <p className="mb-3 text-[13.5px] text-ink-600" data-testid="discover-purpose">
              {TABS.find((t) => t.key === tab)?.purpose}
            </p>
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

function useAsync<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | undefined>(undefined)
  const [error, setError] = useState<unknown>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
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

function PostResults({ posts, empty, onOpen }: { posts: Post[]; empty: ReactNode; onOpen?: () => void }) {
  if (posts.length === 0) return <>{empty}</>
  return (
    <ul className="space-y-3" onClickCapture={(e) => onOpen && (e.target as HTMLElement).closest('a') && onOpen()}>
      {posts.map((p) => (
        <li key={p.id}>
          {/* Why you're seeing this, from the server's own rule (no invented signal). */}
          {p.reason && (
            <p className="mb-1.5 flex items-center gap-1.5 text-[13px] font-semibold text-ink-700" data-testid="discover-reason">
              <Sparkles className="h-3.5 w-3.5 text-brand-700" aria-hidden="true" /> {p.reason}
            </p>
          )}
          <PostItem post={p} />
        </li>
      ))}
    </ul>
  )
}

/** For you: recommended posts only. */
function ForYou({ onBrowseTopics }: { onBrowseTopics: () => void }) {
  const api = useAppApi()
  const posts = useAsync(() => api.discoverPosts(), [api])
  // null: profile details aren't available, so whether interests are set is unknown.
  const mine = useAsync(async () => (await api.myDetails().catch(() => null))?.topics ?? null, [api])
  const noInterests = Array.isArray(mine.data) && mine.data.length === 0
  return (
    <div data-testid="for-you">
      <DiscoverGoalHint />
      {noInterests && posts.data && posts.data.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-brand-50 px-4 py-3 text-[13.5px] text-brand-900 ring-1 ring-brand-100" data-testid="for-you-no-interests">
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

/** People: members to follow, those who share your interests first; browse by interest. */
function Creators({ topics }: { topics: Topic[] | null }) {
  const api = useAppApi()
  // Getting started on Home and a topic's page can open People on an interest.
  const [params] = useSearchParams()
  const [topic, setTopic] = useState(() => params.get('interest') ?? '')
  const list = useAsync(() => api.discover('', topic || undefined), [api, topic])
  const mine = useAsync(async () => (await api.myDetails().catch(() => null))?.topics ?? [], [api])
  const people = useNotFollowedFirst(list.data, topic)
  const topicLabel = topics?.find((t) => t.slug === topic)?.label
  return (
    <div data-testid="people">
      <DiscoverGoalHint />
      {topics && topics.length > 0 && (
        <fieldset className="mb-2">
          <legend className="sr-only">Browse by interest</legend>
          <div className="flex flex-wrap gap-2">
            <button type="button" aria-pressed={topic === ''} onClick={() => setTopic('')} className={chip(topic === '')}>
              Everyone
            </button>
            {topics.map((t) => (
              <button key={t.slug} type="button" aria-pressed={topic === t.slug} onClick={() => setTopic(t.slug)} className={chip(topic === t.slug)}>
                {t.label}
              </button>
            ))}
          </div>
        </fieldset>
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
              <button type="button" onClick={() => setTopic('')} className={buttonClass('secondary')}>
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
            <h2 id="topic-posts-title" className="text-[15px] font-bold text-ink-900">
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

/** Search results: people, topics and posts for the words typed. */
function SearchResults({
  query,
  topics,
  onClear,
  onTopic,
  api,
}: {
  query: string
  topics: Topic[] | null
  onClear: () => void
  onTopic: (slug: string) => void
  api: ReturnType<typeof useAppApi>
}) {
  const people = useAsync(() => api.discover(query), [api, query])
  const posts = useAsync(async () => (query.length >= 2 ? api.searchPosts(query) : []), [api, query])
  const mine = useAsync(async () => (await api.myDetails().catch(() => null))?.topics ?? [], [api])
  const matchingTopics = (topics ?? []).filter((t) => t.label.toLowerCase().includes(query.toLowerCase()))
  const done = people.data !== undefined && posts.data !== undefined
  // Measurement (20261204000000): one count per search, whether it found anything, and the approved topic it matched.
  const topicSlug = matchingTopics.length === 1 ? matchingTopics[0].slug : undefined
  const found = (people.data?.length ?? 0) + (posts.data?.length ?? 0) + matchingTopics.length > 0
  useEffect(() => {
    if (done) void api.noteSearch('search', found, topicSlug).catch(() => undefined)
    // Once per search, when its results are in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, query])
  const opened = () => void api.noteSearchSelection('search', topicSlug).catch(() => undefined)
  const nothing = done && (people.data?.length ?? 0) === 0 && (posts.data?.length ?? 0) === 0 && matchingTopics.length === 0
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-ink-700" aria-live="polite">
          Results for <strong>“{query}”</strong>
        </p>
        <button type="button" onClick={onClear} className={buttonClass('ghost', 'sm')}>
          Clear search
        </button>
      </div>
      {!done && people.error === null && posts.error === null && <Loading>Searching…</Loading>}
      {nothing && (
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
      {matchingTopics.length > 0 && (
        <section aria-labelledby="results-topics">
          <h2 id="results-topics" className="mb-2 font-display text-[15px] font-bold text-ink-900">
            Topics
          </h2>
          <ul className="flex flex-wrap gap-2">
            {matchingTopics.map((t) => (
              <li key={t.slug}>
                <button type="button" onClick={() => onTopic(t.slug)} className={chip(false)}>
                  {t.label}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {people.error !== null && <ErrorNote error={people.error} />}
      {people.data && people.data.length > 0 && (
        <section aria-labelledby="results-people">
          <h2 id="results-people" className="mb-2 font-display text-[15px] font-bold text-ink-900">
            People
          </h2>
          <People people={people.data} topics={topics} myTopics={mine.data} onChange={people.reload} fromSearch onOpen={opened} />
        </section>
      )}
      {posts.error !== null && <ErrorNote error={posts.error} />}
      {posts.data && posts.data.length > 0 && (
        <section aria-labelledby="results-posts">
          <h2 id="results-posts" className="mb-2 font-display text-[15px] font-bold text-ink-900">
            Posts
          </h2>
          <PostResults posts={posts.data} empty={null} onOpen={opened} />
        </section>
      )}
    </div>
  )
}
