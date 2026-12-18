import { useCallback, useEffect, useId, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Link } from 'react-router-dom'
import { SplitpostReactionIcon } from './reactionIcon'
import { AtSign, Bell, Heart, MessageCircle, MessageSquareQuote, Repeat2, Reply, UserPlus, type LucideIcon } from 'lucide-react'
import { Card, EmptyState, PageHeader, buttonClass } from '../components/ui'
import { Message, Spinner } from '../public/auth/AuthUi'
import { messageFor, type ActivityFeedItem, type ActivityKind, type MemberSummary, type Post } from './api'
import { useAppApi } from './AppApiContext'
import { MemberAvatar, When, profilePath } from './components'
import { commentPath } from './conversations'
import { PhotoThumb } from './media'
import { VideoThumb } from './video'

/**
 * SP-PRODUCT-005F part 2 (activity_feed; founder decisions of Dec 18, 2026): Activity as one chronological feed,
 * opened through the bell. No tabs: Today, Yesterday and Earlier (the member's local time), similar notifications
 * grouped into one row, an unread dot per row (opening a row marks it read) and Mark all as read. A compact filter
 * narrows what is loaded. Conversations have their own icon in the header (/app/messages); the member's own history
 * stays one quiet link away (/app/activity?view=mine). Read from app_activity_feed; when the server doesn't have it
 * (null), `legacy` (the tabbed Activity Centre) is shown instead.
 */

const PAGE = 30
const postPath = (postId: string) => `/app/post/${encodeURIComponent(postId)}`

const KIND: Record<ActivityKind, { icon: LucideIcon; text: string; many: string }> = {
  like: { icon: Heart, text: 'liked your post', many: 'liked your post' },
  comment: { icon: MessageCircle, text: 'commented on your post', many: 'commented on your post' },
  reply: { icon: Reply, text: 'replied to your comment', many: 'replied to your comment' },
  mention: { icon: AtSign, text: 'mentioned you', many: 'mentioned you' },
  take: { icon: MessageSquareQuote, text: 'reacted to your post', many: 'reacted to your post' },
  follow: { icon: UserPlus, text: 'started following you', many: 'followed you' },
  repost: { icon: Repeat2, text: 'reposted your post', many: 'reposted your post' },
}

export type FeedFilter = 'all' | 'mentions' | 'comments' | 'reactions' | 'follows'
export const FILTERS: Array<{ key: FeedFilter; label: string; kinds: ActivityKind[] | null }> = [
  { key: 'all', label: 'All', kinds: null },
  { key: 'mentions', label: 'Mentions', kinds: ['mention'] },
  { key: 'comments', label: 'Comments and replies', kinds: ['comment', 'reply'] },
  { key: 'reactions', label: 'Reactions', kinds: ['take'] },
  { key: 'follows', label: 'Follows', kinds: ['follow'] },
]

/** One row of the feed: one item, or similar items collapsed together (newest first). */
export type FeedRow = { id: string; kind: ActivityKind; items: ActivityFeedItem[]; actors: MemberSummary[]; unread: boolean }
export type FeedDay = { key: 'today' | 'yesterday' | 'earlier'; label: string; rows: FeedRow[] }

/**
 * Likes, comments and reposts of the same post collapse into one row within a day group, and so do follows; mentions,
 * replies and reactions (each its own post) stay one row each, so each still opens exactly where it happened.
 */
function groupKey(i: ActivityFeedItem): string | null {
  if (i.kind === 'follow') return 'follow'
  if ((i.kind === 'like' || i.kind === 'comment' || i.kind === 'repost') && i.postId) return `${i.kind}:${i.postId}`
  return null
}

