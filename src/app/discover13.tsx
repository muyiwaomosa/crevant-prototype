import { useEffect, useId, useState, type FormEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Search, SlidersHorizontal, X } from 'lucide-react'
import clsx from 'clsx'
import { discoverPeopleCardsOf, discoverTopicPostsOf, type AppApi, type DiscoverPersonCard, type Post } from './api'
import type { CatalogInterest, CreatorCohort, MyInterests, PopularKind, SearchCreator } from './api/ux13Topics'
import { useAppApi } from './AppApiContext'
import { ErrorNote, MemberAvatar, PostItem, RelationshipButtons, profilePath, useLoad } from './components'
import { BackButton, useKeptOpen, useKeptScrollX, useListCacheKey, useUrlParamSetter } from './navigation'
import { loadFeatures, peekFeatures } from './onboarding'
import { InterestConsentSheet } from './myInterests'
import { ContextRailPortal, SideCard } from './shell'
import { railShowsCreators } from './ux13Layout'
import { useDesignV2On, useDesignV3On } from './designV2'
import { useMaybeMyProfile } from './AppApiContext'
import { capacityLabel, useCliqueLimit } from './cliqueLimit'
import { MosaicGrid, MosaicSkeleton, MosaicTile, markMediaBroken, mosaicKind, useBrokenMedia, useKeptGridScroll, useSignatureOn } from './mosaicGrid'
import { usePhotoLinks } from './media'
import { useVideoLinks } from './video'
import { HEADER_TITLE_CLASS, HeaderLead, useHeaderLead } from './headerLead'
import './profileSignature.css'

/**
 * SP-UX-002 v1.3 S4, Discover (baseline m03, d03), behind ux13_discover: a search button, Personalize your feed
 * (while ux13_my_interests is on), Explore Topics, Popular Posts and Creators to Discover, each with See All; one
 * search across creators, topics and posts; and the topic pages (/app/topics/:interest and
 * /app/topics/:interest/:topic). With the switch off none of this renders: Discover is exactly as before and the
 * other addresses are the app's own "not found".
 */

/** ux13_discover and ux13_my_interests, read synchronously once loaded (like useUx13). Absent means off. */
export function useUx13Discover(): { discover: boolean; myInterests: boolean; loaded: boolean } {
  const api = useAppApi()
  const [f, setF] = useState(() => peekFeatures(api))
  useEffect(() => {
    let live = true
    loadFeatures(api).then((x) => live && setF(x))
    return () => {
      live = false
    }
  }, [api])
  return { discover: f?.ux13Discover === true, myInterests: f?.ux13MyInterests === true, loaded: f !== undefined }
}

/** Renders the page only while ux13_discover is on; otherwise the app's own "not found" (as before). */
export function Ux13DiscoverRoute({ children, fallback }: { children: ReactNode; fallback: ReactNode }) {
  // Read synchronously once loaded, so a page coming back (Back) renders in its first frame.
  const { discover, loaded } = useUx13Discover()
  if (!loaded) return null
  return <>{discover ? children : fallback}</>
}

const TINTS = ['bg-brand-50 text-brand-700', 'bg-sp-secondary-tint text-sp-secondary-text', 'bg-spark-50 text-spark-700', 'bg-ink-50 text-ink-700']
const interestPath = (i: { id: string }) => `/app/topics/${encodeURIComponent(i.id)}`

/**
 * The list cache (ux13_navigation only, src/app/loadCache.ts) keeps each answer for the way back, so Back shows the
 * page at once and the kept scroll position can be restored (AC-2.2-1). Without the switch, nothing is cached.
 */
const CACHE = 'ux13discover'

function useCatalog(keep?: string) {
  const api = useAppApi()
  const listKey = useListCacheKey(`${CACHE}:catalog`)
  return useLoad(
    async () => {
      const c = (await api.ux13Topics?.topicCatalog()) ?? null
      return c?.available ? c : null
    },
    [api],
    // Discover's Topics tab keeps its answer for the way back whatever ux13_navigation says (as the Posts grid does).
    { cacheKey: keep ?? listKey },
  )
}

function SectionHead({ title, to }: { title: string; to: string }) {
  return (
    <div className="flex items-center justify-between pb-1.5 pl-0 pr-0 pt-[18px]">
      <h2 className="font-display text-xl font-extrabold text-brand-900">{title}</h2>
      <Link to={to} className="flex min-h-11 items-center px-2 text-sm font-semibold text-brand-600">
        See all
      </Link>
    </div>
  )
}

function TopicTile({ interest, index, tall = false }: { interest: CatalogInterest; index: number; tall?: boolean }) {
  return (
    <Link
      to={interestPath(interest)}
      className={clsx(TINTS[index % TINTS.length], 'flex flex-col justify-between rounded-[18px] p-3 text-left', tall ? 'h-[92px]' : 'h-[84px] w-[140px] flex-none snap-start')}
      data-testid="topic-tile"
    >
      <span className={clsx('font-display font-extrabold leading-[1.15]', tall ? 'text-base' : 'text-body')}>{interest.label}</span>
      <span className={clsx('font-semibold', tall ? 'text-xs' : 'text-micro')}>
        {interest.topics.length} {interest.topics.length === 1 ? 'topic' : 'topics'}
      </span>
    </Link>
  )
}

function FollowButton({ person, source, onChange, wide = false, compact = false }: { person: { id: string; displayName: string; followedByMe: boolean }; source: 'discover' | 'search'; onChange: (following: boolean) => void; wide?: boolean; compact?: boolean }) {
  const api = useAppApi()
  const [busy, setBusy] = useState(false)
  const following = person.followedByMe
  async function toggle(e: MouseEvent<HTMLButtonElement>) {
    e.preventDefault()
    e.stopPropagation()
    if (busy) return
    setBusy(true)
    try {
      if (following) await api.unfollow(person.id)
      else await api.follow(person.id, source)
      onChange(!following)
    } catch {
      /* the button keeps its state */
    } finally {
      setBusy(false)
    }
  }
  return (
    <button
      type="button"
      aria-pressed={following}
      disabled={busy}
      onClick={(e) => void toggle(e)}
      aria-label={following ? `Following ${person.displayName}, tap to unfollow` : `Follow ${person.displayName}`}
      className={clsx(
        'flex-none rounded-full border font-semibold disabled:opacity-60',
        compact ? 'min-h-[34px] px-3 text-xs' : 'min-h-10 text-meta',
        wide ? 'mt-auto w-full' : compact ? '' : 'px-4',
        following ? 'border-field-edge bg-white text-ink-700' : 'border-brand-600 bg-brand-600 text-paper',
      )}
    >
      {following ? 'Following' : 'Follow'}
    </button>
  )
}

/** Creators to Discover: app_discover_creators (with the New creator flag), else the People cards as before. */
async function loadCreators(api: ReturnType<typeof useAppApi>, cohort: CreatorCohort | null): Promise<Array<DiscoverPersonCard & { isNewCreator?: boolean }>> {
  const withCohort = (await api.ux13Topics?.discoverCreators(cohort)) ?? null
  if (withCohort) return withCohort
  // Before the migration there is no cohort: every filter shows everyone, as the People grid does.
  return discoverPeopleCardsOf(api, '')
}

/** "New creator" (baseline m03): only for a creator social.is_new_creator counts as new. No follower counts. */
function NewCreatorBadge({ person, className }: { person: { isNewCreator?: boolean }; className?: string }) {
  if (person.isNewCreator !== true) return null
  return (
    <span className={clsx('rounded-full bg-spark-100 px-2 py-0.5 text-micro font-semibold text-spark-700', className)} data-testid="new-creator">
      New creator
    </span>
  )
}

function CreatorCard({ person, onChange }: { person: DiscoverPersonCard & { isNewCreator?: boolean }; onChange: (following: boolean) => void }) {
  const to = profilePath(person)
  return (
    <div className="flex min-h-[228px] w-[152px] flex-none snap-start flex-col items-center gap-1 rounded-[22px] border border-card-edge bg-white px-3 pb-3 pt-3.5 text-center" data-testid="creator-card">
      {to ? (
        <Link to={to} aria-label={`Open ${person.displayName}`} className="mb-1">
          <MemberAvatar member={person} size={60} />
        </Link>
      ) : (
        <MemberAvatar member={person} size={60} className="mb-1" />
      )}
      <span className="max-w-full truncate text-sm font-semibold text-ink-900">{person.displayName}</span>
      {person.postingTopics[0] && <span className="text-xs text-muted">{person.postingTopics[0].label}</span>}
      <NewCreatorBadge person={person} />
      <FollowButton person={person} source="discover" onChange={onChange} wide />
    </div>
  )
}

function CreatorRow({ person, topic, source, onChange }: { person: { id: string; username: string; displayName: string; followedByMe: boolean; isNewCreator?: boolean }; topic: string | null; source: 'discover' | 'search'; onChange: (following: boolean) => void }) {
  const to = profilePath(person)
  const body = (
    <>
      <MemberAvatar member={person} size={48} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-body font-semibold text-ink-900">{person.displayName}</span>
        <span className="truncate text-meta text-muted">
          @{person.username}
          {topic ? ` · ${topic}` : ''}
        </span>
        <NewCreatorBadge person={person} className="self-start" />
      </span>
    </>
  )
  return (
    <div className="flex items-center gap-3 border-b border-card-edge py-2.5" data-testid="creator-row">
      {to ? (
        <Link to={to} className="flex min-w-0 flex-1 items-center gap-3">
          {body}
        </Link>
      ) : (
        <span className="flex min-w-0 flex-1 items-center gap-3">{body}</span>
      )}
      <FollowButton person={person} source={source} onChange={onChange} />
    </div>
  )
}

/**
 * SP-PRODUCT-007 (007D): a creator on Discover's Creators tab: picture, name, @username and their topic, the bio
 * (their own words: why follow, else the bio), and Follow with Add to Clique, the profile's own buttons and rules.
 */
