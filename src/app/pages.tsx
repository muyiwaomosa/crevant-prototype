import { setVideoSound, videoSoundOn } from './videoAutoplay'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Bookmark, Camera, Check, ChevronRight, Compass, LifeBuoy, Lock, LogOut, MessageCircle, MessageSquareQuote, MoreHorizontal, Repeat2, Share2, Trash2, UserPlus, Users } from 'lucide-react'
import { Card, EmptyState, PageHeader, Skeleton, SkeletonCard, buttonClass, cardClass, useToast } from '../components/ui'
import { Message, Spinner } from '../public/auth/AuthUi'
import { useSignOut } from '../public/auth/AccountPage'
import { useAuth } from '../auth/AuthProvider'
import { clearSessionCaches, registerSessionCache } from './sessionCaches'
import { formatCompact, formatNumber } from '../lib/format'
import { AppApiError, LIMITS, SHARE_TOKEN, cursorOf, type Comment, type Member, type Me, type MemberPostCounts, type Post, type PostCursor, type ProfileDetails, type Relationship, type ResurfacedPost } from './api'
import { useVideoStatus } from './video'
import { useAppApi, useMaybeMyProfile, useMyProfile } from './AppApiContext'
import { useRecognize } from './recognition'
import { HomeOnboarding, checklistComplete, useGettingStarted } from './guide'
import { WelcomeBackLine } from './education'
import { TourReplayRow } from './tour'
import { CoverAppearanceField, MemberCover, OwnCoverButton } from './covers'
import { WelcomeScreens } from './welcomeScreens'
import { ErrorNote, MemberAvatar, MemberAvatarLink, MemberLink, MemberUsername, PostItem, profilePath, RelationshipButtons, TextComposer, When, useLoad } from './components'

import { isActivityReason } from './discoverSearch'
import { useViewsSent } from './ViewTracker'
import { ProfileForm } from './MemberArea'
import { DetailsEditor, SuggestedPeople, WebsiteLink } from './profileDetails'
import { BackgroundPrompt, usePreferencesFlow } from './makeYours'
import { CreatorTopicChips, MoreAboutMe, usePublicCreatorInfo } from './profileIdentity'
import { ReportButton, useModeration } from './moderation'
import { ConfirmSheet } from './confirm'
import { recentPublished, settlePublished, withOwnRecent } from './recentPosts'
import { FirstPostGuide, useFeatures, useFeaturesState } from './onboarding'
import { CreatePrompts } from './progressive'
import { PostComposer, usePhotosEnabled } from './media'
import { useUx13Discover } from './discover13'
import { cliqueSinceLabel, useCliqueAddedAt } from './cliqueSince'
import { POST_LIVE } from './publishing'
import { AvatarEditor, PictureAvatar, PictureCameraButton, ProfilePictureField, useHasPicture } from './avatars'
import { RepostMuteButton } from './relationships'
import { JoinedForPrompt, PublicPreviewsSetting, categorize, usePostMeta } from './content'
import { OriginalCard, ReactionSettingPanel, TakeOriginalHero, useForgetReaction, usePostReactions, useTakeOriginal } from './reactions'
import { PermanenceSettingPanel } from './reactionPermanence'
import { TakeSequenceEditor } from './takeSequenceEditor'
import { ReactionPointsNote, SplitpostReactionIcon, useReactionIdentityOn } from './reactionIcon'
import { isReactionHow, reactionPath, reactionWays } from './reactionChooser'
import { ReactionFlow } from './reactionFlow'
import { V8BackBar } from './v8/otherShared'
import { V8Appearance } from './v8/otherSettings'
import { CommentQuote, ConversationSection, useConversationsOn, useSharedComment } from './conversations'
import { commentText } from './commentPhotos'
import { BlockButton, BlockedMembers, BlockedProfilePanel, GovernanceBanner } from './governance'
import { AdPreferences, AdSlot } from './ads'
import { ProfileGrid, tileLabel } from './profileGrid'
import { useFeedbackAccess } from './feedback'
import { OfficialProfileActions, OfficialSlot } from './official'
import { OfficialBadge, useIsOfficial } from './officialContext'
import { SAMPLE_LABEL_SUFFIX, SampleCreatorBadge, SampleCreatorDisclosure, useSampleCreators } from './sampleCreators'
import { useDesignV2On, useDesignV3On } from './designV2'
import { ReactionsRail, type ReactionGroup } from './designV3'
import { V8HomeClique } from './v8/HomeClique'
import { V8HomeTrending } from './v8/HomeTrending'
import { HomeCardsProvider } from './v8/homeShared'
import { FoldGate, HOLD_MS, ReactionFoldProvider, useFoldOn, useIsFoldedSet, useReportFoldList } from './v8/homeFold'
import { V8CliqueSkeleton, V8FeedSkeleton } from './v8/HomeSkeletons'
import './v8/home.css'
import { setThemeChoice, useThemeChoice, type ThemeChoice } from './theme'
import { ConnectionScoreChip, LevelBadge, MemberConnectionPanel, useMemberConnection } from './connection'
import { BackButton, NavBack, canGoBackInApp, useBack, useListCacheKey, useUx13 } from './navigation'
import { CliqueStrip, latestPostTime } from './ux13Layout'
import { MosaicGrid, MosaicSkeleton, useKeptGridScroll, useSignatureOn } from './mosaicGrid'
import { HEADER_TITLE_CLASS, HeaderLead, useHeaderLead } from './headerLead'
import { SIGNATURE_TAB_ICONS, SignatureProfileHeader, useShareProfile } from './profileSignature'
// v8 redesign (design_v3 only): the Profile screens (bucket profile-create).
import { V8Masonry, V8PostsAndReactions, V8ProfileFoot, V8ProfileHeader, V8ReactionRows, V8ReactionsFilter, V8Stories } from './v8/profileV8'
import { useStoryPostIds } from './postExtras'
import { usePosterBackfill } from './posterBackfill'

function Loading({ label }: { label: string }) {
  return (
    <div className="py-10">
      <Spinner label={label} />
    </div>
  )
}

const activity = (p: Post) => Date.parse(p.activityAt ?? p.createdAt)
/** UX-43: Home never lists the member's own posts (they are on Profile, in Insights and at their own links). */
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

/** A page's own posts: everything but Home's labelled suggestions (SP-UX-002 v1.3 S5). */
function pageOf(posts: Post[]): Post[] {
  return posts.some((p) => p.suggestion) ? posts.filter((p) => !p.suggestion) : posts
}

/** The list's items with `insert` placed after the first `at` of them (or at the end of a shorter list). */
function withInsert(items: ReactNode[], insert: { at: number; node: ReactNode } | undefined): ReactNode[] {
  if (!insert || items.length === 0) return items
  const at = Math.min(Math.max(0, insert.at), items.length)
  return [...items.slice(0, at), insert.node, ...items.slice(at)]
}

