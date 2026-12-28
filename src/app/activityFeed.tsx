import { useCallback, useEffect, useId, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Link, useSearchParams } from 'react-router-dom'
import { SplitpostReactionIcon } from './reactionIcon'
import { ArrowLeft, AtSign, Bell, Heart, ImagePlus, MessageCircle, MessageSquareQuote, Repeat2, Reply, UserPlus, type LucideIcon } from 'lucide-react'
import { Card, EmptyState, PageHeader, buttonClass } from '../components/ui'
import { Message, Spinner } from '../public/auth/AuthUi'
import { messageFor, type ActivityFeedItem, type ActivityKind, type MemberSummary, type MyConversation, type NewPostActivityItem, type Post } from './api'
import { useAppApi } from './AppApiContext'
import { MemberAvatar, When, profilePath } from './components'
import { commentText } from './commentPhotos'
import { commentPath, useConversationsOn } from './conversations'
import { useDesignV2On, useDesignV3On } from './designV2'
import { useBack } from './navigation'
import './activityFeed.css'
import { V8ActivityHead, V8ActivityRow, useFollowingIds } from './v8/activityV8'
import { PhotoThumb } from './media'
import { VideoThumb } from './video'

/**
 * SP-PRODUCT-005F part 2 (activity_feed; founder decisions of Dec 18, 2026): Activity as one chronological feed,
 * opened through the bell. No tabs: Today, Yesterday and Earlier (the member's local time), similar notifications
 * grouped into one row, an unread dot per row (opening a row marks it read) and Mark all as read. A compact filter
 * narrows what is loaded. SP-PRODUCT-006A: Conversations are one of the filters (?filter=conversations; /app/messages
 * opens it), no longer a page of their own; the member's own history stays one quiet link away (/app/activity?view=mine). Read from app_activity_feed; when the server doesn't have it
 * (null), `legacy` (the tabbed Activity Centre) is shown instead.
 *
 * SP-PRODUCT-007H (Porcelain): two views only, All and Conversations; a conversation row shows its title, reply count,
 * last reply, thumbnail and newest replies where the server sends them, and opens at the newest unread comment.
 */

const PAGE = 30
const postPath = (postId: string) => `/app/post/${encodeURIComponent(postId)}`

/** A row's kind: a notification, or (v8, design_v3) a new post from someone the member follows. */
export type FeedKind = ActivityKind | 'post'
/** An item of the feed: a notification, or a new post (app_activity_new_posts). */
export type FeedItem = ActivityFeedItem | NewPostActivityItem

const KIND: Record<FeedKind, { icon: LucideIcon; text: string; many: string }> = {
  like: { icon: Heart, text: 'liked your post', many: 'liked your post' },
  comment: { icon: MessageCircle, text: 'commented on your post', many: 'commented on your post' },
  reply: { icon: Reply, text: 'replied to your comment', many: 'replied to your comment' },
  mention: { icon: AtSign, text: 'mentioned you', many: 'mentioned you' },
  take: { icon: MessageSquareQuote, text: 'reacted to your post', many: 'reacted to your post' },
  follow: { icon: UserPlus, text: 'started following you', many: 'followed you' },
  repost: { icon: Repeat2, text: 'reposted your post', many: 'reposted your post' },
  post: { icon: ImagePlus, text: 'posted', many: 'posted' },
}

/**
 * SP-PRODUCT-007H (Porcelain): Activity is one destination with two views, All and Conversations. The kind filters of
 * 006A (Mentions, Reactions, Comments and replies, Follows) are retired: their old addresses (?filter=mentions, ...)
 * open All, where every one of those notifications still shows.
 */
export type FeedFilter = 'all'
/** The kinds of notification each filter keeps (All only; Conversations, shown after All, is not a kind). */
export const FILTERS: Array<{ key: FeedFilter; label: string; kinds: ActivityKind[] | null }> = [{ key: 'all', label: 'All', kinds: null }]
/** What the page shows: a kind filter, or the conversations the member follows. */
export type ViewFilter = FeedFilter | 'conversations' | 'mine'

/** One row of the feed: one item, or similar items collapsed together (newest first). */
export type FeedRow = { id: string; kind: FeedKind; items: FeedItem[]; actors: MemberSummary[]; unread: boolean }
export type FeedDay = { key: 'today' | 'yesterday' | 'earlier'; label: string; rows: FeedRow[] }

