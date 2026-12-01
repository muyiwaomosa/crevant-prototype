import { useEffect, useRef, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, BarChart3, Bookmark, Check, ChevronRight, Compass, LifeBuoy, MessageCircle, MoreHorizontal, Trash2, UserPlus, Users } from 'lucide-react'
import { Card, EmptyState, PageHeader, SkeletonCard, buttonClass } from '../components/ui'
import { Message, Spinner } from '../public/auth/AuthUi'
import { LIMITS, SHARE_TOKEN, cursorOf, type Comment, type FeedFilter, type Member, type Me, type Post, type PostCursor, type ResurfacedPost } from './api'
import { useVideoStatus } from './video'
import { useAppApi, useMyProfile } from './AppApiContext'
import { usePublishedRecognition, useRecognize } from './recognition'
import { HomeOnboarding, checklistComplete, useGettingStarted } from './guide'
import { PostTile, tintFor } from './tiles'
import { WelcomeIntro } from './welcome'
import { ErrorNote, MemberAvatar, MemberAvatarLink, MemberLink, MemberUsername, PostItem, profilePath, RelationshipButtons, TextComposer, When, useLoad } from './components'
import { useViewsSent } from './ViewTracker'
import { ProfileForm } from './MemberArea'
import { DetailsEditor, MemberAbout, SuggestedPeople, useTopics } from './profileDetails'
import { ReportButton, useModeration } from './moderation'
import { FirstPostGuide } from './onboarding'
import { PostComposer, usePhotosEnabled } from './media'
import { ProfilePictureField } from './avatars'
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
}: {
  posts: Post[]
  loadOlder: (before: PostCursor) => Promise<Post[]>
  onDeleted?: (id: string) => void
  /** Posts already shown elsewhere on the page (Clique first): skipped here, but paging still continues after them. */
  hide?: Set<string>
  /** Profiles (SP-DESIGN-002): a three-column grid that opens each post, with the same paging. */
  grid?: boolean
  /**
   * Home's "all" view only (UX-04): posts resurfaced by followed members' shares,
   * merged in by activity time. Each post shows once: the first (newest)
   * occurrence wins across every page, and paging continues after the feed's
   * own last post, so none is skipped.
   */
  resurfaced?: ResurfacedPost[]
}) {
  const [older, setOlder] = useState<Post[]>([])
  const [done, setDone] = useState(posts.length < 20)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const all = [...posts, ...older]
  const shown = mergeFeed(all, resurfaced ?? [], hide, done)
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
        shown.map((p) => (
          <PostItem
            key={p.id}
            post={p}
            onDeleted={(id) => {
              setOlder((o) => o.filter((x) => x.id !== id))
              onDeleted?.(id)
            }}
          />
        ))
      )}
      {error !== null && <ErrorNote error={error} />}
      {!done && all.length > 0 && (
        <div className="flex justify-center pt-2">
          <button type="button" onClick={more} disabled={busy} className={buttonClass('secondary')}>
            {busy ? 'Loading…' : 'Show older posts'}
          </button>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Home: one feed (founder decision, Nov 26). Posts from the people the member
// follows, newest first, with unseen posts from their Clique first. Each post
// appears once; nothing from outside the people they follow is added.

export function FeedPage() {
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
      <HomeFeed filter="all" withStrip withAd cliqueFirst />
    </>
  )
}

/**
 * One Home face: the whole followed feed, or only My Clique (20261130000000),
 * chronological either way. Clique first (20261201000000) shows the member's
 * unseen recent Clique posts at the top, then everything else newest first:
 * each post appears once, and the group empties as its posts are seen.
 */
function HomeFeed({
  filter,
  withStrip = false,
  withComposer = false,
  withAd = false,
  cliqueFirst = false,
}: {
  filter: FeedFilter
  withStrip?: boolean
  withComposer?: boolean
  withAd?: boolean
  cliqueFirst?: boolean
}) {
  const api = useAppApi()
  const feed = useLoad(() => api.feed(undefined, filter), [api, filter])
  const group = useLoad(async () => (cliqueFirst ? api.homePriority() : []), [api, cliqueFirst])
  // UX-04: shares by people the member follows, resurfaced once; never in My Clique. Null before the migration.
  const resurfaced = useLoad(async () => (filter === 'all' ? api.feedResurfaced().catch(() => null) : null), [api, filter])
  const groupIds = new Set((group.data ?? []).map((p) => p.id))
  const rest = mergeFeed(feed.data ?? [], resurfaced.data ?? [], groupIds, true)
  // Only to choose the right empty state: new member, or following people who haven't posted yet.
  const me = useLoad(async () => (feed.data && feed.data.length === 0 ? api.me() : null), [api, feed.data?.length === 0])
  return (
    <>
      {withStrip && <CliqueRow />}
      {/* UX-09: the member's own progression, one compact chip above the feed; it never reorders the feed. */}
      {filter === 'all' && <ConnectionScoreChip />}
      {filter === 'all' && <HomeOnboarding />}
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
      {filter === 'clique' && feed.data && feed.data.length === 0 && (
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
      {filter === 'all' && feed.data && feed.data.length === 0 && me.data && me.data.followingCount > 0 && (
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
      {filter === 'all' && feed.data && feed.data.length === 0 && me.data && me.data.followingCount === 0 && <QuietFeed />}
      {filter === 'all' && feed.data && feed.data.length === 0 && me.error !== null && (
        <EmptyState
          icon={<Compass className="h-7 w-7" />}
          title="Your feed is quiet"
          body="Follow people to see their posts here, newest first. Nobody is added to your feed for you."
          action={
            <Link to="/app/discover" className={buttonClass('primary')}>
              Discover people
            </Link>
          }
        />
      )}
      {/* The preview's .feed: 12px between cards, 8px above and a 12px gutter on phones. */}
      <div className="-mx-1 pt-2 desk:mx-0">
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
      {feed.data && rest.length > 0 && (
        <PostList
          posts={feed.data}
          hide={groupIds}
          resurfaced={filter === 'all' ? (resurfaced.data ?? undefined) : undefined}
          loadOlder={(before) => api.feed(before, filter)}
          onDeleted={(id) => {
            feed.setData((d) => d?.filter((p) => p.id !== id))
            resurfaced.setData((d) => d?.filter((p) => p.id !== id))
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
    <section aria-labelledby="clique-row-title" className="flex items-center gap-3 rounded-[18px] bg-card py-3 pl-3 ring-1 ring-hairline" data-testid="clique-row">
      <h2 id="clique-row-title" className="w-12 shrink-0 text-caption font-bold uppercase leading-tight tracking-[0.06em] text-sp-muted">
        Your Clique
      </h2>
      <ul className="no-scrollbar -my-1 flex min-w-0 flex-1 snap-x snap-mandatory gap-2.5 overflow-x-auto py-1 pl-1 pr-3 [scrollbar-width:none]">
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
            className="grid size-10 place-items-center rounded-full border border-dashed border-ink-300 text-sp-muted transition-colors hover:border-brand-500 hover:text-brand-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-500"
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
        <p className="mt-1 text-sm text-ink-600">Follow people to see their posts here, newest first. Nobody is added to your feed for you.</p>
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

export function ComposePage() {
  const api = useAppApi()
  const navigate = useNavigate()
  const photos = usePhotosEnabled()
  const videos = useVideoStatus()?.enabled === true
  const published = usePublishedRecognition()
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
            navigate(`/app/post/${id}`)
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
 * One profile for every member (UX-004-04). Your own profile (/app/profile)
 * and anyone else's (/app/u/<username>) are this same page, with the same
 * layout and information in the same order: picture, name, username, bio,
 * link in bio, the counts, then the posts grid. Only the actions change:
 * Edit profile for you; Follow, Join Clique and Support for someone else.
 * Your private entries (Your Insights, Help, Settings) follow, for you only.
 */
function MemberProfile({ username }: { username: string }) {
  const api = useAppApi()
  const { hash } = useLocation()
  const member = useLoad(() => api.member(username), [api, username])
  const m = member.data
  const posts = useLoad(async () => (m ? api.memberPosts(m.id) : []), [api, m?.id])
  const details = useLoad(async () => (m ? api.memberDetails(m.id) : null), [api, m?.id])
  const website = useLoad(async () => (m ? api.memberWebsite(m.id).catch(() => null) : null), [api, m?.id])
  const { topics } = useTopics()
  // Arriving from "See posts" (…#posts): bring the posts into view once they load.
  const postsReady = posts.data !== undefined && m !== undefined && m !== null
  useEffect(() => {
    if (hash === '#posts' && postsReady) document.getElementById('posts')?.scrollIntoView?.({ block: 'start' })
  }, [hash, postsReady])

  if (member.loading && member.data === undefined) return <Loading label="Loading profile…" />
  if (member.error !== null) return <ErrorNote error={member.error} />
  if (!m) return <BlockedProfilePanel username={username} fallback={<NotFoundPanel what="This member" />} onUnblocked={() => void member.reload()} />
  return (
    <div data-testid="profile" data-context={m.isMe ? 'owner' : 'visitor'}>
      <ProfileHeader member={m} onChange={member.reload} about={<MemberAbout details={details.data} topics={topics} website={website.data} />} />
      <section aria-labelledby="posts" data-testid="profile-posts">
        <h2 id="posts" className="mb-3 mt-6 scroll-mt-20 font-display text-lg font-bold text-ink-900">
          Posts
        </h2>
        {posts.loading && !posts.data && <Loading label="Loading posts…" />}
        {posts.error !== null && <ErrorNote error={posts.error} />}
        {posts.data && posts.data.length === 0 && (
          <div className="rounded-[22px] bg-spark-100 p-5 text-spark-700" data-testid="profile-posts-empty">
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
        {posts.data && posts.data.length > 0 && <PostList grid posts={posts.data} loadOlder={(before) => api.memberPosts(m.id, before)} />}
        {m.isMe && posts.data && posts.data.length > 0 && <p className="mt-3 text-meta text-ink-600">Open a post to edit or delete it.</p>}
      </section>
      {m.isMe && <OwnerEntries />}
    </div>
  )
}

/** The profile counts, in this order, for everyone (app_member already returns them to every member). */
function profileCounts(member: Member): Array<[string, number]> {
  return [
    ['Followers', member.followerCount],
    // In Cliques and Active supporters come with relationships (20261201000000); absent on a database without it.
    ...(member.cliqueCount !== undefined ? ([['In Cliques', member.cliqueCount]] as Array<[string, number]>) : []),
    ...(member.activeSupporterCount !== undefined ? ([['Active supporters', member.activeSupporterCount]] as Array<[string, number]>) : []),
    ['Published content', member.postCount],
  ]
}

function ProfileHeader({ member, onChange, about }: { member: Member; onChange: () => Promise<void>; about?: ReactNode }) {
  // Approved design (SP-DESIGN-002, P1): an open header with a cover band, the
  // picture over it, name, username, bio and link, the counts, then the actions.
  // Report and block are in the "···" menu. The band is the member's brand
  // tint with the split diagonal, so it is designed without a cover photo.
  const t = tintFor(member.id)
  const counts = profileCounts(member)
  // SP-GAM-002: score and level only, when profile scores are on; never earnings or eligibility.
  const connection = useMemberConnection(member.id)
  return (
    <header data-testid="profile-header">
      <Card className="relative overflow-hidden p-0">
        <div aria-hidden="true" className="relative h-24 sm:h-28" style={{ background: t.bg }}>
          <span className="absolute inset-0 bg-[linear-gradient(118deg,transparent_0_56%,rgb(36_71_166/0.10)_56%_100%)]" />
        </div>
        {!member.isMe && <MoreMenu member={member} onChange={onChange} />}
        <div className="px-5 pb-5">
          <div className="relative z-10 -mt-12 flex w-fit sm:-mt-14">
            <MemberAvatar member={member} size={88} ring="surface" />
          </div>
          <div className="mt-2 min-w-0 max-w-full" data-testid="profile-identity">
            <div className="flex min-w-0 items-center gap-2">
              <h1 className="truncate font-display text-title-lg font-extrabold leading-tight text-ink-900">{member.displayName}</h1>
              <OfficialBadge memberId={member.id} size="md" />
              <LevelBadge c={connection} />
            </div>
            <p className="text-body text-ink-500">@{member.username}</p>
            <MemberConnectionPanel c={connection} name={member.displayName} />
          </div>
          <div>{about}</div>
          <dl className={clsx('mt-4 grid gap-2 text-sm', counts.length === 4 ? 'grid-cols-4 sm:max-w-md' : 'max-w-xs grid-cols-2')} data-testid="profile-counts">
            {counts.map(([label, value]) => (
              <div key={label} className="flex min-w-0 flex-col-reverse justify-end">
                <dt className="text-caption leading-tight text-ink-500">{label}</dt>
                <dd className="font-display text-xl font-extrabold tabular-nums text-ink-900">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-4" data-testid="profile-actions">
            {member.isMe ? (
              <Link to="/app/profile?edit=1" className={clsx(buttonClass('secondary', 'sm'), 'h-11 px-4')}>
                Edit profile
              </Link>
            ) : (
              <ProfileActions member={member} onChange={onChange} />
            )}
          </div>
        </div>
      </Card>
    </header>
  )
}

function ProfileActions({ member, onChange }: { member: Member; onChange: () => Promise<void> }) {
  // The official account (20261225000000) is not a creator: follow or unfollow only.
  if (useIsOfficial(member.id)) return <OfficialProfileActions memberId={member.id} followedByMe={member.followedByMe} onChange={onChange} />
  return (
    <div className="flex flex-wrap items-start gap-2">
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
        <Link to="/app/profile" className="mb-3 inline-flex items-center gap-1 text-body font-semibold text-brand-700" data-testid="profile-back">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Your profile
        </Link>
        <PageHeader title="Edit your profile" subtitle="Your picture, name, bio and interests, and your settings." />
        <ProfileFace />
      </>
    )
  return <MemberProfile username={profile.username} />
}

/**
 * The owner's private entries, after the profile everyone sees: Your Insights
 * (PR #144), Help & getting started, and Settings with account management.
 * Rendered, and loaded, only on your own profile.
 */
function OwnerEntries() {
  const api = useAppApi()
  const insight = useLoad(() => api.creatorInsights(7).catch(() => null), [api])
  const guide = useGettingStarted()
  const { moderator } = useModeration()
  const { founder } = useFeedbackAccess()
  const settings: Array<[string, string]> = [
    ['/app/clique', 'Your Clique'],
    ['/app/saved', 'Saved posts'],
    ['/app/notices', 'Notices'],
    ['/app/account', 'Your account'],
    ['/app/settings/privacy', 'Privacy, sharing and ads'],
    ['/app/privacy', 'Your data and privacy'],
    ['/app/advertise', 'Advertise with Splitpost'],
    ...(moderator ? ([['/app/moderation', 'Moderation']] as Array<[string, string]>) : []),
    ...(founder ? ([['/app/ads', 'Advertising'], ['/app/control', 'Control Center']] as Array<[string, string]>) : []),
  ]
  return (
    <section aria-labelledby="only-you-title" className="mt-8" data-testid="owner-entries">
      <h2 id="only-you-title" className="mb-1 font-display text-lg font-bold text-ink-900">
        Only you see this
      </h2>
      <p className="mb-3 text-meta text-ink-600">Your insights, help and settings. Other members never see this part of your profile.</p>
      <Link
        to="/app/insights"
        className="relative block overflow-hidden rounded-[22px] bg-brand-600 p-5 text-white shadow-[0_18px_30px_-22px_rgba(23,47,112,0.9)] transition hover:bg-brand-700"
        data-testid="insights-card"
      >
        <span aria-hidden="true" className="absolute inset-0 bg-[linear-gradient(118deg,transparent_0_60%,rgb(255_255_255/0.06)_60%_100%)]" />
        <span className="relative flex items-center justify-between">
          <span className="flex items-center gap-2 font-display text-title font-extrabold">
            <BarChart3 className="h-5 w-5" aria-hidden="true" /> Your Insights
          </span>
          <ChevronRight className="h-5 w-5" aria-hidden="true" />
        </span>
        <span className="relative mt-3 grid grid-cols-3 gap-2">
          {[
            ['Reached', insight.data ? String(insight.data.attention.reached) : '–'],
            ['Followers', insight.data ? String(insight.data.attention.followers) : '–'],
            ['Connections', insight.data ? String(insight.data.retention.connections_this_week) : '–'],
          ].map(([label, value]) => (
            <span key={label} className="flex flex-col rounded-2xl bg-white/12 px-3 py-2.5">
              <span className="text-caption text-sp-muted-on-dark">{label}</span>
              <span className="font-display text-xl font-extrabold tabular-nums">{value}</span>
            </span>
          ))}
        </span>
        <span className="relative mt-2 block text-caption text-sp-muted-on-dark">
          How your posts and your support are doing, and what to try next. Only you see this. Last 7 days.
        </span>
      </Link>
      <Link
        to="/app/help"
        className="mt-3 flex min-h-14 items-center gap-3 rounded-[22px] bg-white px-4 py-3 shadow-[0_1px_2px_rgb(19_25_27/0.06),0_0_0_1px_rgb(19_25_27/0.05)] hover:bg-ink-50"
        data-testid="help-entry"
      >
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700">
          <LifeBuoy className="h-[18px] w-[18px]" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-body font-semibold text-ink-900">Help & getting started</span>
          <span className="block truncate text-meta text-ink-600">
            {guide ? (checklistComplete(guide) ? 'Getting started done' : `Getting started ${guide.filter((g) => g.done).length} of ${guide.length}`) : 'Getting started'}
            {' · App tour · How Splitpost works'}
          </span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-ink-400" aria-hidden="true" />
      </Link>
      <nav aria-labelledby="settings-title" className="mt-6">
        <h2 id="settings-title" className="mb-2 font-display text-lg font-bold text-ink-900">
          Settings
        </h2>
        <ul className="divide-y divide-ink-100 overflow-hidden rounded-3xl bg-white ring-1 ring-ink-100">
          {settings.map(([to, label]) => (
            <li key={to}>
              <Link to={to} className="flex min-h-12 items-center justify-between px-5 text-body font-semibold text-ink-800 hover:bg-ink-50">
                {label} <span aria-hidden="true">›</span>
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-2 px-1 text-meta text-ink-600">Your Clique, saved posts, notices, blocked members and privacy are all here.</p>
      </nav>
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

/** The welcome, again (SP-UX-002): from Profile, Settings, "How Splitpost works". */
export function WelcomePage() {
  const navigate = useNavigate()
  return (
    <>
      <h1 className="sr-only">How Splitpost works</h1>
      <WelcomeIntro onDone={() => navigate('/app/profile')} doneLabel="Done" />
    </>
  )
}
