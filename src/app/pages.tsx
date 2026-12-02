import { useEffect, useRef, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, BarChart3, Bookmark, Check, ChevronRight, Compass, LifeBuoy, Lock, LogOut, MessageCircle, MoreHorizontal, Repeat2, Settings, Trash2, UserPlus, Users } from 'lucide-react'
import { Card, EmptyState, PageHeader, Skeleton, SkeletonCard, buttonClass, cardClass, useToast } from '../components/ui'
import { Message, Spinner } from '../public/auth/AuthUi'
import { useSignOut } from '../public/auth/AccountPage'
import { useAuth } from '../auth/AuthProvider'
import { clearSessionCaches } from './sessionCaches'
import { LIMITS, SHARE_TOKEN, cursorOf, type Comment, type FeedFilter, type Member, type Me, type Post, type PostCursor, type ResurfacedPost } from './api'
import { useVideoStatus } from './video'
import { useAppApi, useMaybeMyProfile, useMyProfile } from './AppApiContext'
import { usePublishedRecognition, useRecognize } from './recognition'
import { HomeOnboarding, checklistComplete, useGettingStarted } from './guide'
import { TourReplayRow } from './tour'
import { PostTile } from './tiles'
import { MemberCover, OwnCoverButton } from './covers'
import { WelcomeIntro } from './welcome'
import { ErrorNote, MemberAvatar, MemberAvatarLink, MemberLink, MemberUsername, PostItem, profilePath, RelationshipButtons, TextComposer, When, useLoad } from './components'
import { isActivityReason } from './discoverSearch'
import { useViewsSent } from './ViewTracker'
import { ProfileForm } from './MemberArea'
import { DetailsEditor, MemberAbout, SuggestedPeople, useTopics } from './profileDetails'
import { ReportButton, useModeration } from './moderation'
import { FirstPostGuide, useFeatures } from './onboarding'
import { PostComposer, usePhotosEnabled } from './media'
import { PictureAvatar, ProfilePictureField } from './avatars'
import { SupportButton } from './relationships'
import { JoinedForPrompt, PublicPreviewsSetting, categorize } from './content'
import { BlockButton, BlockedMembers, BlockedProfilePanel, GovernanceBanner } from './governance'
import { AdPreferences, AdSlot } from './ads'
import { useFeedbackAccess } from './feedback'
import { OfficialProfileActions, OfficialSlot } from './official'
import { OfficialBadge, useIsOfficial } from './officialContext'
import { ConnectionScoreChip, LevelBadge, MemberConnectionPanel, useMemberConnection } from './connection'

function Loading({ label }: { label: string }) {
  return (
    <div className="py-10">
      <Spinner label={label} />
    </div>
  )
}

const activity = (p: Post) => Date.parse(p.activityAt ?? p.createdAt)
/** UX-43: Home never lists the member's own posts (they are on Profile, in Insights and at their own links). */
const notMine = (posts: Post[]) => posts.filter((p) => !p.isMine)
/**
 * UX-43 before 20261231700000 (no app_home_feed_page): the older feed and the resurfaced shares can still hold the
 * member's own posts, so they are dropped here by author (the signed-in member's id).
 */
export const notByMember = <T extends Post>(posts: T[], memberId: string | undefined): T[] => (memberId ? posts.filter((p) => p.author.id !== memberId) : posts)

/**
 * The feed as shown: the loaded pages plus resurfaced posts, newest activity
 * first, each post once (a seen-set; posts shown above the list count as seen).
 * A resurfaced post older than the last loaded post waits for its page, so it
 * never lands out of order at the bottom.
 */
export function mergeFeed(feed: Post[], resurfaced: ResurfacedPost[], hide: Set<string> | undefined, done: boolean): Post[] {
  const last = feed[feed.length - 1]
  const floor = done || !last ? -Infinity : activity(last)
  const extra = resurfaced.filter((r) => activity(r) >= floor)
  const merged = extra.length === 0 ? feed : [...feed, ...extra].sort((a, b) => activity(b) - activity(a) || (b.id < a.id ? -1 : b.id > a.id ? 1 : 0))
  const seen = new Set(hide)
  const shown: Post[] = []
  for (const p of merged) {
    if (seen.has(p.id)) continue
    seen.add(p.id)
    shown.push(p)
  }
  return shown
}