export function groupRows(items: ActivityFeedItem[]): FeedRow[] {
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

/** Today (since local midnight), Yesterday, then Earlier, keeping the server's order; an empty group is left out. */
export function feedDays(items: ActivityFeedItem[], now: Date = new Date()): FeedDay[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime()
  const days: Array<{ key: FeedDay['key']; label: string; items: ActivityFeedItem[] }> = [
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

/** /app/activity with activity_feed on. `legacy` when the server doesn't have the feed; `onOpened` once it loaded. */
export function ActivityFeed({ legacy, onOpened, mineLink, reactionMark = false }: { legacy: ReactNode; onOpened: () => void | Promise<void>; mineLink: string; reactionMark?: boolean }) {
  const api = useAppApi()
  const id = useId()
  const [items, setItems] = useState<ActivityFeedItem[] | null | undefined>(undefined)
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [filter, setFilter] = useState<FeedFilter>('all')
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

  const setRead = (keys: Set<string> | null) =>
    setItems((prev) => prev && prev.map((x) => (x.unread && (keys === null || keys.has(x.key)) ? { ...x, unread: false } : x)))

  const open = (row: FeedRow) => {
    const keys = row.items.filter((x) => x.unread).map((x) => x.key)
    if (keys.length === 0 || !api.markActivityRead) return
    setRead(new Set(keys))
    for (let n = 0; n < keys.length; n += 50) void api.markActivityRead(keys.slice(n, n + 50)).catch(() => undefined)
  }

  const markAll = async () => {
    if (!api.markAllActivityRead || !items) return
    const before = items
    setRead(null)
    try {
      await api.markAllActivityRead()
    } catch (e) {
      setItems(before)
      setError(e)
    }
  }

  if (items === null) return <>{legacy}</>
  const kinds = FILTERS.find((f) => f.key === filter)?.kinds ?? null
  const shown = items ? (kinds ? items.filter((x) => kinds.includes(x.kind)) : items) : []
  const anyUnread = !!items && items.some((x) => x.unread)
  const days = feedDays(shown)
  return (
    <div data-testid="activity-feed">
      <PageHeader title="Activity" />
      <div className="mb-4 flex items-center justify-between gap-3" data-testid="activity-feed-toolbar">
        <label className="relative inline-flex items-center">
          <span className="sr-only">Show</span>
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value as FeedFilter)}
            data-testid="activity-filter"
            className="h-9 appearance-none rounded-full border border-hairline bg-card py-0 pl-3.5 pr-8 text-meta font-semibold text-ink-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500"
          >
            {FILTERS.map((f) => (
              <option key={f.key} value={f.key}>
                {f.label}
              </option>
            ))}
          </select>
          <svg aria-hidden="true" viewBox="0 0 12 12" className="pointer-events-none absolute right-3 size-3 text-sp-muted">
            <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </label>
        <button
          type="button"
          onClick={() => void markAll()}
          disabled={!anyUnread}
          data-testid="activity-mark-all"
          className="min-h-9 rounded-full px-3 text-meta font-semibold text-brand-700 hover:bg-brand-50 disabled:text-sp-muted disabled:hover:bg-transparent focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500"
        >
          Mark all as read
        </button>
      </div>
      <div className="space-y-5">
        {error !== null && <Message tone="error">{messageFor(error)}</Message>}
        {items === undefined && <Spinner label="Loading notifications…" />}
        {items && shown.length === 0 && error === null && (
          <EmptyState
            icon={<Bell className="h-7 w-7" />}
            title={filter === 'all' ? 'Nothing new yet' : 'Nothing here yet'}
            body={
              filter === 'all'
                ? "When someone likes, comments on, reposts or reacts to your posts, follows you or mentions you, you'll see it here."
                : 'Nothing of this kind in what has loaded so far.'
            }
          />
        )}
        {days.map((d) => (
          <section key={d.key} aria-labelledby={`${id}-${d.key}`} data-testid={`activity-day-${d.key}`}>
            <h2 id={`${id}-${d.key}`} className="mb-2 px-1 text-meta font-bold uppercase tracking-[0.06em] text-sp-muted">
              {d.label}
            </h2>
            <Card className="overflow-hidden">
              <ul aria-label={`Notifications, ${d.label.toLowerCase()}`} className="divide-y divide-hairline">
                {d.rows.map((r) => (
                  <FeedRowItem key={r.id} row={r} onOpen={() => open(r)} reactionMark={reactionMark} />
                ))}
              </ul>
            </Card>
          </section>
        ))}
        {items && more && (
          <button type="button" disabled={busy} onClick={() => void load(items[items.length - 1].at)} className={buttonClass('secondary', 'sm')} data-testid="activity-load-more">
            {busy ? 'Loading…' : 'Show earlier'}
          </button>
        )}
        <p className="pt-1 text-center">
          <Link to={mineLink} className="text-meta font-semibold text-sp-muted hover:text-ink-900 hover:underline" data-testid="activity-your-activity">
            Your activity
          </Link>
        </p>
      </div>
    </div>
  )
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

function FeedRowItem({ row, onOpen, reactionMark }: { row: FeedRow; onOpen: () => void; reactionMark: boolean }) {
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
        {row.items.length === 1 && newest.excerpt && <span className="mt-0.5 line-clamp-2 block text-meta text-ink-600">{newest.excerpt}</span>}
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
        {row.unread && <span className="size-2.5 rounded-full bg-brand-600" data-testid="activity-unread-dot" aria-hidden="true" />}
      </span>
      {row.unread && <span className="sr-only">, Unread</span>}
    </>
  )
  const cls = clsx(
    'flex w-full gap-3 px-4 py-3 text-left transition-colors hover:bg-ink-50 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-500',
    row.unread && 'bg-brand-50/60',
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
