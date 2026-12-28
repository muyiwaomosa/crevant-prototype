import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import clsx from 'clsx'
import { Link, NavLink, Navigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Bell, Bookmark, Heart, MessageCircle, MessagesSquare, MessageSquareQuote, Repeat2, Reply, AtSign, UserPlus, Sparkles } from 'lucide-react'
import { Card, EmptyState, PageHeader, buttonClass } from '../components/ui'
import { Message, Spinner } from '../public/auth/AuthUi'
import { messageFor, type ActivityItem, type ActivitySummary, type MyActivityItem, type MyConversation } from './api'
import { useAppApi } from './AppApiContext'
import { useConnection, useBackgroundRefresh } from './connection'
import { MemberAvatarLink, MemberLink, When, profilePath } from './components'
import { PhotoOnlyLabel, commentText } from './commentPhotos'
import { useDesignV2On, useDesignV3On } from './designV2'
import { commentPath, useConversationsOn } from './conversations'
import { ActivityFeed, type FeedRow } from './activityFeed'
import { V8ActivityHead, V8ActivityRow, useFollowingIds } from './v8/activityV8'
import { useFeaturesState } from './onboarding'
import { useBack } from './navigation'
import { SplitpostReactionIcon, useReactionIdentityOn } from './reactionIcon'

/**
 * SP-PRODUCT-003 v3.1 Package E: the Activity Centre. While activity_centre is on (and the server has Package E), a
 * bell in the header opens three tabs: Notifications (what others did that concerns you, and a reward summary),
 * Conversations (the discussions you follow, unread replies first, and your recent comments) and My Activity (your own
 * comments, takes, reposts, likes and saves). Read from what is already recorded; the bell's count is read with the
 * members area's existing 60 second background refresh. No notification is sent anywhere.
 */

/** The Activity Centre is on and the server has it. */
export function useActivityCentreOn(): boolean {
  const f = useFeaturesState()
  return f?.activityCentre === true && f?.activityCentreAvailable === true
}

const postPath = (postId: string) => `/app/post/${encodeURIComponent(postId)}`
/** At most 99 shown; the server counts up to 100. */
const countLabel = (n: number) => (n > 99 ? '99+' : String(n))

// Opening Notifications clears the bell's count at once, both parts: since 20270127500000 the server counts unread
// replies only since Notifications was last opened, so the next read agrees (each bell keeps its own count: nothing is
// kept between accounts in a tab).
type Update = (s: ActivitySummary | null) => ActivitySummary | null
const listeners = new Set<(u: Update) => void>()
function publish(u: Update) {
  for (const l of listeners) l(u)
}

/** SP-PRODUCT-005F (activity_feed): the unified feed replaces the tabs, on top of the Activity Centre. */
export function useActivityFeedOn(): boolean {
  const f = useFeaturesState()
  return f?.activityCentre === true && f?.activityCentreAvailable === true && f?.activityFeed === true
}

/**
 * With the feed and conversations on, Conversations is a filter of Activity (SP-PRODUCT-006A); /app/messages, its own
 * page before, now opens Activity with that filter chosen.
 */
export const CONVERSATIONS_PATH = '/app/activity?filter=conversations'

/**
 * The bell's one count (SP-PRODUCT-006A): what is new in Activity, each thing once. `fresh` counts the notifications
 * since Activity was last opened (comments on the member's posts, replies to them and mentions included);
 * `unreadReplies` counts, since then, only the unread comments in followed conversations on other members' posts that
 * no notification lists (the server leaves out what `fresh` already counts). `conversationsUnread` is deliberately not
 * added: it counts every unread comment in every followed conversation, which overlaps both parts; it is shown on the
 * Conversations filter instead. The header's bell uses this (activity.tsx ActivityBell); nothing else may sum the parts.
 */
export function unreadTotal(summary: ActivitySummary | null | undefined): number {
  if (!summary) return 0
  return Math.max(0, summary.fresh) + Math.max(0, summary.unreadReplies)
}