/**
 * Likes, comments and reposts of the same post collapse into one row within a day group, and so do follows; mentions,
 * replies and reactions (each its own post) stay one row each, so each still opens exactly where it happened.
 */
function groupKey(i: FeedItem): string | null {
  if (i.kind === 'follow') return 'follow'
  if ((i.kind === 'like' || i.kind === 'comment' || i.kind === 'repost') && i.postId) return `${i.kind}:${i.postId}`
  return null
}

export function groupRows(items: FeedItem[]): FeedRow[] {
  const rows: FeedRow[] = []
  const byKey = new Map<string, FeedRow>()
  for (const i of items) {
    const g = groupKey(i)
    const existing = g ? byKey.get(g) : undefined
    if (existing) {
      existing.items.push(i)
      if (!existing.actors.some((a) => a.id === i.actor.id)) existing.actors.push(i.actor)
      existing.unread ||= i.unread
      continue
    }
    const row: FeedRow = { id: i.key, kind: i.kind, items: [i], actors: [i.actor], unread: i.unread }
    rows.push(row)
    if (g) byKey.set(g, row)
  }
  return rows
}

/**
 * design_v3: the notifications and the new posts as one list, newest first. Each is read in its own pages, so the list
 * stops where the first of them does: nothing shown now could be slipped above by a later page. `older`: which to read
 * next.
 */
export function mergeFeeds(items: FeedItem[], itemsMore: boolean, posts: FeedItem[], postsMore: boolean): { shown: FeedItem[]; older: { items: boolean; posts: boolean } } {
  const end = (list: FeedItem[], more: boolean) => (more && list.length > 0 ? Date.parse(list[list.length - 1].at) : Number.NEGATIVE_INFINITY)
  const a = end(items, itemsMore)
  const b = end(posts, postsMore)
  const cut = Math.max(a, b)
  const shown = posts.length === 0 ? items : [...items, ...posts].filter((x) => Date.parse(x.at) >= cut).sort((x, y) => Date.parse(y.at) - Date.parse(x.at))
  return { shown, older: { items: a !== Number.NEGATIVE_INFINITY && a === cut, posts: b !== Number.NEGATIVE_INFINITY && b === cut } }
}

/** Today (since local midnight), Yesterday, then Earlier, keeping the server's order; an empty group is left out. */
export function feedDays(items: FeedItem[], now: Date = new Date()): FeedDay[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime()
  const days: Array<{ key: FeedDay['key']; label: string; items: FeedItem[] }> = [
    { key: 'today', label: 'Today', items: [] },
    { key: 'yesterday', label: 'Yesterday', items: [] },
    { key: 'earlier', label: 'Earlier', items: [] },
  ]
  for (const i of items) {
    const t = new Date(i.at).getTime()
    days[t >= today ? 0 : t >= yesterday ? 1 : 2].items.push(i)
  }
  return days.filter((d) => d.items.length > 0).map((d) => ({ key: d.key, label: d.label, rows: groupRows(d.items) }))
}

/** "Ana", "Ana and Ben", "Ana and 3 others". */
export function actorsText(actors: MemberSummary[]): string {
  const [first, second] = actors
  if (actors.length === 1) return first.displayName
  if (actors.length === 2) return `${first.displayName} and ${second.displayName}`
  return `${first.displayName} and ${actors.length - 1} others`
}

/** Where a row opens: the post (a comment, reply or mention: its comment), or a follower's profile. */
export function rowPath(row: FeedRow): string | null {
  const i = row.items[0]
  // Grouped follows open the newest follower's profile.
  if (i.kind === 'follow') return profilePath(i.actor)
  if (!i.postId) return null
  return i.commentId ? commentPath(i.postId, i.commentId) : postPath(i.postId)
}

/** At most 99 shown. */
const countLabel = (n: number) => (n > 99 ? '99+' : String(n))

/** The filter in the address (?filter=), so Back and old links (/app/messages) land on the same view; unknown is All. */
export function filterFrom(value: string | null, conversations: boolean, mine = false): ViewFilter {
  if (value === 'conversations') return conversations ? 'conversations' : 'all'
  if (value === 'mine') return mine ? 'mine' : 'all'
  return FILTERS.some((f) => f.key === value) ? (value as FeedFilter) : 'all'
}

