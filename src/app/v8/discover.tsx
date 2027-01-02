import { Fragment, useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Check, Share, Tag } from 'lucide-react'
import { discoverTopicPostsOf, type DiscoverPersonCard, type Post, type ReactionItem } from '../api'
import type { CatalogInterest, MyInterests, PopularKind, SearchAll } from '../api/ux13Topics'
import { TestAd, useTestAds } from './testAdCard'
import { useAppApi, useMaybeMyProfile } from '../AppApiContext'
import { ErrorNote, MemberAvatar, profilePath, useLoad } from '../components'
import { BackButton, useUrlChoice } from '../navigation'
import { mosaicKind, useBrokenMedia, useKeptGridScroll } from '../mosaicGrid'
import { tileLabel } from '../profileGrid'
import { usePostReactions, useReactionsOn } from '../reactions'
import { useToast } from '../../components/ui'
import { V8GlassButton } from '../v8Primitives'
import {
  CACHE,
  FollowButton,
  InterestButton,
  LINK_STATE,
  Scroller,
  SIGNATURE_PAGE,
  discoverPills,
  postsInInterest,
  interestPath,
  latestDiscoverPosts,
  loadCreatorsFrom,
  useCatalog,
  useUx13Discover,
} from '../discover13'
import { colourStyle, personStyle, rowColours } from './person'
import { ClassicGrid, ClassicGridSkeleton, ClassicReactionTile, ClassicTile } from './classicGrid'
import { TOP_REACTIONS_PATH } from './topReactionsPath'
import { reactionLabel, thumbFromItem, thumbFromTake, type ReactionThumbData } from './reactionThumb'
import './discover.css'

/**
 * Discover, its search results and the interest page (design_v3), the calmer look (founder approved, Dec 28, 2026):
 * the search, the topics in colour, then the classic grid (classicGrid.tsx), three across. Rendered only while
 * design_v3 is on (discover13.tsx picks these then); with it off Discover is exactly as before.
 *
 * The reads are the ones the app already makes. Only numbers a read gives are shown. Ranking is the server's (Popular,
 * likes), never Connection Points.
 */

const FOR_YOU = 'for-you'
type Pill = ReturnType<typeof discoverPills>[number]
type MemberSummaryLike = { id: string; username: string; displayName: string }
const firstName = (name: string) => name.trim().split(/\s+/)[0] || name

// ---------------------------------------------------------------------------
// The grid: three squares across (classicGrid.tsx), the first twice the size on For you.

export function V8Grid({ posts, label, ranked = false, lead = false, testId }: { posts: Post[]; label: string; ranked?: boolean; lead?: boolean; testId?: string }) {
  // The reactions among them, in one batched, cached read (each tile's own asks for the same).
  const takes = usePostReactions(posts.map((p) => p.id))
  return (
    <ClassicGrid label={label} testId={testId} lead={lead}>
      {posts.map((post, i) => {
        const reaction = takes.info.get(post.id)?.reaction ?? null
        const name = reaction ? reactionLabel(thumbFromTake(post, reaction)) : tileLabel(post, { length: post.media?.kind === 'video' })
        return <ClassicTile key={post.id} post={post} label={ranked ? `Number ${i + 1}. ${name}` : name} mark={ranked ? String(i + 1) : null} state={LINK_STATE} testId="mosaic-tile" />
      })}
    </ClassicGrid>
  )
}

/** Reactions as tiles, each in its corner frame. */
export function V8ReactionGrid({ items, label, testId }: { items: ReactionThumbData[]; label: string; testId?: string }) {
  const isBroken = useBrokenMedia()
  return (
    <ClassicGrid label={label} testId={testId}>
      {items
        .filter((d) => !isBroken(d.id))
        .map((d) => (
          <ClassicReactionTile key={d.id} d={d} state={LINK_STATE} />
        ))}
    </ClassicGrid>
  )
}

export const V8GridSkeleton = ClassicGridSkeleton

// ---------------------------------------------------------------------------
// A section head: the title (Inter 800), an optional "See all" link and an optional sub line.