/**
 * SP-PRODUCT-007H (Porcelain): where the header has the bell alone (design_v2: no separate Conversations icon), Activity
 * is the one destination for conversations too, so the bell also counts the conversations still unread, each thing once:
 *   - with the server's conversations_beyond (the v2 summary): the notifications since Activity was opened, plus every
 *     unread comment in followed conversations that no notification since then lists. Exact; nothing counted twice.
 *   - without it (member Production and Staging before that migration): the larger of today's bell (unreadTotal) and the
 *     conversations' unread count. Both are parts of the same set, so the larger never counts anything twice; it can only
 *     be lower than the exact count, never higher.
 *   - a server without conversations_unread: exactly today's bell.
 * Where the separate Conversations icon is still in the header (MessagesLink), the bell stays unreadTotal.
 */
export function bellTotal(summary: ActivitySummary | null | undefined, merged: boolean): number {
  if (!summary) return 0
  const base = unreadTotal(summary)
  if (!merged) return base
  if (typeof summary.conversationsBeyond === 'number') return Math.max(0, summary.fresh) + Math.max(0, summary.conversationsBeyond)
  if (typeof summary.conversationsUnread === 'number') return Math.max(base, summary.conversationsUnread)
  return base
}

/** Fired when a conversation was marked read, so the bell reads its count again at once (conversations.tsx). */
export const CONVERSATION_READ_EVENT = 'splitpost:conversation-read'

/** With the feed on, conversations are reached as Activity's Conversations filter (the old /app/messages still works). */
export function useMessagesOn(): boolean {
  const feed = useActivityFeedOn()
  const conversations = useConversationsOn()
  return feed && conversations
}

/** The bell in the header: a link to the Activity Centre with what is new since Notifications was last opened. */
export function ActivityBell({ className }: { className?: (a: { isActive: boolean }) => string }) {
  const api = useAppApi()
  const on = useActivityCentreOn()
  // SP-PRODUCT-007H: the Signature/Porcelain header (design_v2) has no separate Conversations icon.
  const merged = useDesignV2On()
  const [summary, setSummary] = useState<ActivitySummary | null>(null)
  useEffect(() => {
    listeners.add(setSummary)
    return () => void listeners.delete(setSummary)
  }, [])
  const read = useCallback(async () => {
    if (!on || !api.activitySummary) return
    try {
      const next = await api.activitySummary()
      setSummary(next)
    } catch {
      // A failed read keeps what was known.
    }
  }, [api, on])
  useEffect(() => {
    void read()
  }, [read])
  useEffect(() => {
    if (!merged) return
    const again = () => void read()
    window.addEventListener(CONVERSATION_READ_EVENT, again)
    return () => window.removeEventListener(CONVERSATION_READ_EVENT, again)
  }, [merged, read])
  useBackgroundRefresh(read)
  if (!on) return null
  const total = bellTotal(summary, merged)
  const label = total > 0 ? `Activity, ${countLabel(total)} new` : 'Activity'
  return (
    <NavLink to="/app/activity" aria-label={label} title="Activity" data-testid="header-activity" className={className}>
      <span className="relative">
        <Bell aria-hidden="true" />
        {total > 0 && (
          <span
            aria-hidden="true"
            data-testid="activity-badge"
            // SP-PRODUCT-007 Cobalt: a white dot with cobalt figures (7.6:1), ringed in the band's cobalt, in both themes
            // and whether or not conversations are merged into it (a cobalt dot would vanish on the cobalt band).
            className="absolute -right-2 -top-1.5 h-[18px] min-w-[18px] rounded-full border-2 border-surface-header bg-on-header px-1 text-center text-micro font-bold leading-[14px] text-accent"
          >
            {countLabel(total)}
          </span>
        )}
      </span>
    </NavLink>
  )
}

type Tab = 'notifications' | 'conversations' | 'mine'
const TABS: Array<{ key: Tab; label: string }> = [
  { key: 'notifications', label: 'Notifications' },
  { key: 'conversations', label: 'Conversations' },
  { key: 'mine', label: 'My Activity' },
]

/**
 * /app/activity. Not found while the Activity Centre is off. With activity_feed on (SP-PRODUCT-005F), one feed and no
 * tabs (the tabs again if the server doesn't have the feed); ?view=mine is the member's own history.
 */