function PorcelainCreatorCard({ person, onChange }: { person: DiscoverPersonCard & { isNewCreator?: boolean }; onChange: (next: { followedByMe: boolean; inMyClique: boolean }) => void }) {
  const to = profilePath(person)
  const topic = person.postingTopics[0]?.label ?? null
  const bio = person.statement?.trim() || null
  const who = (
    <>
      <MemberAvatar member={person} size={52} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-body font-bold text-[var(--sig-text)]">{person.displayName}</span>
        <span className="truncate text-meta text-[var(--sig-muted)]">
          @{person.username}
          {topic ? ` · ${topic}` : ''}
        </span>
        <NewCreatorBadge person={person} className="self-start" />
      </span>
    </>
  )
  return (
    <article className="flex h-full flex-col gap-2.5 rounded-[18px] border border-[var(--sig-line)] bg-[var(--sig-surface)] p-3" aria-label={person.displayName} data-testid="creator-card" data-creator={person.username}>
      {to ? (
        <Link to={to} className="flex min-w-0 items-center gap-3 rounded-[14px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--sig-focus)]">
          {who}
        </Link>
      ) : (
        <span className="flex min-w-0 items-center gap-3">{who}</span>
      )}
      {bio && (
        <p className="m-0 line-clamp-3 text-meta leading-snug text-[var(--sig-text)]" data-testid="creator-bio">
          {bio}
        </p>
      )}
      <div className="sig-tokens mt-auto">
        <RelationshipButtons member={person} onChange={onChange} source="discover" variant="signature" postsHref={to ? `${to}#posts` : undefined} />
      </div>
    </article>
  )
}

function Scroller({ children, label }: { children: ReactNode; label: string }) {
  // Back returns each row to where it was scrolled (ux13_navigation).
  const ref = useKeptScrollX<HTMLDivElement>(label)
  // FA-03 (founder acceptance, Dec 10): no visible scrollbar. Swiping, a trackpad and the keyboard (the row takes focus;
  // the arrow keys scroll it) still move it, and from 900px quiet arrows step through it for a mouse.
  const [ends, setEnds] = useState({ start: true, end: true })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => setEnds({ start: el.scrollLeft <= 1, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 1 })
    update()
    el.addEventListener('scroll', update, { passive: true })
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null
    observer?.observe(el)
    return () => {
      el.removeEventListener('scroll', update)
      observer?.disconnect()
    }
  }, [ref, children])
  const step = (dir: 1 | -1) => {
    const el = ref.current
    if (el) el.scrollBy({ left: dir * Math.max(200, el.clientWidth - 80), behavior: 'smooth' })
  }
  const arrow = 'absolute top-1/2 z-10 hidden size-9 -translate-y-1/2 place-items-center rounded-full border border-hairline bg-card text-ink-700 shadow-card transition-opacity hover:text-ink-900 desk:grid'
  return (
    <div className="relative">
      <div
        ref={ref}
        role="group"
        aria-label={label}
        tabIndex={0}
        className="no-scrollbar -mx-3 flex flex-none snap-x snap-mandatory gap-2.5 overflow-x-auto px-3 pb-1 scroll-px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
        data-testid="discover-row"
      >
        {children}
      </div>
      {!ends.start && (
        <button type="button" aria-label={`Scroll ${label} back`} onClick={() => step(-1)} className={clsx(arrow, 'left-1')} data-testid="row-back">
          <ChevronLeft className="size-[18px]" aria-hidden="true" />
        </button>
      )}
      {!ends.end && (
        <button type="button" aria-label={`Scroll ${label} forward`} onClick={() => step(1)} className={clsx(arrow, 'right-1')} data-testid="row-forward">
          <ChevronRight className="size-[18px]" aria-hidden="true" />
        </button>
      )}
    </div>
  )
}

function PostsSkeleton() {
  return (
    <div className="flex flex-col gap-3 py-3" aria-label="Loading posts" role="status">
      <div className="h-[300px] animate-pulse rounded-[22px] bg-ink-100" />
      <div className="h-[200px] animate-pulse rounded-[22px] bg-ink-100" />
    </div>
  )
}

/** The same loading pattern for the topics grid (See All Topics). */
function TopicsSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-2.5 py-3.5" aria-label="Loading topics" role="status">
      {[0, 1, 2, 3, 4, 5].map((n) => (
        <div key={n} className="h-[92px] animate-pulse rounded-[18px] bg-ink-100" />
      ))}
    </div>
  )
}

/** The same loading pattern for the creators list (See All Creators). */
function CreatorsSkeleton() {
  return (
    <div className="flex flex-col gap-2.5 py-3" aria-label="Loading creators" role="status">
      {[0, 1, 2, 3].map((n) => (
        <div key={n} className="h-[56px] animate-pulse rounded-[18px] bg-ink-100" />
      ))}
    </div>
  )
}

/** The same loading pattern for a Discover row, shaped like the row it stands for. */
function RowSkeleton({ label, item }: { label: string; item: string }) {
  return (
    <div className="-mx-3 flex flex-none gap-2.5 overflow-hidden px-3 pb-1" aria-label={label} role="status">
      {[0, 1, 2].map((n) => (
        <div key={n} className={clsx('flex-none animate-pulse bg-ink-100', item)} />
      ))}
    </div>
  )
}

/** The desktop rail's My Interests card on every member page (baseline d01, d03, d04, d06), while ux13_my_interests is on. */
export function RailInterestsCard() {
  const { myInterests } = useUx13Discover()
  return myInterests ? <MyInterestsRailCard /> : null
}

/** The My Interests card: a few of the member's interests and the way in. */
function MyInterestsRailCard() {
  const api = useAppApi()
  const data = useLoad(async () => {
    const t = api.ux13Topics
    if (!t) return null
    const [catalog, mine] = await Promise.all([t.topicCatalog(), t.myInterests()])
    if (!catalog?.available || !mine?.available) return null
    const labels = new Map<string, string>()
    for (const i of catalog.interests) {
      labels.set(i.id, `All of ${i.label}`)
      for (const t2 of i.topics) labels.set(t2.id, t2.label)
    }
    return mine.nodes.map((n) => labels.get(n.id)).filter((l): l is string => !!l)
  }, [api])
  if (data.data === null) return null
  return (
    <ContextRailPortal>
      <SideCard title="My Interests" testId="side-my-interests">
        <p className="m-0 text-meta leading-normal text-muted">Choose the things you love to see more of.</p>
        {data.data && data.data.length > 0 && (
          <ul className="flex flex-wrap gap-1.5">
            {data.data.slice(0, 6).map((l) => (
              <li key={l} className="rounded-full bg-brand-50 px-2 py-0.5 text-caption font-semibold text-brand-700">
                {l}
              </li>
            ))}
          </ul>
        )}
        <Link to="/app/interests" className="flex min-h-9 items-center justify-center rounded-full border border-brand-600 text-sm font-semibold text-brand-700">
          Personalize your feed
        </Link>
      </SideCard>
    </ContextRailPortal>
  )
}

/**
 * The desktop rail's Creators to Discover card (AC-3.5-3, baseline d01): the first three of app_discover_creators,
 * each with Follow, and See all. Rendered by the shell while ux13_layout is on; shown while ux13_discover is on
 * (the call and its See All exist only then) and never on Discover or its See All pages, which list the same people.
 *
 * SP-PRODUCT-004 (desktop three-column concept, approved Dec 15): while design_v2 is on the same card is "Creators
 * for you", four people, and shows with ux13_discover off too. The list is the one Discover already shows, in its
 * order (no new ranking); without ux13_discover it ends in a link to Discover instead of the creators See All.
 */
export function RailCreatorsCard() {
  const { pathname } = useLocation()
  const { discover } = useUx13Discover()
  const v2 = useDesignV2On()
  if ((!discover && !v2) || !railShowsCreators(pathname)) return null
  return <RailCreatorsList v2={v2} seeAll={discover} />
}

function RailCreatorsList({ v2, seeAll }: { v2: boolean; seeAll: boolean }) {
  const api = useAppApi()
  // Four are loaded either way, so the switches arriving after the first render never refetch; three show without design_v2.
  const creators = useLoad(async () => (await loadCreators(api, null)).slice(0, 4), [api])
  if (!creators.data || creators.data.length === 0) return null
  const shown = creators.data.slice(0, v2 ? 4 : 3)
  return (
    <section className="grid rounded-2xl border border-hairline bg-card px-3.5 pb-2 pt-3.5" data-testid="side-creators">
      {/* Not a heading: the rail is beside the page, not part of its outline. */}
      <p className="pb-1.5 font-display text-body font-extrabold leading-[1.5] tracking-[-0.01em] text-ink-900">{v2 ? 'Creators for you' : 'Creators to Discover'}</p>
      {v2 && <p className="-mt-1 pb-1.5 text-meta text-muted">People on Splitpost you might like to follow.</p>}
      <ul>
        {shown.map((c) => {
          const to = profilePath(c)
          const meta = c.isNewCreator === true ? 'New creator' : (c.postingTopics[0]?.label ?? `@${c.username}`)
          return (
            <li key={c.id} className="flex items-center gap-2.5 border-t border-card-edge py-2" data-testid="side-creator">
              {to ? (
                <Link to={to} aria-label={`Open ${c.displayName}`} className="flex-none rounded-full">
                  <MemberAvatar member={c} size={40} />
                </Link>
              ) : (
                <MemberAvatar member={c} size={40} className="flex-none" />
              )}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-semibold text-ink-900">{c.displayName}</span>
                <span className="text-xs text-muted">{meta}</span>
              </span>
              <FollowButton
                person={c}
                source="discover"
                compact
                onChange={(following) => creators.setData((xs) => xs?.map((x) => (x.id === c.id ? { ...x, followedByMe: following } : x)))}
              />
            </li>
          )
        })}
      </ul>
      <Link to={seeAll ? '/app/discover/creators' : '/app/discover'} className="flex min-h-10 items-center justify-center text-meta font-semibold text-brand-600" data-testid="side-creators-more">
        {seeAll ? 'See all' : 'See more in Discover'}
      </Link>
    </section>
  )
}

/** Discover's front page while ux13_discover is on: SP-PRODUCT-006A's Signature Discover with design_v2, else as before. */
export function Discover13Page() {
  return useSignatureOn() ? <SignatureDiscover /> : <ClassicDiscover13 />
}