/** The conversations the member follows, newest activity first (a conversation without activity last), each post once. */
export function sortConversations(list: MyConversation[]): MyConversation[] {
  const t = (c: MyConversation) => (c.lastActivity ? new Date(c.lastActivity).getTime() : Number.NEGATIVE_INFINITY)
  const seen = new Set<string>()
  return [...list].sort((a, b) => t(b) - t(a)).filter((c) => (seen.has(c.postId) ? false : (seen.add(c.postId), true)))
}

/** Where a conversation row opens: its newest unread comment where the server names one, else the post's conversation. */
export function conversationPath(c: MyConversation): string {
  return c.newestUnreadId ? commentPath(c.postId, c.newestUnreadId) : postPath(c.postId)
}

/** A conversation's title: the first line of its post's text, else whose post it is. */
export function conversationTitle(c: MyConversation): string {
  const line = c.excerpt.split(/\r?\n/).find((l) => l.trim())?.trim()
  return line || `${c.author.displayName}'s post`
}

/** Every unread comment in the conversations shown (the Conversations chip's count). */
export const conversationsUnread = (list: MyConversation[] | null | undefined) => (list ?? []).reduce((n, c) => n + Math.max(0, c.unread), 0)

/**
 * /app/activity with activity_feed on. `legacy` when the server doesn't have the feed; `onOpened` once it loaded.
 *
 * SP-PRODUCT-006A (Signature, while design_v2 is on): a cobalt band with Back, the title and Mark all as read, then the
 * white sheet with compact filter chips (mint when chosen). With conversations on, a Conversations chip lists the
 * discussions the member follows (app_my_conversations, as the Conversations page did), newest first with their unread
 * counts, each opening the post and its replies. Without design_v2 the page is drawn as before (a select), with the
 * same Conversations view among its options.
 */