/** Posts with "Show older posts", newest first. */
function PostList({
  posts,
  loadOlder,
  onDeleted,
  hide,
  resurfaced,
  sharedAt = false,
  sharer,
  skip,
  onFollowed,
  reactionGroups,
  insert,
}: {
  posts: Post[]
  loadOlder: (before: PostCursor) => Promise<Post[]>
  onDeleted?: (id: string) => void
  /** Posts already shown elsewhere on the page (Clique first): skipped here, but paging still continues after them. */
  hide?: Set<string>
  /** Posts never shown here (Home's UX-43 fallback: the member's own); paging still counts them, so no page ends early. */
  skip?: (p: Post) => boolean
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
  /** SP-UX-002 v1.3 S5, Home only: after following a suggested post's creator. */
  onFollowed?: () => void
  /**
   * Premium redesign (design_v3), Home only: reactions to one original gathered into a rail, shown where the first of
   * them would have been; the others are not repeated as cards (paging still counts them).
   */
  reactionGroups?: { at: Map<string, ReactionGroup>; grouped: Set<string> } | null
  /** v8 Home (design_v3): something placed between the cards, after the first `at` of them (the Trending carousel). */
  insert?: { at: number; node: ReactNode }
}) {
  const [older, setOlder] = useState<Post[]>([])
  // SP-UX-002 v1.3 S5: Home's labelled suggestions ride along with a page; paging counts only the page's own posts
  // and continues after the last of them, so a suggestion never ends or shifts a page.
  const [done, setDone] = useState(pageOf(posts).length < 20)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  // Topics the member chose "Show fewer posts like this" for: their suggestions leave the list at once.
  const [fewer, setFewer] = useState<Set<string>>(() => new Set())
  const all = [...posts, ...older]
  const merged = mergeFeed(all, resurfaced ?? [], hide, done)
  const kept = skip ? merged.filter((p) => !skip(p)) : merged
  const shown = fewer.size === 0 ? kept : kept.filter((p) => !(p.suggestion?.topic && fewer.has(p.suggestion.topic)))
  // v8.1 Home (design_v3): reactions whose original is also in the feed fold into its strip (v8/homeFold.tsx); off, or
  // anywhere but Home, nothing is reported and every item renders as before.
  const foldOn = useFoldOn()
  useReportFoldList('list', foldOn ? shown : NO_POSTS)
  const foldedSet = useIsFoldedSet()
  // The insert (the Trending carousel) still lands after the same number of VISIBLE cards.
  const insertAt = insert && foldOn ? visibleIndex(shown, insert.at, foldedSet) : insert?.at
  useEffect(() => {
    setOlder([])
    setDone(pageOf(posts).length < 20)
  }, [posts])

  async function more() {
    const own = pageOf(all)
    const last = own[own.length - 1]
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
      if (pageOf(next).length < 20) setDone(true)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3">
      {withInsert(shown.map((p) => {
        if (foldOn) return <FoldGate key={p.id} id={p.id}>{listItem(p)}</FoldGate>
        return listItem(p)
      }), insert && insertAt !== undefined ? { at: insertAt, node: insert.node } : undefined)}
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

  function listItem(p: Post) {
    const rail = reactionGroups?.at.get(p.id)
    if (rail) return <ReactionsRail key={`rail-${p.id}`} group={rail} />
    if (reactionGroups?.grouped.has(p.id)) return null
    const item = (
        <PostItem
          key={p.id}
          post={p}
          onDeleted={(id) => {
            setOlder((o) => o.filter((x) => x.id !== id))
            onDeleted?.(id)
          }}
          onShowFewer={p.suggestion ? (topic) => setFewer((f) => new Set(f).add(topic)) : undefined}
          onFollowed={p.suggestion ? onFollowed : undefined}
        />
      )
      if (p.suggestion?.divider)
        return (
          <div key={p.id} data-testid="suggestions-divider-group">
            <p role="separator" className="mb-3 flex items-center gap-3 px-1 text-meta font-semibold text-sp-muted">
              <span className="h-px flex-1 bg-hairline" aria-hidden="true" />
              <span>{p.suggestion.divider}</span>
              <span className="h-px flex-1 bg-hairline" aria-hidden="true" />
            </p>
            {item}
          </div>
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
  }
}

const NO_POSTS: Post[] = []

/** Where to place something after `at` visible items, when some items of the list are folded away (v8.1 Home). */
export function visibleIndex(items: readonly Post[], at: number, folded: ReadonlySet<string>): number {
  let seen = 0
  for (let i = 0; i < items.length; i++) {
    if (seen >= at) return i
    if (!folded.has(items[i].id)) seen++
  }
  return items.length
}

// ---------------------------------------------------------------------------
// Home (founder decisions Nov 26 and Dec 2; UX-49): one feed of the people the
// member follows, their Clique and their reposts, newest first with unseen
// Clique posts first. No filter strip: the Clique row above the feed opens
// each Clique member's unseen posts (catch-up). Each original post appears once.

export function FeedPage() {
  const v2 = useDesignV2On()
  // v8 redesign (design_v3): Your Clique (CliqueRow: circles that fold into a capsule), then the feed as colour blocks
  // with the Trending carousel after the second card (v8/). Off: exactly as before.
  return (
    <>
      {/* Approved design (V1): Home opens on content. The logo is in the
          header; the title stays for screen readers and page focus. Create is
          one tap away in the navigation. */}
      {/* v8 redesign (design_v3): Home opens on Your Clique (no "Today" title); the heading stays for screen readers. */}
      <h1 className="sr-only">Home</h1>
      {/* SP-PRODUCT-004 (design_v2, hybrid Home, Dec 15): the original Clique strip comes first, under the header. */}
      {v2 && <CliqueRow />}
      {/* v8.2 (design_v3): no Reactions rail on Home (founder, Dec 2026: "looks out of place"; it moves to Discover).
          Each post's reactions strip and the folding stay. */}
      {/* SP-PRODUCT-006A (Signature): with design_v2 the Connection Points live in the header (HeaderPoints, a link to
          My Split, where the "Simulated, not money" disclosure is), so Home has no separate points card. */}
      {/* SP-ACT-001 R2.8: one line, the first time the member comes back on a later day. */}
      <WelcomeBackLine />
      <GovernanceBanner />
      <JoinedForPrompt />
      {/* Official items (20261225000000): their own labelled space, never mixed into the feed below. */}
      <OfficialSlot />
      {!v2 && <CliqueRow />}
      {/* UX-09: the member's own progression, one compact chip above the feed; it never reorders the feed. */}
      {!v2 && <ConnectionScoreChip />}
      <HomeOnboarding />
      <HomeFeed withAd />
    </>
  )
}

/**
 * Home's one face (UX-49): everyone followed and their reposts, chronological
 * (the server's default 'all' list). From 20261231700000 one server list
 * (app_home_feed_page) gives one entry per original post with its reposters;
 * before it, the feed and the resurfaced shares are merged here. Clique first
 * (20261201000000) shows the member's unseen recent Clique posts at the top,
 * then everything else newest first: each post appears once, and the group
 * empties as its posts are seen.
 */
/** SP-PRODUCT-004: Home entries (history keys) whose new post was already brought into view. */
const broughtIntoView = new Set<string>()

function HomeFeed({ withComposer = false, withAd = false }: { withComposer?: boolean; withAd?: boolean }) {
  const api = useAppApi()
  const memberId = useMaybeMyProfile()?.profile.id
  // home: the server's one-entry-per-post list exists, so nothing is merged in from elsewhere. Whether it holds the
  // member's own posts is the server's decision (home_own_posts on; off, never, UX-43). Before it (null): the feed,
  // plus (UX-04) shares by people the member follows, resurfaced once.
  // SP-UX-002 v1.3 (ux13_navigation): coming back to Home shows the last feed at once, then refreshes it.
  const homeKey = useListCacheKey('home:feed')
  // UX-43's safeguard stays: unless home_own_posts is on, a server row of the member's own is dropped here too.
  const ownOn = useFeaturesState()?.homeOwnPosts === true
  const fromServer = (rows: Post[]) => (ownOn ? rows : rows.filter((p) => !p.isMine))
  const page = useLoad(async () => {
    const answer = await api.homeFeed(undefined, 'all')
    const posts = answer && fromServer(answer)
    // SP-PRODUCT-004 "Publish once, see it in both places": Home's own list holds the member's own posts (server-backed,
    // home_own_posts, 20270127700000; any device, any age). Posts just confirmed in this tab are bridged until that
    // list holds them: read back from the server (a deleted one doesn't come back), placed by publication time, once
    // (recentPosts.ts). A full page only takes ones at least as new as its last row.
    const rows = posts ?? []
    const relationship = rows.filter((p) => !p.suggestion)
    const since = relationship.length >= 20 ? Math.min(...relationship.map((p) => Date.parse(p.activityAt ?? p.createdAt))) : -Infinity
    if (memberId && posts && ownOn) settlePublished(posts.filter((p) => p.isMine).map((p) => p.id))
    const pending = memberId ? recentPublished(memberId, since) : []
    const own = (await Promise.all(pending.map((id) => api.post(id).catch(() => null)))).filter((p): p is Post => !!p && p.isMine)
    const ownIds = own.map((p) => p.id)
    if (posts) return { posts: withOwnRecent(posts, own), home: true, resurfaced: null, ownIds }
    const [older, resurfaced] = await Promise.all([api.feed(undefined, 'all'), api.feedResurfaced().catch(() => null)])
    // UX-43 in this fallback too (the resurfaced shares here; the feed's own pages are skipped where shown, below),
    // except the member's own posts just confirmed in this tab, the same as above.
    return { posts: withOwnRecent(older, own), home: false, resurfaced: resurfaced && notByMember(resurfaced, memberId), ownIds }
  }, [api, memberId, ownOn], { cacheKey: homeKey })
  const feed = {
    ...page,
    data: page.data?.posts,
    setData: (f: (d: Post[] | undefined) => Post[] | undefined) => page.setData((d) => d && { ...d, posts: f(d.posts) ?? [] }),
  }
  const home = page.data?.home === true
  const resurfaced = page.data?.resurfaced ?? null
  // UX-43 before 20261231700000: the older feed can hold the member's own posts; never shown on their own Home.
  const justPublished = new Set(page.data?.ownIds ?? [])
  const skip = !home && memberId ? (p: Post) => p.author.id === memberId && !justPublished.has(p.id) : undefined
  const visible = feed.data && (skip ? feed.data.filter((p) => !skip(p)) : feed.data)
  const group = useLoad(() => api.homePriority(), [api], { cacheKey: useListCacheKey('home:priority') })
  // SP-PRODUCT-004: opened from Create (or "View your reaction in Home"): bring the new post into view once it is there.
  const location = useLocation()
  const newPost = (location.state as { newPost?: string } | null)?.newPost
  const shown = !!newPost && !!page.data?.posts.some((p) => p.id === newPost)
  useEffect(() => {
    // Once per history entry: going back to Home later keeps the member's own place. No navigation here, so a tap
    // elsewhere straight after landing on Home is never undone.
    if (!newPost || !shown || broughtIntoView.has(location.key)) return
    broughtIntoView.add(location.key)
    const el = document.querySelector<HTMLElement>(`[data-post-id="${newPost.replace(/"/g, '')}"]`)
    if (el) {
      const r = el.getBoundingClientRect()
      if (r.top < 0 || r.bottom > window.innerHeight) el.scrollIntoView?.({ block: 'center' })
    }
  }, [newPost, shown, location.key])
  const groupIds = new Set((group.data ?? []).map((p) => p.id))
  const rest = mergeFeed(visible ?? [], resurfaced ?? [], groupIds, true)
  // v8 redesign (design_v3): an original's reactions open from the strip under it (v8/HomeReactions.tsx); nothing is
  // gathered into the old per-original rail. The Trending carousel (v8.2) sits after the second card.
  // v8.1: reactions whose original is also in the feed fold into that original's strip (v8/homeFold.tsx). So that none
  // flashes up as a card and folds away, the first page waits for the cards' own batched reactions read (the same read
  // the cards make, nothing extra), at most HOLD_MS, showing the loading shapes meanwhile.
  const v3 = useDesignV3On()
  const reactionGroups = null
  const firstIds = v3 ? [...(group.data ?? []), ...(visible ?? [])].map((p) => p.id) : []
  const firstKnown = usePostReactions(firstIds, v3 && !!feed.data).settled
  const [waited, setWaited] = useState(false)
  const waiting = v3 && !!feed.data && !firstKnown && !waited
  useEffect(() => {
    if (!waiting) return
    const t = setTimeout(() => setWaited(true), HOLD_MS)
    return () => clearTimeout(t)
  }, [waiting])
  const holding = waiting
  const cliqueCards = group.data?.length ?? 0
  // v8.2: the Trending carousel takes the slot the Top reactions rail had (after the second card); the rail moves to
  // Discover (founder: the reactions on Home "look out of place").
  const top = v3 ? <V8HomeTrending key="v8-home-trending" /> : null
  // SP-UX-002 v1.3 S5: the first page starts its suggestions with a divider only at cold start (few follows).
  const welcome = !home || !visible?.some((p) => p.suggestion?.divider)
    ? null
    : visible.some((p) => !p.suggestion)
      ? 'Follow a few more creators and Home will fill with their posts first.'
      : 'Welcome to Splitpost. Until you follow people, Home shows labelled posts picked from your interests and what’s popular. Follow anyone you like and their posts come first.'
  // SP-UX-002 v1.3 (baseline m09): the way into My Interests, in the welcome line.
  const { myInterests } = useUx13Discover()
  // Only to choose the right empty state: new member, or following people who haven't posted yet.
  const me = useLoad(async () => (visible && visible.length === 0 ? api.me() : null), [api, visible?.length === 0])
  return (
    <>
      {withComposer && (
        <Card className="mb-4 p-4 sm:p-5">
          <PostComposer
            label="Write a post"
            placeholder="What's on your mind?"
            onPost={async ({ text, requestId, photo, video, topic, labels }) => {
              const id = await (video
                ? api.createVideoPost(text, requestId, video.uploadId)
                : photo
                  ? api.createPhotoPost(text, requestId, photo.uploadId, photo.description)
                  : api.createPost(text, requestId))
              await categorize(api, id, topic, labels)
              await feed.reload()
            }}
          />
        </Card>
      )}
      {((feed.loading && !feed.data) || holding) && (
        v3 ? (
          <V8FeedSkeleton />
        ) : (
          <div className="space-y-3">
            <SkeletonCard label="Loading your feed…" />
            <SkeletonCard media={false} label="Loading your feed…" />
          </div>
        )
      )}
      {feed.error !== null && <ErrorNote error={feed.error} />}
      {visible && visible.length === 0 && me.data && me.data.followingCount > 0 && (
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
      {visible && visible.length === 0 && me.data && me.data.followingCount === 0 && <QuietFeed />}
      {visible && visible.length === 0 && me.error !== null && (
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
      <HomeCardsProvider on={v3}>
      <ReactionFoldProvider on={v3}>
      <div className="-mx-1 pt-2 desk:mx-0" data-testid="home-feed" data-loaded={feed.data && !holding ? 'true' : 'false'} data-design={v3 ? 'v3' : undefined} hidden={holding || undefined}>
      {/* Unseen posts from the member's Clique come first, with no label: the
          feed simply starts with them. Then everything else, newest first. */}
      {group.data && group.data.length > 0 && <CliqueFirstGroup posts={group.data} top={top} onDeleted={(id) => group.setData((d) => d?.filter((x) => x.id !== id))} />}
      {/* A general feed ad between the sections: never removes or reorders a post. */}
      {(withComposer || withAd) && feed.data && rest.length > 0 && <AdSlot surface="feed" />}
      {/* SP-UX-002 v1.3 S5: one line when Home starts filling with labelled suggestions (few or no follows). */}
      {welcome && (
        <p className="mb-3 rounded-card bg-sp-secondary-tint px-4 py-3 text-body text-sp-secondary-text" data-testid="home-suggestions-welcome">
          {welcome}
          {myInterests && (
            <>
              {' '}
              <Link to="/app/interests" className="font-semibold underline underline-offset-2" data-testid="home-welcome-personalize">
                Personalize your feed
              </Link>
            </>
          )}
        </p>
      )}
      {feed.data && (rest.length > 0 || (skip !== undefined && feed.data.length >= 20)) && (
        <PostList
          posts={feed.data}
          onFollowed={() => void feed.reload()}
          hide={groupIds}
          resurfaced={resurfaced ?? undefined}
          skip={skip}
          reactionGroups={reactionGroups}
          insert={top && cliqueCards < 2 ? { at: 2 - cliqueCards, node: top } : undefined}
          loadOlder={async (before) => (home ? fromServer((await api.homeFeed(before, 'all')) ?? []) : api.feed(before, 'all'))}
          onDeleted={(id) => {
            feed.setData((d) => d?.filter((p) => p.id !== id))
            page.setData((d) => d && { ...d, resurfaced: d.resurfaced?.filter((p) => p.id !== id) ?? null })
          }}
        />
      )}
      </div>
      </ReactionFoldProvider>
      </HomeCardsProvider>
    </>
  )
}

/** Unseen posts from the member's Clique, first, with no label (and the Trending carousel after the second). */
function CliqueFirstGroup({ posts, top, onDeleted }: { posts: Post[]; top: ReactNode; onDeleted: (id: string) => void }) {
  // v8.1 Home (design_v3): a reaction here folds into its original's strip too, when the original is in the feed.
  const foldOn = useFoldOn()
  useReportFoldList('clique-first', foldOn ? posts : NO_POSTS)
  const folded = useIsFoldedSet()
  const topAt = foldOn ? visibleIndex(posts, 2, folded) - 1 : 1
  return (
    <div className="mb-3 space-y-3" data-testid="clique-first-group">
      {posts.map((p, i) => {
        const card = <PostItem key={p.id} post={p} onDeleted={onDeleted} />
        const item = foldOn ? (
          <FoldGate key={p.id} id={p.id}>
            {card}
          </FoldGate>
        ) : (
          card
        )
        return i === topAt && top ? [item, top] : item
      })}
    </div>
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
  const relationships = useLoad(() => api.relationships(), [api], { cacheKey: useListCacheKey('clique:relationships') })
  const unseen = useLoad(() => api.unseenCreators(), [api], { cacheKey: useListCacheKey('clique:unseen') })
  // SP-UX-002 v1.3 (ux13_layout): the compact strip, shown with an empty Clique too (with its hint line).
  const { layout } = useUx13()
  const v2 = useDesignV2On()
  const v3 = useDesignV3On()
  // SP-ACT-001 R2.5: a sample creator is named as one to assistive technology (the strip shows avatars only).
  const samples = useSampleCreators().ids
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
  // SP-PRODUCT-004 final Home decision (Dec 15, hybrid): with design_v2 the original Clique strip stays exactly as it
  // was (pictures, first names, unseen counts, seafoam rings, Edit Clique), right above the original Connection Points
  // card. The cobalt band of the earlier concept is not used.
  // Premium redesign (design_v3; the founder's Clique concept, PR B): one card, "Your Clique" and its new posts over a
  // row of circular pictures (newest post first, as the strip), Manage Clique last; it folds and opens.
  if (v3 && !relationships.data && relationships.loading) return <V8CliqueSkeleton />
  if (v3 && relationships.data) {
    const members = stripMembers(relationships.data, unseen.data ?? [], true)
    return (
      <div className="mb-2">
        <V8HomeClique members={members} samples={samples} />
      </div>
    )
  }
  if ((v2 || layout) && relationships.data) return <CliqueStrip clique={stripMembers(relationships.data, unseen.data ?? [], v2)} samples={samples} signature={v2} />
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
                    className="absolute -right-1.5 -top-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-sp-secondary px-1 text-caption font-bold leading-none text-on-accent-2 ring-2 ring-card"
                  >
                    {unseenBadge(c.unseenCount)}
                  </span>
                )}
                <span className="sr-only">
                  {c.displayName}
                  {samples.has(c.id) ? SAMPLE_LABEL_SUFFIX : ''}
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

/**
 * The Clique strip's order. SP-UX-002 v1.3: those with unseen posts first, newest unseen first, then by latest post.
 * SP-PRODUCT-007B (Porcelain, design_v2, `chronological`; founder decision): newest post first, whether seen or not
 * (the later of the member's latest post and their latest unseen post, so a post that arrived since the list was read
 * still counts); members with no posts after them, in the list's own order.
 */
function stripMembers(
  relationships: Relationship[],
  unseen: Array<{ id: string; unseenCount: number; latestUnseenAt?: string | null }>,
  chronological = false,
) {
  const counts = new Map(unseen.map((c) => [c.id, c]))
  const members = relationships
    .filter((r) => r.inMyClique)
    .map((r) => ({ ...r, unseenCount: counts.get(r.id)?.unseenCount ?? 0, latestUnseenAt: counts.get(r.id)?.latestUnseenAt ?? '' }))
  if (chronological) {
    // Array.prototype.sort is stable: members with the same time (or none) keep the list's order.
    return members.sort((x, y) => {
      const lx = latestPostTime(x)
      const ly = latestPostTime(y)
      if (lx === ly) return 0
      return ly > lx ? 1 : -1
    })
  }
  return members.sort(
      (x, y) =>
        (y.unseenCount > 0 ? 1 : 0) - (x.unseenCount > 0 ? 1 : 0) ||
        y.latestUnseenAt.localeCompare(x.latestUnseenAt) ||
        (y.latestPostAt ?? '').localeCompare(x.latestPostAt ?? ''),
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
      <NavBack parent="/app">
        <Link to="/app" className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-brand-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Home
        </Link>
      </NavBack>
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
export const POSTED_TOAST = POST_LIVE

export function ComposePage() {
  const navigate = useNavigate()
  // v8.3 Back: leaving goes back to the page of the app the member came from; opened directly (a link from outside), Home.
  const composeEntry = useLocation()
  const photos = usePhotosEnabled()
  const videos = useVideoStatus()?.enabled === true
  const toast = useToast()
  // SP-UX-002 v1.3 S4: the universal composer carries its own note on limits (baseline m05).
  const createFeatures = useFeaturesState()
  // SP-UX-002 v1.3 S4 universal composer and SP-PRODUCT-004 composer_v2: each carries its own words, so this note goes.
  const universal = createFeatures?.ux13ThreeTopics === true || createFeatures?.composerV2 === true
  // SP-PRODUCT-003 Package C: Create with ?take=<post id> (while reactions is on) publishes a take on that post.
  const take = useTakeOriginal()
  // SP-PRODUCT-005B: the branded reaction mark on the reaction composer (reaction_identity).
  const reactionIdentity = useReactionIdentityOn()
  const forget = useForgetReaction()
  // SP-PRODUCT-003 Package D: ?comment=<id> as well shares that comment of the post as the take.
  const shared = useSharedComment(take.id)
  const api = useAppApi()
  const [takeKind, setTakeKind] = useState<'quick' | 'sequence'>('quick')
  // SP-PRODUCT-004B: ?how=record|upload|write: React to this opens Record (or Upload, then Write, where Record isn't
  // open), switched inside the reaction screen (take_v2 only).
  const [params] = useSearchParams()
  const how = params.get('how')
  if (take.id && (take.loading || take.refusal || !take.original || shared.loading || (shared.id && !shared.comment))) {
    return (
      <Card className="p-4 sm:p-5" data-testid="take-unavailable">
        {take.loading || shared.loading ? (
          <p className="text-meta text-sp-muted">Loading the post…</p>
        ) : (
          <>
            {take.original && <OriginalCard original={take.original} />}
            <p className="mt-3 text-body text-ink-700">{take.refusal ?? (take.original ? "This comment isn't available." : "This post isn't available.")}</p>
            <button type="button" onClick={() => navigate(-1)} className={clsx(buttonClass('secondary', 'sm'), 'mt-3 h-11')}>
              Go back
            </button>
          </>
        )}
      </Card>
    )
  }
  const reactionTo = take.id && take.original ? take.original.id : undefined
  const reactionComment = reactionTo && shared.comment ? shared.comment.id : undefined
  // SP-PRODUCT-004 3.1 (take_v2): the original playable at the top, then the member's take in its own section.
  const takeV2 = Boolean(reactionTo) && createFeatures?.takeV2 === true
  // SP-PRODUCT-004 3.3 (take_sequencing): a take can also be a sequence of pieces around the original (not for a shared
  // comment, which keeps its own one-step take).
  const sequencing = Boolean(reactionTo) && !reactionComment && createFeatures?.takeSequencing === true && api.createSequencedReaction !== undefined
  // SP-PRODUCT-004B (take_v2): the chosen way to react, where its switches allow it; otherwise today's screen.
  const ways = reactionWays(createFeatures, videos)
  const flowHow = takeV2 && reactionTo && !reactionComment && isReactionHow(how) && ways[how] ? how : null
  const leave = () => {
    if (canGoBackInApp(composeEntry)) navigate(-1)
    else navigate('/app', { replace: true })
  }
  function reactionShared(id: string) {
    if (reactionTo) forget(reactionTo)
    leave()
    toast({ tone: 'success', title: 'Reaction shared', action: { label: 'View your reaction', onClick: () => navigate('/app', { state: { newPost: id } }) } })
  }
  if (flowHow && take.original && reactionTo) {
    return (
      <Card className="p-4 sm:p-5">
        <div data-testid="reaction-flow" data-how={flowHow}>
        <ReactionFlow
          key={flowHow}
          how={flowHow}
          original={take.original}
          options={{ joining: createFeatures?.takeSequencing === true && api.createSequencedReaction !== undefined, permanenceOffered: take.permanenceOffered }}
          canUpload={ways.upload}
          ways={ways}
          onShared={reactionShared}
          onCancel={leave}
          onSwitch={(h) => navigate(reactionPath(reactionTo, h), { replace: true })}
        />
        </div>
      </Card>
    )
  }
  function takeLive(id: string) {
    if (reactionTo) forget(reactionTo)
    // SP-PRODUCT-004: from an in-feed take, back to where the member started (the source keeps its place),
    // with their take one tap away in Home.
    if (canGoBackInApp(composeEntry)) navigate(-1)
    else navigate('/app', { replace: true })
    toast({ tone: 'success', title: 'Your reaction is live!', action: { label: 'View your reaction in Home', onClick: () => navigate('/app', { state: { newPost: id } }) } })
  }
  return (
    <>
      {/* Approved design (SP-DESIGN-002): one full-screen composer, Post at the top right. */}
      <Card className="p-4 sm:p-5">
        {take.original && (
          <div className="mb-3 grid gap-1.5" data-testid="take-original">
            {shared.comment ? (
              <>
                <p className="text-meta font-semibold text-ink-700">Your reaction to {shared.comment.author.displayName}'s comment</p>
                <CommentQuote author={shared.comment.author} body={shared.comment.body} createdAt={shared.comment.createdAt} />
                <p className="text-caption text-sp-muted">On {take.original.author.displayName}'s post:</p>
              </>
            ) : (
              <p className="flex items-center gap-1.5 text-meta font-semibold text-ink-700">
                {reactionIdentity && <SplitpostReactionIcon className="size-5" />}
                Your reaction to {take.original.author.displayName}'s post
              </p>
            )}
            {takeV2 ? <TakeOriginalHero original={take.original} /> : <OriginalCard original={take.original} linked={false} />}
            <p className="text-caption text-sp-muted">The original is shown as it is, credited to its creator. Nothing of it is copied.</p>
            {/* SP-PRODUCT-005B: how eligible creator points are shared, only while live_points and reaction_identity are on. */}
            <ReactionPointsNote originalName={take.original.author.displayName} />
          </div>
        )}
        {takeV2 && (
          <h2 className="mb-2 mt-1 border-t border-hairline pt-4 font-display text-subhead font-extrabold text-brand-900" data-testid="take-yours-heading">
            Your reaction
          </h2>
        )}
        {sequencing && (
          <div role="tablist" aria-label="Kind of reaction" className="mb-3 flex gap-2" data-testid="take-kind">
            {(['quick', 'sequence'] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={takeKind === k}
                onClick={() => setTakeKind(k)}
                className={clsx(
                  'inline-flex min-h-11 items-center rounded-full px-3.5 text-meta font-semibold',
                  takeKind === k ? 'bg-brand-600 text-white' : 'border border-hairline text-ink-700',
                )}
                data-testid={`take-kind-${k}`}
              >
                {k === 'quick' ? 'Quick reaction' : 'Sequenced reaction'}
              </button>
            ))}
          </div>
        )}
        {sequencing && takeKind === 'sequence' && take.original ? (
          <TakeSequenceEditor original={take.original} videos={videos} camera={createFeatures?.liveCamera === true} onLive={takeLive} />
        ) : (
        <PostComposer
          variant="full"
          label={reactionTo ? 'Write your reaction' : 'Write a post'}
          placeholder={reactionTo ? 'What do you want to add?' : "What's on your mind?"}
          rows={6}
          reactionTo={reactionTo}
          reactionComment={reactionComment}
          publishLabel={reactionTo ? 'Share reaction' : undefined}
          captureFor={reactionTo && createFeatures?.takeCapture === true && createFeatures?.liveCamera === true ? (take.original ?? undefined) : undefined}
          // Publishing refinement: the members area holds the publish (and reads back creator progress),
          // so the member may leave Create while it finishes. If they are still here when the server
          // confirms the post, Create closes as before (UX-46).
          background={{
            onLive: (id) => {
              if (reactionTo) {
                takeLive(id)
                return
              }
              // Home replaces the composer in history, so Back never reopens it. SP-PRODUCT-004: Home opens with the new
              // post in view (HomeFeed), and it is on the profile too.
              navigate('/app', { replace: true, state: { newPost: id } })
              toast({ tone: 'success', title: POSTED_TOAST, action: { label: 'View post', onClick: () => navigate(`/app/post/${id}`) } })
            },
          }}
        />
        )}
      </Card>
      {!universal && (
        <p className="mt-3 px-1 text-meta text-ink-600">
          {photos || videos ? 'Text, or one photo or video with an optional caption.' : 'Text posts for now.'} It goes into the Home feed of everyone who follows you. Pick a topic so
          people who care about it can find it in Discover.
        </p>
      )}
      <div className="mt-4">
        {/* SP-ACT-001 R1.10: intent and what you share, asked here rather than in first run (switches on only). */}
        <CreatePrompts />
        {/* composer_v2 (founder decision, Dec 17): no tips card under the simplified composer, so nothing crowds writing. */}
        {createFeatures?.composerV2 !== true && <FirstPostGuide />}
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
 * on someone else's profile only while profile_reposts is on (UX-33). UX-51: no navigation rows here; Insights
 * and Settings are in the header on every page, Help & getting started and Sign out in Settings.
 */
function MemberProfile({ username }: { username: string }) {
  const api = useAppApi()
  const { hash } = useLocation()
  // SP-UX-002 v1.3 (ux13_navigation): Back to a profile shows it at once from the list cache, then refreshes it.
  const { navigation } = useUx13()
  const member = useLoad(() => api.member(username), [api, username], { cacheKey: navigation ? `profile:${username}` : undefined })
  const m = member.data
  const kept = (part: string) => (navigation && m ? `profile:${m.id}:${part}` : undefined)
  // SP-PRODUCT-007 (20270130600000): your own profile adds the posters your videos are missing (at most three per
  // visit, from your own browser); a visitor's never does.
  usePosterBackfill(m?.isMe === true)
  // SP-PRODUCT-005 (profile_reactions): Posts lists originals only and Reactions lists reactions only, so no post is in
  // both. Null from the server (a database without them) keeps today's single Posts list and no Reactions tab.
  const kinds = useFeatures().profileReactions === true
  const ofKind = async (id: string, kind: 'originals' | 'reactions', before?: PostCursor) => {
    if (!kinds || !api.memberPostsOfKind) return null
    try {
      return await api.memberPostsOfKind(id, kind, before)
    } catch (e) {
      // The switch went off on the server since the page asked: as without it.
      if (e instanceof AppApiError && e.code === 'not_available') return null
      throw e
    }
  }
  const olderPosts = async (before: PostCursor) => (await ofKind(m!.id, 'originals', before)) ?? api.memberPosts(m!.id, before)
  const posts = useLoad(async () => (m ? ((await ofKind(m.id, 'originals')) ?? api.memberPosts(m.id)) : []), [api, m?.id, kinds], {
    cacheKey: kept(kinds ? 'originals' : 'posts'),
  })
  const reactionPosts = useLoad(async () => (m && kinds ? ofKind(m.id, 'reactions') : null), [api, m?.id, kinds], {
    cacheKey: kinds ? kept('reactions') : undefined,
  })
  const postCounts = useLoad(
    async () => (m && kinds && api.memberPostCounts ? api.memberPostCounts(m.id).catch(() => null) : null),
    [api, m?.id, kinds],
    { cacheKey: kinds ? kept('post-counts') : undefined },
  )
  const details = useLoad(async () => (m ? api.memberDetails(m.id) : null), [api, m?.id], { cacheKey: kept('details') })
  const website = useLoad(async () => (m ? api.memberWebsite(m.id).catch(() => null) : null), [api, m?.id], { cacheKey: kept('website') })
  // UX-04: your own reposts; UX-33: someone else's only while profile_reposts is on (20261231700000). Null where
  // the migration isn't applied or the server says not_found (no tab then).
  const visitorReposts = useFeatures().profileReposts === true
  // SP-PRODUCT-004 (profile_grid): Posts and Reposts as tiles; off, the cards as before.
  const grid = useFeatures().profileGrid === true
  // SP-PRODUCT-006A: with design_v2, the approved Signature profile (Option C); off, the profile exactly as before.
  const signature = useDesignV2On()
  // SP-PRODUCT-007 (Porcelain, 007E): visitors see Posts and Reactions only, whatever profile_reposts says; Reposts
  // and Saved are the owner's alone. The classic profile (design_v2 off) keeps profile_reposts as before.
  const visitorRepostsShown = visitorReposts && !signature
  // Premium redesign (design_v3, founder, Dec 24): three tabs only, Posts, Reactions and Saved (Saved your own alone);
  // no Reposts tab, so the labels are never squashed. Off: every tab as before.
  const v3 = useDesignV3On()
  const shares = useLoad(async () => (m && (m.isMe || visitorRepostsShown) ? api.memberShares(m.id).catch(() => null) : null), [api, m?.id, m?.isMe, visitorRepostsShown], {
    cacheKey: kept(`shares:${visitorRepostsShown}`),
  })
  // /app/profile?tab=reposts (or the older ?tab=shared) opens the Reposts tab (where it exists).
  const [params, setParams] = useSearchParams()
  // ?tab=saved opens Saved, only on your own profile (a visitor's address with it shows Posts).
  const tabFrom = (v: string | null): ProfileTab =>
    v === 'saved' ? 'saved' : v === 'reactions' ? 'reactions' : v === 'stories' ? 'stories' : ['reposts', 'shared'].includes(v ?? '') ? 'shared' : 'posts'
  const [localTab, setLocalTab] = useState<ProfileTab>(tabFrom(params.get('tab')))
  // SP-UX-002 v1.3 (ux13_navigation): the tab lives in the address (a new entry), so Back and a reload keep it.
  const urlTab = tabFrom(params.get('tab'))
  const setTab = (t: ProfileTab) => {
    if (!navigation) return setLocalTab(t)
    if (t === urlTab) return
    const next = new URLSearchParams(params)
    if (t === 'shared') next.set('tab', 'reposts')
    else if (t === 'saved') next.set('tab', 'saved')
    else if (t === 'reactions') next.set('tab', 'reactions')
    else if (t === 'stories') next.set('tab', 'stories')
    else next.delete('tab')
    setParams(next)
  }
  const sharedTab = !v3 && !!m && (m.isMe || visitorRepostsShown) && Array.isArray(shares.data)
  // Saved (founder, Dec 11): the owner's saved posts as a tab beside Reposts, never on anyone else's profile.
  const savedTab = !!m && m.isMe
  // SP-PRODUCT-005 (profile_reactions): Reactions after Posts, on every profile, where the server lists them apart.
  const reactionsListed = !!m && kinds && Array.isArray(reactionPosts.data)
  // v8.2 (design_v3; founder, Dec 25: no tab repeats what the tiles count): Posts holds posts and reactions together
  // (the Reactions tile filters it to reactions, ?tab=reactions), then Stories (posts with a long-form story, where the
  // read has some) and Saved (your own). No Reactions tab. Off: the tabs as before.
  const merged = v3 && reactionsListed
  const reactionsTab = !v3 && reactionsListed
  const [loaded, setLoaded] = useState<{ id: string; posts: Post[] } | null>(null)
  const loadedPosts = loaded && m && loaded.id === m.id ? loaded.posts : null
  const storyPool = loadedPosts ?? (merged ? [...(posts.data ?? []), ...(reactionPosts.data ?? [])] : (posts.data ?? []))
  const storyIds = useStoryPostIds(v3 ? storyPool.map((p) => p.id) : [])
  const stories = storyIds ? storyPool.filter((p) => storyIds.has(p.id)) : []
  const storiesTab = v3 && !!m && stories.length > 0
  const profileTabs: ProfileTab[] = [
    'posts',
    ...(reactionsTab ? (['reactions'] as ProfileTab[]) : []),
    ...(storiesTab ? (['stories'] as ProfileTab[]) : []),
    ...(sharedTab ? (['shared'] as ProfileTab[]) : []),
    ...(savedTab ? (['saved'] as ProfileTab[]) : []),
  ]
  const wanted = navigation ? urlTab : localTab
  // v8.2: ?tab=reactions is the Posts tab filtered to reactions.
  const reactionsOnly = merged && wanted === 'reactions'
  const tab: ProfileTab = reactionsOnly ? 'posts' : profileTabs.includes(wanted) ? wanted : 'posts'
  // Arriving from "See posts" (…#posts): bring the posts into view once they load.
  const postsReady = posts.data !== undefined && m !== undefined && m !== null
  useEffect(() => {
    if (hash === '#posts' && postsReady) document.getElementById('posts')?.scrollIntoView?.({ block: 'start' })
  }, [hash, postsReady])

  if (member.loading && member.data === undefined) return <ProfileSkeleton />
  if (member.error !== null) return <ErrorNote error={member.error} />
  if (!m) return <BlockedProfilePanel username={username} fallback={<NotFoundPanel what="This member" />} onUnblocked={() => void member.reload()} />
  const bothEmpty = merged && posts.data?.length === 0 && reactionPosts.data?.length === 0
  const v8PostsBody = merged ? (
    <>
      {reactionsOnly && <V8ReactionsFilter onShowAll={() => setTab('posts')} />}
      {posts.loading && !posts.data && <TilesSkeleton />}
      {posts.error !== null && <ErrorNote error={posts.error} />}
      {reactionsOnly ? (
        <ReactionsList
          v8
          memberId={m?.id ?? ''}
          first={reactionPosts.data ?? []}
          owner={m?.isMe ? null : (m?.displayName ?? '')}
          grid={grid}
          loadOlder={async (before) => (await ofKind(m!.id, 'reactions', before)) ?? []}
          onDeleted={(id) => reactionPosts.setData((d) => d?.filter((p) => p.id !== id))}
        />
      ) : (
        posts.data &&
        !bothEmpty && (
          <V8PostsAndReactions
            key={m?.id}
            originals={posts.data}
            reactions={reactionPosts.data ?? []}
            loadOriginals={olderPosts}
            loadReactions={async (before) => (await ofKind(m!.id, 'reactions', before)) ?? []}
            onLoaded={(list) => m && setLoaded({ id: m.id, posts: list })}
          />
        )
      )}
    </>
  ) : null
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
              {reactionsTab
                ? `${m.displayName} hasn't shared an original post yet. Their reactions are in the Reactions tab.`
                : m.followedByMe
                ? `${m.displayName} hasn't posted yet. When they do, it will appear on your Home feed.`
                : `${m.displayName} hasn't posted yet. Follow them to see their posts on Home when they do.`}
            </p>
          )}
        </div>
      )}
      {/* Approved design (SP-DESIGN-002): text, photo and video posts in one grid that opens each post (BL-004 thumbnails). The owner edits or deletes a post from its own page. */}
      {posts.data && posts.data.length > 0 && grid && (
        <ProfileGrid posts={posts.data} loadOlder={olderPosts} listKey={kinds ? `originals:${m.id}` : `posts:${m.id}`} />
      )}
      {posts.data && posts.data.length > 0 && !grid && (
        <PostList
          posts={posts.data}
          loadOlder={olderPosts}
          // SP-PRODUCT-004 "Delete in place": your own posts can be deleted from your profile too; nearby posts stay put.
          onDeleted={(id) => posts.setData((d) => d?.filter((p) => p.id !== id))}
        />
      )}
    </>
  )
  const seePosts = () => {
    setTab('posts')
    requestAnimationFrame(() => document.getElementById('posts')?.scrollIntoView?.({ block: 'start' }))
  }
  const seeReactions = reactionsListed
    ? () => {
        setTab('reactions')
        // v8.2: the Posts tab, filtered to reactions.
        requestAnimationFrame(() => document.getElementById(merged ? 'posts' : 'reactions')?.scrollIntoView?.({ block: 'start' }))
      }
    : undefined
  return (
    <div data-testid="profile" data-context={m.isMe ? 'owner' : 'visitor'} className={clsx(signature && 'sig-profile')} data-v8-profile={v3 ? '' : undefined}>
      {v3 ? (
        <V8ProfileHeader
          member={m}
          onChange={member.reload}
          details={details.data}
          website={website.data}
          postCounts={kinds ? (postCounts.data ?? null) : undefined}
          onSeePosts={seePosts}
          onSeeReactions={seeReactions}
          reactionsOnly={reactionsOnly}
        />
      ) : signature ? (
        <SignatureProfileHeader
          member={m}
          onChange={member.reload}
          details={details.data}
          website={website.data}
          postCounts={kinds ? (postCounts.data ?? null) : undefined}
          onSeePosts={seePosts}
          onSeeReactions={seeReactions}
        />
      ) : (
        <ProfileHeader
          member={m}
          onChange={member.reload}
          details={details.data}
          website={website.data}
          postCounts={kinds ? (postCounts.data ?? null) : undefined}
        />
      )}
      {/* Signature: the white sheet continues under the tabs and the grid. */}
      <div className={clsx(signature && 'sig-sheet -mx-3 min-h-[50vh] px-3 pb-6 pt-1')}>
      {profileTabs.length > 1 ? (
        <div className="mt-2">
          <ProfileTabs
            tabs={profileTabs}
            value={tab}
            onChange={setTab}
            label={m.isMe ? 'Your profile' : `${m.displayName}'s profile`}
            signature={signature}
            v8={v3}
          />
          <section
            id="posts"
            role="tabpanel"
            aria-labelledby="profile-tab-posts"
            hidden={tab !== 'posts'}
            className="mt-3 scroll-mt-20"
            data-testid="profile-posts"
            data-filter={merged ? (reactionsOnly ? 'reactions' : 'all') : undefined}
          >
            {merged && !(bothEmpty && !reactionsOnly) ? v8PostsBody : postsBody}
          </section>
          {storiesTab && (
            <section
              id="stories"
              role="tabpanel"
              aria-labelledby="profile-tab-stories"
              hidden={tab !== 'stories'}
              className="mt-3 scroll-mt-20"
              data-testid="profile-stories"
            >
              {tab === 'stories' && <V8Stories posts={stories} owner={m.isMe ? null : m.displayName} />}
            </section>
          )}
          {reactionsTab && (
            <section
              id="reactions"
              role="tabpanel"
              aria-labelledby="profile-tab-reactions"
              hidden={tab !== 'reactions'}
              className="mt-3 scroll-mt-20"
              data-testid="profile-reactions"
            >
              {tab === 'reactions' && (
                <ReactionsList
                  v8={v3}
                  memberId={m.id}
                  first={reactionPosts.data ?? []}
                  owner={m.isMe ? null : m.displayName}
                  grid={grid}
                  loadOlder={async (before) => (await ofKind(m.id, 'reactions', before)) ?? []}
                  onDeleted={(id) => reactionPosts.setData((d) => d?.filter((p) => p.id !== id))}
                />
              )}
            </section>
          )}
          {sharedTab && (
            <section
              id="shared"
              role="tabpanel"
              aria-labelledby="profile-tab-shared"
              hidden={tab !== 'shared'}
              className="mt-3 scroll-mt-20"
              data-testid="profile-shared"
            >
              {tab === 'shared' && <SharedList memberId={m.id} first={shares.data ?? []} owner={m.isMe ? null : m.displayName} visible={visitorRepostsShown} grid={grid} />}
            </section>
          )}
          {savedTab && (
            <section
              id="saved"
              role="tabpanel"
              aria-labelledby="profile-tab-saved"
              hidden={tab !== 'saved'}
              className="mt-3 scroll-mt-20"
              data-testid="profile-saved"
            >
              {tab === 'saved' && <SavedList />}
            </section>
          )}
        </div>
      ) : (
        <section aria-labelledby="posts" data-testid="profile-posts" data-filter={merged ? (reactionsOnly ? 'reactions' : 'all') : undefined}>
          {v3 ? (
            // v8.2: one list only (no Stories, no Saved): its name in the v8 type, no lone tab underline.
            <div className="v8p-posts-head" data-testid="profile-posts-heading">
              <h2 id="posts" className="v8p-posts-h scroll-mt-20">
                Posts
              </h2>
            </div>
          ) : (
            <div className="mt-2 flex border-b border-hairline" data-testid="profile-posts-heading">
              <h2 id="posts" className={clsx(TAB, TAB_ACTIVE, 'scroll-mt-20')}>
                Posts
              </h2>
            </div>
          )}
          <div className="mt-3">{merged && !(bothEmpty && !reactionsOnly) ? v8PostsBody : postsBody}</div>
        </section>
      )}
      {/* v8 (design_v3): your own profile ends with Settings and Help & support. */}
      {v3 && m.isMe && <V8ProfileFoot />}
      </div>
    </div>
  )
}

/** The content tabs (directive F): clean horizontal tabs, a cobalt indicator under the active one. */
const TAB =
  'relative -mb-px inline-flex min-h-11 items-center whitespace-nowrap border-b-2 border-transparent px-4 font-display text-body font-bold transition-colors duration-150 ease-out'
const TAB_ACTIVE = 'border-brand-600! text-sp-identity-ink'

type ProfileTab = 'posts' | 'reactions' | 'stories' | 'shared' | 'saved'
const PROFILE_TAB_LABELS: Record<ProfileTab, string> = { posts: 'Posts', reactions: 'Reactions', stories: 'Stories', shared: 'Reposts', saved: 'Saved' }

/**
 * Posts | Reposts | Saved: Reposts on your own profile (others' while profile_reposts is on), Saved on your own
 * profile only. A real tab list (arrow keys move between the tabs).
 */
function ProfileTabs({
  tabs: ids,
  value,
  onChange,
  label,
  signature = false,
  v8,
}: {
  tabs: ProfileTab[]
  value: ProfileTab
  onChange: (t: ProfileTab) => void
  label: string
  /** SP-PRODUCT-006A: equal tabs, each with its icon, a cobalt underline on the active one. */
  signature?: boolean
  /** v8 (design_v3): the segmented control. v8.2: plain names, never a count (the number tiles say them). */
  v8?: boolean
}) {
  const tabs = ids.map((id) => [id, PROFILE_TAB_LABELS[id]] as const)
  return (
    <div role="tablist" aria-label={label} className={v8 ? 'v8-seg v8p-tabs' : clsx('flex border-b', signature ? 'sig-line' : 'border-hairline')} data-testid="profile-tabs" data-design={v8 ? 'v8' : undefined}>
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
          className={
            v8
              ? undefined
              : signature
              ? // Porcelain (007E): equal tabs, each icon over its label, so all four fit at 320px with no scrolling.
                'sig-tab relative -mb-px inline-flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 border-b-[3px] px-0.5 pb-1.5 pt-2 text-caption font-semibold leading-tight transition-colors duration-150 ease-out motion-reduce:transition-none min-[400px]:text-meta'
              : clsx(TAB, value === id ? TAB_ACTIVE : 'text-sp-identity-muted hover:text-sp-identity-ink')
          }
          data-testid={signature ? `profile-tab-${id}` : undefined}
        >
          {signature && !v8 && id !== 'stories' && SIGNATURE_TAB_ICONS[id]}
          <span className={clsx(signature && !v8 && 'max-w-full truncate')}>{label}</span>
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
function SharedList({ memberId, first, owner, visible, grid = false }: { memberId: string; first: Post[]; owner: string | null; visible: boolean; grid?: boolean }) {
  const api = useAppApi()
  const olderShares = async (before: PostCursor) => (await api.memberShares(memberId, before)) ?? []
  if (owner !== null)
    return (
      <div className="space-y-3">
        {first.length === 0 ? (
          <div className={clsx(cardClass, 'px-6 py-9 text-center')} data-testid="profile-shared-empty">
            <p className="text-meta leading-relaxed text-ink-600">{owner} hasn't reposted anything yet.</p>
          </div>
        ) : (
          grid ? (
            <ProfileGrid posts={first} loadOlder={olderShares} listKey={`reposts:${memberId}`} reposts sharer={owner} />
          ) : (
            <PostList posts={first} loadOlder={olderShares} sharedAt sharer={owner} />
          )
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
        grid ? (
          <ProfileGrid posts={first} loadOlder={olderShares} listKey={`reposts:${memberId}`} reposts />
        ) : (
          <PostList posts={first} loadOlder={olderShares} sharedAt />
        )
      )}
    </div>
  )
}

/**
 * SP-PRODUCT-005 (profile_reactions): a member's reactions, newest first, paged on (time, id) like Posts. Each is the
 * member's own post reacting to another; the server leaves out what the viewer may not see (blocked, hidden, deleted).
 */
function ReactionsList({
  v8 = false,
  memberId,
  first,
  owner,
  grid,
  loadOlder,
  onDeleted,
}: {
  /** v8 (design_v3): one colour row per reaction. */
  v8?: boolean
  memberId: string
  first: Post[]
  owner: string | null
  grid: boolean
  loadOlder: (before: PostCursor) => Promise<Post[]>
  onDeleted: (id: string) => void
}) {
  const identity = useReactionIdentityOn()
  if (first.length === 0)
    return (
      <div className={clsx(cardClass, 'flex flex-col items-center px-6 py-9 text-center')} data-testid="profile-reactions-empty">
        <span className="grid size-12 place-items-center rounded-2xl bg-brand-50 text-brand-600" aria-hidden="true">
          {identity ? <SplitpostReactionIcon className="size-7" /> : <MessageSquareQuote className="size-6" />}
        </span>
        <h3 className="mt-3 font-display text-subhead font-extrabold text-sp-identity-ink">No reactions yet</h3>
        <p className="mt-1 max-w-sm text-meta leading-relaxed text-sp-identity-muted">
          {owner === null ? 'When you react to a post, your reaction shows here.' : `When ${owner} reacts to a post, it shows here.`}
        </p>
        {owner === null && (
          <Link to="/app/discover" className={clsx(buttonClass('tint', 'sm'), 'mt-4')}>
            <Compass className="h-4 w-4" aria-hidden="true" /> Find posts in Discover
          </Link>
        )}
      </div>
    )
  if (v8) return <V8ReactionRows first={first} owner={owner} loadOlder={loadOlder} />
  return grid ? (
    <ProfileGrid posts={first} loadOlder={loadOlder} listKey={`reactions:${memberId}`} />
  ) : (
    <PostList posts={first} loadOlder={loadOlder} onDeleted={onDeleted} />
  )
}

/**
 * Your saved posts in the Saved tab of your own profile (founder, Dec 11: moved from the profile's menu). The same
 * list as /app/saved: app_saved_posts answers only for the signed-in member, newest saved first; unsaving works as
 * everywhere else.
 */
function SavedList() {
  const api = useAppApi()
  // SP-PRODUCT-006A (design_v2): the Signature grid, kept for the way back whatever ux13_navigation says.
  const v2 = useSignatureOn()
  const listKey = useListCacheKey('saved')
  const saved = useLoad(() => api.savedPosts(), [api], { cacheKey: v2 ? 'saved' : listKey })
  if (v2)
    return (
      <div className="space-y-3">
        <p className="flex items-center gap-1.5 text-caption font-semibold text-ink-600" data-testid="profile-saved-private">
          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
          Only you can see this
        </p>
        <SavedGridBody saved={saved} where="profile" />
      </div>
    )
  return (
    <div className="space-y-3">
      <p className="flex items-center gap-1.5 text-caption font-semibold text-ink-600" data-testid="profile-saved-private">
        <Lock className="h-3.5 w-3.5" aria-hidden="true" />
        Only you can see this
      </p>
      {saved.loading && saved.data === undefined && <TilesSkeleton />}
      {saved.error !== null && <ErrorNote error={saved.error} />}
      {saved.data === null && <Message tone="info">Saving posts isn't available yet.</Message>}
      {saved.data && saved.data.length === 0 && (
        <div className={clsx(cardClass, 'px-6 py-9 text-center')} data-testid="profile-saved-empty">
          <p className="text-meta leading-relaxed text-ink-600">You haven't saved any posts yet.</p>
        </div>
      )}
      {saved.data && saved.data.length > 0 && (
        <PostList
          posts={saved.data}
          loadOlder={async (before) => (await api.savedPosts(before)) ?? []}
          onDeleted={(id) => saved.setData((d) => d?.filter((p) => p.id !== id))}
        />
      )}
    </div>
  )
}

/** The profile while it loads: the same identity block, so nothing moves when it arrives. */
function ProfileSkeleton() {
  const { layout } = useUx13()
  return (
    <div role="status" aria-label="Loading profile" data-testid="profile-loading">
      <div className={clsx('-mx-3 -mt-3 bg-brand-600 desk:rounded-b-card', layout ? 'aspect-[2/1] desk:aspect-[5/2]' : 'aspect-[12/5] desk:aspect-[3/1]')} />
      <div className="relative grid gap-3 px-1">
        <span className={clsx('block rounded-full bg-ink-100 ring-4 ring-paper', layout ? '-mt-[54px] size-[108px]' : '-mt-12 size-24')} />
        <Skeleton height={28} width="55%" />
        <Skeleton height={14} width="30%" />
        <Skeleton height={14} />
        <Skeleton height={64} round={false} className="rounded-card" />
        <Skeleton height={40} round={false} className="rounded-full" />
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

/**
 * The profile counts (founder directive A, C6): Followers and Following, on one compact row, for everyone (app_member
 * returns them to every member). In Cliques, Active supporters and Published content are no longer on the profile;
 * the member's own figures stay in Insights.
 */
function profileCounts(member: Member, ux13Layout = false, postCounts?: MemberPostCounts | null): Array<[string, number]> {
  // SP-PRODUCT-005 (profile_reactions): Posts is what the Posts and Reactions tabs list together (originals and
  // reactions the viewer can see), from app_member_post_counts; app_member's figure where that isn't available.
  if (postCounts !== undefined)
    return [
      ['Followers', member.followerCount],
      ['Following', member.followingCount],
      ['Posts', postCounts ? postCounts.originals + postCounts.reactions : member.postCount],
    ]
  return [
    ['Followers', member.followerCount],
    // UX-44: Following beside Followers; each opens its list where the member may see it.
    ['Following', member.followingCount],
    // SP-UX-002 v1.3 (ux13_layout, AC-6-4; baseline m04, d04): Posts after them, from app_member's post count.
    ...(ux13Layout ? ([['Posts', member.postCount]] as Array<[string, number]>) : []),
  ]
}

/**
 * SP-PRODUCT-005 (profile_reactions): the stats row, corrected. Equal centred columns with the number over its label,
 * every number on the same baseline and height whether it opens a list or not (the linked ones used to sit lower),
 * tabular figures, and large numbers compacted (999, 1,000, 9,999, 12.5K, 1.2M) with the exact figure for assistive
 * technology. Linked numbers keep a 44px tap area without moving the row.
 */
function ProfileStats({ counts, username, open }: { counts: Array<[string, number]>; username: string; open: (label: string) => string | null }) {
  return (
    <dl
      className="grid w-full auto-cols-fr grid-flow-col divide-x divide-hairline desk:max-w-md"
      data-testid="profile-counts"
      data-layout="columns"
    >
      {counts.map(([label, value]) => {
        const shown = formatCompact(value)
        const exact = formatNumber(value)
        const list = open(label)
        return (
          <div key={label} className="flex min-w-0 flex-col-reverse items-center px-1 text-center" data-testid="profile-stat">
            <dt className="mt-1 truncate text-meta leading-tight text-sp-identity-muted">{label}</dt>
            <dd className="flex h-6 items-center justify-center font-display text-subhead font-bold tabular-nums leading-none text-sp-identity-ink">
              {list ? (
                <Link
                  to={`/app/u/${username}/${list}`}
                  className="relative inline-flex h-6 items-center rounded-input after:absolute after:-inset-x-3 after:-inset-y-2.5 after:content-[''] hover:text-brand-700 hover:underline hover:underline-offset-4"
                  aria-label={`${exact} ${label.toLowerCase()}, see the list`}
                  data-testid={`profile-${list}-link`}
                >
                  {shown}
                </Link>
              ) : shown === exact ? (
                shown
              ) : (
                <>
                  <span aria-hidden="true">{shown}</span>
                  <span className="sr-only">{exact}</span>
                </>
              )}
            </dd>
          </div>
        )
      })}
    </dl>
  )
}

/**
 * The profile header (founder directive A, the approved hierarchy): the cover
 * and the circular picture together, then one continuous identity section with
 * no card per attribute: name, @username, badges and required disclosures, the
 * bio, the creator topics, Followers and Following, the actions, and "More
 * about me". The content tabs follow straight after. Your own profile adds
 * the camera buttons (picture and cover), "Add profile picture" while you have
 * none, and Edit profile; visitors never see an editing control. With
 * ux13_layout (FA-01): no owner panel and no "Add profile picture" button;
 * Edit profile and an owner-only menu (Saved posts) beside the picture.
 */

function ProfileHeader({
  member,
  onChange,
  details,
  website,
  postCounts,
}: {
  member: Member
  onChange: () => Promise<void>
  details: ProfileDetails | null | undefined
  website: string | null | undefined
  /** SP-PRODUCT-005 (profile_reactions on): the tabs' counts (null: not available); undefined while the switch is off. */
  postCounts?: MemberPostCounts | null
}) {
  // SP-UX-002 v1.3: ux13_layout (AC-6-1, 6-2, 6-4, AC-3.4-2): the larger cover, the 108px picture, the owner area,
  // and no Connection Score on profiles; ux13_navigation: Back on other members' profiles.
  const ux = useUx13()
  const counts = profileCounts(member, ux.layout, postCounts)
  // SP-PRODUCT-005 (profile_reactions): the corrected stats row (equal centred columns, number over label, compact
  // large numbers). Off, the row exactly as before.
  const stats = postCounts !== undefined
  // AC-3.4-2 (baseline m04, d04): on your own profile Edit profile sits beside the picture, and the owner area follows the counts.
  const ownLayout = ux.layout && member.isMe
  // UX-44: the Followers and Following counts open their lists: yours always, others' while follow_lists_public is on;
  // never on a database without the lists (before 20261231700000), where the counts stay plain numbers.
  const features = useFeatures()
  const listsOpen = features.followLists === true && (member.isMe || features.followListsPublic === true)
  const listOf: Record<string, string> = { Followers: 'followers', Following: 'following' }
  // SP-GAM-002: score and level only, when profile scores are on; never earnings or eligibility.
  const connection = useMemberConnection(member.id)
  const clique = !member.isMe && member.inMyClique
  // SP-PRODUCT-004 (design_v2): how long they have been in your Clique, in the member details. Only you see it.
  const v2 = useDesignV2On()
  const cliqueAddedAt = useCliqueAddedAt(member.id, v2 && clique)
  const cliqueSince = v2 && clique && cliqueAddedAt ? cliqueSinceLabel(cliqueAddedAt) : null
  const official = useIsOfficial(member.id)
  const creator = usePublicCreatorInfo(member.id)
  const hasPicture = useHasPicture(member.id)
  const [photo, setPhoto] = useState(false)
  const bio = details?.bio?.trim() || null
  const followReason = details?.followReason?.trim() || null
  // The circular picture toward the lower left of the cover, in a clean ivory border; only it overlaps the cover.
  const picture = (
    <div className={clsx('relative w-fit', ux.layout ? '-mt-[54px]' : '-mt-12 desk:-mt-14')} data-testid="profile-picture">
      <span className="block rounded-full bg-paper p-1 [--avatar-gap:var(--color-paper)]">
        {member.isMe && !official ? (
          // A tap on the picture opens the sheet too; keyboard and screen reader users have the camera button
          // beside it (one control, named "Add/Change profile picture"), so the picture itself is not a second one.
          <span className="block cursor-pointer rounded-full" onClick={() => setPhoto(true)} data-testid="profile-picture-open">
            <PictureAvatar id={member.id} name={member.displayName} size={ux.layout ? 100 : 96} />
          </span>
        ) : (
          <PictureAvatar id={member.id} name={member.displayName} size={ux.layout ? 100 : 96} ring={clique ? 'clique' : 'none'} />
        )}
      </span>
      {member.isMe && !official && <PictureCameraButton onClick={() => setPhoto(true)} hasPicture={hasPicture === true} className="absolute -bottom-1 -right-2" />}
    </div>
  )
  return (
    <header data-testid="profile-header" className="relative">
      {/* Full bleed under the header band: cancels the member column's 12px gutter and top padding (phone and the 600px desktop column alike). */}
      {/* UX-19: a custom cover at its focal point (about 2.4:1 on phones, 3:1 from 900px) over the branded default; the camera button on your own while covers are on. */}
      <div
        className={clsx('relative -mx-3 -mt-3 overflow-hidden desk:rounded-b-card', ux.layout ? 'aspect-[2/1] desk:aspect-[5/2]' : 'aspect-[12/5] desk:aspect-[3/1]')}
        data-testid="profile-cover-band"
      >
        <MemberCover id={member.id} name={member.displayName} />
        {/* A soft fade at the foot, so the overlapping picture always sits on a calm edge (decorative). */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-brand-900/20 to-transparent" />
        {member.isMe && <OwnCoverButton />}
        {ux.navigation && !member.isMe && <BackButton parent="/app/discover" tone="cover" className="absolute left-3 top-3" />}
      </div>
      {!member.isMe && <MoreMenu member={member} onChange={onChange} />}
      <div className="relative px-1">
        {ownLayout ? (
          // AC-3.4-2 (m04, d04): Edit profile, an outline button, beside the picture.
          <div className="flex items-end justify-between gap-2.5">
            {picture}
            {/* FA-01 (founder acceptance, Dec 10): Edit profile. Saved posts moved to the Saved tab (founder, Dec 11). */}
            <div className="mb-1.5 flex items-center gap-1">
              <Link
                to="/app/profile?edit=1"
                className="inline-flex min-h-10 items-center rounded-full border border-brand-200 bg-white px-4 text-body font-semibold text-brand-600 transition-colors hover:bg-brand-50"
                data-testid="profile-edit"
              >
                Edit profile
              </Link>
            </div>
          </div>
        ) : (
          picture
        )}
        <div className="mt-3 grid gap-3">
          <div className="min-w-0 max-w-full" data-testid="profile-identity">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <h1 className="min-w-0 max-w-full break-words font-display text-title-lg font-extrabold leading-[1.1] tracking-[-0.02em] text-sp-identity-ink desk:text-display">
                {member.displayName}
              </h1>
              <OfficialBadge memberId={member.id} size="md" />
              <SampleCreatorBadge memberId={member.id} size="md" />
              {!ux.layout && <LevelBadge c={connection} memberId={member.id} />}
            </div>
            <p className="mt-0.5 break-all text-body text-sp-identity-muted">@{member.username}</p>
            {cliqueSince && (
              <p className="mt-1 inline-flex items-center gap-1.5 text-meta font-semibold text-sp-secondary-text" data-testid="profile-clique-since">
                <span aria-hidden="true" className="size-2 rounded-full bg-sp-secondary" />
                {cliqueSince}
              </p>
            )}
          </div>
          {/* SP-ACT-001 R2.5 (D12): what this account is, with the link to About sample creators, visible without opening anything. */}
          <SampleCreatorDisclosure memberId={member.id} />
          {(bio || followReason || website) && (
            <div className="grid gap-1.5" data-testid="member-about">
              {bio && <p className="text-body leading-relaxed text-sp-identity-ink">{bio}</p>}
              {followReason && (
                <p className="text-body leading-relaxed text-sp-identity-muted" data-testid="member-follow-reason">
                  <span className="sr-only">Why follow: </span>
                  {followReason}
                </p>
              )}
              {website && <WebsiteLink url={website} />}
            </div>
          )}
          <CreatorTopicChips topics={creator.topics} name={member.isMe ? 'you' : member.displayName} />
          {stats ? (
            <ProfileStats counts={counts} username={member.username} open={(label) => (listsOpen ? (listOf[label] ?? null) : null)} />
          ) : (
            <dl className="flex flex-wrap items-baseline gap-x-5 gap-y-1" data-testid="profile-counts">
              {counts.map(([label, value]) => (
                <div key={label} className={ux.layout ? 'flex flex-col-reverse' : 'flex flex-row-reverse items-baseline justify-end gap-1.5'}>
                  <dt className="text-meta text-sp-identity-muted">{label}</dt>
                  <dd className="font-display text-subhead font-bold tabular-nums leading-none text-sp-identity-ink">
                    {listsOpen && listOf[label] ? (
                      <Link
                        to={`/app/u/${member.username}/${listOf[label]}`}
                        className="-mx-1.5 -my-2 inline-flex min-h-11 min-w-8 items-center rounded-input px-1.5 hover:text-brand-700 hover:underline hover:underline-offset-4"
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
          )}
          {!ux.layout && <MemberConnectionPanel c={connection} name={member.displayName} />}
          {/* The actions on one row: Edit profile for you; Follow, Join Clique and Share for someone else. */}
          {/* With ux13_layout your own profile has none here (FA-01): Edit profile and the menu sit beside the picture, and
              the camera buttons on the picture and cover replace "Add profile picture". */}
          {!ownLayout && (
            <div className="flex min-w-0 flex-col gap-2" data-testid="profile-actions">
              {member.isMe ? <OwnProfileActions member={member} /> : <ProfileActions member={member} onChange={onChange} />}
              {/* Founder directive B1: an explicit way in while you have no picture; gone once one is saved (the camera stays). */}
              {member.isMe && !official && hasPicture === false && (
                <button
                  type="button"
                  onClick={() => setPhoto(true)}
                  aria-haspopup="dialog"
                  className={clsx(buttonClass('tint'), 'min-h-11 w-full')}
                  data-testid="profile-add-picture"
                >
                  <Camera className="h-4 w-4" aria-hidden="true" /> Add profile picture
                </button>
              )}
            </div>
          )}
          <MoreAboutMe info={creator} />
        </div>
      </div>
      {photo && <AvatarEditor open hasPicture={hasPicture === true} onClose={() => setPhoto(false)} />}
    </header>
  )
}

/** Share profile as a compact outlined icon button (directive D). */
function ShareProfileButton({ member }: { member: Member }) {
  const share = useShareProfile(member)
  return (
    <button
      type="button"
      onClick={() => void share()}
      aria-label={member.isMe ? 'Share profile' : `Share ${member.displayName}'s profile`}
      className="inline-grid size-11 shrink-0 place-items-center rounded-full border border-ink-200 bg-card text-brand-700 transition-colors hover:border-brand-300 hover:bg-brand-50"
      data-testid="profile-share"
    >
      <Share2 className="size-[18px]" aria-hidden="true" />
    </button>
  )
}

/** Your own profile: Edit profile (the prominent cobalt pill, the one entry point) and Share profile. */
function OwnProfileActions({ member }: { member: Member }) {
  return (
    <div className="flex w-full items-center gap-2">
      <Link to="/app/profile?edit=1" className={clsx(buttonClass('primary'), 'min-h-11 flex-1')}>
        Edit profile
      </Link>
      <ShareProfileButton member={member} />
    </div>
  )
}

function ProfileActions({ member, onChange }: { member: Member; onChange: () => Promise<void> }) {
  // The official account (20261225000000) is not a creator: follow or unfollow only.
  if (useIsOfficial(member.id)) return <OfficialProfileActions memberId={member.id} followedByMe={member.followedByMe} onChange={onChange} />
  return (
    <div className="flex w-full items-start gap-2">
      <div className="min-w-0 flex-1">
        <RelationshipButtons member={member} onChange={onChange} size="md" source="profile" postsHref={member.postCount > 0 ? '#posts' : undefined} cliqueTone="seafoam" />
      </div>
      <ShareProfileButton member={member} />
    </div>
  )
}

/** "···": Support, report and block, out of the way until needed. */
function MoreMenu({ member, onChange }: { member: Member; onChange: () => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent | KeyboardEvent) => {
      // A sheet opened from the menu (Support, Report) handles its own Escape and outside taps.
      if (document.querySelector('[data-testid="sheet"]')) return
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
    <div ref={ref} className="absolute right-1.5 top-1.5">
      <button
        type="button"
        aria-expanded={open}
        aria-label={`More options for ${member.displayName}`}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-on-media/90 text-on-accent-2 shadow-sm hover:bg-on-media"
      >
        <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-1 flex min-w-44 flex-col items-stretch gap-1 rounded-2xl bg-surface-elevated p-2 text-left shadow-lg ring-1 ring-border" data-testid="profile-more">
          {/* SP-PRODUCT-007 (founder, Dec 23): no paid Support option (Support Intent, membership interest) anywhere. */}
          {/* SP-PRODUCT-003 v3.1 Package A: Mute reposts, while repost_mutes is on. */}
          <RepostMuteButton member={member} />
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
  // SP-UX-002 v1.3 (ux13_navigation): every post has Back, to wherever it was opened from in the app.
  const { navigation } = useUx13()
  const back = useBack(fromDiscover ? '/app/discover' : '/app')
  const discoverReason = typeof linkState?.reason === 'string' ? linkState.reason : null
  const v8 = useDesignV3On()
  const post = useLoad(() => api.post(id), [api, id])
  // SP-PRODUCT-003 Package D: while conversations are on, the threaded conversation replaces the flat list.
  const threaded = useConversationsOn()
  const comments = useLoad(() => (threaded ? Promise.resolve([]) : api.comments(id)), [api, id, threaded])
  // Opening a post is qualifying consumption for intelligence (best effort, never a reward).
  useEffect(() => {
    if (id) void api.noteOpen(id).catch(() => undefined)
  }, [api, id])
  useOpenShared()

  if (post.loading && post.data === undefined) return <Loading label="Loading post…" />
  if (post.error !== null) return <ErrorNote error={post.error} />
  if (!post.data) return <NotFoundPanel what="This post" />
  const p = post.data
  const page = (
    <>
      <h1 className="sr-only">Post by {p.author.displayName}</h1>
      {/* UX-38: opened from a Discover tile: a way back to the same place, and why it was shown. */}
      {/* v8 redesign (design_v3): the post's own glass Back is on its picture (v8/otherPost.tsx). */}
      {navigation && !fromDiscover && !v8 && (
        <div className="-ml-2.5 mb-1">
          <BackButton parent="/app" />
        </div>
      )}
      {fromDiscover && !v8 && (
        <div className="mb-2 flex items-center gap-2" data-testid="post-from-discover">
          <button type="button" onClick={() => (navigation ? back() : navigate(-1))} className={clsx(buttonClass('ghost', 'sm'), '-ml-2 size-10 px-0')} aria-label="Back to Discover">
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
      {threaded && <ConversationSection post={p} onChanged={post.reload} />}
      {!threaded && (
      <section aria-labelledby="comments-title" className="mt-6">
        <h2 id="comments-title" className="mb-3 font-display text-lg font-bold text-ink-900">
          Comments
        </h2>
        <Card className="mb-3 p-4 v8o-composer">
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
      )}
    </>
  )
  // v8 redesign (design_v3): the page's own frame (v8/other.css: full-bleed picture, the comment bar at the foot).
  return v8 ? (
    <div className="v8o-postpage" data-v8-page="post">
      {page}
    </div>
  ) : (
    page
  )
}

function CommentItem({ comment, onDeleted }: { comment: Comment; onDeleted: () => Promise<void> }) {
  const api = useAppApi()
  const toast = useToast()
  const [confirming, setConfirming] = useState(false)
  const deleteButton = useRef<HTMLButtonElement>(null)
  // SP-PRODUCT-004: confirmed in view (ConfirmSheet keeps itself open with the reason if this throws).
  async function remove() {
    await api.deleteComment(comment.id)
    await onDeleted()
    toast({ tone: 'success', title: 'Comment deleted' })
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
          <p className="mt-1 whitespace-pre-wrap break-words text-body leading-relaxed text-ink-800">{commentText(comment.body)}</p>
        </div>
        {!comment.isMine && <ReportButton target="comment" targetId={comment.id} name={comment.author.displayName} />}
        <ConfirmSheet
          open={confirming}
          title="Delete comment?"
          description="This will permanently remove your comment. This action cannot be undone."
          confirmLabel="Delete comment"
          busyLabel="Deleting…"
          onConfirm={remove}
          onClose={() => setConfirming(false)}
          returnFocus={deleteButton}
          testId="delete-comment"
        />
        {comment.isMine && (
          <button
            ref={deleteButton}
            type="button"
            onClick={() => setConfirming(true)}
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
  const v2 = useSignatureOn()
  const listKey = useListCacheKey('saved')
  const saved = useLoad(() => api.savedPosts(), [api], { cacheKey: v2 ? 'saved' : listKey })
  if (v2) return <SignatureSavedPage saved={saved} />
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

/**
 * SP-PRODUCT-006A (Signature, design_v2): Saved on the cobalt band, as Discover and Activity: Back (where the app's
 * Back is on) and the title, the private-list note under them, then the grid on the white sheet. On phones Back and
 * the title stand in the header's row (one compact header, headerLead.tsx).
 */
function SignatureSavedPage({ saved }: { saved: ReturnType<typeof useLoad<Post[] | null>> }) {
  const { navigation } = useUx13()
  const lead = useHeaderLead()
  return (
    <section aria-label="Saved" className="sig flex flex-col text-[var(--sig-text)]" data-testid="saved-page" data-design="signature">
      <header data-sig-band="" className={clsx('-mx-3 -mt-3 bg-[var(--sig-band)] px-3 pb-[34px] text-[var(--sig-on-band)] desk:rounded-t-[24px]', lead ? 'pt-0.5' : 'pt-2')} data-testid="saved-band">
        <div className={clsx('flex items-center gap-1', !lead && 'min-h-14')}>
          <HeaderLead slot={lead} replacesBrand>
            {navigation && <BackButton parent="/app/settings" className="sig-band-icon -ml-1 size-11! bg-transparent! text-[var(--sig-on-band)]!" />}
            <h1 className={lead ? clsx(HEADER_TITLE_CLASS, !navigation && 'pl-1') : clsx('m-0 min-w-0 flex-1 truncate font-display text-title-lg font-extrabold leading-tight tracking-[-0.02em]', !navigation && 'pl-2')}>Saved</h1>
          </HeaderLead>
        </div>
        <p className={clsx('text-body leading-snug text-[var(--sig-on-band)] opacity-90', lead ? 'px-1' : 'mt-0.5 px-2')} data-testid="saved-note">
          Posts you saved. Only you can see this list.
        </p>
      </header>
      <div className="relative -mx-3 -mt-[18px] min-h-[60vh] rounded-t-[20px] bg-[var(--sig-surface)] px-3 pb-6 pt-3.5" data-testid="saved-sheet">
        <SavedGridBody saved={saved} where="page" />
      </div>
    </section>
  )
}

/**
 * SP-PRODUCT-006A (Signature, design_v2): Saved as the mosaic grid, on /app/saved and the Saved tab of your own
 * profile. The same private list (app_saved_page, most recently saved first, paged on saved time then id: each
 * post's cursor is its saved time, cursorOf), each tile with Remove from Saved beside it (the existing unsave; the
 * tile goes once the server confirms, with Undo). Older pages loaded here are kept for the history entry, and the
 * scroll position is kept, so Back from a post returns to the same tile.
 */
function SavedGridBody({ saved, where }: { saved: ReturnType<typeof useLoad<Post[] | null>>; where: 'page' | 'profile' }) {
  const api = useAppApi()
  const toast = useToast()
  const { key: entry } = useLocation()
  const keepKey = `${entry}:${where}`
  const v8 = useDesignV3On() && where === 'profile'
  const [older, setOlder] = useState<Post[]>(() => keptSaved.get(keepKey)?.older ?? [])
  const first = saved.data ?? null
  const [done, setDone] = useState(() => keptSaved.get(keepKey)?.done ?? (first ? first.length < SAVED_PAGE : false))
  const [removed, setRemoved] = useState<Set<string>>(() => new Set())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  useKeptGridScroll(`saved:${where}`, first !== undefined && first !== null)
  // A new first page (a refresh) decides whether more remain, unless this entry kept older pages.
  const keptOlder = older.length > 0
  useEffect(() => {
    if (first && !keptOlder) setDone(first.length < SAVED_PAGE)
  }, [first, keptOlder])
  useEffect(() => {
    if (older.length > 0 || done) rememberSaved(keepKey, { older, done })
  }, [keepKey, older, done])
  const seen = new Set<string>()
  const all = [...(first ?? []), ...older].filter((p) => !removed.has(p.id) && (seen.has(p.id) ? false : (seen.add(p.id), true)))
  // Every tile shown was removed but older saves remain: read the list again (it now starts with them).
  const emptied = !!first && all.length === 0 && !done && removed.size > 0
  useEffect(() => {
    if (emptied) void saved.reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emptied])
  if (saved.loading && saved.data === undefined) return <MosaicSkeleton label="Loading your saved posts" />
  if (saved.error !== null && !first) return <ErrorNote error={saved.error} />
  if (saved.data === null) return <Message tone="info">Saving posts isn't available yet.</Message>
  if (all.length === 0) return emptied ? <MosaicSkeleton label="Loading your saved posts" /> : <SavedEmpty />
  async function more() {
    const last = all[all.length - 1]
    if (!last || busy) return
    setBusy(true)
    setError(null)
    try {
      // The next page starts strictly after the last tile shown, by saved time then id (cursorOf: activityAt).
      const next = (await api.savedPosts(cursorOf(last))) ?? []
      setOlder((o) => [...o, ...next])
      if (next.length < SAVED_PAGE) setDone(true)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  const onRemoved = (post: Post) => {
    setRemoved((r) => new Set(r).add(post.id))
    // The kept first page loses it too, so Back never shows a post that is no longer saved.
    saved.setData((d) => d?.filter((p) => p.id !== post.id))
    setOlder((o) => o.filter((p) => p.id !== post.id))
    toast({
      tone: 'success',
      title: 'Removed from Saved',
      action: {
        label: 'Undo',
        onClick: () => {
          void api.save(post.id).then(
            () => {
              setRemoved((r) => {
                const n = new Set(r)
                n.delete(post.id)
                return n
              })
              saved.setData((d) => (d ? [post, ...d.filter((p) => p.id !== post.id)].sort(bySavedTime) : d))
            },
            (e: unknown) => setError(e),
          )
        },
      },
    })
  }
  return (
    <div data-testid="saved-grid-wrap">
      {v8 ? (
        // v8 (design_v3): the Saved tab on your profile as the profile's masonry; the Saved page keeps its grid.
        <V8Masonry
          posts={all}
          label="Saved posts"
          testId="saved-grid"
          unavailable={(p) => !p.media && !p.body.trim()}
          action={(p) => <UnsaveTileButton post={p} onRemoved={onRemoved} />}
        />
      ) : (
        <MosaicGrid
          posts={all}
          label="Saved posts"
          testId="saved-grid"
          unavailable={(p) => !p.media && !p.body.trim()}
          action={(p) => <UnsaveTileButton post={p} onRemoved={onRemoved} />}
        />
      )}
      {error !== null && <ErrorNote error={error} />}
      {!done && all.length > 0 && (
        <div className="flex justify-center pt-4">
          <button type="button" onClick={() => void more()} disabled={busy} className={buttonClass('secondary')} data-testid="saved-more">
            {busy ? 'Loading…' : 'Show older saved posts'}
          </button>
        </div>
      )}
      {done && all.length > 0 && (
        <p className="m-0 px-6 pb-2 pt-6 text-center text-sm text-ink-600" data-testid="saved-end">
          That's everything you've saved.
        </p>
      )}
    </div>
  )
}

const SAVED_PAGE = 20
const bySavedTime = (a: Post, b: Post) => Date.parse(b.activityAt ?? b.createdAt) - Date.parse(a.activityAt ?? a.createdAt) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0)
// The older pages a Saved grid loaded, per history entry, so Back returns to the same tiles. Bounded; cleared on sign-out.
type KeptSaved = { older: Post[]; done: boolean }
const keptSaved = new Map<string, KeptSaved>()
registerSessionCache(() => keptSaved.clear())
function rememberSaved(key: string, value: KeptSaved) {
  keptSaved.delete(key)
  keptSaved.set(key, value)
  while (keptSaved.size > 20) keptSaved.delete(keptSaved.keys().next().value as string)
}

/** Remove from Saved on a tile: the existing unsave, then the tile goes. Named for the post, 44px. */
function UnsaveTileButton({ post, onRemoved }: { post: Post; onRemoved: (post: Post) => void }) {
  const api = useAppApi()
  const { set } = usePostMeta(post.id)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  async function remove() {
    if (busy) return
    setBusy(true)
    setFailed(false)
    try {
      await api.unsave(post.id)
      set({ savedByMe: false })
      onRemoved(post)
    } catch {
      setFailed(true)
      setBusy(false)
    }
  }
  return (
    <>
      <button
        type="button"
        onClick={() => void remove()}
        disabled={busy}
        aria-label={`Remove from Saved: ${tileLabel(post, {})}`}
        title="Remove from Saved"
        className="grid size-11 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--sig-focus)] disabled:opacity-60"
        data-testid="saved-unsave"
      >
        <span className="grid size-8 place-items-center rounded-full bg-[var(--sig-chip)] text-[var(--sig-cobalt)] shadow-sm">
          <Bookmark className="size-4 fill-current" strokeWidth={2} aria-hidden="true" />
        </span>
      </button>
      {failed && (
        <span className="sr-only" role="alert">
          Couldn't remove this from Saved. Try again.
        </span>
      )}
    </>
  )
}

function SavedEmpty() {
  return (
    <div className="sig flex flex-col items-center gap-2 rounded-[20px] bg-[var(--sig-soft)] px-6 py-10 text-center" data-testid="saved-empty">
      <span className="grid size-14 place-items-center rounded-full bg-[var(--sig-mint)] text-[var(--sig-ink)]" aria-hidden="true">
        <Bookmark className="size-6" strokeWidth={2} />
      </span>
      <p className="m-0 pt-1 font-display text-lg font-extrabold text-[var(--sig-text)]">Nothing saved yet</p>
      <p className="m-0 max-w-[34ch] text-sm leading-normal text-[var(--sig-muted)]">Tap the bookmark on any post to keep it here. Only you can see what you save.</p>
      <Link to="/app/discover" className="mt-2 inline-flex min-h-11 items-center rounded-full bg-[var(--sig-cobalt)] px-5 text-sm font-bold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--sig-focus)]">
        Find posts in Discover
      </Link>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Your Clique and everyone you follow (relationship management): src/app/relationships.tsx.
export { CliquePage } from './relationships'

// ---------------------------------------------------------------------------
// Your profile.

/**
 * Your profile (SP-DESIGN-002, P1; UX-004-04): the same profile everyone sees
 * at /app/u/<your username>, with Edit profile and Share profile.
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
        <NavBack parent="/app/profile">
          <Link to="/app/profile" className="mb-1 inline-flex min-h-10 items-center gap-1 text-body font-semibold text-brand-700" data-testid="profile-back">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Your profile
          </Link>
        </NavBack>
        <PageHeader title="Edit profile" subtitle="How you present yourself to other members." />
        <ProfileFace />
      </>
    )
  return <MemberProfile username={profile.username} />
}

/**
 * Settings (/app/settings, SP-UX-001 r2): the gear in the header opens it.
 * One screen: account, privacy, your Clique, saved posts, notices, the
 * moderator's and founder's tools for those who have them, and (UX-51, moved
 * from the profile) Help & getting started with its progress. Sign out is the
 * last thing on the page.
 */
export function SettingsPage() {
  const { moderator } = useModeration()
  const { founder } = useFeedbackAccess()
  const guide = useGettingStarted()
  // SP-MVP-EXT-001 (08 revision 3): while the preference switches are on, Discover and interests is Make Splitpost yours, with What you share beside it.
  const flow = usePreferencesFlow()
  // SP-UX-002 v1.3 S4: My Interests first while ux13_my_interests is on (it takes the place of Make Splitpost yours).
  const features = useFeaturesState()
  const myInterests = features?.ux13MyInterests === true
  // SP-PRODUCT-004 (video_autoplay, founder decision 5): muted by default, with a choice here.
  const videoAutoplay = features?.videoAutoplay === true
  // SP-PRODUCT-004 dark mode: Appearance (the theme) while design_v2 is on.
  const v2 = useDesignV2On()
  const settings: Array<[string, string]> = [
    // The Discover activity controls stay reachable, right under My Interests (S4 follow-up decision).
    ...(myInterests ? ([['/app/interests', 'My Interests'], ['/app/settings/discover', 'Your Discover choices']] as Array<[string, string]>) : []),
    ['/app/account', 'Your account'],
    ['/app/settings/privacy', 'Privacy, sharing and ads'],
    ...(myInterests ? [] : ([['/app/settings/discover', flow ? 'Make Splitpost yours' : 'Discover and interests']] as Array<[string, string]>)),
    ...(flow?.creator ? ([['/app/settings/sharing', 'What you share']] as Array<[string, string]>) : []),
    ['/app/privacy', 'Your data and privacy'],
    ['/app/clique', 'Your Clique'],
    ['/app/saved', 'Saved posts'],
    ['/app/notices', 'Notices'],
    ['/app/advertise', 'Advertise with Splitpost'],
    ...(moderator ? ([['/app/moderation', 'Moderation']] as Array<[string, string]>) : []),
    ...(founder ? ([['/app/ads', 'Advertising'], ['/app/control', 'Control Center']] as Array<[string, string]>) : []),
  ]
  const v8 = useDesignV3On()
  const list = (
      <nav aria-label="Settings" data-testid="settings-list">
        {/* UX-51: Help & getting started lives here (it left the profile), first, with its progress. */}
        <Link
          to="/app/help"
          className="mb-3 flex min-h-14 items-center gap-3 rounded-3xl bg-white px-4 py-3 ring-1 ring-ink-100 hover:bg-ink-50"
          data-testid="settings-help"
        >
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700">
            <LifeBuoy className="h-[18px] w-[18px]" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-body font-semibold text-ink-900">Help & getting started</span>
            <span className="block truncate text-meta text-ink-600">
              {guide ? (checklistComplete(guide) ? 'Getting started done' : `Getting started ${guide.filter((g) => g.done).length} of ${guide.length}`) : 'Getting started'} · App tour · How Splitpost works
            </span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-ink-400" aria-hidden="true" />
        </Link>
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
  )
  // v8 redesign (design_v3): the v8 back bar, Appearance first (Light and Dark previews, then Match device), Sound,
  // then every row of the list as before and Sign out (v8/otherSettings.tsx, v8/other.css).
  if (v8)
    return (
      <div className="v8o-settings" data-v8-page="settings">
        <V8BackBar parent="/app/profile" title="Settings" testId="v8-settings-bar" />
        <h1 className="sr-only">Settings</h1>
        <V8Appearance />
        {videoAutoplay && <VideoSoundSetting />}
        <h2 className="v8o-lhead">Account</h2>
        {list}
        <SignOutSection />
      </div>
    )
  return (
    <>
      <PageHeader title="Settings" subtitle="Your account, privacy and the places you keep things." />
      {list}
      {videoAutoplay && <VideoSoundSetting />}
      {v2 && <AppearanceSection />}
      <SignOutSection />
    </>
  )
}

const THEME_OPTIONS: Array<{ value: ThemeChoice; label: string; hint: string }> = [
  { value: 'system', label: 'Match device', hint: 'Light or dark, as your device is set' },
  { value: 'light', label: 'Light', hint: 'Always light' },
  { value: 'dark', label: 'Dark', hint: 'Always dark' },
]

/**
 * SP-PRODUCT-004 dark mode (Settings concept, approved Dec 15): Appearance, Theme. Match device is the default; the
 * choice is kept on this device only (theme.ts). Native radio buttons, so keyboards and screen readers get a group.
 */
function AppearanceSection() {
  const choice = useThemeChoice()
  return (
    <section aria-labelledby="appearance-title" className="mt-8" data-testid="settings-appearance">
      <h2 id="appearance-title" className="mb-3 px-1 font-display text-lg font-bold text-ink-900">
        Appearance
      </h2>
      <fieldset className="overflow-hidden rounded-3xl bg-white ring-1 ring-ink-100">
        <legend className="sr-only">Theme</legend>
        <ul className="divide-y divide-ink-100">
          {THEME_OPTIONS.map((o) => (
            <li key={o.value}>
              <label className="flex min-h-14 cursor-pointer items-center gap-3 px-5 py-2.5 hover:bg-ink-50">
                <input
                  type="radio"
                  name="theme"
                  value={o.value}
                  checked={choice === o.value}
                  onChange={() => setThemeChoice(o.value)}
                  className="size-5 accent-brand-600"
                  data-testid={`theme-${o.value}`}
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-body font-semibold text-ink-900">{o.label}</span>
                  <span className="block text-meta text-ink-600">{o.hint}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      <p className="mt-2 px-1 text-meta text-ink-600">Saved on this device. Text size follows your device's setting.</p>
    </section>
  )
}

/** SP-PRODUCT-004 decision 5: videos start muted unless the member chooses sound (this device only). */
function VideoSoundSetting() {
  const [on, setOn] = useState(() => videoSoundOn())
  return (
    <section aria-labelledby="video-sound-title" className="mt-6" data-testid="settings-video-sound">
      <h2 id="video-sound-title" className="px-1 text-meta font-semibold text-ink-700">
        Videos
      </h2>
      <Card className="mt-2 p-4 sm:p-5">
        <label className="flex min-h-11 items-center justify-between gap-4">
          <span className="min-w-0">
            <span className="block text-body font-semibold text-ink-900">Start videos with sound</span>
            <span className="block text-meta text-ink-600">
              Videos play muted as you scroll. Turn this on to start them with sound where your browser allows it. On this device only.
            </span>
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={on}
            onChange={(e) => {
              setVideoSound(e.target.checked)
              setOn(e.target.checked)
            }}
            className="h-6 w-11 shrink-0 accent-brand-600"
            data-testid="video-sound-toggle"
          />
        </label>
      </Card>
    </section>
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

/**
 * Edit profile (founder directive A): the one place to change how you present
 * yourself to other members, in four sections. Each reuses the editor that
 * already saves it: the Profile picture sheet and the cover editor
 * (Appearance), the name form and the bio, link and why-follow fields
 * (Identity), Settings › What you share for the creator information and the
 * switches that show it (Creator information, Visibility). Your interests,
 * what matters to you and Discover's choices are personalization, not
 * presentation: they stay in Make Splitpost yours.
 */
function ProfileFace() {
  const api = useAppApi()
  const { profile, refresh } = useMyProfile()
  const me = useLoad<Me>(() => api.me(), [api, profile.username, profile.displayName])
  const flow = usePreferencesFlow()
  const creator = !!flow?.creator
  const myInterests = useFeaturesState()?.ux13MyInterests === true
  return (
    <>
      {me.error !== null && <ErrorNote error={me.error} />}
      <EditSection id="edit-appearance" title="Appearance" testId="edit-appearance">
        <div className="grid gap-5">
          <CoverAppearanceField />
          <ProfilePictureField />
        </div>
      </EditSection>
      <EditSection id="edit-identity" title="Identity" testId="edit-identity">
        <h3 className="mb-3 text-sm font-semibold text-ink-800">Your name</h3>
        <ProfileForm initial={{ username: profile.username, displayName: profile.displayName }} submitLabel="Save changes" onSaved={refresh} />
        <div className="mt-6 border-t border-hairline pt-5">
          <DetailsEditor parts="identity" />
        </div>
      </EditSection>
      <EditSection id="edit-creator" title="Creator information" testId="edit-creator">
        {creator ? (
          <>
            <p className="text-body text-ink-700">Your content topics, the kinds of posts you make, your background and perspective, and what you hope people take away.</p>
            <Link to="/app/settings/sharing" className={clsx(buttonClass('secondary', 'sm'), 'mt-3')} data-testid="edit-creator-link">
              Edit creator information
            </Link>
            <EditProfileBackgroundPrompt />
          </>
        ) : (
          <p className="text-body text-ink-700">Creator information can be added here once creator profiles open. For now, your bio and link above are what members see.</p>
        )}
      </EditSection>
      <EditSection id="edit-visibility" title="Visibility" testId="edit-visibility">
        {creator ? (
          <p className="text-body text-ink-700">
            Your topics and the kinds of posts you make stay private until you turn on <strong className="font-semibold">Show on my profile</strong> for each in{' '}
            <Link to="/app/settings/sharing" className="font-semibold text-brand-700 underline underline-offset-2">
              What you share
            </Link>
            . Your background and what you hope people take away are private for now.
          </p>
        ) : (
          <p className="text-body text-ink-700">Your name, username, picture, cover, bio and link are shown to members who can see your profile.</p>
        )}
        <p className="mt-3 text-body text-ink-600">
          Your interests and what matters to you are never shown on your profile; they are in{' '}
          <Link to={myInterests ? '/app/interests' : '/app/settings/discover'} className="font-semibold text-brand-700 underline underline-offset-2">
            {myInterests ? 'My Interests' : flow ? 'Make Splitpost yours' : 'Discover and interests'}
          </Link>
          . Sharing outside Splitpost, ad preferences and blocked members are in{' '}
          <Link to="/app/settings/privacy" className="font-semibold text-brand-700 underline underline-offset-2">
            Privacy, sharing and ads
          </Link>
          .
        </p>
      </EditSection>
    </>
  )
}

function EditSection({ id, title, testId, children }: { id: string; title: string; testId: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="mb-4" data-testid={testId}>
      <Card className="p-5">
        <h2 id={id} className="mb-4 font-display text-lg font-bold text-ink-900">
          {title}
        </h2>
        {children}
      </Card>
    </section>
  )
}

/** SP-MVP-EXT-001 (00o10): the later background prompt, once, now beside the creator information it leads to. */
function EditProfileBackgroundPrompt() {
  const api = useAppApi()
  const { profile } = useMyProfile()
  const mine = useLoad(async () => api.member(profile.username), [api, profile.username])
  if (!mine.data) return null
  return <BackgroundPrompt memberId={mine.data.id} postCount={mine.data.postCount} />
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
      {/* SP-PRODUCT-003 Package C: who may add their take on your posts (while reactions is on). */}
      <ReactionSettingPanel />
      {/* SP-PRODUCT-005C: "Keep reactions if you delete a post" (reaction_permanence only; nothing before the migration). */}
      <PermanenceSettingPanel />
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

/** The welcome screens, again (onboarding correction): from Help and Your account. A replay never changes the account's record. */
export function WelcomePage() {
  const navigate = useNavigate()
  return <WelcomeScreens replay onDone={() => navigate('/app/help')} />
}