function ClassicDiscover13() {
  const api = useAppApi()
  const navigate = useNavigate()
  const { myInterests } = useUx13Discover()
  const catalog = useCatalog()
  const popular = useLoad(async () => (await api.ux13Topics?.popularPosts(null, 10)) ?? [], [api], { cacheKey: useListCacheKey(`${CACHE}:popular-row`) })
  const creators = useLoad(async () => (await loadCreators(api, null)).slice(0, 10), [api], { cacheKey: useListCacheKey(`${CACHE}:creators-row`) })
  return (
    <section aria-label="Discover" className="flex flex-col overflow-x-clip" data-testid="discover13">
      <div className="flex flex-col gap-3 pt-1">
        <button
          type="button"
          onClick={() => navigate('/app/discover/search')}
          className="flex h-[46px] items-center gap-2.5 rounded-full border border-field-edge bg-white px-4 text-left text-body text-muted"
          data-testid="discover-search-open"
        >
          <Search className="size-[18px]" aria-hidden="true" />
          <span>Search creators, topics and posts</span>
        </button>
        {myInterests && (
          <Link to="/app/interests" className="flex items-center gap-3 rounded-[18px] bg-sp-secondary-tint px-3.5 py-3 text-left text-sp-secondary-text" data-testid="personalize-feed">
            <span className="grid size-10 flex-none place-items-center rounded-full bg-sp-secondary">
              <SlidersHorizontal className="size-5" aria-hidden="true" />
            </span>
            <span className="flex flex-1 flex-col gap-0.5">
              <span className="text-body font-semibold">Personalize your feed</span>
              <span className="text-meta">Choose the things you love to see more of.</span>
            </span>
            <ChevronRight className="size-5" aria-hidden="true" />
          </Link>
        )}
      </div>
      <SectionHead title="Explore Topics" to="/app/discover/topics" />
      {catalog.loading && !catalog.data && <RowSkeleton label="Loading topics" item="h-[84px] w-[140px] rounded-[18px]" />}
      {catalog.data && (
        <Scroller label="Explore Topics">
          {catalog.data.interests.map((i, n) => (
            <TopicTile key={i.id} interest={i} index={n} />
          ))}
        </Scroller>
      )}
      {catalog.error !== null && <ErrorNote error={catalog.error} />}
      <SectionHead title="Popular Posts" to="/app/discover/popular" />
      {popular.loading && !popular.data && <RowSkeleton label="Loading posts" item="h-[300px] w-[236px] rounded-[22px]" />}
      {popular.data && (
        <Scroller label="Popular Posts">
          {popular.data.map((p) => (
            <div key={p.id} className="w-[236px] flex-none snap-start" data-testid="popular-preview">
              <PostItem post={p} size="preview" linkState={{ from: 'discover', reason: null }} />
            </div>
          ))}
        </Scroller>
      )}
      {popular.error !== null && <ErrorNote error={popular.error} />}
      <SectionHead title="Creators to Discover" to="/app/discover/creators" />
      {creators.loading && !creators.data && <RowSkeleton label="Loading creators" item="h-[228px] w-[152px] rounded-[22px]" />}
      {creators.data && (
        <Scroller label="Creators to Discover">
          {creators.data.map((c) => (
            <CreatorCard key={c.id} person={c} onChange={(following) => creators.setData((xs) => xs?.map((x) => (x.id === c.id ? { ...x, followedByMe: following } : x)))} />
          ))}
        </Scroller>
      )}
      {creators.error !== null && <ErrorNote error={creators.error} />}
      <span className="block pt-2 text-xs text-muted">New creators appear here every week, not only the most followed.</span>
    </section>
  )
}

// ---------------------------------------------------------------------------
// SP-PRODUCT-006A (Signature, design_v2 on): Discover as one cobalt header with the search field, Popular and Latest,
// a filter control and the masonry grid. Popular is app_popular_posts exactly as ranked today (a ranking proposal is
// separate); Latest is today's For you source (app_discover_feed, else app_discover_content) shown newest first. Both
// read one first page (the reads take a limit and no cursor), so the grid ends with a calm note, never a spinner.
// The chosen feed, the kind filter and the search live in the address (?feed=, ?kind=, ?q=); with the page's answers
// kept for the way back and the scroll position kept per entry, Back from a post returns to the same place.

export type DiscoverFeed = 'popular' | 'latest'
const FEEDS: Array<[DiscoverFeed, string]> = [
  ['popular', 'Popular'],
  ['latest', 'Latest'],
]
const KINDS: Array<[PopularKind | null, string]> = [
  [null, 'All posts'],
  ['photo', 'Photos'],
  ['video', 'Videos'],
  ['text', 'Text'],
]
/** The most either read returns (app_popular_posts caps at 50). */
export const SIGNATURE_PAGE = 50

/** Latest: today's For you posts (no ranking of our own), newest first; the older read before 20261231400000. */
export async function latestDiscoverPosts(api: AppApi): Promise<Post[]> {
  const xs: Post[] = (await api.discoverFeed()) ?? (await api.discoverPosts()) ?? []
  return [...xs].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0))
}

const chipClass = (on: boolean) =>
  clsx(
    'min-h-11 flex-none rounded-full px-5 text-body font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--sig-focus)]',
    on ? 'bg-[var(--sig-mint)] text-[var(--sig-ink)]' : 'bg-[var(--sig-soft)] text-[var(--sig-text)]',
  )
const smallChipClass = (on: boolean) =>
  clsx(
    'min-h-11 flex-none rounded-full px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--sig-focus)]',
    on ? 'bg-[var(--sig-mint)] text-[var(--sig-ink)]' : 'bg-[var(--sig-soft)] text-[var(--sig-text)]',
  )
const LINK_STATE = { from: 'discover', reason: null }

/**
 * SP-PRODUCT-007 (Porcelain, 007D): Discover's three views, always visible under the search field. Posts is the
 * Popular and Latest grid; Topics and Creators are the See All pages' own lists, in place.
 */
export type DiscoverTab = 'posts' | 'topics' | 'creators'
export const DISCOVER_TABS: Array<[DiscoverTab, string]> = [
  ['posts', 'Posts'],
  ['topics', 'Topics'],
  ['creators', 'Creators'],
]
/** ?tab= read leniently: anything unknown (or none) is Posts. */
export const discoverTabFrom = (v: string | null): DiscoverTab => (v === 'topics' || v === 'creators' ? v : 'posts')