function SectionHead({ id, title, sub, subTestId, seeAll }: { id: string; title: string; sub?: string | null; subTestId?: string; seeAll?: ReactNode }) {
  return (
    <div className="v8d-sh">
      <div className="min-w-0">
        <h2 id={id} className="v8d-sh-title">
          {title}
        </h2>
        {sub && (
          <p className="v8d-sub" data-testid={subTestId}>
            {sub}
          </p>
        )}
      </div>
      {seeAll}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Discover itself: the topics as coloured chips (V8TopicChips), then For you (V8ForYou), one stream of posts: the
// member's interests first (one app_discover_topic_posts read each, in the order chosen, one from each in turn), then
// this week's Popular in those interests, then the rest of Popular (what is trending overall); with no interests chosen,
// the For you feed (app_discover_feed) then Popular. Each post once, the member's own left out. One "Creators you may
// like" row after the first tiles. Shown a page at a time.

/** How many of the member's interests For you reads (one app_discover_topic_posts read each, the same read a pill makes). */
export const FOR_YOU_READS = 3
/** For you's page: the tiles shown at first and added by each Show more. */
export const FOR_YOU_PAGE = 18
/** The Creators you may like row comes after this many tiles (or after the stream when it is shorter). */
export const FOR_YOU_CREATORS_AFTER = 12

/**
 * The member's interests as Discover reads them: For you, then their own interests (a chosen topic counts as its
 * interest), else the catalog's standard interests (discoverPills' own rule). `own` says whether the interests are the
 * member's.
 */
export function v8DiscoverPills(catalog: CatalogInterest[], mine: MyInterests | null | undefined): { pills: Pill[]; own: boolean } {
  const base = discoverPills(catalog, mine)
  if (base[0]?.id === FOR_YOU) return { pills: base, own: false }
  return { pills: [{ id: FOR_YOU, label: 'For you', interest: null }, ...base], own: true }
}

/** Whether a post belongs to one of the interests: its topic (where the server gives it) names the interest or a topic of it. */
export function postInInterests(p: Pick<Post, 'topic'>, interests: ReadonlyArray<Pick<CatalogInterest, 'id' | 'legacySlug' | 'topics'>>): boolean {
  const t = p.topic
  if (!t) return false
  return interests.some((i) => t === i.id || (!!i.legacySlug && t === i.legacySlug) || i.topics.some((x) => x.id === t))
}

/** Several lists, one from each, in turn (the first of each, then the second ...), each post once. */
export function interleave(lists: ReadonlyArray<readonly Post[]>): Post[] {
  const out: Post[] = []
  const seen = new Set<string>()
  const longest = Math.max(0, ...lists.map((l) => l.length))
  for (let i = 0; i < longest; i++)
    for (const l of lists) {
      const p = l[i]
      if (p && !seen.has(p.id)) (seen.add(p.id), out.push(p))
    }
  return out
}

/**
 * For you's stream, in order: the member's interests' posts (one from each list in turn), then Popular's posts in those
 * interests (by topic, or already read in them), then the rest of Popular as the server ranks it. Each post once; the
 * member's own and any whose picture failed are left out.
 */
export function forYouStream(lists: ReadonlyArray<readonly Post[]>, popular: readonly Post[], interests: ReadonlyArray<Pick<CatalogInterest, 'id' | 'legacySlug' | 'topics'>>, me: string | null, broken: (id: string) => boolean = () => false): Post[] {
  const keep = (p: Post) => p.author.id !== me && !broken(p.id)
  const first = interleave(lists.map((l) => l.filter(keep)))
  const ids = new Set(first.map((p) => p.id))
  const pop = popular.filter((p) => keep(p) && !ids.has(p.id))
  const inThem = interests.length > 0 ? pop.filter((p) => postInInterests(p, interests)) : []
  const rest = pop.filter((p) => !inThem.includes(p))
  const out: Post[] = []
  const seen = new Set<string>()
  for (const p of [...first, ...inThem, ...rest]) if (!seen.has(p.id)) (seen.add(p.id), out.push(p))
  return out
}

/** The catalog and the member's own interests (the same cached reads every view uses). */
function useDiscoverInterests() {
  const api = useAppApi()
  const { myInterests } = useUx13Discover()
  const catalog = useCatalog(`${CACHE}:v3:catalog`)
  const mine = useLoad(async () => (myInterests ? ((await api.ux13Topics?.myInterests()) ?? null) : null), [api, myInterests], { cacheKey: `${CACHE}:v3:mine` })
  const interests = catalog.data?.interests ?? []
  const known = (catalog.data !== undefined || catalog.error !== null) && (mine.data !== undefined || mine.error !== null || !myInterests)
  const { pills, own } = known ? v8DiscoverPills(interests, mine.data) : { pills: [] as Pill[], own: false }
  const ownInterests = own ? pills.flatMap((p) => (p.interest ? [p.interest] : [])) : []
  return { myInterests, catalog, mine, interests, known, own, ownInterests }
}

type Creator = DiscoverPersonCard & { isNewCreator?: boolean }

/** The topics, in colour: For you (Discover itself), the member's interests (else the catalog's), then every interest. */
export function V8TopicChips({ forYou }: { forYou: boolean }) {
  const { interests, known, own, ownInterests } = useDiscoverInterests()
  const first = own ? ownInterests : interests.filter((i) => i.sensitivity === 'standard')
  const shown = first.slice(0, 8)
  return (
    <nav aria-label="Topics">
      <ul className="v8d-chips no-scrollbar" data-testid="discover-topics">
        <li>
          <Link to="/app/discover" replace className="v8d-chip" data-on={forYou ? 'true' : undefined} aria-current={forYou ? 'page' : undefined} data-testid="discover-pill-for-you">
            For you
          </Link>
        </li>
        {shown.map((i, n) => (
          <li key={i.id}>
            <Link to={interestPath(i)} className="v8d-chip" style={topicStyle(n)} aria-label={own ? `${i.label}, one of your interests` : undefined} data-mine={own ? '' : undefined} data-testid="topic-chip">
              {i.label}
            </Link>
          </li>
        ))}
        {known && interests.length > 0 && (
          <li>
            <Link to="/app/discover/topics" className="v8d-chip" data-look="all" data-testid="discover-all-interests">
              All interests
            </Link>
          </li>
        )}
      </ul>
    </nav>
  )
}

/** A topic's colour by its place: coral first, as the chips read best beside the cobalt For you. */
const topicStyle = (n: number) => colourStyle(1 + (n % 5))

/** For you. `feed` latest: the newest For you posts instead (Filters); `kind`: photos, videos or words only. */
export function V8ForYou({ feed = 'popular', kind = null }: { feed?: 'popular' | 'latest'; kind?: PopularKind | null }) {
  const api = useAppApi()
  const me = useMaybeMyProfile()?.profile.id ?? null
  const { known, ownInterests } = useDiscoverInterests()
  const isBroken = useBrokenMedia()
  const reactionsOn = useReactionsOn()
  const sources = ownInterests.slice(0, FOR_YOU_READS)
  const ids = sources.map((i) => i.id).join(',')
  // The member's interests' reads (a failed one only leaves its posts out), or the For you feed with none chosen.
  const lists = useLoad(
    async (): Promise<Post[][]> => {
      if (!known) return []
      if (feed === 'latest') return [await latestDiscoverPosts(api)]
      if (sources.length === 0) return [(await api.discoverFeed()) ?? []]
      const read = (i: CatalogInterest) => discoverTopicPostsOf(api, { id: i.id, label: i.label, legacySlug: i.legacySlug, source: 'taxonomy' }).then((x) => x ?? [])
      return Promise.all(sources.map((i) => read(i).catch(() => [] as Post[])))
    },
    [api, feed, ids, known],
    { cacheKey: `${CACHE}:v82:for-you:${feed}:${known ? ids || 'feed' : 'wait'}` },
  )
  const popular = useLoad(async () => (feed === 'latest' ? [] : ((await api.ux13Topics?.popularPosts(kind, SIGNATURE_PAGE)) ?? [])), [api, feed, kind], { cacheKey: `${CACHE}:v82:popular:${feed}:${kind ?? 'all'}` })
  const creators = useLoad(() => loadCreatorsFrom(api, null), [api], { cacheKey: `${CACHE}:v8:creators` })
  const [shown, setShown] = useState(FOR_YOU_PAGE)
  const [followed, setFollowed] = useState<Record<string, boolean>>({})
  const testAds = useTestAds(0, 'discover')
  useKeptGridScroll(`discover:for-you:${feed}:${kind ?? 'all'}`, lists.data !== undefined)
  const ofKind = (p: Post) => !kind || mosaicKind(p) === kind
  const read = (lists.data ?? []).map((l) => l.filter(ofKind))
  const stream =
    feed === 'latest'
      ? (read[0] ?? []).filter((p) => !isBroken(p.id))
      : forYouStream(read, popular.data ?? [], sources, me, isBroken)
  const loading = !known || (lists.data === undefined && lists.error === null) || (feed !== 'latest' && popular.data === undefined && popular.error === null)
  // Creators you may like: people app_discover_creators suggests (never the member, never someone followed), those
  // whose posts are in the stream first, then those posting in the member's interests, then the rest.
  const people = (creators.data?.rows ?? []).filter((c) => c.id !== me && !c.followedByMe)
  const inStream = new Set(stream.map((p) => p.author.id))
  const ranked = [...people.filter((c) => inStream.has(c.id)), ...people.filter((c) => !inStream.has(c.id) && sources.some((i) => postsInInterest(c, i))), ...people.filter((c) => !inStream.has(c.id) && !sources.some((i) => postsInInterest(c, i)))]
  const rowPeople = ranked.slice(0, 8)
  const what = feed === 'latest' ? 'Latest posts' : 'Posts for you'
  if (lists.error !== null && !lists.data) return <ErrorNote error={lists.error} />
  if (loading && stream.length === 0) return <V8GridSkeleton label={`Loading ${what.toLowerCase()}`} lead />
  if (stream.length === 0)
    return (
      <div className="v8d-empty" data-testid="discover-empty">
        <b>{kind ? 'Nothing of this kind yet' : 'Nothing for you yet'}</b>
        <span>{kind ? 'Try another kind of post in Filters.' : 'New posts appear here as people share them. Pick interests or search for a creator in the meantime.'}</span>
      </div>
    )
  const page = stream.slice(0, shown)
  const row =
    rowPeople.length > 0 ? (
      <V8CreatorsRow
        people={rowPeople}
        sources={sources}
        following={(id, base) => followed[id] ?? base}
        onFollow={(id) => (f) => setFollowed((m) => ({ ...m, [id]: f }))}
      />
    ) : null
  // The creators row after 12 tiles (or the last one), and the test ads after full rows, never both in one place.
  const creatorsAfter = Math.min(FOR_YOU_CREATORS_AFTER, page.length)
  const ads = testAds?.rows(page.length, stream.length > shown, row ? creatorsAfter : undefined)
  const parts = [...new Set([0, creatorsAfter, ...(ads?.keys() ?? [])])].filter((n) => n < page.length).sort((a, b) => a - b)
  return (
    <section aria-labelledby="v8d-fy" className="v8d-fy" data-testid="discover-for-you" data-feed={feed} data-scope={feed === 'latest' ? 'latest' : sources.length > 0 ? 'mix' : 'feed'}>
      <h2 id="v8d-fy" className="sr-only">
        {what}
      </h2>
      <div data-testid="discover-grid">
        {parts.map((from, i) => {
          const posts = page.slice(from, parts[i + 1])
          const ad = ads?.get(from + posts.length)
          return (
            <Fragment key={from}>
              {posts.length > 0 && <V8Grid posts={posts} label={i === 0 ? what : `More ${what.toLowerCase()}`} lead={from === 0 && page.length > 3} />}
              {ad && <TestAd place={ad} />}
              {from + posts.length === creatorsAfter && row}
            </Fragment>
          )
        })}
      </div>
      {stream.length > shown ? (
        <button type="button" className="v8d-btn v8d-more" data-look="secondary" onClick={() => setShown((n) => n + FOR_YOU_PAGE)} data-testid="discover-for-you-more">
          Show more
        </button>
      ) : (
        <p className="v8d-end" data-testid="discover-end">
          {feed === 'latest' ? 'You’re up to date with the newest posts.' : 'You’re up to date. '}
          {feed !== 'latest' && (
            <Link to="/app/discover/popular" className="v8d-end-link" data-testid="discover-popular-link">
              See this week’s popular posts
            </Link>
          )}
          {feed !== 'latest' && reactionsOn && (
            <Link to={TOP_REACTIONS_PATH} className="v8d-end-link" data-testid="discover-top-reactions-link">
              Top reactions across Splitpost
            </Link>
          )}
        </p>
      )}
    </section>
  )
}

/** Creators you may like: one compact sideways row, each a face, the first name, what they post about and Follow. */
function V8CreatorsRow({ people, sources, following, onFollow }: { people: Creator[]; sources: CatalogInterest[]; following: (id: string, base: boolean) => boolean; onFollow: (id: string) => (f: boolean) => void }) {
  const rings = rowColours(people.map((c) => c.id))
  return (
    <section aria-labelledby="v8d-cyml" className="v8d-cyml" data-testid="discover-creators-row">
      <SectionHead
        id="v8d-cyml"
        title="Creators you may like"
        seeAll={
          <Link to="/app/discover?tab=creators" replace className="v8d-lk" aria-label="See all creators" data-testid="discover-creators-see-all">
            See all
          </Link>
        }
      />
      <Scroller label="Creators you may like" className="v8d-rail v8d-cyml-rail">
        {people.map((c, i) => {
          const to = profilePath(c)
          const about = sources.find((s) => postsInInterest(c, s))?.label ?? c.postingTopics[0]?.label ?? (c.isNewCreator ? 'New creator' : null)
          const who = (
            <>
              <span className="v8d-ring v8d-ring-big" style={{ '--v8d-ring': rings[i].ring } as CSSProperties} aria-hidden="true">
                <MemberAvatar member={c} size={64} />
              </span>
              <span className="v8d-face-name">{firstName(c.displayName)}</span>
              {about && <span className="v8d-face-about">{about}</span>}
            </>
          )
          return (
            <div key={c.id} className="v8d-cy snap-start" data-testid="discover-creator">
              {to ? (
                <Link to={to} className="v8d-cy-link" aria-label={`Open ${c.displayName}`} data-testid="discover-creator-link">
                  {who}
                </Link>
              ) : (
                <div className="v8d-cy-link">{who}</div>
              )}
              <FollowButton person={{ ...c, followedByMe: following(c.id, c.followedByMe) }} source="discover" onChange={onFollow(c.id)} look="v8-row" />
            </div>
          )
        })}
      </Scroller>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Every interest (See all interests, /app/discover/topics): soft tinted tiles, the member's own first and marked.

function V8InterestTile({ interest: i, index, mine = false }: { interest: CatalogInterest; index: number; mine?: boolean }) {
  return (
    <Link to={interestPath(i)} className="v8d-it" style={topicStyle(index)} aria-label={mine ? `${i.label}, one of your interests` : undefined} data-mine={mine ? '' : undefined} data-testid="topic-tile">
      <span className="v8d-it-name">{i.label}</span>
      <span className="v8d-it-desc">{i.description || `${i.topics.length} ${i.topics.length === 1 ? 'topic' : 'topics'}`}</span>
      {mine && (
        <span className="v8d-it-mine" aria-hidden="true" data-testid="discover-interest-mine">
          <Check className="size-3.5" strokeWidth={3} />
          Yours
        </span>
      )}
    </Link>
  )
}

export function V8InterestsGrid() {
  const { myInterests, mine, interests, own, ownInterests } = useDiscoverInterests()
  const ownIds = new Set(ownInterests.map((i) => i.id))
  const others = interests.filter((i) => !ownIds.has(i.id))
  return (
    <div data-testid="topics-grid">
      {myInterests && mine.data?.available === true && (
        <Link to="/app/interests" className="v8d-lk v8d-it-edit" data-testid={own ? 'discover-edit-interests' : 'discover-choose-interests'}>
          {own ? 'Edit your interests' : 'Choose your interests'}
        </Link>
      )}
      <div className="v8d-it-grid">
        {ownInterests.map((i, n) => (
          <V8InterestTile key={i.id} interest={i} index={n} mine />
        ))}
        {others.map((i, n) => (
          <V8InterestTile key={i.id} interest={i} index={ownInterests.length + n} />
        ))}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// The latest reactions (app_reactions_feed: from the people the member follows and their Clique), as reaction tiles,
// a page at a time by the last one's cursor. v8.3: on the Top reactions page (Discover has no Reactions view now).

/** The latest reactions' page size (app_reactions_feed's own). */
export const REACTIONS_PAGE = 20

export function V8LatestReactionsPart({ first }: { first: ReactionItem[] }) {
  const api = useAppApi()
  const [items, setItems] = useState<ReactionItem[]>(first)
  const [more, setMore] = useState(first.length >= REACTIONS_PAGE)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  useEffect(() => {
    setItems(first)
    setMore(first.length >= REACTIONS_PAGE)
  }, [first])
  const loadMore = async () => {
    const last = items.at(-1)
    if (!last || !api.reactionsFeed) return
    setBusy(true)
    setError(null)
    try {
      const next = (await api.reactionsFeed({ createdAt: last.createdAt, id: last.id }, REACTIONS_PAGE)) ?? []
      setItems((xs) => [...xs, ...next.filter((n) => !xs.some((x) => x.id === n.id))])
      setMore(next.length >= REACTIONS_PAGE)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section aria-labelledby="v8d-latr" className="v8d-sec" data-testid="discover-latest-reactions">
      <SectionHead id="v8d-latr" title="Latest reactions" sub="From your Clique and the people you follow" />
      <V8ReactionGrid items={items.map(thumbFromItem)} label="Latest reactions" testId="discover-reactions-grid" />
      {error !== null && <ErrorNote error={error} />}
      {more && (
        <button type="button" disabled={busy} onClick={() => void loadMore()} className="v8d-btn v8d-more" data-look="secondary" data-testid="discover-reactions-more">
          {busy ? 'Loading…' : 'Show more'}
        </button>
      )}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Search results: the same search (app_search_*, ux13Topics.searchAll); filter pills over the same answer (All,
// Creators, Posts, Interests: the prototype's names), then Interests (interests and their topics), Creators and Posts.

type SearchFilter = 'all' | 'creators' | 'posts' | 'topics'
const SEARCH_FILTERS: Array<[SearchFilter, string]> = [
  ['all', 'All'],
  ['creators', 'Creators'],
  ['posts', 'Posts'],
  ['topics', 'Interests'],
]
const SEARCH_FILTER_KEYS: readonly SearchFilter[] = SEARCH_FILTERS.map(([k]) => k)

export function V8SearchResults({ q, cacheKey }: { q: string; cacheKey: string }) {
  const api = useAppApi()
  const results = useLoad(async () => (await api.ux13Topics?.searchAll(q)) ?? null, [api, q], { cacheKey })
  useKeptGridScroll(`discover-search:${q}`, results.data !== undefined)
  // v8.3 Back: the results filter is in the address (?show=), so Back from a result returns to the same filter.
  const [filter, setFilter] = useUrlChoice<SearchFilter>('show', SEARCH_FILTER_KEYS)
  const data: SearchAll | null | undefined = results.data
  const setFollowing = (id: string, following: boolean) =>
    results.setData((d) => (d ? { ...d, creators: d.creators.map((x) => (x.id === id ? { ...x, followedByMe: following } : x)) } : d))
  if (results.error !== null && !data) return <ErrorNote error={results.error} />
  if (data === undefined) return <V8GridSkeleton label="Searching" />
  const none = !data || (data.creators.length === 0 && data.topics.length === 0 && data.posts.length === 0)
  const show = (what: SearchFilter) => filter === 'all' || filter === what
  return (
    <div className="flex flex-col" data-testid="discover-search-results" data-v8="search" aria-live="polite">
      {none ? (
        <div className="v8d-empty" data-testid="discover-search-empty">
          <b>No results for “{q}”</b>
          <span>Try a topic like Football (Soccer) or Gospel, or a creator's name.</span>
        </div>
      ) : (
        <>
          <div role="group" aria-label="Show results" className="v8d-pills no-scrollbar" data-testid="v8-search-filters">
            {SEARCH_FILTERS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                className="v8d-pill"
                aria-pressed={filter === key}
                data-on={filter === key ? 'true' : undefined}
                onClick={() => setFilter(key)}
                data-testid={`v8-search-filter-${key}`}
              >
                {label}
              </button>
            ))}
          </div>
          {show('topics') && data.topics.length > 0 && (
            <section aria-labelledby="v8d-s-topics">
              <h2 id="v8d-s-topics" className="v8d-lhead">
                Interests
              </h2>
              <div className="v8d-tags">
                {data.topics.map((t) => (
                  <Link key={t.id} to={t.kind === 'interest' ? interestPath(t) : `${interestPath({ id: t.interest })}/${encodeURIComponent(t.id)}`} className="v8d-tag">
                    <Tag className="size-4 shrink-0" strokeWidth={2} aria-hidden="true" />
                    {t.label}
                    {t.kind === 'topic' && <span className="font-medium">&nbsp;· {t.interestLabel}</span>}
                  </Link>
                ))}
              </div>
            </section>
          )}
          {show('creators') && data.creators.length > 0 && (
            <section aria-labelledby="v8d-s-creators">
              <h2 id="v8d-s-creators" className="v8d-lhead">
                Creators
              </h2>
              <ul className="v8d-list" role="list" data-testid="v8-search-creators">
                {data.creators.map((c) => {
                  const to = profilePath(c)
                  const who = (
                    <>
                      <MemberAvatar member={c} size={48} />
                      <span className="v8d-list-text">
                        <b>{c.displayName}</b>
                        <span>@{c.username}</span>
                      </span>
                    </>
                  )
                  return (
                    <li key={c.id} className="v8d-list-row" data-testid="creator-row">
                      {to ? (
                        <Link to={to} className="v8d-list-who">
                          {who}
                        </Link>
                      ) : (
                        <span className="v8d-list-who">{who}</span>
                      )}
                      <FollowButton person={c} source="search" onChange={(f) => setFollowing(c.id, f)} look="v8-row" />
                    </li>
                  )
                })}
              </ul>
            </section>
          )}
          {show('posts') && data.posts.length > 0 && (
            <section aria-labelledby="v8d-s-posts">
              <h2 id="v8d-s-posts" className="v8d-lhead">
                Posts
              </h2>
              <V8Grid posts={data.posts} label={`Posts matching ${q}`} testId="discover-search-grid" />
            </section>
          )}
          {filter !== 'all' &&
            ((filter === 'topics' && data.topics.length === 0) || (filter === 'creators' && data.creators.length === 0) || (filter === 'posts' && data.posts.length === 0)) && (
              <div className="v8d-empty" data-testid="discover-search-filter-empty">
                <b>No {filter === 'topics' ? 'interests' : filter} for “{q}”</b>
                <span>Try All to see everything that matched.</span>
              </div>
            )}
        </>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// The interest page (and a topic's page): the picture full bleed fading into its colour, the "Interest" kicker, the
// name huge, the description, Follow and Share; the sub-topics; the creators in it; Top and New; the posts.

type TopicSort = 'top' | 'new' | 'reactions'
const TOPIC_TABS: Array<[TopicSort, string]> = [
  ['top', 'Top'],
  ['new', 'New'],
  ['reactions', 'Reactions'],
]
const TOPIC_SORTS: readonly TopicSort[] = TOPIC_TABS.map(([k]) => k)

type InterestCreator = MemberSummaryLike & { listed: boolean; followedByMe: boolean; postingTopics: DiscoverPersonCard['postingTopics']; isNewCreator?: boolean }

/**
 * The interest page's creators: those app_discover_creators lists who post in it (the interest, one of its topics or
 * its legacy slug; on a topic's page, that topic), in the read's order, then the authors of the posts read so far.
 * Each once, never the member.
 */
export function interestCreators(rows: readonly Creator[], posts: readonly Post[], interest: CatalogInterest, topic: { id: string } | null, me: string | null): InterestCreator[] {
  const inIt = (c: Creator) => (topic ? c.postingTopics.some((t) => t.id === topic.id) : postsInInterest(c, interest))
  const out: InterestCreator[] = []
  const seen = new Set<string>(me ? [me] : [])
  for (const c of rows) if (!seen.has(c.id) && inIt(c)) (seen.add(c.id), out.push({ ...c, listed: true }))
  for (const p of posts) if (!seen.has(p.author.id)) (seen.add(p.author.id), out.push({ ...p.author, listed: false, followedByMe: false, postingTopics: [] }))
  return out
}

export function V8TopicView({
  interest,
  topic,
  title,
  blurb,
  posts,
  error,
  more,
  busy,
  onMore,
  myInterests,
  node,
}: {
  interest: CatalogInterest
  topic: { id: string; label: string } | null
  title: string
  blurb: string
  posts: Post[] | null
  error: unknown
  more: boolean
  busy: boolean
  onMore: () => void
  myInterests: boolean
  node: string
}) {
  const me = useMaybeMyProfile()?.profile.id ?? null
  const isBroken = useBrokenMedia()
  const navigate = useNavigate()
  // v8.3 Back: Top, New or Reactions is in the address (?sort=), so Back from a post opened here returns to it.
  const [sort, setSort] = useUrlChoice<TopicSort>('sort', TOPIC_SORTS)
  const list = (posts ?? []).filter((p) => !isBroken(p.id))
  // Top: the most liked of the posts read so far (likes only, never Connection Points); New: newest first, as read.
  // Reactions (the prototype's third tab): the posts read so far that are reactions (takes), from the same batched read
  // the tiles' reaction badges use; the tab shows only once that read has answered and found some.
  const takes = usePostReactions(list.map((p) => p.id))
  const reactionPosts = list.filter((p) => !!takes.info.get(p.id)?.reaction)
  const tabs = TOPIC_TABS.filter(([key]) => key !== 'reactions' || (takes.settled && reactionPosts.length > 0))
  const current: TopicSort = tabs.some(([k]) => k === sort) ? sort : 'top'
  const shown = current === 'top' ? [...list].sort((a, b) => b.likeCount - a.likeCount) : current === 'reactions' ? reactionPosts : list
  // Creators in it (v8.3, founder: "creators in those areas"): app_discover_creators (the read Discover already makes;
  // it takes no interest, so its rows are kept by the interests they post in, which each row carries), then the other
  // people whose posts are on the page. Never the member.
  const api = useAppApi()
  const creators = useLoad(() => loadCreatorsFrom(api, null), [api], { cacheKey: `${CACHE}:v8:creators` })
  const [followed, setFollowed] = useState<Record<string, boolean>>({})
  // Shown once the read has answered, so its creators never arrive in front of a row already snapped in place.
  const people = creators.data !== undefined || creators.error !== null ? interestCreators(creators.data?.rows ?? [], list, interest, topic, me) : []
  const rings = rowColours(people.slice(0, 12).map((c) => c.id))
  const solid = useScrolledPast(90)
  return (
    <section aria-label={title} className="v8d-topic" data-testid="topic-page" data-v8-push="" data-v8="topic">
      <div className="v8d-bar" data-solid={solid ? '' : undefined} data-testid="v8-topic-bar">
        <BackButton parent={topic ? interestPath(interest) : '/app/discover'} className="v8d-back" />
        <span className="v8d-bar-title" aria-hidden={!solid}>
          {solid ? title : ''}
        </span>
        <ShareInterest title={title} />
      </div>
      <TopicHero interest={interest} topic={topic} title={title} blurb={blurb} myInterests={myInterests} node={node} />
      {!topic && interest.topics.length > 0 && (
        <nav aria-label={`Topics in ${interest.label}`}>
          <ul className="v8d-chips no-scrollbar" data-testid="v8-subtopics">
            {interest.topics.map((t, i) => (
              <li key={t.id}>
                <Link to={`${interestPath(interest)}/${encodeURIComponent(t.id)}`} className="v8d-chip" style={topicStyle(i)}>
                  {t.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {people.length > 0 && (
        <section aria-labelledby="v8d-t-creators" className="v8d-sec" data-testid="v8-interest-creators">
          <SectionHead
            id="v8d-t-creators"
            title={`Creators in ${title}`}
            seeAll={
              <Link to="/app/discover?tab=creators" className="v8d-lk" aria-label="See all creators" data-testid="v8-interest-creators-see-all">
                See all
              </Link>
            }
          />
          <Scroller label={`Creators in ${title}`} className="v8d-rail v8d-cyml-rail">
            {people.slice(0, 12).map((c, i) => {
                  const to = profilePath(c)
              const about = c.listed ? (c.postingTopics.find((t) => t.id === node)?.label ?? c.postingTopics[0]?.label ?? (c.isNewCreator ? 'New creator' : null)) : 'Posts here'
              const inner = (
                <>
                  <span className="v8d-ring v8d-ring-big" style={{ '--v8d-ring': rings[i].ring } as CSSProperties} aria-hidden="true">
                    <MemberAvatar member={c} size={64} />
                  </span>
                  <span className="v8d-face-name">{firstName(c.displayName)}</span>
                  {about && <span className="v8d-face-about">{about}</span>}
                </>
              )
              return (
                <div key={c.id} className="v8d-cy snap-start" data-testid="v8-interest-creator-card" data-listed={c.listed ? '' : undefined}>
                  {to ? (
                    <Link to={to} className="v8d-cy-link" aria-label={c.displayName} data-testid="v8-interest-creator">
                      {inner}
                    </Link>
                  ) : (
                    <span className="v8d-cy-link" data-testid="v8-interest-creator">
                      {inner}
                    </span>
                  )}
                  {c.listed && <FollowButton person={{ ...c, followedByMe: followed[c.id] ?? c.followedByMe }} source="discover" onChange={(f) => setFollowed((m) => ({ ...m, [c.id]: f }))} look="v8-row" />}
                </div>
              )
            })}
          </Scroller>
        </section>
      )}
      {error !== null && <ErrorNote error={error} />}
      {posts === null && error === null ? (
        <V8GridSkeleton />
      ) : posts && posts.length === 0 && error === null ? (
        <div className="v8d-empty v8d-empty-card" data-testid="topic-empty">
          <b>No posts in {title} yet</b>
          <span>Be the first to post about it.</span>
          <button type="button" onClick={() => navigate('/app/new')} className="v8d-btn" data-look="primary">
            Create a post
          </button>
        </div>
      ) : (
        list.length > 0 && (
          <>
            <div role="tablist" aria-label={`Posts in ${title}`} className="v8-seg v8d-tabs" data-testid="v8-interest-tabs">
              {tabs.map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={current === key}
                  tabIndex={current === key ? 0 : -1}
                  onClick={() => setSort(key)}
                  onKeyDown={(e) => {
                    // Arrow keys move between the tabs (and choose), wrapping at the ends.
                    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
                    e.preventDefault()
                    const at = tabs.findIndex(([k]) => k === current)
                    const next: TopicSort = tabs[(at + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length][0]
                    setSort(next)
                    ;(e.currentTarget.parentElement?.querySelector(`[data-testid="v8-interest-tab-${next}"]`) as HTMLElement | null)?.focus()
                  }}
                  data-testid={`v8-interest-tab-${key}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div role="tabpanel" aria-label={current === 'top' ? 'Top posts' : current === 'new' ? 'New posts' : 'Reactions'}>
              {current === 'reactions' ? (
                <>
                  <V8ReactionGrid items={reactionPosts.map((p) => thumbFromTake(p, takes.info.get(p.id)?.reaction ?? null))} label={`Reactions in ${title}`} testId="v8-interest-grid" />
                  <Link to={TOP_REACTIONS_PATH} className="v8d-more-link v8d-more-link-solo" data-testid="v8-interest-top-reactions">
                    Top reactions across Splitpost
                  </Link>
                </>
              ) : (
                <V8Grid posts={shown} label={`Posts in ${title}`} testId="v8-interest-grid" />
              )}
            </div>
            {more && (
              <button type="button" disabled={busy} onClick={onMore} className="v8d-btn v8d-more" data-look="secondary" data-testid="v8-interest-more">
                {busy ? 'Loading…' : 'Show more'}
              </button>
            )}
          </>
        )
      )}
    </section>
  )
}

function TopicHero({ interest, topic, title, blurb, myInterests, node }: { interest: CatalogInterest; topic: { id: string; label: string } | null; title: string; blurb: string; myInterests: boolean; node: string }) {
  return (
    <header className="v8d-thero" style={personStyle(interest.id)} data-testid="v8-topic-hero">
      <span className="v8d-thero-kick">{topic ? 'Topic' : 'Interest'}</span>
      <h1 className="v8d-thero-name">{title}</h1>
      {topic && (
        <Link to={interestPath(interest)} className="v8d-thero-part">
          Part of {interest.label}
        </Link>
      )}
      <p className="v8d-thero-blurb">{blurb}</p>
      <div className="v8d-thero-acts">
        {myInterests && <InterestButton interest={interest} node={node} look="v8" />}
        <ShareInterest title={title} inline />
      </div>
    </header>
  )
}

/** Share: the page's own address (members only), through the phone's share sheet where there is one, else copied. */
function ShareInterest({ title, inline = false }: { title: string; inline?: boolean }) {
  const toast = useToast()
  const { pathname } = useLocation()
  const share = async () => {
    // The page's own address (no query or state), from the router.
    const url = new URL(pathname, window.location.origin).href
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title, url })
        return
      }
      await navigator.clipboard.writeText(url)
      toast({ tone: 'success', title: 'Link copied' })
    } catch (e) {
      if ((e as { name?: string } | null)?.name === 'AbortError') return
      toast({ tone: 'danger', title: 'Couldn’t share this page. Try again.' })
    }
  }
  if (inline)
    return (
      <button type="button" className="v8d-btn" data-look="pill" onClick={() => void share()} data-testid="v8-topic-share">
        <Share className="size-4" strokeWidth={2.2} aria-hidden="true" />
        Share
      </button>
    )
  return <V8GlassButton label={`Share ${title}`} on="media" icon={<Share className="size-5" strokeWidth={2.2} />} onClick={() => void share()} className="v8d-bar-share" testId="v8-topic-share-top" />
}

/** Whether the window has scrolled past `y` (the clear header turns solid). */
function useScrolledPast(y: number): boolean {
  const [past, setPast] = useState(false)
  useEffect(() => {
    const on = () => setPast(window.scrollY > y)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [y])
  return past
}