export function ActivityPage({ fallback }: { fallback: ReactNode }) {
  const on = useActivityCentreOn()
  const feed = useActivityFeedOn()
  const features = useFeaturesState()
  const known = features !== undefined
  // Read here, once the switches are known, so every row draws with the right mark from the start.
  const reactionMark = features?.reactionIdentity === true
  const [params] = useSearchParams()
  const v3 = useDesignV3On()
  const api = useAppApi()
  if (!known) return <Spinner label="Loading…" />
  if (!on) return <>{fallback}</>
  const initial: Tab = params.get('filter') === 'conversations' ? 'conversations' : 'notifications'
  if (!feed) return <ActivityTabs initial={initial} />
  if (params.get('view') === 'mine') return v3 ? <Navigate to="/app/activity?filter=mine" replace /> : <YourActivityPage />
  const opened = async () => {
    if (!api.markActivitySeen) return
    await api.markActivitySeen().catch(() => undefined)
    publish((s) => (s ? { ...s, fresh: 0, unreadReplies: 0 } : s))
  }
  return <ActivityFeed legacy={<ActivityTabs initial={initial} />} onOpened={opened} mineLink="/app/activity?view=mine" mine={v3 ? <MyActivity /> : undefined} reactionMark={reactionMark} />
}

/** SP-PRODUCT-005F: the member's own history, one quiet link from the feed. */
function YourActivityPage() {
  // v8.3 Back: back to the Activity Centre entry it was opened from (its filter and place kept), not a new entry on top
  // (which made a second Back return here). Opened directly, the Activity Centre; a modified click is the browser's.
  const back = useBack('/app/activity')
  return (
    <>
      <Link
        to="/app/activity"
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
          e.preventDefault()
          back()
        }}
        className="mb-3 inline-flex min-h-9 items-center gap-1.5 rounded-full text-meta font-semibold text-sp-muted hover:text-ink-900" data-testid="your-activity-back">
        <ArrowLeft className="size-4" aria-hidden="true" /> Activity
      </Link>
      <PageHeader title="Your activity" subtitle="Your comments, reactions, reposts, likes and saves." />
      <MyActivity />
    </>
  )
}

/**
 * /app/messages (activity_feed and conversations on). SP-PRODUCT-006A: Conversations live in Activity, so the old
 * address opens Activity with the Conversations filter chosen (replacing the entry, so Back skips it). Not found while
 * off, as before.
 */
export function MessagesPage({ fallback }: { fallback: ReactNode }) {
  const on = useMessagesOn()
  const known = useFeaturesState() !== undefined
  if (!known) return <Spinner label="Loading…" />
  if (!on) return <>{fallback}</>
  return <Navigate to={CONVERSATIONS_PATH} replace />
}

/**
 * The message icon beside the bell (activity_feed and conversations on), opening Activity's Conversations filter
 * (SP-PRODUCT-006A; the Signature header leaves it out). Since 20270129400000 its count is the server's
 * conversations_unread: every unread comment in the conversations the member follows, as Conversations shows them, which
 * opening Activity does not clear (reading a conversation does). A server without that field gives the bell's unread
 * replies, which opening Activity clears, as before.
 */
export function MessagesLink({ className }: { className?: (a: { isActive: boolean }) => string }) {
  const api = useAppApi()
  const on = useMessagesOn()
  const [unread, setUnread] = useState(0)
  // Whether the last answer carried conversations_unread: then opening Activity leaves the count alone.
  const own = useRef(false)
  useEffect(() => {
    const l: (u: Update) => void = (u) => {
      if (own.current) return
      setUnread((n) => u({ fresh: 0, unreadReplies: n })?.unreadReplies ?? n)
    }
    listeners.add(l)
    return () => void listeners.delete(l)
  }, [])
  const read = useCallback(async () => {
    if (!on || !api.activitySummary) return
    try {
      const next = await api.activitySummary()
      own.current = typeof next?.conversationsUnread === 'number'
      setUnread(next?.conversationsUnread ?? next?.unreadReplies ?? 0)
    } catch {
      // A failed read keeps what was known.
    }
  }, [api, on])
  useEffect(() => {
    void read()
  }, [read])
  useBackgroundRefresh(read)
  if (!on) return null
  const label = unread > 0 ? `Conversations, ${countLabel(unread)} unread` : 'Conversations'
  return (
    <NavLink to={CONVERSATIONS_PATH} aria-label={label} title="Conversations" data-testid="header-messages" className={className}>
      <span className="relative">
        <MessagesSquare aria-hidden="true" />
        {unread > 0 && (
          <span
            aria-hidden="true"
            data-testid="messages-badge"
            className="absolute -right-2 -top-1.5 h-[18px] min-w-[18px] rounded-full border-2 border-surface-header bg-on-header px-1 text-center text-micro font-bold leading-[14px] text-accent"
          >
            {countLabel(unread)}
          </span>
        )}
      </span>
    </NavLink>
  )
}