function SignatureDiscover() {
  const { params, set } = useUrlParamSetter()
  const [, setParams] = useSearchParams()
  const tab = discoverTabFrom(params.get('tab'))
  const feed: DiscoverFeed = params.get('feed') === 'latest' ? 'latest' : 'popular'
  const rawKind = params.get('kind')
  const kind = KINDS.some(([k]) => k === rawKind) ? (rawKind as PopularKind) : null
  const urlQuery = params.get('q') ?? ''
  const [query, setQuery] = useState(urlQuery)
  const q = urlQuery.trim()
  const searching = q.length >= 2
  // Kept for each history entry: Back from a topic opened in Filters shows the panel open again, its row where it was.
  const [filtersOpen, setFiltersOpen] = useKeptOpen('discover-filters')
  const panelId = useId()
  const inputId = useId()
  const tabsId = useId()
  // Back or Forward to another search: the field shows it.
  useEffect(() => setQuery(urlQuery), [urlQuery])
  // The address follows the field a moment after typing stops (replacing the entry, so Back leaves Discover).
  useEffect(() => {
    const t = setTimeout(() => {
      if (query === urlQuery) return
      const p = new URLSearchParams(params)
      if (query) p.set('q', query)
      else p.delete('q')
      setParams(p, { replace: true })
    }, 300)
    return () => clearTimeout(t)
  }, [query, urlQuery, params, setParams])
  const change = (key: 'feed' | 'kind', value: string | null) => {
    const p = new URLSearchParams(params)
    if (value) p.set(key, value)
    else p.delete(key)
    if (p.toString() !== params.toString()) set(p)
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const p = new URLSearchParams(params)
    if (query.trim()) p.set('q', query.trim())
    else p.delete('q')
    if (p.toString() !== params.toString()) setParams(p, { replace: true })
  }
  const clear = () => {
    setQuery('')
    const p = new URLSearchParams(params)
    p.delete('q')
    setParams(p, { replace: true })
  }
  // A tab replaces the entry (D8): Back leaves Discover, and returning shows the tab, its filters and its scroll. The
  // other tabs' filters stay in the address, so switching back finds them as they were.
  const chooseTab = (next: DiscoverTab) => {
    if (next === tab) return
    const p = new URLSearchParams(params)
    if (next === 'posts') p.delete('tab')
    else p.set('tab', next)
    setParams(p, { replace: true })
  }
  const kindLabel = KINDS.find(([k]) => k === kind)?.[1] ?? 'All posts'
  const headerLead = useHeaderLead()
  // Premium redesign, PR B (design_v3): no band. The large dark title on the page ground, the search beneath it, then
  // the blended For you (below), the tabs kept for Topics and Creators.
  const v3 = useDesignV3On()
  const lead = v3 ? null : headerLead
  return (
    <section aria-label="Discover" className="sig flex flex-col text-[var(--sig-text)]" data-testid="discover13" data-design="signature" data-design-v3={v3 ? 'on' : undefined}>
      <header data-sig-band={v3 ? undefined : ''} className={v3 ? 'sp3-discover-head' : clsx('-mx-3 -mt-3 bg-[var(--sig-band)] px-5 pb-[34px] text-[var(--sig-on-band)] desk:rounded-t-[24px]', lead ? 'pt-1' : 'pt-4')} data-testid="discover-band">
        {/* On phones the title stands in the header's row (one compact header); else it heads the band. */}
        {v3 ? (
          <h1 className="sp3-title">Discover</h1>
        ) : lead ? (
          <HeaderLead slot={lead} replacesBrand>
            <h1 className={clsx(HEADER_TITLE_CLASS, 'pl-1')}>Discover</h1>
          </HeaderLead>
        ) : (
          <h1 className="m-0 font-display text-display font-extrabold leading-tight tracking-[-0.02em]">Discover</h1>
        )}
        <form role="search" onSubmit={submit} className={clsx('relative', !lead && 'mt-3')}>
          <label htmlFor={inputId} className="sr-only">
            Search Splitpost
          </label>
          <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-[var(--sig-field-muted)]" strokeWidth={2} aria-hidden="true" />
          <input
            id={inputId}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={v3 ? 'Interests, creators, posts' : 'Search Splitpost'}
            autoComplete="off"
            enterKeyHint="search"
            className="h-12 w-full rounded-full border-0 bg-[var(--sig-field-bg)] pl-12 pr-12 text-base text-[var(--sig-field-text)] placeholder:text-[var(--sig-field-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--sig-focus)] [&::-webkit-search-cancel-button]:hidden"
            data-testid="discover-search-field"
          />
          {query && (
            <button
              type="button"
              onClick={clear}
              aria-label="Clear search"
              className="absolute right-1 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full text-[var(--sig-field-muted)] focus-visible:outline-2 focus-visible:outline-[var(--sig-cobalt)]"
              data-testid="discover-search-clear"
            >
              <X className="size-5" strokeWidth={2} aria-hidden="true" />
            </button>
          )}
        </form>
      </header>
      <div className={v3 ? 'relative min-h-[60vh] overflow-x-clip pb-6 pt-1' : 'relative -mx-3 -mt-[18px] min-h-[60vh] overflow-x-clip rounded-t-[20px] bg-[var(--sig-surface)] px-3 pb-6 pt-3.5'} data-testid="discover-sheet" data-design={v3 ? 'v3' : undefined}>
        {searching ? (
          <SignatureSearchResults q={q} />
        ) : (
          <>
            {/* The founder's Discover concept (design_v3): the interest-led page first; the tabs follow it as a quiet
                segmented control over the browse grid (Topics and Creators show under the search as before). */}
            {v3 && tab === 'posts' && <DiscoverBlendV3 />}
            {v3 && tab === 'posts' && (
              <h2 className="sp3-section-title pb-3 pt-8" data-testid="discover-trending-title">
                Browse
              </h2>
            )}
            <DiscoverTabs id={tabsId} value={tab} onChange={chooseTab} />
            <div role="tabpanel" id={`${tabsId}-panel`} aria-labelledby={`${tabsId}-${tab}`} data-testid={`discover-panel-${tab}`} className="pt-3">
              {tab === 'topics' && <AllTopics cacheKey={`${CACHE}:signature:topics`} scrollId="discover:topics" />}
              {tab === 'creators' && <AllCreators porcelain />}
              {tab === 'posts' && (
          <>
            <div className="flex items-center gap-2">
              <div role="group" aria-label="Show posts" className="flex flex-1 gap-2">
                {FEEDS.map(([key, label]) => (
                  <button key={key} type="button" aria-pressed={feed === key} onClick={() => change('feed', key === 'popular' ? null : key)} className={chipClass(feed === key)} data-testid={`discover-chip-${key}`}>
                    {label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                aria-expanded={filtersOpen}
                aria-controls={panelId}
                aria-label={kind ? `Filters, ${kindLabel} only` : 'Filters'}
                onClick={() => setFiltersOpen((o) => !o)}
                className="relative grid size-11 flex-none place-items-center rounded-full text-[var(--sig-text)] hover:bg-[var(--sig-soft)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--sig-focus)]"
                data-testid="discover-filters"
              >
                <SlidersHorizontal className="size-6" strokeWidth={2} aria-hidden="true" />
                {kind && <span className="absolute right-2 top-2 size-2.5 rounded-full bg-[var(--sig-accent)] ring-2 ring-[var(--sig-surface)]" aria-hidden="true" data-testid="discover-filters-on" />}
              </button>
            </div>
            {filtersOpen && <SignatureFilters id={panelId} kind={kind} onKind={(k) => change('kind', k)} />}
            <SignatureFeed feed={feed} kind={kind} />
          </>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  )
}

/**
 * Founder's Discover concept (Dec 24, design_v3): interest-led. The member's interests as pills (the first chosen; with
 * none, For you and the catalog's interests), one hero card for the chosen interest (its best recent post with a
 * picture that shows, the interest's name large, Follow to add it to My Interests), its creators as large picture tiles,
 * its posts, then an interest the member might like and new creators to watch. Above the Trending grid.
 *
 * Only reads the app already makes: the topic catalog and My Interests (ux13_my_interests), an interest's Discover posts
 * (app_discover_topic_posts: read-only, records nothing; creators the member does not follow, at most two posts each,
 * the last 30 days), For you (app_discover_feed), Popular (app_popular_posts), the creators list (app_discover_creators)
 * and each creator's own posts (app_member_posts_kind_page). Each part is left out while it loads, on an error or when
 * it has nothing to show. Discover's ranking is the server's and stays apart from Connection Points.
 */
const FOR_YOU = 'for-you'
// The pill chosen last, so Back from a post or a profile returns to the same interest (this tab's session only).
let keptPick: string | null = null
/** For tests: forget the chosen pill. */
export function resetDiscoverPick() {
  keptPick = null
}
const TOPIC_POSTS_LIMIT = 30

type Pill = { id: string; label: string; interest: CatalogInterest | null }

/**
 * The pills: the member's interests (a chosen topic counts as its interest), named from the catalog, each once, in the
 * order chosen. With none: For you first, then the catalog's interests (standard sensitivity only).
 */
export function discoverPills(catalog: CatalogInterest[], mine: MyInterests | null | undefined): Pill[] {
  const out: Pill[] = []
  const seen = new Set<string>()
  for (const n of mine?.available ? mine.nodes : []) {
    if (n.retired) continue
    const area = catalog.find((i) => i.id === n.id || i.topics.some((t) => t.id === n.id))
    if (!area || seen.has(area.id)) continue
    seen.add(area.id)
    out.push({ id: area.id, label: area.label, interest: area })
  }
  if (out.length > 0) return out.slice(0, 8)
  return [{ id: FOR_YOU, label: 'For you', interest: null }, ...catalog.filter((i) => i.sensitivity === 'standard').slice(0, 6).map((i) => ({ id: i.id, label: i.label, interest: i }))]
}

/** The hero's post: the first with a picture that shows (a photo, or a video with its poster), else none. */
export function heroPost(posts: Post[], broken: (postId: string) => boolean = () => false): Post | null {
  return posts.find((p) => hasPicture(p) && !broken(p.id)) ?? null
}

/**
 * The hero's second line, only what the read truthfully says: how many creators (not followed yet) posted in it lately.
 * The read gives at most TOPIC_POSTS_LIMIT posts with each creator's first post first, so a full answer means "or more".
 */
export function heroLine(posts: Post[], me: string | null): string | null {
  const authors = new Set(posts.filter((p) => p.author.id !== me).map((p) => p.author.id))
  if (authors.size === 0) return null
  const more = posts.length >= TOPIC_POSTS_LIMIT ? '+' : ''
  return `${authors.size}${more} ${authors.size === 1 && !more ? 'creator' : 'creators'} to discover`
}

export function DiscoverBlendV3() {
  const api = useAppApi()
  const me = useMaybeMyProfile()?.profile.id ?? null
  const { myInterests } = useUx13Discover()
  const catalog = useCatalog(`${CACHE}:v3:catalog`)
  const mine = useLoad(async () => (myInterests ? ((await api.ux13Topics?.myInterests()) ?? null) : null), [api, myInterests], { cacheKey: `${CACHE}:v3:mine` })
  const creators = useLoad(() => loadCreators(api, null), [api], { cacheKey: `${CACHE}:v3:creators` })
  const [followed, setFollowed] = useState<Record<string, boolean>>({})
  const isFollowing = (id: string, base: boolean) => followed[id] ?? base
  const onFollow = (id: string) => (f: boolean) => setFollowed((m) => ({ ...m, [id]: f }))
  // What Follow on the hero changed (the pills stay as they first came, so a pill never jumps away while chosen).
  const [saved, setSaved] = useState<MyInterests | null>(null)
  const interests = catalog.data?.interests ?? []
  const ready = catalog.data !== undefined || catalog.error !== null
  const pills = ready && (mine.data !== undefined || mine.error !== null || !myInterests) ? discoverPills(interests, mine.data) : []
  const [pick, setPick] = useState<string | null>(keptPick)
  const chosen = pills.find((p) => p.id === pick) ?? pills[0] ?? null
  const choose = (id: string) => {
    keptPick = id
    setPick(id)
  }
  const myNow = saved ?? (mine.data?.available ? mine.data : null)
  const myIds = new Set((myNow?.nodes ?? []).map((n) => n.id))
  const people = (creators.data ?? []).filter((c) => c.id !== me && !c.followedByMe)
  const fresh = people.filter((c) => c.isNewCreator).slice(0, 3)
  const suggestion = myNow ? (interests.find((i) => i.id !== chosen?.id && !myIds.has(i.id) && !i.topics.some((t) => myIds.has(t.id)) && i.sensitivity !== 'high') ?? null) : null
  return (
    <div className="flex flex-col" data-testid="discover-blend">
      <nav aria-label="Your interests" className="-mx-3">
        <ul className="no-scrollbar m-0 flex list-none gap-2 overflow-x-auto px-3 py-1 [scrollbar-width:none]" data-testid="discover-pills">
          {pills.map((p) => (
            <li key={p.id}>
              <button type="button" className="sp3-pill" aria-pressed={chosen?.id === p.id} data-on={chosen?.id === p.id ? 'true' : undefined} onClick={() => choose(p.id)} data-testid={p.id === FOR_YOU ? 'discover-pill-for-you' : 'discover-pill'}>
                {p.label}
              </button>
            </li>
          ))}
          {myInterests && mine.data?.available && pills.length > 0 && pills[0].id === FOR_YOU && (
            <li>
              <Link to="/app/interests" className="sp3-pill" data-testid="discover-pill-choose">
                Choose your interests
              </Link>
            </li>
          )}
        </ul>
      </nav>
      {chosen && (
        <InterestScope
          key={chosen.id}
          pill={chosen}
          me={me}
          people={people}
          mine={myNow}
          onSaved={setSaved}
          isFollowing={isFollowing}
          onFollow={onFollow}
        />
      )}
      {suggestion && (
        <section aria-labelledby="sp3-interest" className="pt-8" data-testid="discover-interest">
          <h2 id="sp3-interest" className="sp3-section-title">
            An interest you might like
          </h2>
          <div className="sp3-disc-suggest mt-3">
            <Link to={interestPath(suggestion)} className="sp3-disc-suggest-name" data-testid="discover-interest-link">
              {suggestion.label}
            </Link>
            {suggestion.description && <p className="m-0 text-meta leading-snug text-[var(--sp3-ink2)]">{suggestion.description}</p>}
            <InterestButton interest={suggestion} node={suggestion.id} />
          </div>
        </section>
      )}
      {fresh.length > 0 && (
        <section aria-labelledby="sp3-new" className="pt-8" data-testid="discover-new-creators">
          <h2 id="sp3-new" className="sp3-section-title">
            New creators to watch
          </h2>
          <ul className="sp3-disc-new m-0 mt-1 list-none p-0">
            {fresh.map((c) => (
              <li key={c.id}>
                <CreatorRow person={{ ...c, followedByMe: isFollowing(c.id, c.followedByMe) }} topic={c.postingTopics[0]?.label ?? null} source="discover" onChange={onFollow(c.id)} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

/** The chosen pill's hero, creators and posts (remounted per pill, so one interest's answer never shows under another). */
function InterestScope({
  pill,
  me,
  people,
  mine,
  onSaved,
  isFollowing,
  onFollow,
}: {
  pill: Pill
  me: string | null
  people: Array<DiscoverPersonCard & { isNewCreator?: boolean }>
  mine: MyInterests | null
  onSaved: (m: MyInterests) => void
  isFollowing: (id: string, base: boolean) => boolean
  onFollow: (id: string) => (f: boolean) => void
}) {
  const api = useAppApi()
  const interest = pill.interest
  const posts = useLoad(
    async (): Promise<Post[]> => {
      if (!interest) return (await api.discoverFeed()) ?? []
      return (await discoverTopicPostsOf(api, { id: interest.id, label: interest.label, legacySlug: interest.legacySlug, source: 'taxonomy' })) ?? []
    },
    [api, interest?.id],
    { cacheKey: `${CACHE}:v3:scope:${pill.id}` },
  )
  const popular = useLoad(async () => (interest ? [] : ((await api.ux13Topics?.popularPosts(null, SIGNATURE_PAGE)) ?? [])), [api, interest?.id], { cacheKey: interest ? undefined : `${CACHE}:signature:popular:all` })
  const isBroken = useBrokenMedia()
  const list = (posts.data ?? []).filter((p) => p.author.id !== me)
  const hero = heroPost(list, isBroken)
  const line = interest ? heroLine(list, me) : null
  // Creators: for an interest, the people who posted in it (in the read's order), then listed creators who post in it;
  // for For you, the established creators of the creators list. Never someone already followed, never the member.
  const inInterest = (c: DiscoverPersonCard) => !!interest && c.postingTopics.some((t) => t.id === interest.id || interest.topics.some((x) => x.id === t.id) || (!!interest.legacySlug && t.legacySlug === interest.legacySlug))
  const rail: Array<DiscoverPersonCard & { isNewCreator?: boolean }> = []
  const seen = new Set<string>()
  if (interest) {
    for (const p of list) {
      if (seen.has(p.author.id)) continue
      seen.add(p.author.id)
      const card = people.find((c) => c.id === p.author.id)
      rail.push(card ?? { ...p.author, statement: null, statementSource: null, postingTopics: [], reason: 'new_to_explore', followedByMe: false, inMyClique: false } as DiscoverPersonCard)
    }
    for (const c of people) if (!seen.has(c.id) && inInterest(c)) (seen.add(c.id), rail.push(c))
  } else {
    for (const c of people) if (!c.isNewCreator) rail.push(c)
  }
  const tiles = rail.slice(0, 10)
  const loaded = [...list, ...(popular.data ?? [])]
  const grid = list.filter((p) => p.id !== hero?.id && !isBroken(p.id)).slice(0, 4)
  const title = interest?.label ?? 'For you'
  return (
    <>
      <section aria-label={title} className="pt-4" data-testid="discover-hero-section">
        {posts.data === undefined && posts.error === null ? (
          <div className="sp3-disc-hero" data-image="loading" aria-hidden="true" data-testid="discover-hero-loading" />
        ) : !interest && !hero ? null : (
          <InterestHero title={title} line={line} post={hero} to={interest ? interestPath(interest) : hero ? `/app/post/${hero.id}` : null} follow={interest && mine ? <InterestFollow interest={interest} mine={mine} onSaved={onSaved} /> : null} />
        )}
      </section>
      {tiles.length > 0 && (
        <section aria-labelledby="sp3-creators" className="pt-8" data-testid="discover-creators-rail">
          <div className="flex items-end justify-between gap-3">
            <div className="min-w-0">
              <h2 id="sp3-creators" className="sp3-section-title">
                Creators
              </h2>
              <p className="sp3-disc-sub" data-testid="discover-creators-sub">
                {interest ? `Creators in ${interest.label}` : 'Creators you don’t follow yet'}
              </p>
            </div>
            <Link to="/app/discover?tab=creators" replace className="sp3-see-all" aria-label="See all creators" data-testid="discover-creators-see-all">
              See all
            </Link>
          </div>
          <Scroller label={interest ? `Creators in ${interest.label}` : 'Creators to follow'}>
            {tiles.map((c) => (
              <CreatorTileV3 key={c.id} creator={c} loaded={loaded} broken={isBroken} following={isFollowing(c.id, c.followedByMe)} onFollow={onFollow(c.id)} />
            ))}
          </Scroller>
        </section>
      )}
      {grid.length > 0 && (
        <section aria-labelledby="sp3-in" className="pt-8" data-testid="discover-interest-posts">
          <div className="flex items-center justify-between gap-3">
            <h2 id="sp3-in" className="sp3-section-title">
              {interest ? `Posts in ${interest.label}` : 'Posts for you'}
            </h2>
            {interest && (
              <Link to={interestPath(interest)} className="sp3-see-all" aria-label={`See all posts in ${interest.label}`} data-testid="discover-posts-see-all">
                See all
              </Link>
            )}
          </div>
          <ul className="sp3-disc-grid m-0 mt-3 list-none p-0" aria-label={interest ? `Posts in ${interest.label}` : 'Posts for you'}>
            {grid.map((p) => (
              <li key={p.id} className="min-w-0">
                <MosaicTile post={p} ratio={1} linkState={LINK_STATE} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

/**
 * The hero: full width, 28px corners, the post's picture under a soft scrim, the name large in white and the line
 * beneath; without a picture that shows, a plain title card. The whole card opens the interest; Follow sits apart.
 */
function InterestHero({ title, line, post, to, follow }: { title: string; line: string | null; post: Post | null; to: string | null; follow: ReactNode }) {
  const body = (
    <>
      {post && <CoverPicture post={post} />}
      <span className="sp3-disc-hero-text">
        <span className="sp3-disc-hero-name" data-testid="discover-hero-name">
          {title}
        </span>
        {line && (
          <span className="sp3-disc-hero-line" data-testid="discover-hero-line">
            {line}
          </span>
        )}
      </span>
    </>
  )
  return (
    <div className="sp3-disc-hero" data-image={post ? 'post' : 'none'} data-post-id={post?.id} data-testid="discover-hero">
      {to ? (
        <Link to={to} state={to.startsWith('/app/post/') ? LINK_STATE : undefined} className="sp3-disc-hero-link" aria-label={line ? `${title}, ${line}` : title} data-testid="discover-hero-link">
          {body}
        </Link>
      ) : (
        <div className="sp3-disc-hero-link">{body}</div>
      )}
      {follow && <div className="sp3-disc-hero-follow">{follow}</div>}
    </div>
  )
}

/** A post's picture filling its box: the photo's feed variant or the video's poster (never the file). A failure is reported and the box asks for the next. */
function CoverPicture({ post }: { post: Post }) {
  return post.media?.kind === 'video' ? <CoverPoster post={post} /> : <CoverPhoto post={post} />
}
function CoverPhoto({ post }: { post: Post }) {
  const { links, failed } = usePhotoLinks(post.id)
  useEffect(() => {
    if (links === null) markMediaBroken(post.id)
  }, [links, post.id])
  if (!links) return null
  return <img src={links.feed} alt="" decoding="async" className="sp3-disc-cover" onError={() => (markMediaBroken(post.id), failed())} data-testid="discover-cover" />
}
function CoverPoster({ post }: { post: Post }) {
  const links = useVideoLinks(post.id)
  useEffect(() => {
    if (links && !links.poster) markMediaBroken(post.id)
  }, [links, post.id])
  if (!links?.poster) return null
  return <img src={links.poster} alt="" decoding="async" className="sp3-disc-cover" onError={() => markMediaBroken(post.id)} data-testid="discover-cover" />
}

/**
 * Follow on the hero: adds the interest to My Interests (app_set_my_interests, the same save as the topic page), or,
 * once followed, removes it with its topics. Only while My Interests is available; never for a sensitive interest not
 * chosen yet (that needs the consent sheet on the interest's own page).
 */
function InterestFollow({ interest, mine, onSaved }: { interest: CatalogInterest; mine: MyInterests; onSaved: (m: MyInterests) => void }) {
  const api = useAppApi()
  const [busy, setBusy] = useState(false)
  const ids = mine.nodes.map((n) => n.id)
  const mineHere = (id: string) => id === interest.id || interest.topics.some((t) => t.id === id)
  const following = ids.some(mineHere)
  if (!api.ux13Topics || (!following && interest.sensitivity !== 'standard')) return null
  const toggle = async () => {
    if (busy) return
    setBusy(true)
    try {
      onSaved(await api.ux13Topics!.setMyInterests(following ? ids.filter((id) => !mineHere(id)) : [...ids.filter((id) => !mineHere(id)), interest.id], false))
    } catch {
      /* the button keeps its state */
    } finally {
      setBusy(false)
    }
  }
  return (
    <button
      type="button"
      className="sp3-disc-follow"
      aria-pressed={following}
      disabled={busy}
      onClick={() => void toggle()}
      aria-label={following ? `Following ${interest.label}, tap to remove it from My Interests` : `Follow ${interest.label}`}
      data-testid="discover-hero-follow"
    >
      {following ? 'Following' : 'Follow'}
    </button>
  )
}

/**
 * PR B follow-up (founder, Dec 24: "pictures aren't showing up for a lot of creators"). The posts that can show a
 * picture for a creator: their photos, and their videos that have a poster (never a words tile, never a video without a
 * picture), each once, at most three.
 */
export function creatorMosaicPosts(posts: Post[], authorId: string, broken: (postId: string) => boolean = () => false): Post[] {
  const seen = new Set<string>()
  const out: Post[] = []
  for (const p of posts) {
    if (p.author.id !== authorId || seen.has(p.id)) continue
    seen.add(p.id)
    if (hasPicture(p) && !broken(p.id)) out.push(p)
    if (out.length === 3) break
  }
  return out
}

/** A post that shows a picture in a tile: a photo, or a video that has a poster. */
export function hasPicture(p: Post): boolean {
  const m = p.media
  return m?.kind === 'photo' || (m?.kind === 'video' && !!m.poster)
}

/**
 * One creator in the rail: a large rounded tile with their best post's picture (the interest's posts first, then their
 * own posts read, app_member_posts_kind_page), else their profile picture large; their name and Follow beneath. Never an
 * empty or broken tile.
 */
function CreatorTileV3({ creator: c, loaded, broken, following, onFollow }: { creator: DiscoverPersonCard & { isNewCreator?: boolean }; loaded: Post[]; broken: (postId: string) => boolean; following: boolean; onFollow: (f: boolean) => void }) {
  const api = useAppApi()
  const own = useLoad(async () => (await api.memberPostsOfKind?.(c.id, 'originals')) ?? [], [api, c.id], { cacheKey: `${CACHE}:v3:creator-posts:${c.id}` })
  const best = creatorMosaicPosts([...loaded, ...(own.data ?? [])], c.id, broken)[0] ?? null
  const to = profilePath(c)
  const picture = best ? (
    <span className="sp3-disc-creator-pic" data-testid="discover-creator-picture" data-post-id={best.id}>
      <CoverPicture post={best} />
    </span>
  ) : (
    <span className="sp3-disc-creator-pic" data-portrait="" data-testid="discover-creator-portrait">
      <MemberAvatar member={c} size={96} />
    </span>
  )
  return (
    <div className="sp3-disc-creator snap-start" data-testid="discover-creator" data-layout={best ? 'picture' : 'portrait'}>
      {to ? (
        <Link to={to} className="sp3-disc-creator-link" aria-label={`Open ${c.displayName}`} data-testid="discover-creator-link">
          {picture}
          <span className="sp3-disc-creator-name">{c.displayName}</span>
        </Link>
      ) : (
        <div className="sp3-disc-creator-link">
          {picture}
          <span className="sp3-disc-creator-name">{c.displayName}</span>
        </div>
      )}
      <FollowButton person={{ ...c, followedByMe: following }} source="discover" onChange={onFollow} compact />
    </div>
  )
}

/** Posts, Topics, Creators: a real tab list (the arrow keys, Home and End move between them), an underline on the chosen one. */
function DiscoverTabs({ id, value, onChange }: { id: string; value: DiscoverTab; onChange: (t: DiscoverTab) => void }) {
  const move = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const n = DISCOVER_TABS.length
    const to = e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i + n - 1) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1
    if (to < 0) return
    e.preventDefault()
    const next = DISCOVER_TABS[to][0]
    onChange(next)
    document.getElementById(`${id}-${next}`)?.focus()
  }
  return (
    <div role="tablist" aria-label="Discover" className="-mx-3 grid grid-cols-3 border-b border-[var(--sig-line)] px-3" data-testid="discover-tabs">
      {DISCOVER_TABS.map(([key, label], i) => (
        <button
          key={key}
          id={`${id}-${key}`}
          type="button"
          role="tab"
          aria-selected={value === key}
          aria-controls={`${id}-panel`}
          tabIndex={value === key ? 0 : -1}
          onClick={() => onChange(key)}
          onKeyDown={(e) => move(e, i)}
          className={clsx(
            '-mb-px min-h-12 min-w-0 border-b-[3px] px-1 text-body font-bold transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--sig-focus)] motion-reduce:transition-none',
            value === key ? 'border-[var(--sig-accent)] text-[var(--sig-text)]' : 'border-transparent text-[var(--sig-muted)] hover:text-[var(--sig-text)]',
          )}
          data-testid={`discover-tab-${key}`}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

/** The filter control's panel: the kind of post, and Personalize your feed (Topics and Creators are tabs now). */
function SignatureFilters({ id, kind, onKind }: { id: string; kind: PopularKind | null; onKind: (k: PopularKind | null) => void }) {
  const { myInterests } = useUx13Discover()
  return (
    <div id={id} className="mt-3 flex flex-col gap-3 rounded-[18px] border border-[var(--sig-line)] bg-[var(--sig-surface)] p-3" data-testid="discover-filter-panel">
      <div role="group" aria-label="Kind of post" className="flex flex-wrap gap-2">
        {KINDS.map(([k, label]) => (
          <button key={label} type="button" aria-pressed={k === kind} onClick={() => onKind(k)} className={smallChipClass(k === kind)}>
            {label}
          </button>
        ))}
      </div>
      {myInterests && (
        <div className="flex flex-wrap gap-2">
          <Link to="/app/interests" className="flex min-h-11 items-center gap-2 rounded-full bg-[var(--sig-soft)] px-4 text-sm font-semibold text-[var(--sig-text)]" data-testid="personalize-feed">
            <SlidersHorizontal className="size-4" strokeWidth={2} aria-hidden="true" />
            Personalize your feed
          </Link>
        </div>
      )}
    </div>
  )
}

function SignatureFeed({ feed, kind }: { feed: DiscoverFeed; kind: PopularKind | null }) {
  const api = useAppApi()
  // Kept for the way back whatever ux13_navigation says: Back from a post shows the same grid at once.
  const list = useLoad(
    async (): Promise<Post[]> => {
      if (feed === 'popular') return (await api.ux13Topics?.popularPosts(kind, SIGNATURE_PAGE)) ?? []
      const xs = await latestDiscoverPosts(api)
      return (kind ? xs.filter((p) => mosaicKind(p) === kind) : xs).slice(0, SIGNATURE_PAGE)
    },
    [api, feed, kind],
    { cacheKey: `${CACHE}:signature:${feed}:${kind ?? 'all'}` },
  )
  useKeptGridScroll(`discover:${feed}:${kind ?? 'all'}`, list.data !== undefined)
  const what = feed === 'popular' ? 'Popular posts' : 'Latest posts'
  // PR B follow-up (design_v3): a post whose picture failed to show leaves the grid; the rest close up.
  const v3 = useDesignV3On()
  const isBroken = useBrokenMedia()
  if (list.error !== null && !list.data) return <ErrorNote error={list.error} />
  if (!list.data) return <div className="pt-3"><MosaicSkeleton label={`Loading ${what.toLowerCase()}`} /></div>
  if (list.data.length === 0)
    return (
      <div className="flex flex-col items-center gap-1.5 px-6 py-14 text-center" data-testid="discover-empty">
        <p className="m-0 font-display text-lg font-extrabold">{feed === 'popular' ? 'Nothing popular yet this week' : 'Nothing new right now'}</p>
        <p className="m-0 max-w-[32ch] text-sm leading-normal text-[var(--sig-muted)]">
          {kind ? 'Try another kind of post in Filters.' : 'New posts appear here as people share them. Search for a creator or a topic in the meantime.'}
        </p>
      </div>
    )
  return (
    <div className="pt-3">
      <MosaicGrid posts={v3 ? list.data.filter((p) => !isBroken(p.id)) : list.data} label={what} linkState={LINK_STATE} testId="discover-grid" />
      <p className="m-0 px-6 pb-2 pt-6 text-center text-sm leading-normal text-[var(--sig-muted)]" data-testid="discover-end">
        {feed === 'popular' ? "You're up to date with this week's most popular posts." : "You're up to date with the newest posts."}
      </p>
    </div>
  )
}

/** Search on the Signature Discover: creators first (a row), then topics, then the posts grid. */
function SignatureSearchResults({ q }: { q: string }) {
  const api = useAppApi()
  const results = useLoad(async () => (await api.ux13Topics?.searchAll(q)) ?? null, [api, q], { cacheKey: `${CACHE}:signature-search:${q}` })
  useKeptGridScroll(`discover-search:${q}`, results.data !== undefined)
  const data = results.data
  const setFollowing = (id: string, following: boolean) =>
    results.setData((d) => (d ? { ...d, creators: d.creators.map((x) => (x.id === id ? { ...x, followedByMe: following } : x)) } : d))
  if (results.error !== null && !data) return <ErrorNote error={results.error} />
  if (data === undefined) return <MosaicSkeleton label="Searching" />
  const none = !data || (data.creators.length === 0 && data.topics.length === 0 && data.posts.length === 0)
  return (
    <div className="flex flex-col" data-testid="discover-search-results" aria-live="polite">
      {none ? (
        <div className="flex flex-col items-center gap-2 px-7 py-12 text-center">
          <span className="font-display text-lg font-extrabold">No results for "{q}"</span>
          <span className="text-sm leading-normal text-[var(--sig-muted)]">Try a topic like Football (Soccer) or Gospel, or a creator's name.</span>
        </div>
      ) : (
        <>
          {data.creators.length > 0 && (
            <>
              <h2 className="m-0 pb-2 font-display text-lg font-extrabold">Creators</h2>
              <Scroller label="Creators">
                {data.creators.map((c) => (
                  <SearchCreatorCard key={c.id} person={c} onChange={(following) => setFollowing(c.id, following)} />
                ))}
              </Scroller>
            </>
          )}
          {data.topics.length > 0 && (
            <>
              <h2 className="m-0 pb-2 pt-4 font-display text-lg font-extrabold">Topics</h2>
              <div className="flex flex-wrap gap-2">
                {data.topics.map((t) => (
                  <Link
                    key={t.id}
                    to={t.kind === 'interest' ? interestPath(t) : `${interestPath({ id: t.interest })}/${encodeURIComponent(t.id)}`}
                    className="inline-flex min-h-11 items-center rounded-full bg-[var(--sig-soft)] px-4 text-sm font-semibold text-[var(--sig-text)]"
                  >
                    {t.label}
                    {t.kind === 'topic' && <span className="font-normal">&nbsp;· {t.interestLabel}</span>}
                  </Link>
                ))}
              </div>
            </>
          )}
          {data.posts.length > 0 && (
            <>
              <h2 className="m-0 pb-2 pt-4 font-display text-lg font-extrabold">Posts</h2>
              <MosaicGrid posts={data.posts} label={`Posts matching ${q}`} linkState={LINK_STATE} testId="discover-search-grid" />
            </>
          )}
        </>
      )}
    </div>
  )
}

function SearchCreatorCard({ person, onChange }: { person: SearchCreator; onChange: (following: boolean) => void }) {
  const to = profilePath(person)
  return (
    <div className="flex w-[132px] flex-none snap-start flex-col items-center gap-1.5 rounded-[18px] border border-[var(--sig-line)] bg-[var(--sig-surface)] px-2.5 pb-3 pt-3 text-center" data-testid="creator-card">
      {to ? (
        <Link to={to} className="flex min-w-0 max-w-full flex-col items-center gap-1.5">
          <MemberAvatar member={person} size={56} />
          <span className="max-w-full truncate text-sm font-bold text-[var(--sig-text)]">{person.displayName}</span>
        </Link>
      ) : (
        <>
          <MemberAvatar member={person} size={56} />
          <span className="max-w-full truncate text-sm font-bold text-[var(--sig-text)]">{person.displayName}</span>
        </>
      )}
      <span className="max-w-full truncate text-xs text-[var(--sig-muted)]">@{person.username}</span>
      <FollowButton person={person} source="search" onChange={onChange} wide />
    </div>
  )
}

function PageBar({ title, parent, children }: { title?: string; parent: string; children?: ReactNode }) {
  return (
    <div className="sticky top-0 z-[5] -mx-3 flex h-14 flex-none items-center gap-1 border-b border-hairline bg-paper px-2">
      <BackButton parent={parent} />
      {title && <h1 className="font-display text-wordmark font-extrabold text-brand-900">{title}</h1>}
      {children}
    </div>
  )
}

const POPULAR_FILTERS: Array<[PopularKind | null, string]> = [
  [null, 'All'],
  ['photo', 'Photos'],
  ['video', 'Videos'],
  ['text', 'Text'],
]
const FILTER_ON = 'border-brand-600 bg-brand-600 text-paper'
const FILTER_OFF = 'border-field-edge bg-white text-ink-700'

/** See All (/app/discover/topics, /app/discover/popular?kind=, /app/discover/creators). */
export function DiscoverSeeAllPage({ what }: { what: 'topics' | 'popular' | 'creators' }) {
  const title = what === 'topics' ? 'Explore Topics' : what === 'popular' ? 'Popular Posts' : 'Creators to Discover'
  return (
    <section aria-label={title} className="flex flex-col" data-testid={`see-all-${what}`}>
      <PageBar title={title} parent="/app/discover" />
      {what === 'topics' && <AllTopics />}
      {what === 'popular' && <AllPopular />}
      {what === 'creators' && <AllCreators />}
    </section>
  )
}

/** The topics grid: See All Topics, and Discover's Topics tab (its own cache entry and kept scroll there). */
function AllTopics({ cacheKey, scrollId }: { cacheKey?: string; scrollId?: string } = {}) {
  const catalog = useCatalog(cacheKey)
  useKeptGridScroll(scrollId ?? 'topics', scrollId !== undefined && catalog.data !== undefined)
  if (catalog.error !== null) return <ErrorNote error={catalog.error} />
  if (catalog.loading && !catalog.data) return <TopicsSkeleton />
  return (
    <div className="grid grid-cols-2 gap-2.5 py-3.5" data-testid="topics-grid">
      {catalog.data?.interests.map((i, n) => (
        <TopicTile key={i.id} interest={i} index={n} tall />
      ))}
    </div>
  )
}

function AllPopular() {
  const api = useAppApi()
  // AC-3.5-4: the filter lives in the address (a new entry while ux13_navigation is on), so Back keeps it.
  const { params, set } = useUrlParamSetter()
  const raw = params.get('kind')
  const kind = POPULAR_FILTERS.some(([k]) => k === raw) ? (raw as PopularKind) : null
  const list = useLoad(async () => (await api.ux13Topics?.popularPosts(kind, 30)) ?? [], [api, kind], { cacheKey: useListCacheKey(`${CACHE}:popular:${kind ?? 'all'}`) })
  // SP-PRODUCT-006A (design_v2): the same posts as the Signature grid; Back returns to the same place.
  const v2 = useSignatureOn()
  useKeptGridScroll(`popular:${kind ?? 'all'}`, v2 && list.data !== undefined)
  return (
    <>
      <div role="group" aria-label="Filter posts" className="no-scrollbar -mx-3 flex gap-2 overflow-x-auto px-3 pb-1 pt-3">
        {POPULAR_FILTERS.map(([k, label]) => (
          <button
            key={label}
            type="button"
            aria-pressed={k === kind}
            onClick={() => {
              const p = new URLSearchParams(params)
              if (k) p.set('kind', k)
              else p.delete('kind')
              set(p)
            }}
            className={clsx('min-h-9 flex-none rounded-full border px-3.5 text-meta font-semibold', k === kind ? FILTER_ON : FILTER_OFF)}
          >
            {label}
          </button>
        ))}
      </div>
      {list.loading ? (
        v2 ? <div className="py-3"><MosaicSkeleton /></div> : <PostsSkeleton />
      ) : list.error !== null ? (
        <ErrorNote error={list.error} />
      ) : v2 ? (
        <div className="py-3">
          <MosaicGrid posts={list.data ?? []} label="Popular posts" linkState={LINK_STATE} testId="popular-grid" />
        </div>
      ) : (
        <div className="flex flex-col gap-3 py-3">
          {list.data?.map((p) => (
            <PostItem key={p.id} post={p} linkState={{ from: 'discover', reason: null }} />
          ))}
        </div>
      )}
    </>
  )
}

const CREATOR_FILTERS: Array<[CreatorCohort | null, string]> = [
  [null, 'All'],
  ['new', 'New creators'],
  ['established', 'Established'],
]

/**
 * SP-PRODUCT-007 Porcelain refinement (Dec 23 amendment, section 3): opened from the Clique strip's Add to Clique, the
 * Creators tab says how full the Clique is and keeps the way to the existing Clique management (Manage Clique). When
 * it is full it says that adding someone means choosing who they replace (the existing replacement sheet, opened by
 * a card's Add to Clique). Nothing until both reads are in; no limit from the server shows the count alone.
 */
function CliqueCapacityNote() {
  const api = useAppApi()
  const limit = useCliqueLimit()
  const rel = useLoad(() => api.relationships(), [api])
  if (limit === undefined || !rel.data) return null
  const count = rel.data.filter((r) => r.inMyClique).length
  const full = !!limit && count >= limit
  return (
    <p className="m-0 mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-meta leading-snug text-[var(--sig-muted)]" data-testid="clique-capacity" data-full={full ? 'true' : 'false'}>
      <span>{full ? `Your Clique is full (${capacityLabel(count, limit).replace(' in your Clique', '')}). Adding someone lets you choose who they replace.` : capacityLabel(count, limit)}</span>
      <Link to="/app/clique" className="inline-flex min-h-11 items-center font-semibold text-[var(--sig-accent)] underline underline-offset-2" data-testid="clique-manage">
        Manage Clique
      </Link>
    </p>
  )
}

/**
 * Creators to Discover with the cohort filter: See All Creators, and (porcelain) Discover's Creators tab, where each
 * creator is a card with their bio, Follow and Add to Clique (the existing follow and Clique logic, limits and
 * eligibility), its answer and scroll kept for the way back.
 */
function AllCreators({ porcelain = false }: { porcelain?: boolean } = {}) {
  const api = useAppApi()
  const { params, set } = useUrlParamSetter()
  const raw = params.get('creators')
  const cohort = CREATOR_FILTERS.some(([k]) => k === raw) ? (raw as CreatorCohort) : null
  const listKey = useListCacheKey(`${CACHE}:creators:${cohort ?? 'all'}`)
  const list = useLoad(() => loadCreators(api, cohort), [api, cohort], { cacheKey: porcelain ? `${CACHE}:signature:creators:${cohort ?? 'all'}` : listKey })
  useKeptGridScroll(`discover:creators:${cohort ?? 'all'}`, porcelain && list.data !== undefined)
  const setState = (id: string, next: { followedByMe: boolean; inMyClique: boolean }) =>
    list.setData((xs) => xs?.map((x) => (x.id === id ? { ...x, ...next } : x)))
  if (porcelain)
    return (
      <>
        <div role="group" aria-label="Filter creators" className="flex flex-wrap gap-2">
          {CREATOR_FILTERS.map(([k, label]) => (
            <button
              key={label}
              type="button"
              aria-pressed={k === cohort}
              onClick={() => {
                const p = new URLSearchParams(params)
                if (k) p.set('creators', k)
                else p.delete('creators')
                set(p)
              }}
              className={smallChipClass(k === cohort)}
            >
              {label}
            </button>
          ))}
        </div>
        {params.get('from') === 'clique' && <CliqueCapacityNote />}
        {list.error !== null && <ErrorNote error={list.error} />}
        {list.loading && !list.data && list.error === null && <CreatorsSkeleton />}
        {list.data && list.data.length === 0 && (
          <p className="m-0 px-6 py-12 text-center text-sm leading-normal text-[var(--sig-muted)]" data-testid="discover-creators-empty">
            {cohort ? 'No creators here yet. Try another filter.' : 'No creators to suggest right now. Search for someone by name.'}
          </p>
        )}
        {list.data && list.data.length > 0 && (
          <ul className="m-0 grid list-none gap-2.5 p-0 pt-3 tab:grid-cols-2" aria-label="Creators" data-testid="discover-creators">
            {list.data.map((c) => (
              <li key={c.id} className="min-w-0">
                <PorcelainCreatorCard person={c} onChange={(next) => setState(c.id, next)} />
              </li>
            ))}
          </ul>
        )}
      </>
    )
  return (
    <>
    <div role="group" aria-label="Filter creators" className="no-scrollbar -mx-3 flex gap-2 overflow-x-auto px-3 pb-1 pt-3">
      {CREATOR_FILTERS.map(([k, label]) => (
        <button
          key={label}
          type="button"
          aria-pressed={k === cohort}
          onClick={() => {
            const p = new URLSearchParams(params)
            if (k) p.set('creators', k)
            else p.delete('creators')
            set(p)
          }}
          className={clsx('min-h-9 flex-none rounded-full border px-3.5 text-meta font-semibold', k === cohort ? FILTER_ON : FILTER_OFF)}
        >
          {label}
        </button>
      ))}
    </div>
    {list.error !== null && <ErrorNote error={list.error} />}
    {list.loading && !list.data && list.error === null && <CreatorsSkeleton />}
    <div className="flex flex-col py-1.5">
      {list.data?.map((c) => (
        <CreatorRow
          key={c.id}
          person={c}
          topic={c.postingTopics[0]?.label ?? null}
          source="discover"
          onChange={(following) => list.setData((xs) => xs?.map((x) => (x.id === c.id ? { ...x, followedByMe: following } : x)))}
        />
      ))}
    </div>
    </>
  )
}

/** One search across creators, topics and posts (/app/discover/search?q=). */
export function DiscoverSearchPage() {
  const api = useAppApi()
  const [params, setParams] = useSearchParams()
  const inputId = useId()
  const urlQuery = params.get('q') ?? ''
  const [query, setQuery] = useState(urlQuery)
  const catalog = useCatalog()
  const q = urlQuery.trim()
  useEffect(() => setQuery(urlQuery), [urlQuery])
  // The address follows the box a moment after typing stops, so Back and a reload keep the search.
  useEffect(() => {
    const t = setTimeout(() => {
      if (query === urlQuery) return
      const p = new URLSearchParams(params)
      if (query) p.set('q', query)
      else p.delete('q')
      setParams(p, { replace: true })
    }, 300)
    return () => clearTimeout(t)
  }, [query, urlQuery, params, setParams])
  const results = useLoad(async () => (q.length >= 2 ? ((await api.ux13Topics?.searchAll(q)) ?? null) : null), [api, q], {
    cacheKey: useListCacheKey(q.length >= 2 ? `${CACHE}:search:${q}` : null),
  })
  const data = results.data
  const creators: SearchCreator[] | null = data?.creators ?? null
  // A follow is kept with the results (and their cached copy, so Back shows it too).
  const setFollowing = (id: string, following: boolean) =>
    results.setData((d) => (d ? { ...d, creators: d.creators.map((x) => (x.id === id ? { ...x, followedByMe: following } : x)) } : d))
  const none = !!data && data.creators.length === 0 && data.topics.length === 0 && data.posts.length === 0
  const suggestions = (catalog.data?.interests ?? []).slice(0, 5).map((i) => i.label)
  const v2 = useSignatureOn()
  useKeptGridScroll(`search:${q}`, v2 && results.data !== undefined)
  return (
    <section aria-label="Search" className="flex flex-col" data-testid="discover-search">
      <PageBar parent="/app/discover">
        <label htmlFor={inputId} className="sr-only">
          Search Splitpost
        </label>
        <input
          id={inputId}
          type="search"
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search creators, topics and posts"
          className="h-[42px] min-w-0 flex-1 rounded-full border border-field-edge bg-white px-4 text-body text-ink-900"
        />
      </PageBar>
      {q.length < 2 ? (
        suggestions.length > 0 && (
          <div className="flex flex-col gap-2.5 py-4">
            <span className="text-meta font-semibold text-ink-600">Try</span>
            <div className="flex flex-wrap gap-2">
              {suggestions.map((s) => (
                <button key={s} type="button" onClick={() => setQuery(s)} className="min-h-9 rounded-full border border-field-edge bg-white px-3.5 text-meta font-medium text-ink-700">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )
      ) : results.loading ? (
        <PostsSkeleton />
      ) : results.error !== null ? (
        <ErrorNote error={results.error} />
      ) : none || !data ? (
        <div className="flex flex-col items-center gap-2 px-7 py-12 text-center">
          <span className="font-display text-subhead font-extrabold text-brand-900">No results for "{q}"</span>
          <span className="text-sm leading-normal text-muted">Try a topic like Football (Soccer) or Gospel, or a creator's name.</span>
        </div>
      ) : (
        <>
          {creators && creators.length > 0 && (
            <>
              <h2 className="pb-1 pt-4 font-display text-subhead font-extrabold text-brand-900">Creators</h2>
              <div className="flex flex-col">
                {creators.map((c) => (
                  <CreatorRow key={c.id} person={c} topic={null} source="search" onChange={(following) => setFollowing(c.id, following)} />
                ))}
              </div>
            </>
          )}
          {data.topics.length > 0 && (
            <>
              <h2 className="pb-2 pt-4 font-display text-subhead font-extrabold text-brand-900">Topics</h2>
              <div className="flex flex-wrap gap-2">
                {data.topics.map((t) => (
                  <Link
                    key={t.id}
                    to={t.kind === 'interest' ? interestPath(t) : `${interestPath({ id: t.interest })}/${encodeURIComponent(t.id)}`}
                    className="inline-flex min-h-9 items-center rounded-full bg-sp-topic-chip px-3.5 text-meta font-semibold text-sp-secondary-text"
                  >
                    {t.label}
                    {t.kind === 'topic' && <span className="font-normal">&nbsp;· {t.interestLabel}</span>}
                  </Link>
                ))}
              </div>
            </>
          )}
          {data.posts.length > 0 && (
            <>
              <h2 className="pb-2 pt-[18px] font-display text-subhead font-extrabold text-brand-900">Posts</h2>
              {v2 ? (
                <div className="pb-3">
                  <MosaicGrid posts={data.posts} label={`Posts matching ${q}`} linkState={LINK_STATE} testId="discover-search-grid" />
                </div>
              ) : (
                <div className="flex flex-col gap-3 pb-3">
                  {data.posts.map((p) => (
                    <PostItem key={p.id} post={p} linkState={{ from: 'discover', reason: null }} />
                  ))}
                </div>
              )}
            </>
          )}
        </>
      )}
    </section>
  )
}

/** A category's or a subcategory's page (/app/topics/:interest, /app/topics/:interest/:topic). */
export function TopicPage() {
  const { interest: interestId = '', topic: topicId } = useParams()
  const catalog = useCatalog()
  if (catalog.loading) return <PostsSkeleton />
  const interest = catalog.data?.interests.find((i) => i.id === interestId)
  const topic = topicId ? interest?.topics.find((t) => t.id === topicId) : undefined
  if (!catalog.data || !interest || (topicId && !topic)) {
    return (
      <section className="flex flex-col">
        <PageBar parent="/app/discover" />
        {catalog.error !== null ? <ErrorNote error={catalog.error} /> : <p className="py-6 text-body text-ink-600">This topic isn’t available.</p>}
      </section>
    )
  }
  return <TopicView key={topic?.id ?? interest.id} interest={interest} topicId={topic?.id ?? null} />
}

function TopicView({ interest, topicId }: { interest: CatalogInterest; topicId: string | null }) {
  const api = useAppApi()
  const navigate = useNavigate()
  // Opened from a post's tag (PostTags passes this in the history state): a tag tap, recorded by the server (AC-10-2).
  const via = (useLocation().state as { via?: unknown } | null)?.via === 'tag' ? 'tag' : 'topic'
  const { myInterests } = useUx13Discover()
  const topic = topicId ? interest.topics.find((t) => t.id === topicId) ?? null : null
  const node = topic?.id ?? interest.id
  const title = topic?.label ?? interest.label
  // Kept in the list cache with the pages already shown (ux13_navigation), so Back returns to the same list.
  const list = useLoad(
    async (): Promise<{ posts: Post[]; more: boolean }> => {
      const xs = (await api.ux13Topics?.topicPosts(node, null, via)) ?? []
      return { posts: xs, more: xs.length >= 20 }
    },
    [api, node, via],
    { cacheKey: useListCacheKey(`${CACHE}:topic:${node}`) },
  )
  const posts = list.data?.posts ?? null
  const more = list.data?.more ?? false
  const [moreError, setMoreError] = useState<unknown>(null)
  const error = list.error ?? moreError
  const [busy, setBusy] = useState(false)
  async function loadMore() {
    if (!posts || busy || !api.ux13Topics) return
    setBusy(true)
    try {
      const next = (await api.ux13Topics.topicPosts(node, posts[posts.length - 1] ?? null)) ?? []
      list.setData({ posts: [...posts, ...next], more: next.length >= 20 })
    } catch (e) {
      setMoreError(e)
    } finally {
      setBusy(false)
    }
  }
  const blurb = topic ? `Posts tagged ${topic.label}. They also appear under ${interest.label}.` : interest.description || `Everything people are sharing about ${interest.label}.`
  return (
    <section aria-label={title} className="flex flex-col" data-testid="topic-page">
      <PageBar title={title} parent={topic ? interestPath(interest) : '/app/discover'} />
      <div className="flex flex-col gap-2.5 pb-1 pt-3.5">
        {topic && (
          <Link to={interestPath(interest)} className="flex min-h-8 items-center self-start text-meta font-semibold text-brand-600">
            Part of {interest.label}
          </Link>
        )}
        <span className="text-sm leading-normal text-ink-600">{blurb}</span>
        {myInterests && <InterestButton interest={interest} node={node} />}
      </div>
      {!topic && interest.topics.length > 0 && (
        <div className="no-scrollbar -mx-3 flex flex-none gap-2 overflow-x-auto px-3 pb-1.5 pt-2">
          {interest.topics.map((t) => (
            <Link key={t.id} to={`${interestPath(interest)}/${encodeURIComponent(t.id)}`} className="flex min-h-9 flex-none items-center rounded-full border border-field-edge bg-white px-3.5 text-meta font-semibold text-ink-700">
              {t.label}
            </Link>
          ))}
        </div>
      )}
      {error !== null && <ErrorNote error={error} />}
      {posts === null && error === null ? (
        <PostsSkeleton />
      ) : posts && posts.length === 0 && error === null ? (
        <div className="my-[18px] flex flex-col items-center gap-2 rounded-[22px] border border-dashed border-field-edge px-5 py-7 text-center" data-testid="topic-empty">
          <span className="font-display text-subhead font-extrabold text-brand-900">No posts in {title} yet</span>
          <span className="text-sm leading-normal text-muted">Be the first to post about it.</span>
          <button type="button" onClick={() => navigate('/app/new')} className="mt-1.5 min-h-10 rounded-full bg-brand-600 px-[18px] text-sm font-semibold text-paper">
            Create a post
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-3 py-3">
          {posts?.map((p) => (
            <PostItem key={p.id} post={p} />
          ))}
          {more && (
            <button type="button" disabled={busy} onClick={() => void loadMore()} className="min-h-10 self-center rounded-full border border-field-edge bg-white px-4 text-sm font-semibold text-ink-700 disabled:opacity-60">
              {busy ? 'Loading…' : 'Show more'}
            </button>
          )}
        </div>
      )}
    </section>
  )
}

/** "Add to My Interests" / "✓ In My Interests" on a topic page (ux13_my_interests). */
function InterestButton({ interest, node }: { interest: CatalogInterest; node: string }) {
  const api = useAppApi()
  const [mine, setMine] = useState<MyInterests | null>(null)
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState<unknown>(null)
  useEffect(() => {
    let live = true
    api.ux13Topics
      ?.myInterests()
      .then((m) => live && setMine(m?.available ? m : null))
      .catch(() => live && setMine(null))
    return () => {
      live = false
    }
  }, [api])
  if (!mine) return null
  const ids = mine.nodes.map((n) => n.id)
  const inInterests = ids.includes(node) || ids.includes(interest.id)
  const topic = interest.topics.find((t) => t.id === node)
  const high = interest.sensitivity === 'high' || topic?.sensitivity === 'high'
  const areaOk = mine.nodes.some((n) => n.consented && (n.id === interest.id || interest.topics.some((t) => t.id === n.id)))
  const save = async (next: string[], consent: boolean) => {
    try {
      const m = await api.ux13Topics!.setMyInterests(next, consent)
      setMine(m)
      setError(null)
    } catch (e) {
      setError(e)
    }
  }
  const toggle = () => {
    if (ids.includes(node)) return void save(ids.filter((id) => id !== node), false)
    if (inInterests) return
    if (high && !areaOk) return setAsking(true)
    const rest = topic ? ids : ids.filter((id) => !interest.topics.some((t) => t.id === id))
    void save([...rest, node], false)
  }
  return (
    <>
      <button
        type="button"
        aria-pressed={inInterests}
        onClick={toggle}
        className={clsx('min-h-10 self-start rounded-full border px-4 text-sm font-semibold', inInterests ? 'border-brand-600 bg-brand-50 text-brand-900' : 'border-brand-600 bg-brand-600 text-paper')}
        data-testid="topic-interest"
      >
        {inInterests ? '✓ In My Interests' : 'Add to My Interests'}
      </button>
      {error !== null && <ErrorNote error={error} />}
      <InterestConsentSheet
        label={asking ? interest.label : null}
        onClose={() => setAsking(false)}
        onYes={() => {
          setAsking(false)
          const rest = topic ? ids : ids.filter((id) => !interest.topics.some((t) => t.id === id))
          void save([...rest, node], true)
        }}
      />
    </>
  )
}