export function ActivityFeed({ legacy, onOpened, mineLink, mine, reactionMark = false }: { legacy: ReactNode; onOpened: () => void | Promise<void>; mineLink: string; /** design_v3: the member's own history, as the third tab. */ mine?: ReactNode; reactionMark?: boolean }) {
  const api = useAppApi()
  const id = useId()
  const signature = useDesignV2On()
  const conversationsOn = useConversationsOn()
  const back = useBack('/app')
  const [params, setParams] = useSearchParams()
  // design_v3: new posts by people the member follows or has in their Clique (app_activity_new_posts) are listed among
  // the notifications; left out entirely while the read answers null (not on this database, or switched off).
  const v3 = useDesignV3On()
  const [posts, setPosts] = useState<NewPostActivityItem[] | null | undefined>(undefined)
  const [postsMore, setPostsMore] = useState(false)
  const postsOn = v3 && Array.isArray(posts)
  const filter = filterFrom(params.get('filter'), conversationsOn, v3 && mine !== undefined)
  const setFilter = (f: ViewFilter) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (f === 'all') next.delete('filter')
        else next.set('filter', f)
        return next
      },
      { replace: true },
    )
  const [items, setItems] = useState<ActivityFeedItem[] | null | undefined>(undefined)
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [convs, setConvs] = useState<MyConversation[] | null | undefined>(undefined)
  const [convError, setConvError] = useState<unknown>(null)
  const load = useCallback(
    async (before: string | null) => {
      if (!api.activityFeed) return setItems(null)
      setBusy(true)
      try {
        const page = await api.activityFeed(before, PAGE)
        if (!page) return setItems(null)
        setItems((prev) => (before && prev ? [...prev, ...page.items.filter((x) => !prev.some((p) => p.key === x.key))] : page.items))
        setMore(page.items.length === PAGE)
        setError(null)
        if (!before) await onOpened()
      } catch (e) {
        setError(e)
        setItems((prev) => prev ?? [])
      } finally {
        setBusy(false)
      }
    },
    // onOpened is called once per first page; a new function from the parent must not read again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [api],
  )
  useEffect(() => {
    void load(null)
  }, [load])
  const loadPosts = useCallback(
    async (before: string | null) => {
      if (!api.activityNewPosts) return setPosts(null)
      try {
        const page = await api.activityNewPosts(before, PAGE)
        if (!page) return setPosts((prev) => (before ? prev : null))
        setPosts((prev) => (before && prev ? [...prev, ...page.items.filter((x) => !prev.some((p) => p.key === x.key))] : page.items))
        setPostsMore(page.items.length === PAGE)
      } catch {
        // Left out until the read has answered; a failed "more" keeps what was read.
        if (!before) setPosts(null)
      }
    },
    [api],
  )
  useEffect(() => {
    if (v3) void loadPosts(null)
  }, [v3, loadPosts])
  // The conversations are read once with the page (their count shows on the chip); at most 50, as the server allows.
  useEffect(() => {
    if (!conversationsOn) return
    let live = true
    const read = api.myConversations ? api.myConversations(50) : Promise.resolve(null)
    read.then(
      (c) => live && setConvs(c ? sortConversations(c) : null),
      (e) => live && (setConvError(e), setConvs(null)),
    )
    return () => {
      live = false
    }
  }, [api, conversationsOn])

  const [following, setFollowed] = useFollowingIds(v3 && !!items?.some((x) => x.kind === 'follow'))

  const setRead = (keys: Set<string> | null) => {
    setItems((prev) => prev && prev.map((x) => (x.unread && (keys === null || keys.has(x.key)) ? { ...x, unread: false } : x)))
    setPosts((prev) => prev && prev.map((x) => (x.unread && (keys === null || keys.has(x.key)) ? { ...x, unread: false } : x)))
  }

  const open = (row: FeedRow) => {
    const keys = row.items.filter((x) => x.unread).map((x) => x.key)
    if (keys.length === 0 || !api.markActivityRead) return
    setRead(new Set(keys))
    for (let n = 0; n < keys.length; n += 50) void api.markActivityRead(keys.slice(n, n + 50)).catch(() => undefined)
  }

  const markAll = async () => {
    if (!api.markAllActivityRead || !items) return
    const before = items
    // New posts are marked one by one (app_activity_new_posts items take markActivityRead).
    const postKeys = (posts ?? []).filter((x) => x.unread).map((x) => x.key)
    setRead(null)
    if (api.markActivityRead) for (let n = 0; n < postKeys.length; n += 50) void api.markActivityRead(postKeys.slice(n, n + 50)).catch(() => undefined)
    try {
      await api.markAllActivityRead()
    } catch (e) {
      setItems(before)
      setError(e)
    }
  }

  if (items === null) return <>{legacy}</>
  const choices: Array<{ key: ViewFilter; label: string }> = [
    FILTERS[0],
    ...(conversationsOn ? [{ key: 'conversations' as const, label: 'Conversations' }] : []),
  ]
  const { shown, older } = mergeFeeds(items ?? [], more, postsOn ? posts : [], postsOn && postsMore)
  const anyUnread = (!!items && items.some((x) => x.unread)) || (postsOn && posts.some((x) => x.unread))
  const days = feedDays(shown)
  const convUnread = conversationsUnread(convs)

  const markAllButton = (
    <button
      type="button"
      onClick={() => void markAll()}
      disabled={!anyUnread}
      data-testid="activity-mark-all"
      className={
        signature
          ? 'min-h-11 shrink-0 whitespace-nowrap rounded-full px-3 text-meta font-bold text-on-header transition-colors hover:bg-header-hover disabled:text-header-muted disabled:hover:bg-transparent focus-visible:outline focus-visible:outline-2 focus-visible:outline-header-focus motion-reduce:transition-none'
          : 'min-h-9 rounded-full px-3 text-meta font-semibold text-brand-700 hover:bg-brand-50 disabled:text-sp-muted disabled:hover:bg-transparent focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500'
      }
    >
      Mark all as read
    </button>
  )

  const body = (
    <div className="space-y-5">
      {filter === 'conversations' ? (
        <ConversationList list={convs} error={convError} signature={signature} />
      ) : (
        <>
          {error !== null && <Message tone="error">{messageFor(error)}</Message>}
          {items === undefined && <Spinner label="Loading notifications…" />}
          {items && shown.length === 0 && error === null && (
            <EmptyState
              icon={<Bell className="h-7 w-7" />}
              title="Nothing new yet"
              body="When someone likes, comments on, reposts or reacts to your posts, follows you or mentions you, you'll see it here." 
            />
          )}
          {days.map((d) => (
            <section key={d.key} aria-labelledby={`${id}-${d.key}`} data-testid={`activity-day-${d.key}`}>
              <h2 id={`${id}-${d.key}`} className={clsx('mb-2 px-1 text-meta font-bold uppercase tracking-[0.06em]', signature ? 'sp-act-heading' : 'text-sp-muted')}>
                {d.label}
              </h2>
              {signature ? (
                <ul aria-label={`Notifications, ${d.label.toLowerCase()}`} className="-mx-3 divide-y divide-hairline">
                  {d.rows.map((r) => (
                    <FeedRowItem key={r.id} row={r} onOpen={() => open(r)} reactionMark={reactionMark} signature />
                  ))}
                </ul>
              ) : (
                <Card className="overflow-hidden">
                  <ul aria-label={`Notifications, ${d.label.toLowerCase()}`} className="divide-y divide-hairline">
                    {d.rows.map((r) => (
                      <FeedRowItem key={r.id} row={r} onOpen={() => open(r)} reactionMark={reactionMark} />
                    ))}
                  </ul>
                </Card>
              )}
            </section>
          ))}
          {items && more && (
            <button type="button" disabled={busy} onClick={() => void load(items[items.length - 1].at)} className={buttonClass('secondary', 'sm')} data-testid="activity-load-more">
              {busy ? 'Loading…' : 'Show earlier'}
            </button>
          )}
        </>
      )}
      <p className="pt-1 text-center">
        <Link to={mineLink} className="inline-flex min-h-11 items-center text-meta font-semibold text-sp-muted hover:text-ink-900 hover:underline" data-testid="activity-your-activity">
          Your activity
        </Link>
      </p>
    </div>
  )

  if (v3) {
    const loadOlder = () => {
      if (older.items && items) void load(items[items.length - 1].at)
      if (older.posts && posts) void loadPosts(posts[posts.length - 1].at)
    }
    const tabs: Array<{ key: ViewFilter; label: string }> = [{ key: 'all', label: 'Notifications' }, ...choices.slice(1), ...(mine !== undefined ? [{ key: 'mine' as const, label: 'My Activity' }] : [])]
    return (
      <div className="v8a" data-testid="activity-feed" data-filter={filter} data-look="v8">
        <V8ActivityHead
          action={
            anyUnread &&
            filter === 'all' && (
              <button type="button" onClick={() => void markAll()} className="v8a-mark" data-testid="activity-mark-all">
                Mark all as read
              </button>
            )
          }
        />
        <div role="group" aria-label="Show" className="v8-seg v8a-tabs" data-testid="activity-filter">
          {tabs.map((f) => (
            <button key={f.key} type="button" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)} data-testid={`activity-filter-${f.key}`}>
              {f.label}
              {f.key === 'conversations' && convUnread > 0 && (
                <>
                  <span aria-hidden="true" className="v8a-count" data-testid="activity-conversations-count">
                    {countLabel(convUnread)}
                  </span>
                  <span className="sr-only">, {countLabel(convUnread)} unread</span>
                </>
              )}
            </button>
          ))}
        </div>
        {filter === 'mine' ? (
          mine
        ) : filter === 'conversations' ? (
          <ConversationList list={convs} error={convError} signature />
        ) : (
          <div className="space-y-6">
            {error !== null && <Message tone="error">{messageFor(error)}</Message>}
            {items === undefined && <Spinner label="Loading notifications…" />}
            {items && shown.length === 0 && error === null && (
              <EmptyState icon={<Bell className="h-7 w-7" />} title="Nothing new yet" body="When someone likes, comments on, reposts or reacts to your posts, follows you or mentions you, you'll see it here." />
            )}
            {items &&
              days.map((d) => (
                <section key={d.key} aria-labelledby={`${id}-${d.key}`} data-testid={`activity-day-${d.key}`}>
                  <h2 id={`${id}-${d.key}`} className="v8a-day">
                    {d.label}
                  </h2>
                  <ul className="v8a-list" aria-label={`Notifications, ${d.label.toLowerCase()}`}>
                    {d.rows.map((r) => (
                      <V8ActivityRow key={r.id} row={r} onOpen={() => open(r)} following={following} onFollowed={setFollowed} />
                    ))}
                  </ul>
                </section>
              ))}
            {items && (older.items || older.posts) && (
              <button type="button" disabled={busy} onClick={loadOlder} className={buttonClass('secondary', 'sm')} data-testid="activity-load-more">
                {busy ? 'Loading…' : 'Show earlier'}
              </button>
            )}
          </div>
        )}
      </div>
    )
  }

  if (!signature)
    return (
      <div data-testid="activity-feed" data-filter={filter}>
        <PageHeader title="Activity" />
        <div className="mb-4 flex items-center justify-between gap-3" data-testid="activity-feed-toolbar">
          <label className="relative inline-flex items-center">
            <span className="sr-only">Show</span>
            <select
              value={filter}
              onChange={(e) => setFilter(e.target.value as ViewFilter)}
              data-testid="activity-filter"
              className="h-9 appearance-none rounded-full border border-hairline bg-card py-0 pl-3.5 pr-8 text-meta font-semibold text-ink-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500"
            >
              {choices.map((f) => (
                <option key={f.key} value={f.key}>
                  {f.key === 'conversations' && convUnread > 0 ? `${f.label} (${countLabel(convUnread)} unread)` : f.label}
                </option>
              ))}
            </select>
            <svg aria-hidden="true" viewBox="0 0 12 12" className="pointer-events-none absolute right-3 size-3 text-sp-muted">
              <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </label>
          {markAllButton}
        </div>
        {body}
      </div>
    )

  return (
    <div data-testid="activity-feed" data-filter={filter} data-look="signature">
      {/* SP-PRODUCT-007 Porcelain (founder amendment, Dec 23, second review: the approved Activity mockup): the app's own
          header stays as the first row (badge, points and bar, the bell); this second row is Back, the full Activity
          title and Mark all as read; the filters follow on the sheet. SP-PRODUCT-007 Cobalt (Dec 23, final): the band
          continues the cobalt header, so Back, the title and Mark all as read are the header's white (7.9:1, the
          disabled action white at 80%, 5.3:1) with a white focus ring, in both themes; the title never truncates. */}
      <div data-sig-band="" className="sp-act-band -mx-3 -mt-3 px-3 pb-[30px] pt-2 sm:rounded-t-[24px]" data-testid="activity-band">
        <div className="flex min-h-14 items-center gap-1" data-testid="activity-title-row">
          <button
            type="button"
            onClick={back}
            aria-label="Back"
            title="Back"
            data-testid="activity-back"
            className="-ml-1 grid size-11 shrink-0 place-items-center rounded-full text-on-header transition-colors hover:bg-header-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-header-focus motion-reduce:transition-none"
          >
            <ArrowLeft className="size-[22px]" strokeWidth={2} aria-hidden="true" />
          </button>
          <h1 className="m-0 min-w-0 flex-1 font-display text-title-lg font-extrabold leading-tight tracking-[-0.02em] text-on-header" data-testid="activity-title">
            Activity
          </h1>
          {markAllButton}
        </div>
      </div>
      <div className="sp-act-sheet relative -mx-3 -mt-[18px] min-h-[60vh] rounded-t-[20px] px-3 pb-6 pt-4">
        <div
          role="group"
          aria-label="Show"
          data-testid="activity-filter"
          className="-mx-3 mb-4 flex gap-2 overflow-x-auto px-3 pb-1 [scrollbar-width:none] sm:flex-wrap sm:overflow-visible [&::-webkit-scrollbar]:hidden"
        >
          {choices.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={filter === f.key}
              onClick={() => setFilter(f.key)}
              data-testid={`activity-filter-${f.key}`}
              className="sp-act-chip inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-meta font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 motion-reduce:transition-none"
            >
              {f.label}
              {f.key === 'conversations' && convUnread > 0 && (
                <>
                  <span aria-hidden="true" className="sp-act-count min-w-5 rounded-full px-1.5 text-center text-caption font-bold leading-5" data-testid="activity-conversations-count">
                    {countLabel(convUnread)}
                  </span>
                  <span className="sr-only">, {countLabel(convUnread)} unread</span>
                </>
              )}
            </button>
          ))}
        </div>
        {body}
      </div>
    </div>
  )
}