/** The three tabs of the Activity Centre (Package E), as before the feed. */
function ActivityTabs({ initial = 'notifications' }: { initial?: Tab }) {
  const [tab, setTab] = useState<Tab>(initial)
  const v3 = useDesignV3On()
  const id = useId()
  const buttons = useRef<Record<string, HTMLButtonElement | null>>({})
  const move = (e: KeyboardEvent) => {
    const i = TABS.findIndex((t) => t.key === tab)
    const next = e.key === 'ArrowRight' ? (i + 1) % TABS.length : e.key === 'ArrowLeft' ? (i + TABS.length - 1) % TABS.length : -1
    if (next < 0) return
    e.preventDefault()
    setTab(TABS[next].key)
    buttons.current[TABS[next].key]?.focus()
  }
  return (
    <div className={v3 ? 'v8a' : 'contents'}>
{v3 ? <V8ActivityHead /> : <PageHeader title="Activity" subtitle="What's happening around your posts and conversations, and what you've done." />}
      <div role="tablist" aria-label="Activity" className={v3 ? 'v8-seg v8a-tabs' : 'mb-4 flex gap-1 rounded-full bg-ink-100 p-1'} data-testid="activity-tabs" data-tab={tab} onKeyDown={move}>
        {TABS.map((t) => (
          <button
            key={t.key}
            ref={(el) => void (buttons.current[t.key] = el)}
            type="button"
            role="tab"
            id={`${id}-${t.key}`}
            aria-selected={tab === t.key}
            aria-controls={`${id}-${t.key}-panel`}
            tabIndex={tab === t.key ? 0 : -1}
            onClick={() => setTab(t.key)}
            data-testid={`activity-tab-${t.key}`}
            className={v3 ? undefined : clsx(
              'flex h-10 min-w-0 flex-1 items-center justify-center whitespace-nowrap rounded-full px-2 text-sm font-semibold transition sm:px-3',
              tab === t.key ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-500 hover:text-ink-800',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${id}-${tab}-panel`} aria-labelledby={`${id}-${tab}`} data-testid={`activity-panel-${tab}`}>
        {tab === 'notifications' && <Notifications />}
        {tab === 'conversations' && <Conversations />}
        {tab === 'mine' && <MyActivity />}
      </div>
    </div>
  )
}

const KIND: Record<ActivityItem['kind'], { icon: typeof Heart; text: string }> = {
  like: { icon: Heart, text: 'liked your post' },
  comment: { icon: MessageCircle, text: 'commented on your post' },
  reply: { icon: Reply, text: 'replied to your comment' },
  mention: { icon: AtSign, text: 'mentioned you' },
  take: { icon: MessageSquareQuote, text: 'reacted to your post' },
  follow: { icon: UserPlus, text: 'started following you' },
  repost: { icon: Repeat2, text: 'reposted your post' },
}

function itemPath(i: ActivityItem): string | null {
  if (i.kind === 'follow') return profilePath(i.actor)
  if (!i.postId) return null
  return i.commentId ? commentPath(i.postId, i.commentId) : postPath(i.postId)
}

/** Pages of 30, loaded on request; the first read marks Notifications seen (the bell's count starts again). */
function Notifications() {
  const api = useAppApi()
  const v2 = useDesignV2On()
  const v3 = useDesignV3On()
  const id = useId()
  const [items, setItems] = useState<ActivityItem[] | null | undefined>(undefined)
  const [following, setFollowed] = useFollowingIds(v3 && !!items?.some((x) => x.kind === 'follow'))
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const load = useCallback(
    async (before: string | null) => {
      if (!api.activity) return setItems(null)
      setBusy(true)
      try {
        const page = await api.activity(before, 30)
        if (!page) return setItems(null)
        setItems((prev) => (before && prev ? [...prev, ...page.items] : page.items))
        setMore(page.items.length === 30)
        setError(null)
        if (!before && api.markActivitySeen) {
          await api.markActivitySeen().catch(() => undefined)
          publish((s) => (s ? { ...s, fresh: 0, unreadReplies: 0 } : s))
        }
      } catch (e) {
        setError(e)
        setItems((prev) => prev ?? [])
      } finally {
        setBusy(false)
      }
    },
    [api],
  )
  useEffect(() => {
    void load(null)
  }, [load])
  return (
    <div className="space-y-3">
      {!v3 && <RewardSummary />}
      {error !== null && <Message tone="error">{messageFor(error)}</Message>}
      {items === undefined && <Spinner label="Loading notifications…" />}
      {items === null && <EmptyState icon={<Bell className="h-7 w-7" />} title="No notifications" body="Notifications aren't available yet." />}
      {items && items.length === 0 && error === null && (
        <EmptyState icon={<Bell className="h-7 w-7" />} title="Nothing new yet" body="When someone likes, comments on, reposts or reacts to your posts, follows you or mentions you, you'll see it here." />
      )}
      {items && items.length > 0 && !v2 && (
        <Card className="divide-y divide-hairline">
          <ul aria-label="Notifications">
            {items.map((i) => (
              <NotificationRow key={rowKey(i)} item={i} />
            ))}
          </ul>
        </Card>
      )}
      {/* SP-PRODUCT-004 (Activity concept, design_v2): Today, then Earlier, each with the person's picture. */}
      {items && items.length > 0 && v2 &&
        groupByDay(items).map((g) => (
          <section key={g.label} aria-labelledby={`${id}-${g.key}`} data-testid={`activity-group-${g.key}`}>
            <h2 id={`${id}-${g.key}`} className={v3 ? 'v8a-day' : "mb-2 px-1 text-meta font-bold uppercase tracking-[0.06em] text-sp-muted"}>
              {g.label}
            </h2>
            {v3 ? (
              <ul className="v8a-list" aria-label={`Notifications, ${g.label.toLowerCase()}`}>
                {g.items.map((i) => (
                  <V8ActivityRow key={rowKey(i)} row={asRow(i)} following={following} onFollowed={setFollowed} />
                ))}
              </ul>
            ) : (
            <Card className="divide-y divide-hairline">
              <ul aria-label={`Notifications, ${g.label.toLowerCase()}`}>
                {g.items.map((i) => (
                  <NotificationRow key={rowKey(i)} item={i} withPicture />
                ))}
              </ul>
            </Card>
            )}
          </section>
        ))}
      {items && more && (
        <button type="button" disabled={busy} onClick={() => void load(items[items.length - 1].at)} className={buttonClass('secondary', 'sm')}>
          {busy ? 'Loading…' : 'Show earlier'}
        </button>
      )}
    </div>
  )
}

/** Today's Connection Points from the existing points activity (the same 60 second refresh); nothing while it is not shown. No money figure. */
/** One notification as a row of the feed (design_v3 draws both the same). */
const asRow = (i: ActivityItem): FeedRow => ({ id: rowKey(i), kind: i.kind, items: [{ ...i, key: rowKey(i), unread: i.isNew, media: null }], actors: [i.actor], unread: i.isNew })
const rowKey = (i: ActivityItem) => `${i.kind}-${i.actor.id}-${i.at}-${i.commentId ?? i.postId ?? ''}`

/** One notification: who, what (linked to where it happened), when. With design_v2, their picture with the kind's icon on it. */
function NotificationRow({ item: i, withPicture = false }: { item: ActivityItem; withPicture?: boolean }) {
  const k = KIND[i.kind]
  // SP-PRODUCT-005B (reaction_identity): a reaction carries the branded Splitpost reaction mark, as everywhere else.
  const mark = useReactionIdentityOn() && i.kind === 'take'
  const to = itemPath(i)
  return (
    <li data-testid="activity-item" data-kind={i.kind} className="flex gap-3 px-4 py-3">
      {withPicture ? (
        <span className="relative h-fit shrink-0">
          <MemberAvatarLink member={i.actor} size={40} />
          <span aria-hidden="true" className="absolute -bottom-1 -right-1 grid size-5 place-items-center rounded-full bg-card text-brand-700 ring-2 ring-card">
            {mark ? <SplitpostReactionIcon className="size-3.5" /> : <k.icon className="size-3.5" />}
          </span>
        </span>
      ) : mark ? (
        <SplitpostReactionIcon className="mt-0.5 size-5" />
      ) : (
        <k.icon className="mt-0.5 size-5 shrink-0 text-brand-700" aria-hidden="true" />
      )}
      <div className="min-w-0 flex-1">
        <p className="text-body text-ink-900">
          <MemberLink member={i.actor} className="font-semibold" /> {to ? <Link to={to} className="hover:underline">{k.text}</Link> : k.text}
          {i.isNew && <span className="ml-2 rounded-full bg-brand-100 px-2 py-0.5 text-caption font-bold text-brand-800">New</span>}
        </p>
        {(i.excerpt || (i.excerpt === '' && (i.kind === 'comment' || i.kind === 'reply'))) && <p className="mt-0.5 line-clamp-2 text-meta text-ink-600">{commentText(i.excerpt)}</p>}
        <p className="mt-0.5 text-caption text-sp-muted">
          <When iso={i.at} />
        </p>
      </div>
    </li>
  )
}

/** Today (since local midnight), then Earlier, keeping the server's order inside each; an empty group is left out. */
export function groupByDay(items: ActivityItem[], now: Date = new Date()): Array<{ key: 'today' | 'earlier'; label: string; items: ActivityItem[] }> {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const today = items.filter((i) => new Date(i.at).getTime() >= midnight)
  const earlier = items.filter((i) => new Date(i.at).getTime() < midnight)
  return [
    { key: 'today' as const, label: 'Today', items: today },
    { key: 'earlier' as const, label: 'Earlier', items: earlier },
  ].filter((g) => g.items.length > 0)
}

function RewardSummary() {
  const loyalty = useConnection()?.loyalty
  if (!loyalty || loyalty.today === null) return null
  return (
    <Link to="/app/split" data-testid="activity-reward-summary" className="block">
      <Card className="flex items-center gap-3 px-4 py-3">
        <Sparkles className="size-5 shrink-0 text-brand-700" aria-hidden="true" />
        <p className="text-body text-ink-900">
          {loyalty.today > 0 ? (
            <>
              You earned <b>{loyalty.today}</b> Connection {loyalty.today === 1 ? 'Point' : 'Points'} today.
            </>
          ) : (
            <>No Connection Points earned yet today.</>
          )}{' '}
          <span className="text-meta text-sp-muted">See My Split</span>
        </p>
      </Card>
    </Link>
  )
}

/** The discussions the member follows, unread first, and their recent comments. */
function Conversations() {
  const api = useAppApi()
  const [list, setList] = useState<MyConversation[] | null | undefined>(undefined)
  const [recent, setRecent] = useState<MyActivityItem[] | null>(null)
  const [error, setError] = useState<unknown>(null)
  useEffect(() => {
    let live = true
    Promise.all([
      api.myConversations ? api.myConversations(20) : Promise.resolve(null),
      api.myActivity ? api.myActivity(null, 30).then((a) => (a ? a.filter((x) => x.kind === 'comment').slice(0, 5) : null)) : Promise.resolve(null),
    ]).then(
      ([c, r]) => {
        if (!live) return
        setList(c ? [...c].sort((a, b) => Number(b.unread > 0) - Number(a.unread > 0)) : null)
        setRecent(r)
      },
      (e) => live && (setError(e), setList(null)),
    )
    return () => {
      live = false
    }
  }, [api])
  return (
    <div className="space-y-4">
      {error !== null && <Message tone="error">{messageFor(error)}</Message>}
      {list === undefined && <Spinner label="Loading conversations…" />}
      {list !== undefined && (!list || list.length === 0) && error === null && (
        <EmptyState
          icon={<MessageCircle className="h-7 w-7" />}
          title="No conversations yet"
          body="Conversations you start or join, on your posts and others', appear here with their unread replies."
        />
      )}
      {list && list.length > 0 && (
        <section aria-label="Your conversations">
          <h2 className="mb-2 text-meta font-bold uppercase tracking-wide text-sp-muted">Discussions you follow</h2>
          <Card className="divide-y divide-hairline">
            <ul>
              {list.map((c) => (
                <li key={c.postId} data-testid="activity-conversation" className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-meta text-sp-muted">
                      <MemberLink member={c.author} className="font-semibold" />
                      {c.lastActivity && (
                        <>
                          {' · '}
                          <When iso={c.lastActivity} />
                        </>
                      )}
                    </p>
                    <p className="line-clamp-2 text-body text-ink-900">{c.excerpt}</p>
                  </div>
                  <Link to={postPath(c.postId)} className={buttonClass(c.unread > 0 ? 'primary' : 'secondary', 'sm')} data-testid="activity-continue">
                    {c.unread > 0 ? `${countLabel(c.unread)} unread` : 'Continue'}
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      )}
      {recent && recent.length > 0 && (
        <section aria-label="Your recent comments">
          <h2 className="mb-2 text-meta font-bold uppercase tracking-wide text-sp-muted">Your recent comments</h2>
          <Card className="divide-y divide-hairline">
            <ul>
              {recent.map((r) => (
                <li key={`${r.commentId}`} className="px-4 py-3">
                  <Link to={r.commentId ? commentPath(r.postId, r.commentId) : postPath(r.postId)} className="block hover:underline">
                    <p className="line-clamp-2 text-body text-ink-900">{commentText(r.excerpt)}</p>
                  </Link>
                  <p className="mt-0.5 text-caption text-sp-muted">
                    On {r.author.displayName}'s post · <When iso={r.at} />
                  </p>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      )}
    </div>
  )
}

const MINE: Record<MyActivityItem['kind'], { icon: typeof Heart; text: string }> = {
  comment: { icon: MessageCircle, text: 'You commented on' },
  take: { icon: MessageSquareQuote, text: 'You reacted to' },
  repost: { icon: Repeat2, text: 'You reposted' },
  like: { icon: Heart, text: 'You liked' },
  save: { icon: Bookmark, text: 'You saved' },
}

/** The member's own history, pages of 30. */
function MyActivity() {
  const api = useAppApi()
  const identity = useReactionIdentityOn()
  const [items, setItems] = useState<MyActivityItem[] | null | undefined>(undefined)
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const load = useCallback(
    async (before: string | null) => {
      if (!api.myActivity) return setItems(null)
      setBusy(true)
      try {
        const page = await api.myActivity(before, 30)
        if (!page) return setItems(null)
        setItems((prev) => (before && prev ? [...prev, ...page] : page))
        setMore(page.length === 30)
        setError(null)
      } catch (e) {
        setError(e)
        setItems((prev) => prev ?? [])
      } finally {
        setBusy(false)
      }
    },
    [api],
  )
  useEffect(() => {
    void load(null)
  }, [load])
  return (
    <div className="space-y-3">
      {error !== null && <Message tone="error">{messageFor(error)}</Message>}
      {items === undefined && <Spinner label="Loading your activity…" />}
      {items !== undefined && (!items || items.length === 0) && error === null && (
        <EmptyState icon={<Heart className="h-7 w-7" />} title="Nothing here yet" body="Your comments, reactions, reposts, likes and saves will appear here." />
      )}
      {items && items.length > 0 && (
        <Card className="divide-y divide-hairline">
          <ul aria-label="Your activity">
            {items.map((i) => {
              const k = MINE[i.kind]
              return (
                <li key={`${i.kind}-${i.postId}-${i.commentId ?? ''}-${i.at}`} data-testid="my-activity-item" data-kind={i.kind} className="flex gap-3 px-4 py-3">
                  {identity && i.kind === 'take' ? <SplitpostReactionIcon className="mt-0.5 size-5" /> : <k.icon className="mt-0.5 size-5 shrink-0 text-brand-700" aria-hidden="true" />}
                  <div className="min-w-0 flex-1">
                    <p className="text-body text-ink-900">
                      {k.text}{' '}
                      <Link to={i.commentId ? commentPath(i.postId, i.commentId) : postPath(i.postId)} className="font-semibold hover:underline">
                        {i.author.displayName}'s post
                      </Link>
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-meta text-ink-600">{i.kind === 'comment' && i.excerpt === '' ? <PhotoOnlyLabel /> : (i.excerpt ?? i.postExcerpt)}</p>
                    <p className="mt-0.5 text-caption text-sp-muted">
                      <When iso={i.at} />
                    </p>
                  </div>
                </li>
              )
            })}
          </ul>
        </Card>
      )}
      {items && more && (
        <button type="button" disabled={busy} onClick={() => void load(items[items.length - 1].at)} className={buttonClass('secondary', 'sm')}>
          {busy ? 'Loading…' : 'Show earlier'}
        </button>
      )}
    </div>
  )
}