/** Posts with "Show older posts", newest first. */
function PostList({
  posts,
  loadOlder,
  onDeleted,
  hide,
  grid = false,
  resurfaced,
  sharedAt = false,
  sharer,
  skip,
}: {
  posts: Post[]
  loadOlder: (before: PostCursor) => Promise<Post[]>
  onDeleted?: (id: string) => void
  /** Posts already shown elsewhere on the page (Clique first): skipped here, but paging still continues after them. */
  hide?: Set<string>
  /** Posts never shown here (Home's UX-43 fallback: the member's own); paging still counts them, so no page ends early. */
  skip?: (p: Post) => boolean
  /** Profiles (SP-DESIGN-002): a three-column grid that opens each post, with the same paging. */
  grid?: boolean
  /**
   * Home's "all" view only (UX-04): posts resurfaced by followed members' shares,
   * merged in by activity time. Each post shows once: the first (newest)
   * occurrence wins across every page, and paging continues after the feed's
   * own last post, so none is skipped.
   */
  resurfaced?: ResurfacedPost[]
  /** The profile's Reposts tab (UX-04): when you reposted each post, above the original post. */
  sharedAt?: boolean
  /** Whose reposts these are, when not your own (UX-33): "[Name] reposted this". */
  sharer?: string
}) {
  const [older, setOlder] = useState<Post[]>([])
  const [done, setDone] = useState(posts.length < 20)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const all = [...posts, ...older]
  const merged = mergeFeed(all, resurfaced ?? [], hide, done)
  const shown = skip ? merged.filter((p) => !skip(p)) : merged
  useEffect(() => {
    setOlder([])
    setDone(posts.length < 20)
  }, [posts])

  async function more() {
    const last = all[all.length - 1]
    if (!last || busy) return
    setBusy(true)
    setError(null)
    try {
      // The next page starts strictly after the last post shown (time, then id), so none is skipped.
      const next = await loadOlder(cursorOf(last))
      setOlder((o) => {
        const seen = new Set([...posts, ...o].map((x) => x.id))
        return [...o, ...next.filter((x) => !seen.has(x.id))]
      })
      if (next.length < 20) setDone(true)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3">
      {grid ? (
        <ul className="grid grid-cols-3 gap-1 overflow-hidden rounded-[18px]" data-testid="profile-grid">
          {shown.map((p) => (
            <li key={p.id}>
              <PostTile post={p} />
            </li>
          ))}
        </ul>
      ) : (
        shown.map((p) => {
          const item = (
            <PostItem
              key={p.id}
              post={p}
              onDeleted={(id) => {
                setOlder((o) => o.filter((x) => x.id !== id))
                onDeleted?.(id)
              }}
            />
          )
          if (!sharedAt || !p.activityAt) return item
          return (
            <div key={p.id} data-testid="shared-item">
              <p className="mb-1.5 flex items-center gap-1.5 px-1 text-meta font-medium text-ink-600">
                <Repeat2 className="h-4 w-4" aria-hidden="true" />
                <span>
                  {sharer ?? 'You'} reposted this · <When iso={p.activityAt} />
                </span>
              </p>
              {item}
            </div>
          )
        })
      )}
      {error !== null && <ErrorNote error={error} />}
      {!done && all.length > 0 && (
        <div className="flex justify-center pt-2">
          <button type="button" onClick={more} disabled={busy} className={buttonClass('secondary')}>
            {busy ? 'Loading…' : sharedAt ? 'Show older reposts' : 'Show older posts'}
          </button>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Home (founder decisions Nov 26 and Dec 2): by default one feed of the people
// the member follows, their Clique and their reposts, newest first with unseen
// Clique posts first; Following (the same, in time order only) and My Clique
// are a tap away. Each original post appears once.

const HOME_FILTERS: Array<[FeedFilter, string]> = [
  ['all', 'All'],
  ['following', 'Following'],
  ['clique', 'My Clique'],
]

export function FeedPage() {
  const [params, setParams] = useSearchParams()
  const requested = params.get('feed')
  // ?feed=following or ?feed=clique keeps the choice across a refresh and Back.
  const filter: FeedFilter = requested === 'following' || requested === 'clique' ? requested : 'all'
  return (
    <>
      {/* Approved design (V1): Home opens on content. The logo is in the
          header; the title stays for screen readers and page focus. Create is
          one tap away in the navigation. */}
      <h1 className="sr-only">Home</h1>
      <GovernanceBanner />
      <JoinedForPrompt />
      {/* Official items (20261225000000): their own labelled space, never mixed into the feed below. */}
      <OfficialSlot />
      <CliqueRow />
      {/* UX-09: the member's own progression, one compact chip above the feed; it never reorders the feed. */}
      <ConnectionScoreChip />
      <HomeOnboarding />
      <HomeFilter
        value={filter}
        onChange={(next) => {
          const p = new URLSearchParams(params)
          if (next === 'all') p.delete('feed')
          else p.set('feed', next)
          setParams(p, { replace: true })
        }}
      />
      <HomeFeed key={filter} filter={filter} withAd cliqueFirst={filter === 'all'} />
    </>
  )
}

/**
 * All, Following or My Clique: a segmented control (one choice, the WAI-ARIA
 * radio group pattern: Tab reaches the chosen option, the arrow keys move
 * the choice). It changes only what Home lists, never the order within it.
 */
function HomeFilter({ value, onChange }: { value: FeedFilter; onChange: (f: FeedFilter) => void }) {
  const options = useRef<Array<HTMLButtonElement | null>>([])
  return (
    <div role="radiogroup" aria-label="Show on Home" className="mb-3 flex rounded-full bg-ink-100 p-1" data-testid="home-filter">
      {HOME_FILTERS.map(([key, label], i) => (
        <button
          key={key}
          ref={(el) => {
            options.current[i] = el
          }}
          type="button"
          role="radio"
          aria-checked={value === key}
          tabIndex={value === key ? 0 : -1}
          data-filter={key}
          onClick={() => onChange(key)}
          onKeyDown={(e) => {
            const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
            if (step === 0) return
            e.preventDefault()
            const n = (i + step + HOME_FILTERS.length) % HOME_FILTERS.length
            onChange(HOME_FILTERS[n][0])
            options.current[n]?.focus()
          }}
          className={clsx(
            'min-h-[40px] flex-1 whitespace-nowrap rounded-full px-2 text-meta font-semibold transition-colors duration-150 ease-out motion-reduce:transition-none',
            value === key ? 'bg-brand-600 text-white shadow-[0_4px_12px_-4px_rgba(36,71,166,0.6)]' : 'text-ink-600 hover:text-ink-900',
          )}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

/**
 * One Home face: everyone followed, or only My Clique (20261130000000),
 * chronological either way. From 20261231700000 one server list (app_home_feed_page)
 * gives one entry per original post with its reposters; before it, the feed and
 * the resurfaced shares are merged here. Clique first (20261201000000) shows
 * the member's unseen recent Clique posts at the top, then everything else
 * newest first: each post appears once, and the group empties as its posts are seen.
 */
function HomeFeed({
  filter,
  withComposer = false,
  withAd = false,
  cliqueFirst = false,
}: {
  filter: FeedFilter
  withComposer?: boolean
  withAd?: boolean
  cliqueFirst?: boolean
}) {
  const api = useAppApi()
  const memberId = useMaybeMyProfile()?.profile.id
  // home: the server's one-entry-per-post list exists, so nothing is merged in from elsewhere, and it never
  // holds the member's own posts (UX-43; dropped here too, defensively). Before it (null): the feed, plus
  // (UX-04) shares by people the member follows, resurfaced once; never in My Clique.
  const page = useLoad(async () => {
    const posts = await api.homeFeed(undefined, filter)
    if (posts) return { posts: notMine(posts), home: true, resurfaced: null }
    const [older, resurfaced] = await Promise.all([api.feed(undefined, filter), filter !== 'clique' ? api.feedResurfaced().catch(() => null) : null])
    // UX-43 in this fallback too (the resurfaced shares here; the feed's own pages are skipped where shown, below).
    return { posts: older, home: false, resurfaced: resurfaced && notByMember(resurfaced, memberId) }
  }, [api, filter, memberId])
  const feed = {
    ...page,
    data: page.data?.posts,
    setData: (f: (d: Post[] | undefined) => Post[] | undefined) => page.setData((d) => d && { ...d, posts: f(d.posts) ?? [] }),
  }
  const home = page.data?.home === true
  const resurfaced = page.data?.resurfaced ?? null
  // UX-43 before 20261231700000: the older feed can hold the member's own posts; never shown on their own Home.
  const skip = !home && memberId ? (p: Post) => p.author.id === memberId : undefined
  const visible = feed.data && (skip ? feed.data.filter((p) => !skip(p)) : feed.data)
  const group = useLoad(async () => (cliqueFirst ? api.homePriority() : []), [api, cliqueFirst])
  const groupIds = new Set((group.data ?? []).map((p) => p.id))
  const rest = mergeFeed(visible ?? [], resurfaced ?? [], groupIds, true)
  // Only to choose the right empty state: new member, or following people who haven't posted yet.
  const me = useLoad(async () => (visible && visible.length === 0 ? api.me() : null), [api, visible?.length === 0])
  return (
    <>
      {filter === 'clique' && (
        <div className="mb-3 flex justify-end">
          <Link to="/app/clique" className="text-meta font-semibold text-brand-700 underline underline-offset-2">
            Manage Clique
          </Link>
        </div>
      )}
      {withComposer && (
        <Card className="mb-4 p-4 sm:p-5">
          <PostComposer
            label="Write a post"
            placeholder="Share something with the people who follow you…"
            onPost={async ({ text, requestId, photo, video, topic }) => {
              const id = await (video
                ? api.createVideoPost(text, requestId, video.uploadId)
                : photo
                  ? api.createPhotoPost(text, requestId, photo.uploadId, photo.description)
                  : api.createPost(text, requestId))
              await categorize(api, id, topic)
              await feed.reload()
            }}
          />
        </Card>
      )}
      {feed.loading && !feed.data && (
        <div className="space-y-3">
          <SkeletonCard label="Loading your feed…" />
          <SkeletonCard media={false} label="Loading your feed…" />
        </div>
      )}
      {feed.error !== null && <ErrorNote error={feed.error} />}
      {filter === 'clique' && visible && visible.length === 0 && (
        <EmptyState
          icon={<Users className="h-7 w-7" />}
          title="Your Clique is quiet"
          body="My Clique shows posts from the creators you chose for your Clique, newest first. Add creators you follow to see them here."
          action={
            <Link to="/app/clique" className={buttonClass('primary')}>
              Choose your Clique
            </Link>
          }
        />
      )}
      {filter !== 'clique' && visible && visible.length === 0 && me.data && me.data.followingCount > 0 && (
        <EmptyState
          icon={<Compass className="h-7 w-7" />}
          title="Nothing new yet"
          body={`You follow ${me.data.followingCount} ${me.data.followingCount === 1 ? 'person' : 'people'}, and they haven't posted yet. Their posts will appear here, newest first.`}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Link to="/app/discover" className={buttonClass('primary')}>
                Discover more people
              </Link>
              <Link to="/app/clique" className={buttonClass('secondary')}>
                Your Clique
              </Link>
            </div>
          }
        />
      )}
      {filter !== 'clique' && visible && visible.length === 0 && me.data && me.data.followingCount === 0 && <QuietFeed />}
      {filter !== 'clique' && visible && visible.length === 0 && me.error !== null && (
        <EmptyState
          icon={<Compass className="h-7 w-7" />}
          title="Your feed is quiet"
          body="Your feed. Your connections."
          action={
            <Link to="/app/discover" className={buttonClass('primary')}>
              Discover people
            </Link>
          }
        />
      )}
      {/* The preview's .feed: 12px between cards, 8px above and a 12px gutter on phones. */}
      <div className="-mx-1 pt-2 desk:mx-0" data-testid="home-feed" data-filter={filter} data-loaded={feed.data ? 'true' : 'false'}>
      {/* Unseen posts from the member's Clique come first, with no label: the
          feed simply starts with them. Then everything else, newest first. */}
      {group.data && group.data.length > 0 && (
        <div className="mb-3 space-y-3" data-testid="clique-first-group">
          {group.data.map((p) => (
            <PostItem key={p.id} post={p} onDeleted={(id) => group.setData((d) => d?.filter((x) => x.id !== id))} />
          ))}
        </div>
      )}
      {/* A general feed ad between the sections: never removes or reorders a post. */}
      {(withComposer || withAd) && feed.data && rest.length > 0 && <AdSlot surface="feed" />}
      {feed.data && (rest.length > 0 || (skip !== undefined && feed.data.length >= 20)) && (
        <PostList
          posts={feed.data}
          hide={groupIds}
          resurfaced={resurfaced ?? undefined}
          skip={skip}
          loadOlder={async (before) => (home ? notMine((await api.homeFeed(before, filter)) ?? []) : api.feed(before, filter))}
          onDeleted={(id) => {
            feed.setData((d) => d?.filter((p) => p.id !== id))
            page.setData((d) => d && { ...d, resurfaced: d.resurfaced?.filter((p) => p.id !== id) ?? null })
          }}
        />
      )}
      </div>
    </>
  )
}

/** "9+" above nine; the server caps counts at 10 (meaning more than 9). */
export function unseenBadge(n: number) {
  return n > 9 ? '9+' : String(n)
}

/**
 * Unseen-first strip: followed creators with posts you haven't seen, My Clique
 * first (marked with a ring), newest unseen first. Only creators with unseen
 * posts appear. Opening one starts catch-up. The feed below stays chronological.
 */
/**
 * The Clique row at the top of Home: every member of the member's Clique,
 * those with unseen posts first (with a ring), then the rest. Tapping one
 * opens their posts in catch-up, unseen first. Not Stories: nothing expires,
 * and these are the same posts as everywhere else. The last tile opens the
 * Clique page to add or remove people.
 */
function CliqueRow() {
  const api = useAppApi()
  const relationships = useLoad(() => api.relationships(), [api])
  const unseen = useLoad(() => api.unseenCreators(), [api])
  // Refresh a moment after views are recorded (at most every 2 seconds).
  const refresh = useRef<ReturnType<typeof setTimeout> | null>(null)
  useViewsSent(() => {
    if (refresh.current) return
    refresh.current = setTimeout(() => {
      refresh.current = null
      void unseen.reload()
    }, 2000)
  })
  useEffect(
    () => () => {
      if (refresh.current) clearTimeout(refresh.current)
    },
    [],
  )
  // Optional: while loading, on error, or for someone who follows nobody, it takes no space.
  if (!relationships.data || relationships.data.length === 0) return null
  const counts = new Map((unseen.data ?? []).map((c) => [c.id, c]))
  const clique = relationships.data
    .filter((r) => r.inMyClique)
    .map((r) => ({ ...r, unseenCount: counts.get(r.id)?.unseenCount ?? 0, latestUnseenAt: counts.get(r.id)?.latestUnseenAt ?? '' }))
    .sort((x, y) =>
      (y.unseenCount > 0 ? 1 : 0) - (x.unseenCount > 0 ? 1 : 0) ||
      y.latestUnseenAt.localeCompare(x.latestUnseenAt) ||
      (y.latestPostAt ?? '').localeCompare(x.latestPostAt ?? ''),
    )
  // Founder decision (Dec 1): a compact strip in the preview's language, not Stories. A white card
  // (radius 18, hairline) labelled "Your Clique" in the 11px uppercase style, 40px avatars with the
  // seafoam ring and a seafoam count chip for unseen posts (a hairline ring when caught up), names
  // for assistive technology, and Edit Clique as a 40px dashed circle. About 64px tall on a phone.
  return (
    <section aria-labelledby="clique-row-title" className="flex items-center gap-3 rounded-[18px] bg-card py-3 pl-3 ring-1 ring-hairline" data-testid="clique-row" data-tour="clique-row">
      <h2 id="clique-row-title" className="w-12 shrink-0 text-caption font-bold uppercase leading-tight tracking-[0.06em] text-sp-muted">
        Your Clique
      </h2>
      <ul className="no-scrollbar -my-1 flex min-w-0 flex-1 snap-x snap-mandatory gap-2.5 relative overflow-x-auto py-1 pl-1 pr-3 [scrollbar-width:none]">
        {clique.map((c) => {
          const fresh = c.unseenCount > 0
          const count = c.unseenCount > 9 ? 'more than 9' : String(c.unseenCount)
          return (
            <li key={c.id} className="shrink-0 snap-start">
              {/* Named from its text: the name, and whether there is something new (WCAG 2.5.3). */}
              <Link
                to={`/app/catch-up/${c.username}`}
                data-unseen={fresh ? 'true' : 'false'}
                title={c.displayName}
                // relative: keeps the screen-reader text inside the scrolling row.
                className="relative flex size-10 rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-500"
              >
                {/* UX-08: the seafoam ring for something new, a hairline when caught up; drawn on the avatar itself. */}
                <MemberAvatar member={c} size={40} ring={fresh ? 'clique' : 'surface'} />
                {fresh && (
                  <span
                    aria-hidden="true"
                    data-testid="unseen-badge"
                    className="absolute -right-1.5 -top-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-sp-secondary px-1 text-caption font-bold leading-none text-sp-ink ring-2 ring-card"
                  >
                    {unseenBadge(c.unseenCount)}
                  </span>
                )}
                <span className="sr-only">
                  {c.displayName}
                  {fresh ? ` has ${count} new ${c.unseenCount === 1 ? 'post' : 'posts'}` : ' has nothing new'}
                </span>
              </Link>
            </li>
          )
        })}
        <li className="shrink-0 snap-start">
          <Link
            to="/app/clique"
            title={clique.length === 0 ? 'Add to Clique' : 'Edit Clique'}
            // relative: keeps the screen-reader text inside the scrolling row (else it widens the page).
            className="relative grid size-10 place-items-center rounded-full border border-dashed border-ink-300 text-sp-muted transition-colors hover:border-brand-500 hover:text-brand-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-500"
          >
            {clique.length === 0 ? <UserPlus className="size-5" aria-hidden="true" /> : <Users className="size-5" aria-hidden="true" />}
            <span className="sr-only">{clique.length === 0 ? 'Add to Clique' : 'Edit Clique'}</span>
          </Link>
        </li>
      </ul>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Catch-up: one creator's unseen posts, oldest first, 20 at a time.

export function CatchUpPage() {
  const api = useAppApi()
  const { username = '' } = useParams()
  const member = useLoad(() => api.member(username), [api, username])
  const m = member.data
  const [posts, setPosts] = useState<Post[] | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [hasEarlier, setHasEarlier] = useState(false)
  const [loadingEarlier, setLoadingEarlier] = useState(false)
  // After the unseen posts: the member's earlier posts (the same posts as on their profile).
  const recent = useLoad(async () => (m ? api.memberPosts(m.id) : []), [api, m])

  useEffect(() => {
    if (!m) return
    let live = true
    setPosts(null)
    setError(null)
    api
      .catchUp(m.id)
      .then((p) => {
        if (!live) return
        setPosts(p)
        setHasEarlier(p.length === 20)
      })
      .catch((e) => live && setError(e))
    return () => {
      live = false
    }
  }, [api, m])

  async function showEarlier() {
    if (!m || !posts || posts.length === 0 || loadingEarlier) return
    setLoadingEarlier(true)
    setError(null)
    try {
      const oldest = posts[0]
      const earlier = await api.catchUp(m.id, { createdAt: oldest.createdAt, id: oldest.id })
      const known = new Set(posts.map((p) => p.id))
      setPosts([...earlier.filter((p) => !known.has(p.id)), ...posts])
      setHasEarlier(earlier.length === 20)
    } catch (e) {
      setError(e)
    } finally {
      setLoadingEarlier(false)
    }
  }

  if (member.loading && member.data === undefined) return <Loading label="Loading…" />
  if (member.error !== null) return <ErrorNote error={member.error} />
  if (!m) return <NotFoundPanel what="This member" />
  return (
    <>
      <Link to="/app" className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-brand-700">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Home
      </Link>
      <div className="mb-4 flex items-center gap-3">
        <MemberAvatar member={m} size={48} />
        <div className="min-w-0">
          <h1 className="truncate font-display text-xl font-extrabold text-ink-900">Catching up with {m.displayName}</h1>
          <p className="text-sm text-ink-600">New posts first, oldest of them first, then earlier ones. New posts are marked as seen as you read them.</p>
        </div>
      </div>
      {posts === null && error === null && <Loading label="Loading unseen posts…" />}
      {error !== null && <ErrorNote error={error} />}
      {posts && posts.length === 0 && !(m.followedByMe || m.isMe) && (
        <EmptyState
          icon={<Check className="h-7 w-7" />}
          title="You're all caught up"
          body={`Follow ${m.displayName} to catch up on their new posts.`}
          action={
            <Link to={`/app/u/${m.username}`} className={buttonClass('secondary')}>
              See {m.displayName}'s profile
            </Link>
          }
        />
      )}
      {posts && posts.length === 0 && (m.followedByMe || m.isMe) && (
        <p className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink-700" data-testid="caught-up">
          <Check className="h-4 w-4 text-brand-700" aria-hidden="true" /> Nothing new from {m.displayName}. Here are their earlier posts.
        </p>
      )}
      {posts && posts.length > 0 && (
        <>
          {hasEarlier && (
            <div className="mb-3 text-center">
              <button type="button" onClick={showEarlier} disabled={loadingEarlier} className={buttonClass('secondary', 'sm')}>
                {loadingEarlier ? 'Loading…' : 'Show earlier unseen posts'}
              </button>
            </div>
          )}
          <ul className="space-y-3">
            {posts.map((p) => (
              <li key={p.id}>
                <PostItem post={p} />
              </li>
            ))}
          </ul>
        </>
      )}
      {/* Once every unseen post is shown: the member's earlier posts, without repeating any. */}
      {posts && !hasEarlier && (m.followedByMe || m.isMe) && recent.data && (
        <EarlierPosts member={m} posts={recent.data.filter((p) => !posts.some((u) => u.id === p.id))} />
      )}
    </>
  )
}

function EarlierPosts({ member, posts }: { member: Member; posts: Post[] }) {
  return (
    <section aria-labelledby="earlier-title" className="mt-5">
      <h2 id="earlier-title" className="mb-2 font-display text-body font-bold text-ink-900">
        Earlier from {member.displayName}
      </h2>
      {posts.length === 0 ? (
        <p className="text-sm text-ink-600">No earlier posts.</p>
      ) : (
        <ul className="space-y-3">
          {posts.map((p) => (
            <li key={p.id}>
              <PostItem post={p} />
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <Link to="/app" className={buttonClass('primary', 'sm')}>
          Back to Home
        </Link>
        <Link to={`/app/u/${member.username}`} className={buttonClass('secondary', 'sm')}>
          See profile
        </Link>
      </div>
    </section>
  )
}

/**
 * An empty Home for someone who follows nobody yet: the guide above already
 * lists the first steps, so this only offers a few people to start with.
 */
function QuietFeed() {
  return (
    <section aria-labelledby="quiet-title" data-testid="quiet-feed">
      <Card className="p-5">
        <h2 id="quiet-title" className="font-display text-lg font-bold text-ink-900">
          Your feed is quiet
        </h2>
        <p className="mt-1 text-sm text-ink-600">Your feed. Your connections.</p>
        <div className="mt-4">
          <SuggestedPeople heading="People you might like" limit={3} variant="row" />
        </div>
        <Link to="/app/discover?face=creators" className={clsx(buttonClass('primary', 'sm'), 'mt-4 h-11 px-5')}>
          Discover people
        </Link>
      </Card>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Create a post.

/** UX-46: the confirmation after publishing from Create (with a "View post" action). */
export const POSTED_TOAST = 'Your post is live.'

export function ComposePage() {
  const api = useAppApi()
  const navigate = useNavigate()
  const photos = usePhotosEnabled()
  const videos = useVideoStatus()?.enabled === true
  const published = usePublishedRecognition()
  const toast = useToast()
  return (
    <>
      {/* Approved design (SP-DESIGN-002): one full-screen composer, Post at the top right. */}
      <Card className="p-4 sm:p-5">
        <PostComposer
          variant="full"
          label="Write a post"
          placeholder="What do you want to share?"
          rows={6}
          onPost={async ({ text, requestId, photo, video, topic }) => {
            const id = await (video
              ? api.createVideoPost(text, requestId, video.uploadId)
              : photo
                ? api.createPhotoPost(text, requestId, photo.uploadId, photo.description)
                : api.createPost(text, requestId))
            await categorize(api, id, topic)
            // UX-46: publishing completes the create flow. Home replaces the composer in history,
            // so Back never reopens it; the new post is one tap away in the toast.
            navigate('/app', { replace: true })
            toast({ tone: 'success', title: POSTED_TOAST, action: { label: 'View post', onClick: () => navigate(`/app/post/${id}`) } })
            // Verified creator progress, read back from the server.
            published()
          }}
        />
      </Card>
      <p className="mt-3 px-1 text-meta text-ink-600">
        {photos || videos ? 'Text, or one photo or video with an optional caption.' : 'Text posts for now.'} It goes into the Home feed of everyone who follows you. Pick a topic so
        people who care about it can find it in Discover.
      </p>
      <div className="mt-4">
        <FirstPostGuide />
      </div>
    </>
  )
}

// ---------------------------------------------------------------------------
// Discover people.

export { DiscoverPage } from './discover'

// ---------------------------------------------------------------------------
// A member's page.

export function MemberPage() {
  const { username = '' } = useParams()
  return <MemberProfile username={username} />
}

/**
 * One profile for every member (UX-004-04; SP-UX-001 UX-10 step 1). Your own
 * profile (/app/profile) and anyone else's (/app/u/<username>) are this same
 * page: one identity block (the branded default cover with the picture over
 * it; then the actions; name and username; bio and about; the counts), then
 * the posts grid. Only the actions change: Edit profile and Share profile for
 * you; Follow, Join Clique and Support for someone else. On your own profile
 * a Reposts tab (SP-UX-001 r2; "Shared" before) lists the posts you reposted
 * to your followers (UX-04), for you only, where the database has it, and
 * on someone else's profile only while profile_reposts is on (UX-33). Your private entries (Your Insights, Help, Settings)
 * follow under the Posts tab only, for you only (UX-34: the Reposts tab is content only).
 */
function MemberProfile({ username }: { username: string }) {
  const api = useAppApi()
  const { hash } = useLocation()
  const member = useLoad(() => api.member(username), [api, username])
  const m = member.data
  const posts = useLoad(async () => (m ? api.memberPosts(m.id) : []), [api, m?.id])
  const details = useLoad(async () => (m ? api.memberDetails(m.id) : null), [api, m?.id])
  const website = useLoad(async () => (m ? api.memberWebsite(m.id).catch(() => null) : null), [api, m?.id])
  // UX-04: your own reposts; UX-33: someone else's only while profile_reposts is on (20261231700000). Null where
  // the migration isn't applied or the server says not_found (no tab then).
  const visitorReposts = useFeatures().profileReposts === true
  const shares = useLoad(async () => (m && (m.isMe || visitorReposts) ? api.memberShares(m.id).catch(() => null) : null), [api, m?.id, m?.isMe, visitorReposts])
  const { topics } = useTopics()
  // /app/profile?tab=reposts (or the older ?tab=shared) opens the Reposts tab (where it exists).
  const [params] = useSearchParams()
  const [tab, setTab] = useState<'posts' | 'shared'>(['reposts', 'shared'].includes(params.get('tab') ?? '') ? 'shared' : 'posts')
  const sharedTab = !!m && (m.isMe || visitorReposts) && Array.isArray(shares.data)
  // Arriving from "See posts" (…#posts): bring the posts into view once they load.
  const postsReady = posts.data !== undefined && m !== undefined && m !== null
  useEffect(() => {
    if (hash === '#posts' && postsReady) document.getElementById('posts')?.scrollIntoView?.({ block: 'start' })
  }, [hash, postsReady])

  if (member.loading && member.data === undefined) return <ProfileSkeleton />
  if (member.error !== null) return <ErrorNote error={member.error} />
  if (!m) return <BlockedProfilePanel username={username} fallback={<NotFoundPanel what="This member" />} onUnblocked={() => void member.reload()} />
  const postsBody = (
    <>
      {posts.loading && !posts.data && <TilesSkeleton />}
      {posts.error !== null && <ErrorNote error={posts.error} />}
      {posts.data && posts.data.length === 0 && (
        <div className="rounded-card bg-spark-100 p-5 text-spark-700" data-testid="profile-posts-empty">
          {m.isMe ? (
            <>
              <p className="font-display text-title font-extrabold leading-snug">Your posts will live here.</p>
              <p className="mt-1 text-body">Share what you know. It goes into the Home feed of everyone who follows you.</p>
              <Link to="/app/new" className={clsx(buttonClass('primary', 'sm'), 'mt-3 h-11 px-5')}>
                Create your first post
              </Link>
            </>
          ) : (
            <p className="text-body font-semibold leading-snug">
              {m.followedByMe
                ? `${m.displayName} hasn't posted yet. When they do, it will appear on your Home feed.`
                : `${m.displayName} hasn't posted yet. Follow them to see their posts on Home when they do.`}
            </p>
          )}
        </div>
      )}
      {/* Approved design (SP-DESIGN-002): text, photo and video posts in one grid that opens each post (BL-004 thumbnails). The owner edits or deletes a post from its own page. */}
      {posts.data && posts.data.length > 0 && <PostList posts={posts.data} loadOlder={(before) => api.memberPosts(m.id, before)} />}
    </>
  )
  return (
    <div data-testid="profile" data-context={m.isMe ? 'owner' : 'visitor'}>
      <ProfileHeader member={m} onChange={member.reload} about={<MemberAbout details={details.data} topics={topics} website={website.data} />} />
      {sharedTab ? (
        <div className="mt-2">
          <ProfileTabs value={tab} onChange={setTab} label={m.isMe ? 'Your profile' : `${m.displayName}'s profile`} />
          <section
            id="posts"
            role="tabpanel"
            aria-labelledby="profile-tab-posts"
            hidden={tab !== 'posts'}
            className="mt-2 scroll-mt-20"
            data-testid="profile-posts"
          >
            {postsBody}
          </section>
          <section
            id="shared"
            role="tabpanel"
            aria-labelledby="profile-tab-shared"
            hidden={tab !== 'shared'}
            className="mt-2 scroll-mt-20"
            data-testid="profile-shared"
          >
            {tab === 'shared' && <SharedList memberId={m.id} first={shares.data ?? []} owner={m.isMe ? null : m.displayName} visible={visitorReposts} />}
          </section>
        </div>
      ) : (
        <section aria-labelledby="posts" data-testid="profile-posts">
          <h2 id="posts" className="mb-2 mt-5 scroll-mt-20 font-display text-subhead font-extrabold tracking-[-0.01em] text-ink-900">
            Posts
          </h2>
          {postsBody}
        </section>
      )}
      {/* UX-34: the Reposts tab is content only. Insights and Settings stay in the header, Help & getting started in Settings. */}
      {m.isMe && (!sharedTab || tab === 'posts') && <OwnerEntries />}
    </div>
  )
}

/** Posts and Reposts (your own profile; others' while profile_reposts is on): a real tab list (arrow keys move between the two). */
function ProfileTabs({ value, onChange, label }: { value: 'posts' | 'shared'; onChange: (t: 'posts' | 'shared') => void; label: string }) {
  const tabs: Array<['posts' | 'shared', string]> = [
    ['posts', 'Posts'],
    ['shared', 'Reposts'],
  ]
  return (
    <div role="tablist" aria-label={label} className="flex items-center gap-1.5 px-1 py-2" data-testid="profile-tabs">
      {tabs.map(([id, label], i) => (
        <button
          key={id}
          id={`profile-tab-${id}`}
          type="button"
          role="tab"
          aria-selected={value === id}
          aria-controls={id}
          tabIndex={value === id ? 0 : -1}
          onClick={() => onChange(id)}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
            e.preventDefault()
            const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length][0]
            onChange(next)
            document.getElementById(`profile-tab-${next}`)?.focus()
          }}
          className={clsx(
            'inline-flex min-h-10 items-center whitespace-nowrap rounded-full border px-3.5 py-[7px] text-sm font-semibold transition-colors duration-150 ease-out',
            value === id ? 'border-ink-900 bg-ink-900 text-paper' : 'border-hairline bg-transparent text-ink-900 hover:bg-ink-50',
          )}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

/**
 * A member's reposts (UX-04), newest first, each the original post attributed
 * to its creator, with paging on the repost time. Your own: only you see the
 * list until profile_reposts is on (UX-33); tap Repost on a post again to
 * undo it. Someone else's (owner: their name) only while it is on.
 */
function SharedList({ memberId, first, owner, visible }: { memberId: string; first: Post[]; owner: string | null; visible: boolean }) {
  const api = useAppApi()
  if (owner !== null)
    return (
      <div className="space-y-3">
        {first.length === 0 ? (
          <div className={clsx(cardClass, 'px-6 py-9 text-center')} data-testid="profile-shared-empty">
            <p className="text-meta leading-relaxed text-ink-600">{owner} hasn't reposted anything yet.</p>
          </div>
        ) : (
          <PostList posts={first} loadOlder={async (before) => (await api.memberShares(memberId, before)) ?? []} sharedAt sharer={owner} />
        )}
      </div>
    )
  return (
    <div className="space-y-3">
      {visible ? (
        <p className="flex items-center gap-1.5 text-caption font-semibold text-ink-600" data-testid="profile-shared-visible">
          <Users className="h-3.5 w-3.5" aria-hidden="true" />
          Members who can see your profile can see your reposts
        </p>
      ) : (
        <p className="flex items-center gap-1.5 text-caption font-semibold text-ink-600" data-testid="profile-shared-private">
          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
          Only you can see this
        </p>
      )}
      {first.length === 0 ? (
        <div className={clsx(cardClass, 'flex flex-col items-center px-6 py-9 text-center')} data-testid="profile-shared-empty">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-brand-50 text-brand-600" aria-hidden="true">
            <Repeat2 className="h-6 w-6" />
          </span>
          <h3 className="mt-3 font-display text-subhead font-extrabold text-ink-900">No reposts yet</h3>
          <p className="mt-1 max-w-sm text-meta leading-relaxed text-ink-600">
            When you repost a post, it appears in your followers' Home feeds and is listed here, newest first.
          </p>
          <Link to="/app/discover" className={clsx(buttonClass('tint', 'sm'), 'mt-4')}>
            <Compass className="h-4 w-4" aria-hidden="true" /> Find posts in Discover
          </Link>
        </div>
      ) : (
        <PostList posts={first} loadOlder={async (before) => (await api.memberShares(memberId, before)) ?? []} sharedAt />
      )}
    </div>
  )
}

/** The profile while it loads: the same identity block, so nothing moves when it arrives. */
function ProfileSkeleton() {
  return (
    <div role="status" aria-label="Loading profile" data-testid="profile-loading">
      <div className="-mx-3 -mt-3 aspect-[12/5] bg-brand-600 desk:aspect-[3/1]" />
      <div className="relative -mt-11 grid gap-2.5 px-1">
        <div className="flex items-end justify-between gap-3">
          <span className="block size-[88px] rounded-picture bg-ink-100 ring-4 ring-paper" />
          <Skeleton height={40} width={150} round={false} className="rounded-full" />
        </div>
        <Skeleton height={24} width="50%" />
        <Skeleton height={14} width="30%" />
        <Skeleton height={14} />
        <Skeleton height={14} width="70%" />
      </div>
      <TilesSkeleton />
    </div>
  )
}

function TilesSkeleton() {
  return (
    <div className="mt-4">
      <SkeletonCard label="Loading posts" />
    </div>
  )
}

/** The profile counts, in this order, for everyone (app_member already returns them to every member). */
function profileCounts(member: Member): Array<[string, number]> {
  return [
    ['Followers', member.followerCount],
    // UX-44: Following beside Followers; each opens its list where the member may see it.
    ['Following', member.followingCount],
    // In Cliques and Active supporters come with relationships (20261201000000); absent on a database without it.
    ...(member.cliqueCount !== undefined ? ([['In Cliques', member.cliqueCount]] as Array<[string, number]>) : []),
    ...(member.activeSupporterCount !== undefined ? ([['Active supporters', member.activeSupporterCount]] as Array<[string, number]>) : []),
    ['Published content', member.postCount],
  ]
}

function ProfileHeader({ member, onChange, about }: { member: Member; onChange: () => Promise<void>; about?: ReactNode }) {
  // SP-UX-001 UX-10 step 1, as the approved preview (direction B): the 150px
  // cover across the column under the header band (the default art, UX-37
  // option A: a soft cobalt gradient with one fine split line), then the identity
  // with margin-top -44px: the 88px picture (radius 28, a 4px ring in the
  // page colour, plus the Clique ring) and the actions on one row; the name
  // (24px), the handle (14px), the bio and about (15px), and the counts with
  // bold numbers. Report and block are in the "···" menu. No custom cover yet.
  const counts = profileCounts(member)
  // UX-44: the Followers and Following counts open their lists: yours always, others' while follow_lists_public is on;
  // never on a database without the lists (before 20261231700000), where the counts stay plain numbers.
  const features = useFeatures()
  const listsOpen = features.followLists === true && (member.isMe || features.followListsPublic === true)
  const listOf: Record<string, string> = { Followers: 'followers', Following: 'following' }
  // SP-GAM-002: score and level only, when profile scores are on; never earnings or eligibility.
  const connection = useMemberConnection(member.id)
  const clique = !member.isMe && member.inMyClique
  return (
    <header data-testid="profile-header" className="relative">
      {/* Full bleed under the header band, as in the preview: cancels the member column's 12px gutter and top padding (phone and the 600px desktop column alike). */}
      {/* UX-19: a custom cover at its focal point (about 2.4:1 on phones, 3:1 from 900px) over the branded default; Edit cover on your own while covers are on. */}
      <div className="relative -mx-3 -mt-3 aspect-[12/5] overflow-hidden desk:aspect-[3/1]" data-testid="profile-cover-band">
        <MemberCover id={member.id} name={member.displayName} />
        {member.isMe && <OwnCoverButton />}
      </div>
      {!member.isMe && <MoreMenu member={member} onChange={onChange} />}
      <div className="relative -mt-11 grid gap-2.5 px-1">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="shrink-0 [--avatar-gap:var(--color-paper)]">
            <PictureAvatar id={member.id} name={member.displayName} size={88} shape="rounded" ring={clique ? 'clique' : 'surface'} />
          </div>
          {/* On phones someone else's actions (Follow, Clique, Support, and their messages) take the full width under the picture. */}
          <div
            className={clsx('flex min-w-0 flex-1', member.isMe ? 'justify-end' : 'basis-full justify-start sm:basis-0 sm:justify-end')}
            data-testid="profile-actions"
          >
            {member.isMe ? <OwnProfileActions member={member} /> : <ProfileActions member={member} onChange={onChange} />}
          </div>
        </div>
        <div className="min-w-0 max-w-full" data-testid="profile-identity">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            {/* 24px, the preview's profile name (between the 20 and 26 titles of the scale). */}
            <h1 className="min-w-0 truncate font-display font-extrabold leading-[1.1] tracking-[-0.01em] text-ink-900" style={{ fontSize: 24 }}>
              {member.displayName}
            </h1>
            <OfficialBadge memberId={member.id} size="md" />
            <LevelBadge c={connection} />
          </div>
          <p className="text-sm text-ink-500">@{member.username}</p>
          <MemberConnectionPanel c={connection} name={member.displayName} />
        </div>
        {about && <div className="-mt-4 [&_[data-testid=member-about]>p]:leading-normal">{about}</div>}
        <dl className="flex flex-wrap gap-x-4 gap-y-1 text-sm" data-testid="profile-counts">
          {counts.map(([label, value]) => (
            <div key={label} className="flex min-w-0 flex-row-reverse items-baseline gap-1">
              <dt className="text-ink-500">{label}</dt>
              <dd className="font-bold tabular-nums text-ink-900">
                {listsOpen && listOf[label] ? (
                  <Link
                    to={`/app/u/${member.username}/${listOf[label]}`}
                    className="-mx-1 -my-0.5 inline-block min-w-6 rounded px-1 py-0.5 text-center text-brand-700 underline underline-offset-2 hover:text-brand-800"
                    aria-label={`${value} ${label.toLowerCase()}, see the list`}
                    data-testid={`profile-${listOf[label]}-link`}
                  >
                    {value}
                  </Link>
                ) : (
                  value
                )}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </header>
  )
}

/** Your own profile: Edit profile (the ghost pill) and Share profile (cobalt): the share sheet where there is one, else the link is copied. */
function OwnProfileActions({ member }: { member: Member }) {
  const toast = useToast()
  async function share() {
    const url = `${window.location.origin}/app/u/${member.username}`
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `${member.displayName} on Splitpost`,
          url,
        })
        return
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return
      }
    }
    try {
      await navigator.clipboard.writeText(url)
      toast({
        tone: 'success',
        title: 'Profile link copied',
        body: 'Members of Splitpost can open it to see your profile.',
      })
    } catch {
      toast({ tone: 'warn', title: "Couldn't copy the link", body: url })
    }
  }
  const pill =
    'inline-flex min-h-10 items-center justify-center whitespace-nowrap rounded-full px-4 py-[9px] text-sm font-semibold transition-colors duration-150 ease-out'
  return (
    <div className="flex flex-wrap justify-end gap-2">
      <Link to="/app/profile?edit=1" className={clsx(pill, 'bg-sp-secondary-tint text-brand-600 hover:bg-sp-secondary/40')}>
        Edit profile
      </Link>
      <button type="button" onClick={() => void share()} className={clsx(pill, 'bg-brand-600 text-paper hover:bg-brand-500')}>
        Share profile
      </button>
    </div>
  )
}

function ProfileActions({ member, onChange }: { member: Member; onChange: () => Promise<void> }) {
  // The official account (20261225000000) is not a creator: follow or unfollow only.
  if (useIsOfficial(member.id)) return <OfficialProfileActions memberId={member.id} followedByMe={member.followedByMe} onChange={onChange} />
  return (
    <div className="flex flex-wrap items-start gap-2 sm:justify-end">
      <RelationshipButtons member={member} onChange={onChange} size="md" source="profile" postsHref={member.postCount > 0 ? '#posts' : undefined} />
      <SupportButton creator={member} />
    </div>
  )
}

/** "···": report and block, out of the way until needed. */
function MoreMenu({ member, onChange }: { member: Member; onChange: () => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])
  return (
    <div ref={ref} className="absolute right-3 top-3">
      <button
        type="button"
        aria-expanded={open}
        aria-label={`More options for ${member.displayName}`}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-white/90 text-ink-800 shadow-sm hover:bg-white"
      >
        <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-1 flex min-w-44 flex-col items-stretch gap-1 rounded-2xl bg-white p-2 text-left shadow-lg ring-1 ring-ink-100" data-testid="profile-more">
          <ReportButton target="profile" targetId={member.id} name={member.displayName} />
          <BlockButton memberId={member.id} name={member.displayName} onBlocked={() => void onChange()} />
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// One post and its comments.

/**
 * A post opened from someone's shared link (?s=<token>, SP-GAM-003): the
 * server is told once that this member opened it (app_open_shared). The share
 * is verified only if the member then engages with the post. The token is
 * taken out of the address afterwards, so a reload never sends it again.
 */
function useOpenShared() {
  const api = useAppApi()
  const [params, setParams] = useSearchParams()
  const token = params.get('s')
  const sent = useRef<string | null>(null)
  useEffect(() => {
    if (!token) return
    if (SHARE_TOKEN.test(token) && sent.current !== token) {
      sent.current = token
      void api.openShared(token).catch(() => undefined)
    }
    const rest = new URLSearchParams(params)
    rest.delete('s')
    setParams(rest, { replace: true })
  }, [api, token, params, setParams])
}

export function PostPage() {
  const api = useAppApi()
  const recognize = useRecognize()
  const navigate = useNavigate()
  const { id = '' } = useParams()
  const linkState = useLocation().state as { from?: string; reason?: string | null } | null
  const fromDiscover = linkState?.from === 'discover'
  const discoverReason = typeof linkState?.reason === 'string' ? linkState.reason : null
  const post = useLoad(() => api.post(id), [api, id])
  const comments = useLoad(() => api.comments(id), [api, id])
  // Opening a post is qualifying consumption for intelligence (best effort, never a reward).
  useEffect(() => {
    if (id) void api.noteOpen(id).catch(() => undefined)
  }, [api, id])
  useOpenShared()

  if (post.loading && post.data === undefined) return <Loading label="Loading post…" />
  if (post.error !== null) return <ErrorNote error={post.error} />
  if (!post.data) return <NotFoundPanel what="This post" />
  const p = post.data
  return (
    <>
      <h1 className="sr-only">Post by {p.author.displayName}</h1>
      {/* UX-38: opened from a Discover tile: a way back to the same place, and why it was shown. */}
      {fromDiscover && (
        <div className="mb-2 flex items-center gap-2" data-testid="post-from-discover">
          <button type="button" onClick={() => navigate(-1)} className={clsx(buttonClass('ghost', 'sm'), '-ml-2 size-10 px-0')} aria-label="Back to Discover">
            <ArrowLeft className="size-5" aria-hidden="true" />
          </button>
          <span aria-hidden="true" className="font-display text-title font-extrabold text-ink-900">
            Post
          </span>
        </div>
      )}
      {fromDiscover && discoverReason && (
        <p className="mb-2 px-1 text-caption text-sp-muted" data-testid="post-discover-reason">
          {discoverReason}
          {/* SP-UX-002 M6: a post chosen from the member's own activity says where to change that. */}
          {isActivityReason(discoverReason) && (
            <>
              {' '}
              <Link to="/app/settings/discover" className="font-semibold text-brand-700 underline underline-offset-2" data-testid="discover-reason-why">
                Why am I seeing this?
              </Link>
            </>
          )}
        </p>
      )}
      <PostItem post={p} linkToPost={false} onDeleted={() => navigate('/app', { replace: true })} />
      {!p.isMine && <AdSlot surface="content" postId={p.id} />}
      <section aria-labelledby="comments-title" className="mt-6">
        <h2 id="comments-title" className="mb-3 font-display text-lg font-bold text-ink-900">
          Comments
        </h2>
        <Card className="mb-3 p-4">
          <TextComposer
            label="Write a comment"
            placeholder={p.isMine ? 'Add a comment…' : `Reply to ${p.author.displayName.split(/\s+/)[0] || p.author.displayName}…`}
            max={LIMITS.comment}
            submitLabel="Comment"
            rows={2}
            counter={false}
            onSubmit={async (text, requestId) => {
              await api.addComment(p.id, text, requestId)
              void recognize({ postId: p.id, action: 'meaningful_comment' })
              await Promise.all([comments.reload(), post.reload()])
            }}
          />
        </Card>
        {comments.error !== null && <ErrorNote error={comments.error} />}
        {comments.data && comments.data.length === 0 && <Message tone="info">No comments yet.</Message>}
        {comments.data && comments.data.length > 0 && (
          <ul className="space-y-2">
            {comments.data.map((c) => (
              <li key={c.id}>
                <CommentItem
                  comment={c}
                  onDeleted={async () => {
                    await Promise.all([comments.reload(), post.reload()])
                  }}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  )
}

function CommentItem({ comment, onDeleted }: { comment: Comment; onDeleted: () => Promise<void> }) {
  const api = useAppApi()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  async function remove() {
    setBusy(true)
    setError(null)
    try {
      await api.deleteComment(comment.id)
      await onDeleted()
    } catch (e) {
      setError(e)
      setBusy(false)
    }
  }
  return (
    <Card className="p-4">
      <div className="flex items-start gap-3" data-testid="comment">
        <MemberAvatarLink member={comment.author} size={32} />
        <div className="min-w-0 flex-1">
          <p className="text-meta leading-tight text-ink-500">
            <MemberLink member={comment.author} className="text-body" />{' '}
            {profilePath(comment.author) && (
              <>
                <MemberUsername member={comment.author} /> ·{' '}
              </>
            )}
            {!profilePath(comment.author) && '· '}
            <When iso={comment.createdAt} />
          </p>
          <p className="mt-1 whitespace-pre-wrap break-words text-body leading-relaxed text-ink-800">{comment.body}</p>
          {error !== null && (
            <div className="mt-2">
              <ErrorNote error={error} />
            </div>
          )}
        </div>
        {!comment.isMine && <ReportButton target="comment" targetId={comment.id} name={comment.author.displayName} />}
        {comment.isMine && (
          <button
            type="button"
            onClick={remove}
            disabled={busy}
            aria-label="Delete comment"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-ink-500 hover:bg-ink-100 hover:text-ink-800"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Saved posts (20261202000000): private to the member, most recently saved first.

export function SavedPage() {
  const api = useAppApi()
  const saved = useLoad(() => api.savedPosts(), [api])
  return (
    <>
      <PageHeader title="Saved" subtitle="Posts you saved. Only you can see this list." />
      {saved.loading && saved.data === undefined && <Loading label="Loading your saved posts…" />}
      {saved.error !== null && <ErrorNote error={saved.error} />}
      {saved.data === null && <Message tone="info">Saving posts isn't available yet.</Message>}
      {saved.data && saved.data.length === 0 && (
        <EmptyState
          icon={<Bookmark className="h-7 w-7" />}
          title="Nothing saved yet"
          body="Tap the bookmark on any post to keep it here."
          action={
            <Link to="/app" className={buttonClass('primary')}>
              Back to Home
            </Link>
          }
        />
      )}
      {saved.data && saved.data.length > 0 && (
        <PostList
          posts={saved.data}
          loadOlder={async (before) => (await api.savedPosts(before)) ?? []}
          onDeleted={(id) => saved.setData((d) => d?.filter((p) => p.id !== id))}
        />
      )}
    </>
  )
}

// ---------------------------------------------------------------------------
// Your Clique and everyone you follow (relationship management): src/app/relationships.tsx.
export { CliquePage } from './relationships'

// ---------------------------------------------------------------------------
// Your profile.

/**
 * Your profile (SP-DESIGN-002, P1; UX-004-04): the same profile everyone sees
 * at /app/u/<your username>, with Edit profile and your private entries.
 * Your Insights has its own page (/app/insights); old links to the insight
 * faces (?insights, ?face=…) go there.
 */
export function ProfilePage() {
  const [params] = useSearchParams()
  const { profile } = useMyProfile()
  const editing = params.get('edit') === '1'
  if (params.has('insights') || ['attention', 'retention', 'money'].includes(params.get('face') ?? '')) return <Navigate to="/app/insights" replace />
  if (editing)
    return (
      <>
        <Link to="/app/profile" className="mb-1 inline-flex min-h-10 items-center gap-1 text-body font-semibold text-brand-700" data-testid="profile-back">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Your profile
        </Link>
        <PageHeader title="Edit your profile" subtitle="Your picture, name, bio and interests, and your settings." />
        <ProfileFace />
      </>
    )
  return <MemberProfile username={profile.username} />
}

/**
 * The owner's private entries, after the profile everyone sees (SP-UX-001
 * r2): one row each for Insights (/app/insights, the one Insights hub, also
 * in the header), Help & getting started, and Settings (/app/settings, also in
 * the header). Rendered only on your own profile; nothing is duplicated here.
 */
function OwnerEntries() {
  const guide = useGettingStarted()
  const rows: Array<{ to: string; icon: ReactNode; title: string; detail: string; testId: string }> = [
    { to: '/app/insights', icon: <BarChart3 className="h-[18px] w-[18px]" aria-hidden="true" />, title: 'Insights', detail: 'Your posts, audience and connections', testId: 'insights-entry' },
    {
      to: '/app/help',
      icon: <LifeBuoy className="h-[18px] w-[18px]" aria-hidden="true" />,
      title: 'Help & getting started',
      detail: `${guide ? (checklistComplete(guide) ? 'Getting started done' : `Getting started ${guide.filter((g) => g.done).length} of ${guide.length}`) : 'Getting started'} · App tour · How Splitpost works`,
      testId: 'help-entry',
    },
    { to: '/app/settings', icon: <Settings className="h-[18px] w-[18px]" aria-hidden="true" />, title: 'Settings', detail: 'Your account, privacy, Clique, saved posts and notices', testId: 'settings-entry' },
  ]
  return (
    <section aria-labelledby="only-you-title" className="mt-8" data-testid="owner-entries">
      <h2 id="only-you-title" className="mb-1 font-display text-lg font-bold text-ink-900">
        Only you see this
      </h2>
      <p className="mb-3 text-meta text-ink-600">Your insights, help and settings. Other members never see this part of your profile.</p>
      <ul className="divide-y divide-ink-100 overflow-hidden rounded-[22px] bg-white shadow-[0_1px_2px_rgb(19_25_27/0.06),0_0_0_1px_rgb(19_25_27/0.05)]">
        {rows.map((r) => (
          <li key={r.to}>
            <Link to={r.to} className="flex min-h-14 items-center gap-3 px-4 py-3 hover:bg-ink-50" data-testid={r.testId}>
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700">{r.icon}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-body font-semibold text-ink-900">{r.title}</span>
                <span className="block truncate text-meta text-ink-600">{r.detail}</span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-ink-400" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * Settings (/app/settings, SP-UX-001 r2): the gear in the header opens it.
 * The same list that lived at the foot of your profile, now one screen:
 * account, privacy, your Clique, saved posts, notices, and the moderator's
 * and founder's tools for those who have them.
 */
export function SettingsPage() {
  const { moderator } = useModeration()
  const { founder } = useFeedbackAccess()
  const settings: Array<[string, string]> = [
    ['/app/account', 'Your account'],
    ['/app/settings/privacy', 'Privacy, sharing and ads'],
    ['/app/settings/discover', 'Discover and interests'],
    ['/app/privacy', 'Your data and privacy'],
    ['/app/clique', 'Your Clique'],
    ['/app/saved', 'Saved posts'],
    ['/app/notices', 'Notices'],
    ['/app/help', 'Help & getting started'],
    ['/app/advertise', 'Advertise with Splitpost'],
    ...(moderator ? ([['/app/moderation', 'Moderation']] as Array<[string, string]>) : []),
    ...(founder ? ([['/app/ads', 'Advertising'], ['/app/control', 'Control Center']] as Array<[string, string]>) : []),
  ]
  return (
    <>
      <PageHeader title="Settings" subtitle="Your account, privacy and the places you keep things." />
      <nav aria-label="Settings" data-testid="settings-list">
        <ul className="divide-y divide-ink-100 overflow-hidden rounded-3xl bg-white ring-1 ring-ink-100">
          {settings.map(([to, label]) => (
            <li key={to}>
              <Link to={to} className="flex min-h-12 items-center justify-between px-5 text-body font-semibold text-ink-800 hover:bg-ink-50">
                {label} <span aria-hidden="true">›</span>
              </Link>
            </li>
          ))}
          {/* SP-UX-001 UX-21: the tour again, from the header's gear. */}
          <li>
            <TourReplayRow />
          </li>
        </ul>
        <p className="mt-2 px-1 text-meta text-ink-600">Blocked members, ad preferences and sharing outside Splitpost are in Privacy, sharing and ads.</p>
      </nav>
      <SignOutSection />
    </>
  )
}

/**
 * Sign out (UX-39): its own card at the foot of Settings, apart from account
 * management. This browser only (`local`, as on Your account); signing out
 * everywhere and deleting the account stay on Your account and Your data and
 * privacy. Every cache the members area keeps in this tab is cleared before
 * the redirect to sign in, so a second account never sees the first's.
 */
function SignOutSection() {
  const { profile } = useMyProfile()
  const { session } = useAuth()
  const { signOut, busy, error } = useSignOut(clearSessionCaches)
  const email = session?.user.email
  return (
    <section aria-labelledby="sign-out-title" className="mt-8" data-testid="settings-sign-out">
      <h2 id="sign-out-title" className="sr-only">
        Sign out
      </h2>
      <Card className="grid gap-3 p-4 sm:p-5">
        <div className="flex min-w-0 items-center gap-3">
          <MemberAvatar member={{ id: profile.id, username: profile.username, displayName: profile.displayName }} size={44} />
          <div className="min-w-0">
            <p className="truncate text-body font-semibold text-ink-900">{profile.displayName}</p>
            {email && <p className="truncate text-meta text-ink-600">Signed in as {email}</p>}
          </div>
        </div>
        {error && <Message tone="error">{error}</Message>}
        <button type="button" onClick={() => signOut('local')} disabled={busy !== null} className={clsx(buttonClass('secondary', 'lg'), 'w-full border-brand-600! text-brand-700! hover:border-brand-700! hover:bg-brand-50!')}>
          <LogOut className="size-5" aria-hidden="true" />
          {busy === 'local' ? 'Signing out…' : 'Sign out'}
        </button>
      </Card>
    </section>
  )
}

function ProfileFace() {
  const api = useAppApi()
  const { profile, refresh } = useMyProfile()
  const me = useLoad<Me>(() => api.me(), [api, profile.username, profile.displayName])
  return (
    <>
      {me.error !== null && <ErrorNote error={me.error} />}
      <Card className="mb-4 p-5">
        <ProfilePictureField />
      </Card>
      <Card className="p-5">
        <h2 className="mb-4 font-display text-lg font-bold text-ink-900">Your name</h2>
        <ProfileForm initial={{ username: profile.username, displayName: profile.displayName }} submitLabel="Save changes" onSaved={refresh} />
      </Card>
      <Card className="mt-4 p-5">
        <DetailsEditor />
      </Card>
      <p className="mt-4 text-body text-ink-600">
        Sharing outside Splitpost, ad preferences and blocked members are in{' '}
        <Link to="/app/settings/privacy" className="font-semibold text-brand-700 underline underline-offset-2">
          Privacy, sharing and ads
        </Link>
        .
      </p>
    </>
  )
}

/**
 * Privacy, sharing and ads (BL-007): the controls that used to sit at the foot
 * of Edit profile, in Settings. Nothing about them changes: ad preferences
 * (never required, and without choices ads are not personalized), sharing
 * outside Splitpost, and blocked members.
 */
export function PrivacySettingsPage() {
  return (
    <>
      <PageHeader title="Privacy, sharing and ads" subtitle="Who can see your posts outside Splitpost, what you'd like to see offers for, and who you've blocked." />
      <PublicPreviewsSetting />
      <AdPreferences />
      <BlockedMembers />
    </>
  )
}

// ---------------------------------------------------------------------------

function NotFoundPanel({ what }: { what: string }) {
  return (
    <EmptyState
      icon={<MessageCircle className="h-7 w-7" />}
      title={`${what} isn't available`}
      body="It may have been deleted, or the link may be wrong."
      action={
        <Link to="/app" className={buttonClass('primary')}>
          Back to your feed
        </Link>
      }
    />
  )
}

export function AppNotFound() {
  return <NotFoundPanel what="This page" />
}

/** The welcome, again (SP-UX-001 UX-01): from Help and Your account. A replay never changes the account's record. */
export function WelcomePage() {
  const navigate = useNavigate()
  return <WelcomeIntro replay onDone={() => navigate('/app/help')} />
}