/**
 * The Conversations view: every conversation the member follows, newest first. SP-PRODUCT-007H (Porcelain): each row
 * shows the post's title (the first line of its text), how many replies and when the last one came, the post's
 * thumbnail, and its newest one or two replies, and opens at the newest unread comment. Those fields come from
 * app_my_conversations' additive v2 answer; a server without them (member Production today) gives the title, the time
 * and the unread count, and the row opens the post, as before.
 */
function ConversationList({ list, error, signature }: { list: MyConversation[] | null | undefined; error: unknown; signature: boolean }) {
  if (error !== null) return <Message tone="error">{messageFor(error)}</Message>
  if (list === undefined) return <Spinner label="Loading conversations…" />
  if (!list || list.length === 0)
    return (
      <EmptyState
        icon={<MessageCircle className="h-7 w-7" />}
        title="No conversations yet"
        body="Conversations you start or join, on your posts and others', appear here with their unread replies."
      />
    )
  const rows = (
    <ul aria-label="Your conversations" data-testid="activity-conversations" className={clsx('divide-y divide-hairline', signature && '-mx-3')}>
      {list.map((c) => {
        const media = c.media && (c.media.kind === 'photo' || c.media.kind === 'video') ? c.media : null
        const replies = c.latestReplies ?? []
        return (
          <li key={c.postId} data-testid="activity-conversation" data-unread={c.unread > 0 ? 'true' : 'false'}>
            <Link
              to={conversationPath(c)}
              data-testid="activity-conversation-link"
              className={clsx(
                'grid w-full gap-2 px-4 py-3 text-left transition-colors hover:bg-ink-50 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-500 motion-reduce:transition-none',
                c.unread > 0 && (signature ? 'sp-act-unread' : 'bg-brand-50/60'),
              )}
            >
              <span className="flex items-start gap-3">
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 block font-display text-body font-extrabold leading-snug text-ink-900" data-testid="activity-conversation-title">
                    {conversationTitle(c)}
                  </span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-caption text-sp-muted" data-testid="activity-conversation-meta">
                    <span className="truncate">{c.author.displayName}</span>
                    {c.replyCount !== undefined && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1" data-testid="activity-conversation-replies">
                          <MessageCircle className="size-3.5" aria-hidden="true" />
                          {c.replyCount === 1 ? '1 reply' : `${countLabel(c.replyCount)} replies`}
                        </span>
                      </>
                    )}
                    {c.lastActivity && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span data-testid="activity-conversation-last">
                          Last reply <When iso={c.lastActivity} />
                        </span>
                      </>
                    )}
                  </span>
                </span>
                {media && (
                  <span className="relative block size-14 shrink-0 overflow-hidden rounded-lg bg-ink-100" aria-hidden="true" data-testid="activity-conversation-thumb">
                    {media.kind === 'photo' ? <PhotoThumb post={{ id: c.postId, media } as Post} /> : <VideoThumb post={{ id: c.postId, media } as Post} />}
                  </span>
                )}
                {c.unread > 0 ? (
                  <>
                    <span aria-hidden="true" data-testid="activity-conversation-unread" className={clsx('shrink-0 rounded-full px-2 text-center text-caption font-bold leading-6', signature ? 'sp-act-count min-w-6' : 'min-w-6 bg-brand-600 text-white')}>
                      {countLabel(c.unread)}
                    </span>
                    <span className="sr-only">, {c.unread === 1 ? '1 unread reply' : `${countLabel(c.unread)} unread replies`}</span>
                  </>
                ) : (
                  <span aria-hidden="true" className="w-6 shrink-0" />
                )}
              </span>
              {replies.length > 0 && (
                <span className="grid gap-1" data-testid="activity-conversation-latest">
                  {replies.map((r) => (
                    <span key={r.id} className="flex items-start gap-2 text-meta text-ink-700" data-testid="activity-conversation-reply">
                      <span aria-hidden="true" className="shrink-0">
                        <MemberAvatar member={r.author} size={20} />
                      </span>
                      <span className="line-clamp-2 min-w-0 break-words">
                        <b className="font-semibold text-ink-900">{r.author.displayName}:</b> {commentText(r.body)}
                      </span>
                    </span>
                  ))}
                </span>
              )}
            </Link>
          </li>
        )
      })}
    </ul>
  )
  return signature ? rows : <Card className="overflow-hidden">{rows}</Card>
}

/**
 * The avatar column of a row (defect fix, Dec 18, 2026: initials were clipped by the next avatar and by the kind
 * badge). The column is always 40px tall: one actor fills it; a group shows up to three smaller avatars along its top,
 * each overlapping the one before by only `overlap` px (plus its card-coloured ring), which stays inside the avatar's
 * own padding around its initials. The kind badge sits outside the corner (`badgeOutset` px past the column's bottom
 * right), below the group's avatars and past the single avatar's initials, so it never covers a letter. Kept in sync
 * with the Tailwind classes below (static strings, so the classes are generated).
 */
export const AVATAR_STACK = {
  single: 40,
  many: 28,
  column: 40,
  overlap: 4,
  ring: 2,
  offsetClass: '-ml-1',
  badge: 20,
  badgeOutset: 8,
  badgeClass: '-bottom-2 -right-2',
} as const

function FeedRowItem({ row, onOpen, reactionMark, signature = false }: { row: FeedRow; onOpen: () => void; reactionMark: boolean; signature?: boolean }) {
  const k = KIND[row.kind]
  // With reaction_identity on (read once by the page), a reaction row carries the Splitpost reaction mark, the same
  // one as the action row.
  const mark = reactionMark && row.kind === 'take'
  const to = rowPath(row)
  const newest = row.items[0]
  const media = row.items.find((x) => x.media && x.postId && (x.media.kind === 'photo' || x.media.kind === 'video'))
  const verb = row.actors.length > 1 ? k.many : k.text
  const inner = (
    <>
      <span className="relative flex h-10 shrink-0 items-start" aria-hidden="true" data-testid="activity-avatars">
        {row.actors.slice(0, 3).map((a, n) => (
          <MemberAvatar
            key={a.id}
            member={a}
            size={row.actors.length > 1 ? AVATAR_STACK.many : AVATAR_STACK.single}
            className={clsx(n > 0 && AVATAR_STACK.offsetClass, 'rounded-full ring-2 ring-card')}
          />
        ))}
        <span
          className={clsx('absolute grid size-5 place-items-center rounded-full bg-card text-brand-700 ring-2 ring-card', AVATAR_STACK.badgeClass)}
          data-testid="activity-kind-icon"
          data-kind={row.kind}
        >
          {mark ? <SplitpostReactionIcon className="size-3.5" /> : <k.icon className="size-3.5" />}
        </span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-body text-ink-900">
          <b className="font-semibold">{actorsText(row.actors)}</b> {verb}
        </span>
        {row.items.length === 1 && (newest.excerpt || (newest.excerpt === '' && (row.kind === 'comment' || row.kind === 'reply'))) && <span className="mt-0.5 line-clamp-2 block text-meta text-ink-600">{commentText(newest.excerpt)}</span>}
        <span className="mt-0.5 block text-caption text-sp-muted">
          <When iso={newest.at} />
        </span>
      </span>
      {media && (
        <span className="relative block size-12 shrink-0 overflow-hidden rounded-lg bg-ink-100" aria-hidden="true" data-testid="activity-thumb">
          {media.media!.kind === 'photo' ? (
            <PhotoThumb post={{ id: media.postId, media: media.media } as Post} />
          ) : (
            <VideoThumb post={{ id: media.postId, media: media.media } as Post} />
          )}
        </span>
      )}
      <span className="flex w-2.5 shrink-0 items-center self-center">
        {row.unread && <span className={clsx('size-2.5 rounded-full', signature ? 'sp-act-dot' : 'bg-brand-600')} data-testid="activity-unread-dot" aria-hidden="true" />}
      </span>
      {row.unread && <span className="sr-only">, Unread</span>}
    </>
  )
  const cls = clsx(
    'flex w-full gap-3 px-4 py-3 text-left transition-colors hover:bg-ink-50 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-500',
    row.unread && (signature ? 'sp-act-unread' : 'bg-brand-50/60'),
  )
  return (
    <li data-testid="activity-row" data-kind={row.kind} data-unread={row.unread ? 'true' : 'false'} data-count={row.items.length}>
      {to ? (
        <Link to={to} onClick={onOpen} className={cls}>
          {inner}
        </Link>
      ) : (
        <button type="button" onClick={onOpen} className={cls}>
          {inner}
        </button>
      )}
    </li>
  )
}
