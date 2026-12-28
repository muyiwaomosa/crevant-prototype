// @vitest-environment jsdom
// SP-PRODUCT-005F part 2 (activity_feed; founder decisions, Dec 18, 2026): one chronological Activity feed, no tabs,
// Today / Yesterday / Earlier, similar notifications grouped, unread dots, Mark all as read, a compact filter, and
// conversations behind their own header icon. With the switch off (or the server without the feed), Activity is as before.
// SP-PRODUCT-006A: Conversations become a filter of Activity (/app/messages opens it), and with design_v2 the page takes
// the Signature look (a cobalt band, filter chips with aria-pressed); the bell keeps one count (unreadTotal).
// SP-PRODUCT-007H (Porcelain): two views only, All and Conversations (the kind filters are retired and their old
// addresses open All); conversation rows carry the v2 fields where sent; the one bell adds unread conversations
// without counting anything twice (bellTotal) where the header has no Conversations icon (design_v2).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import type { ActivityFeedItem, ActivityFeedPage, AppApi, Features } from './api'
import { AppApiProvider } from './AppApiContext'
import { ActivityBell, ActivityPage, MessagesLink, MessagesPage, bellTotal, unreadTotal } from './activity'
import { conversationPath, conversationTitle, conversationsUnread, feedDays, filterFrom, groupRows, mergeFeeds, sortConversations } from './activityFeed'

const NOW = new Date('2026-12-18T15:00:00')
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const ana = { id: 'a1', username: 'ana', displayName: 'Ana Ruiz' }
const ben = { id: 'b1', username: 'ben', displayName: 'Ben Ode' }
const cy = { id: 'c1', username: 'cy', displayName: 'Cy Lee' }
const dee = { id: 'd1', username: 'dee', displayName: 'Dee Moss' }
const local = (s: string) => new Date(s).toISOString()
let n = 0
const it_ = (over: Partial<ActivityFeedItem>): ActivityFeedItem => ({
  key: `k${++n}`,
  kind: 'like',
  at: local('2026-12-18T14:00:00'),
  actor: ana,
  postId: 'p1',
  commentId: null,
  excerpt: null,
  unread: false,
  media: null,
  ...over,
})

const ON: Partial<Features> = { activityCentre: true, activityCentreAvailable: true, activityFeed: true }

function Where() {
  const l = useLocation()
  return <p data-testid="where">{l.pathname + l.search}</p>
}

function show(f: Partial<Features>, over: Partial<AppApi>, node: ReactNode = <ActivityPage fallback={<p>Not found</p>} />, at = '/app/activity') {
  const base: Partial<AppApi> = {
    features: vi.fn(async () => ({ ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true, ...f }) as Features),
    activity: vi.fn(async () => ({ seenAt: null, items: [] })),
    markActivitySeen: vi.fn(async () => undefined),
    activitySummary: vi.fn(async () => ({ fresh: 0, unreadReplies: 0 })),
    myActivity: vi.fn(async () => []),
    myConversations: vi.fn(async () => []),
    ...over,
  }
  const api = new Proxy(base, { get: (t, k: string) => (k in t ? t[k as keyof AppApi] : async () => null) }) as AppApi
  return render(
    <MemoryRouter initialEntries={[at]}>
      <AppApiProvider api={api}>
        <Routes>
          <Route path="/app/activity" element={node} />
          <Route path="/app/messages" element={node} />
          <Route path="*" element={<Where />} />
        </Routes>
      </AppApiProvider>
    </MemoryRouter>,
  )
}
const feed = (items: ActivityFeedItem[]) => vi.fn(async (): Promise<ActivityFeedPage> => ({ readThrough: null, items }))

function Location() {
  const l = useLocation()
  return <p data-testid="location">{l.pathname + l.search}</p>
}

/** The real routes: /app/activity and /app/messages as MemberRoutes has them, with the current address shown. */
function showRoutes(f: Partial<Features>, over: Partial<AppApi>, at: string) {
  const base: Partial<AppApi> = {
    features: vi.fn(async () => ({ ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true, ...f }) as Features),
    activity: vi.fn(async () => ({ seenAt: null, items: [] })),
    markActivitySeen: vi.fn(async () => undefined),
    activitySummary: vi.fn(async () => ({ fresh: 0, unreadReplies: 0 })),
    myActivity: vi.fn(async () => []),
    myConversations: vi.fn(async () => []),
    ...over,
  }
  const api = new Proxy(base, { get: (t, k: string) => (k in t ? t[k as keyof AppApi] : async () => null) }) as AppApi
  return render(
    <MemoryRouter initialEntries={[at]}>
      <AppApiProvider api={api}>
        <Routes>
          <Route path="/app/activity" element={<ActivityPage fallback={<p>Not found</p>} />} />
          <Route path="/app/messages" element={<MessagesPage fallback={<p>Not found</p>} />} />
          <Route path="*" element={<Where />} />
        </Routes>
        <Location />
      </AppApiProvider>
    </MemoryRouter>,
  )
}

describe('helpers', () => {
  it('feedDays: Today, Yesterday and Earlier at local midnights; an empty group is left out', () => {
    const a = it_({ at: local('2026-12-18T00:05:00') })
    const b = it_({ at: local('2026-12-17T23:55:00'), postId: 'p2' })
    const c = it_({ at: local('2026-12-17T00:00:00'), postId: 'p3' })
    const d = it_({ at: local('2026-12-16T23:59:00'), postId: 'p4' })
    expect(feedDays([a, b, c, d], NOW).map((g) => [g.label, g.rows.length])).toEqual([['Today', 1], ['Yesterday', 2], ['Earlier', 1]])
    expect(feedDays([d], NOW).map((g) => g.key)).toEqual(['earlier'])
  })

  it('groupRows: same kind on the same post collapses (unread if any is), follows group, mentions and replies stay apart', () => {
    const rows = groupRows([
      it_({ actor: ana, unread: false }),
      it_({ kind: 'follow', postId: null, actor: ben }),
      it_({ actor: ben, unread: true }),
      it_({ actor: cy }),
      it_({ kind: 'mention', actor: ana, commentId: 'c1' }),
      it_({ kind: 'mention', actor: ben, commentId: 'c2' }),
      it_({ kind: 'like', postId: 'p9', actor: dee }),
      it_({ kind: 'follow', postId: null, actor: cy }),
    ])
    expect(rows.map((r) => [r.kind, r.items.length])).toEqual([['like', 3], ['follow', 2], ['mention', 1], ['mention', 1], ['like', 1]])
    expect(rows[0].unread).toBe(true)
    expect(rows[0].actors.map((a) => a.id)).toEqual(['a1', 'b1', 'c1'])
  })
})

describe('switch off: Activity as before', () => {
  it('activity_feed off: the three tabs, and the feed is never read', async () => {
    const activityFeed = vi.fn()
    show({ activityCentre: true, activityCentreAvailable: true }, { activityFeed })
    expect(await screen.findByTestId('activity-tabs')).toBeTruthy()
    expect(activityFeed).not.toHaveBeenCalled()
    expect(screen.queryByTestId('activity-feed')).toBeNull()
  })

  it('activity_centre off: not found even with activity_feed on', async () => {
    show({ activityFeed: true }, { activityFeed: feed([]) })
    expect(await screen.findByText('Not found')).toBeTruthy()
  })

  it('feed on but the server has no feed (null): the tabs again', async () => {
    show(ON, { activityFeed: vi.fn(async () => null) })
    expect(await screen.findByTestId('activity-tabs')).toBeTruthy()
    expect(screen.queryByTestId('activity-feed')).toBeNull()
  })
})

describe('switch on: one feed', () => {
  it('no tabs; Today, Yesterday and Earlier in order; opening marks Activity seen (the bell clears) as before', async () => {
    const markActivitySeen = vi.fn(async () => undefined)
    const activityFeed = feed([
      it_({ kind: 'follow', postId: null }),
      it_({ at: local('2026-12-17T09:00:00'), kind: 'repost' }),
      it_({ at: local('2026-12-01T09:00:00'), kind: 'comment', commentId: 'c1' }),
    ])
    show(ON, { activityFeed, markActivitySeen })
    const t = await screen.findByTestId('activity-day-today')
    const y = screen.getByTestId('activity-day-yesterday')
    const e = screen.getByTestId('activity-day-earlier')
    expect(screen.queryByRole('tablist')).toBeNull()
    expect(screen.queryByRole('tab')).toBeNull()
    expect(within(t).getByRole('heading', { name: 'Today' })).toBeTruthy()
    expect(within(y).getByRole('heading', { name: 'Yesterday' })).toBeTruthy()
    expect(within(e).getByRole('heading', { name: 'Earlier' })).toBeTruthy()
    expect(t.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(y.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(activityFeed).toHaveBeenCalledWith(null, 30)
    await waitFor(() => expect(markActivitySeen).toHaveBeenCalledTimes(1))
  })

  it('groups similar notifications into one row with words for everyone, and a distinct icon per kind', async () => {
    show(ON, {
      activityFeed: feed([
        it_({ actor: ana }),
        it_({ actor: ben }),
        it_({ actor: cy }),
        it_({ actor: dee }),
        it_({ kind: 'follow', postId: null, actor: ana }),
        it_({ kind: 'follow', postId: null, actor: ben }),
        it_({ kind: 'take', postId: 't1', actor: cy }),
      ]),
    })
    const rows = await screen.findAllByTestId('activity-row')
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining('Ana Ruiz and 3 others liked your post'),
      expect.stringContaining('Ana Ruiz and Ben Ode followed you'),
      expect.stringContaining('Cy Lee reacted to your post'),
    ])
    expect(rows.map((r) => within(r).getByTestId('activity-kind-icon').getAttribute('data-kind'))).toEqual(['like', 'follow', 'take'])
    // reaction_identity off: no Splitpost reaction mark anywhere in the feed.
    expect(screen.queryByTestId('splitpost-reaction-icon')).toBeNull()
  })

  it('with reaction_identity on, a reaction row carries the Splitpost reaction mark and other rows do not', async () => {
    show({ ...ON, reactionIdentity: true }, {
      activityFeed: feed([it_({ actor: ana }), it_({ kind: 'take', postId: 't1', actor: cy })]),
    })
    const rows = await screen.findAllByTestId('activity-row')
    expect(rows).toHaveLength(2)
    expect(within(rows[0]).queryByTestId('splitpost-reaction-icon')).toBeNull()
    expect(within(rows[1]).getByTestId('activity-kind-icon').contains(within(rows[1]).getByTestId('splitpost-reaction-icon'))).toBe(true)
  })

  it('avatar stack: initials are never covered by the next avatar or by the kind badge (single and grouped rows)', async () => {
    show(ON, {
      activityFeed: feed([
        it_({ actor: { id: 'p1', username: 'priya', displayName: 'Priya Shah' } }),
        it_({ actor: { id: 'n1', username: 'noah', displayName: 'Noah Kim' } }),
        it_({ kind: 'follow', postId: null, actor: { id: 'm1', username: 'am', displayName: 'Ada Moss' } }),
      ]),
    })
    const rows = await screen.findAllByTestId('activity-row')
    expect(rows).toHaveLength(2)
    // Tailwind spacing: one step is 4px; "-ml-1" is 4px of overlap, "-bottom-2" 8px past the edge.
    const step = (cls: string, prefix: string) => {
      const m = cls.split(/\s+/).find((c) => c.startsWith(prefix))
      expect(m, `${prefix} in "${cls}"`).toBeTruthy()
      return Number(m!.slice(prefix.length)) * 4
    }
    const fontOf = (size: number) => Math.max(10, Math.round(size * 0.36))
    // Two initials at about 0.7em each, cap height about 0.75em, centred in the avatar.
    const letters = (size: number) => ({ right: (size + 1.4 * fontOf(size)) / 2, bottom: (size + 0.75 * fontOf(size)) / 2 })
    const RING = 2
    for (const row of rows) {
      const column = within(row).getByTestId('activity-avatars')
      expect(column.className).toContain('h-10')
      const column_px = 40
      const avatars = Array.from(column.querySelectorAll<HTMLElement>('[data-avatar]'))
      const size = parseInt(avatars[0].style.width, 10)
      const badge = within(row).getByTestId('activity-kind-icon')
      const outset = step(badge.className, '-bottom-')
      expect(step(badge.className, '-right-')).toBe(outset)
      const badgeSize = step(badge.className, 'size-')
      // The badge (with its ring) starts here, from the column's top left, on both axes.
      const badgeStart = column_px + outset - badgeSize - RING
      if (avatars.length === 1) {
        expect(size).toBe(40)
        expect(letters(size).bottom).toBeLessThanOrEqual(badgeStart)
      } else {
        expect(avatars).toHaveLength(2)
        for (const a of avatars) expect(parseInt(a.style.width, 10)).toBe(size)
        const overlap = step(avatars[1].className, '-ml-')
        // The next avatar (and its ring) starts after the first avatar's initials end.
        expect(letters(size).right).toBeLessThanOrEqual(size - overlap - RING)
        // The badge sits below the group's avatars' initials.
        expect(letters(size).bottom).toBeLessThanOrEqual(badgeStart)
        expect(avatars.map((a) => a.textContent)).toEqual(['PS', 'NK'])
      }
    }
  })

  it('an unread row has a dot and says so; opening it marks all its keys read', async () => {
    const markActivityRead = vi.fn(async () => undefined)
    const a = it_({ actor: ana, unread: true })
    const b = it_({ actor: ben, unread: true })
    const c = it_({ actor: cy, unread: false })
    show(ON, { activityFeed: feed([a, b, c, it_({ kind: 'mention', commentId: 'm1' })]), markActivityRead })
    const [row] = await screen.findAllByTestId('activity-row')
    expect(within(row).getByTestId('activity-unread-dot')).toBeTruthy()
    const link = within(row).getByRole('link')
    expect(link.textContent).toContain('Unread')
    fireEvent.click(link)
    expect(markActivityRead).toHaveBeenCalledWith([a.key, b.key])
    expect(await screen.findByTestId('where')).toBeTruthy()
  })

  it('opening a read row writes nothing', async () => {
    const markActivityRead = vi.fn(async () => undefined)
    show(ON, { activityFeed: feed([it_({})]), markActivityRead })
    fireEvent.click(within((await screen.findAllByTestId('activity-row'))[0]).getByRole('link'))
    expect(markActivityRead).not.toHaveBeenCalled()
  })

  it('opens where it happened: the post, the comment, the reaction, the follower', async () => {
    show(ON, {
      activityFeed: feed([
        it_({ kind: 'like', postId: 'p1' }),
        it_({ kind: 'reply', postId: 'p2', commentId: 'c2' }),
        it_({ kind: 'mention', postId: 'p3', commentId: 'c3' }),
        it_({ kind: 'take', postId: 't4' }),
        it_({ kind: 'follow', postId: null, actor: ben }),
      ]),
    })
    const rows = await screen.findAllByTestId('activity-row')
    expect(rows.map((r) => within(r).getByRole('link').getAttribute('href'))).toEqual([
      '/app/post/p1',
      '/app/post/p2?comment=c2',
      '/app/post/p3?comment=c3',
      '/app/post/t4',
      '/app/u/ben',
    ])
  })

  it('Mark all as read clears the dots at once; disabled when nothing is unread', async () => {
    let done: () => void = () => undefined
    const markAllActivityRead = vi.fn(() => new Promise<void>((r) => (done = r)))
    show(ON, { activityFeed: feed([it_({ unread: true }), it_({ kind: 'follow', postId: null, unread: true })]), markAllActivityRead })
    const button = await screen.findByRole('button', { name: 'Mark all as read' })
    expect(await screen.findAllByTestId('activity-unread-dot')).toHaveLength(2)
    expect((button as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(button)
    expect(markAllActivityRead).toHaveBeenCalledTimes(1)
    expect(screen.queryAllByTestId('activity-unread-dot')).toHaveLength(0)
    expect((button as HTMLButtonElement).disabled).toBe(true)
    done()
  })

  it('Mark all as read is disabled with nothing unread', async () => {
    show(ON, { activityFeed: feed([it_({})]) })
    await screen.findAllByTestId('activity-row')
    expect((screen.getByRole('button', { name: 'Mark all as read' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('007H: the one filter is All (and Conversations with conversations on): every kind shows, the retired kind filters are gone', async () => {
    show(ON, {
      activityFeed: feed([
        it_({ kind: 'like' }),
        it_({ kind: 'mention', commentId: 'm1' }),
        it_({ kind: 'comment', postId: 'p5', commentId: 'c5' }),
        it_({ kind: 'reply', postId: 'p6', commentId: 'c6' }),
        it_({ kind: 'take', postId: 't7' }),
        it_({ kind: 'follow', postId: null }),
      ]),
    })
    const select = (await screen.findByRole('combobox', { name: 'Show' })) as HTMLSelectElement
    expect(select.value).toBe('all')
    // The filter draws before the feed has loaded: wait for the rows themselves.
    expect(await screen.findAllByTestId('activity-row')).toHaveLength(6)
    const kinds = () => screen.queryAllByTestId('activity-row').map((r) => r.getAttribute('data-kind'))
    expect(kinds()).toEqual(['like', 'mention', 'comment', 'reply', 'take', 'follow'])
    expect(Array.from(select.options).map((o) => o.value)).toEqual(['all'])
    expect(Array.from(select.options).map((o) => o.textContent)).not.toContain('Mentions')
  })

  it('007H: an old kind filter address (?filter=mentions, comments, reactions, follows) opens All with every item', async () => {
    for (const old of ['mentions', 'comments', 'reactions', 'follows']) {
      show(ON, { activityFeed: feed([it_({ kind: 'like' }), it_({ kind: 'mention', commentId: 'm1' }), it_({ kind: 'follow', postId: null })]) }, undefined, `/app/activity?filter=${old}`)
      expect(await screen.findAllByTestId('activity-row')).toHaveLength(3)
      expect(screen.getByTestId('activity-feed').getAttribute('data-filter')).toBe('all')
      cleanup()
    }
  })

  it('pages of 30 with Show earlier, before the last item', async () => {
    const first = Array.from({ length: 30 }, (_, i) => it_({ postId: `p${i}`, at: local(`2026-12-10T10:${String(59 - i).padStart(2, '0')}:00`) }))
    const activityFeed = vi.fn(async (before?: string | null) => ({ readThrough: null, items: before ? [it_({ kind: 'repost', postId: 'z', at: local('2026-12-09T10:00:00') })] : first }))
    show(ON, { activityFeed })
    fireEvent.click(await screen.findByTestId('activity-load-more'))
    await waitFor(() => expect(screen.getAllByTestId('activity-row')).toHaveLength(31))
    expect(activityFeed).toHaveBeenLastCalledWith(first[29].at, 30)
  })

  it('"Your activity" opens the member\'s own history', async () => {
    const myActivity = vi.fn(async () => [])
    show(ON, { activityFeed: feed([]), myActivity })
    expect((await screen.findByRole('link', { name: 'Your activity' })).getAttribute('href')).toBe('/app/activity?view=mine')
    cleanup()
    show(ON, { activityFeed: feed([]), myActivity }, undefined, '/app/activity?view=mine')
    expect(await screen.findByRole('heading', { name: 'Your activity' })).toBeTruthy()
    await waitFor(() => expect(myActivity).toHaveBeenCalled())
  })
})

describe('conversations behind their own icon', () => {
  const header = (
    <>
      <MessagesLink />
      <ActivityBell />
    </>
  )
  it('a message icon beside the bell only with conversations on, with unread replies', async () => {
    show({ ...ON, conversations: true, conversationsAvailable: true }, { activitySummary: vi.fn(async () => ({ fresh: 1, unreadReplies: 2 })) }, header)
    const link = await screen.findByRole('link', { name: 'Conversations, 2 unread' })
    // SP-PRODUCT-006A: it opens Activity with the Conversations filter chosen.
    expect(link.getAttribute('href')).toBe('/app/activity?filter=conversations')
    expect(screen.getByTestId('messages-badge').textContent).toBe('2')
    // The bell's count is unchanged.
    expect(await screen.findByRole('link', { name: 'Activity, 3 new' })).toBeTruthy()
  })

  it('20270129400000: the icon counts conversations_unread (every unread reply in followed conversations), not the bell\'s part', async () => {
    show(
      { ...ON, conversations: true, conversationsAvailable: true },
      { activitySummary: vi.fn(async () => ({ fresh: 1, unreadReplies: 0, conversationsUnread: 4 })) },
      header,
    )
    expect(await screen.findByRole('link', { name: 'Conversations, 4 unread' })).toBeTruthy()
    expect(screen.getByTestId('messages-badge').textContent).toBe('4')
    // The bell still counts what Notifications lists plus its own unread replies, unchanged.
    expect(await screen.findByRole('link', { name: 'Activity, 1 new' })).toBeTruthy()
  })

  it('20270129400000: opening Activity clears the bell but leaves the conversations count', async () => {
    const markActivitySeen = vi.fn(async () => undefined)
    show(
      { ...ON, conversations: true, conversationsAvailable: true },
      { activitySummary: vi.fn(async () => ({ fresh: 2, unreadReplies: 1, conversationsUnread: 3 })), activityFeed: feed([it_({ unread: true })]), markActivitySeen },
      header,
    )
    expect(await screen.findByRole('link', { name: 'Conversations, 3 unread' })).toBeTruthy()
    // Then Activity opens (a second screen in the same tab: the header stays).
    show({ ...ON, conversations: true, conversationsAvailable: true }, { activityFeed: feed([it_({ unread: true })]), markActivitySeen })
    await waitFor(() => expect(markActivitySeen).toHaveBeenCalled())
    await waitFor(() => expect(screen.getByTestId('header-activity').getAttribute('aria-label')).toBe('Activity'))
    expect(screen.getByRole('link', { name: 'Conversations, 3 unread' })).toBeTruthy()
    expect(screen.getByTestId('messages-badge').textContent).toBe('3')
  })

  it('a server without conversations_unread: the icon shows the bell\'s unread replies, cleared when Activity opens (as before)', async () => {
    const markActivitySeen = vi.fn(async () => undefined)
    show(
      { ...ON, conversations: true, conversationsAvailable: true },
      { activitySummary: vi.fn(async () => ({ fresh: 2, unreadReplies: 1 })), activityFeed: feed([it_({ unread: true })]), markActivitySeen },
      header,
    )
    expect(await screen.findByRole('link', { name: 'Conversations, 1 unread' })).toBeTruthy()
    // Then Activity opens (a second screen in the same tab: the header stays).
    show({ ...ON, conversations: true, conversationsAvailable: true }, { activityFeed: feed([it_({ unread: true })]), markActivitySeen })
    await waitFor(() => expect(markActivitySeen).toHaveBeenCalled())
    await waitFor(() => expect(screen.getByTestId('header-messages').getAttribute('aria-label')).toBe('Conversations'))
    expect(screen.queryByTestId('messages-badge')).toBeNull()
  })

  it('no message icon with conversations off, or with activity_feed off', async () => {
    show(ON, {}, header)
    expect(await screen.findByTestId('header-activity')).toBeTruthy()
    expect(screen.queryByTestId('header-messages')).toBeNull()
    cleanup()
    show({ activityCentre: true, activityCentreAvailable: true, conversations: true, conversationsAvailable: true }, {}, header)
    expect(await screen.findByTestId('header-activity')).toBeTruthy()
    expect(screen.queryByTestId('header-messages')).toBeNull()
  })

  it('/app/messages opens Activity with the Conversations filter (the conversations listed); not found while off', async () => {
    const myConversations = vi.fn(async () => [{ postId: 'p2', author: ben, excerpt: 'Busy thread', lastActivity: local('2026-12-18T10:00:00'), unread: 4 }])
    showRoutes({ ...ON, conversations: true, conversationsAvailable: true }, { myConversations, activityFeed: feed([]) }, '/app/messages')
    const row = await screen.findByTestId('activity-conversation')
    expect(within(row).getByTestId('activity-conversation-link').getAttribute('href')).toBe('/app/post/p2')
    expect(screen.getByTestId('activity-feed').getAttribute('data-filter')).toBe('conversations')
    expect((screen.getByRole('combobox', { name: 'Show' }) as HTMLSelectElement).value).toBe('conversations')
    expect(screen.getByTestId('location').textContent).toBe('/app/activity?filter=conversations')
    cleanup()
    showRoutes(ON, { myConversations, activityFeed: feed([]) }, '/app/messages')
    expect(await screen.findByText('Not found')).toBeTruthy()
    cleanup()
    // activity_feed off: no Conversations page, exactly as before.
    showRoutes({ activityCentre: true, activityCentreAvailable: true, conversations: true, conversationsAvailable: true }, { myConversations }, '/app/messages')
    expect(await screen.findByText('Not found')).toBeTruthy()
  })

  it('the feed has no Conversations tab', async () => {
    show({ ...ON, conversations: true, conversationsAvailable: true }, { activityFeed: feed([]) })
    expect(await screen.findByTestId('activity-feed')).toBeTruthy()
    expect(screen.queryByText('Discussions you follow')).toBeNull()
    expect(screen.queryByRole('tab', { name: 'Conversations' })).toBeNull()
  })
})

describe('SP-PRODUCT-006A: the bell has one honest count', () => {
  it('unreadTotal: new notifications plus the unread replies no notification lists; conversations_unread never added again', () => {
    expect(unreadTotal(null)).toBe(0)
    expect(unreadTotal(undefined)).toBe(0)
    expect(unreadTotal({ fresh: 1, unreadReplies: 2 })).toBe(3)
    expect(unreadTotal({ fresh: 1, unreadReplies: 2, conversationsUnread: 7 })).toBe(3)
    expect(unreadTotal({ fresh: 0, unreadReplies: 0, conversationsUnread: 5 })).toBe(0)
  })

  it('007H: with design_v2 (no Conversations icon) the bell adds unread conversations once, and reads again when a conversation is read', async () => {
    let summary = { fresh: 2, unreadReplies: 1, conversationsUnread: 9 }
    const activitySummary = vi.fn(async () => summary)
    show({ ...ON, designV2: true, conversations: true, conversationsAvailable: true }, { activitySummary }, <ActivityBell />)
    await waitFor(() => expect(screen.getByTestId('activity-badge').textContent).toBe('9'))
    expect(screen.getByTestId('header-activity').getAttribute('aria-label')).toBe('Activity, 9 new')
    // SP-PRODUCT-007 Cobalt: a white dot with cobalt figures, ringed in the band's cobalt (a cobalt dot would vanish on
    // the cobalt header); contrast is checked on the resolved tokens in designV2Dark.test.tsx.
    const dot = screen.getByTestId('activity-badge').className
    expect(dot).toMatch(/\bbg-on-header\b/)
    expect(dot).toMatch(/\btext-accent\b/)
    expect(dot).toMatch(/\bborder-surface-header\b/)
    expect(dot).not.toMatch(/\bbg-accent-fill\b/)
    summary = { fresh: 2, unreadReplies: 1, conversationsUnread: 1 }
    window.dispatchEvent(new Event('splitpost:conversation-read'))
    await waitFor(() => expect(screen.getByTestId('activity-badge').textContent).toBe('3'))
    cleanup()
    // The server's exact count, where it sends it.
    show({ ...ON, designV2: true, conversations: true, conversationsAvailable: true }, { activitySummary: vi.fn(async () => ({ fresh: 2, unreadReplies: 1, conversationsUnread: 9, conversationsBeyond: 5 })) }, <ActivityBell />)
    await waitFor(() => expect(screen.getByTestId('activity-badge').textContent).toBe('7'))
  })

  it('the bell shows exactly unreadTotal, with or without conversations_unread', async () => {
    show({ ...ON, conversations: true, conversationsAvailable: true }, { activitySummary: vi.fn(async () => ({ fresh: 2, unreadReplies: 1, conversationsUnread: 9 })) }, <ActivityBell />)
    expect(await screen.findByRole('link', { name: 'Activity, 3 new' })).toBeTruthy()
    expect(screen.getByTestId('activity-badge').textContent).toBe('3')
  })
})

describe('SP-PRODUCT-006A: helpers', () => {
  const c = (postId: string, lastActivity: string | null, unread = 0) => ({ postId, author: ben, excerpt: `On ${postId}`, lastActivity, unread })
  it('filterFrom: a known filter, Conversations only while conversations is on, anything else All', () => {
    expect(filterFrom(null, true)).toBe('all')
    // 007H: the retired kind filters read as All.
    expect(filterFrom('mentions', false)).toBe('all')
    expect(filterFrom('comments', true)).toBe('all')
    expect(filterFrom('reactions', true)).toBe('all')
    expect(filterFrom('follows', true)).toBe('all')
    expect(filterFrom('conversations', true)).toBe('conversations')
    expect(filterFrom('conversations', false)).toBe('all')
    expect(filterFrom('nonsense', true)).toBe('all')
  })
  it('sortConversations: newest activity first, none last; conversationsUnread sums the unread', () => {
    const list = [c('a', local('2026-12-17T10:00:00'), 1), c('b', null, 2), c('c', local('2026-12-18T09:00:00'), 0), c('d', local('2026-12-18T11:00:00'), 3)]
    expect(sortConversations(list).map((x) => x.postId)).toEqual(['d', 'c', 'a', 'b'])
    expect(conversationsUnread(list)).toBe(6)
    expect(conversationsUnread(null)).toBe(0)
    // 007H dedup: a post listed twice shows once (its newest entry).
    expect(sortConversations([c('a', local('2026-12-17T10:00:00'), 1), c('a', local('2026-12-18T10:00:00'), 2)]).map((x) => [x.postId, x.unread])).toEqual([['a', 2]])
  })
  it('007H conversationPath: the newest unread comment where the server names it, else the post', () => {
    expect(conversationPath({ ...c('p9', null), newestUnreadId: 'cm7' })).toBe('/app/post/p9?comment=cm7')
    expect(conversationPath({ ...c('p9', null), newestUnreadId: null })).toBe('/app/post/p9')
    expect(conversationPath(c('p9', null))).toBe('/app/post/p9')
  })
  it('007H conversationTitle: the first line of the post text, else whose post it is', () => {
    expect(conversationTitle({ ...c('p', null), excerpt: '\n  Sunrise at the lake\nMore words' })).toBe('Sunrise at the lake')
    expect(conversationTitle({ ...c('p', null), excerpt: '' })).toBe("Ben Ode's post")
  })
  it('007H bellTotal: unchanged beside a Conversations icon; merged it adds unread conversations, never counting twice', () => {
    const s = { fresh: 2, unreadReplies: 1, conversationsUnread: 9 }
    expect(bellTotal(s, false)).toBe(unreadTotal(s))
    // Without the v2 field: the larger of the two parts of the same set (never their sum).
    expect(bellTotal(s, true)).toBe(9)
    expect(bellTotal({ fresh: 5, unreadReplies: 1, conversationsUnread: 3 }, true)).toBe(6)
    // A server without conversations_unread: exactly today's bell.
    expect(bellTotal({ fresh: 2, unreadReplies: 1 }, true)).toBe(3)
    // With the server's conversations_beyond: the exact union.
    expect(bellTotal({ fresh: 2, unreadReplies: 1, conversationsUnread: 9, conversationsBeyond: 4 }, true)).toBe(6)
    expect(bellTotal({ fresh: 0, unreadReplies: 0, conversationsBeyond: 0 }, true)).toBe(0)
    expect(bellTotal(null, true)).toBe(0)
  })
})

describe('SP-PRODUCT-006A: Signature Activity (design_v2 on)', () => {
  const V2 = { ...ON, designV2: true }
  const CONV = { ...V2, conversations: true, conversationsAvailable: true }
  const conversations = [
    { postId: 'p2', author: ben, excerpt: 'Older thread', lastActivity: local('2026-12-17T10:00:00'), unread: 0 },
    { postId: 'p3', author: cy, excerpt: 'Busy thread', lastActivity: local('2026-12-18T12:00:00'), unread: 4 },
    { postId: 'p4', author: dee, excerpt: 'One reply', lastActivity: local('2026-12-18T09:00:00'), unread: 1 },
  ]

  it('a cobalt band with Back, the title and Mark all as read; filter chips are buttons with aria-pressed, All chosen', async () => {
    showRoutes(CONV, { activityFeed: feed([it_({ unread: true })]), myConversations: vi.fn(async () => conversations) }, '/app/activity')
    const band = await screen.findByTestId('activity-band')
    expect(within(band).getByRole('heading', { level: 1, name: 'Activity' })).toBeTruthy()
    expect(within(band).getByRole('button', { name: 'Back' })).toBeTruthy()
    expect(within(band).getByRole('button', { name: 'Mark all as read' })).toBeTruthy()
    // Porcelain (Dec 23, second review, the approved mockup): row two is Back, the full title and Mark all as read; the
    // title never truncates; nothing here moves into the app header's row. SP-PRODUCT-007 Cobalt (Dec 23, final): the band
    // continues the cobalt header, so all three are the header's white with a white focus ring (contrast on the resolved
    // tokens in designV2Dark.test.tsx), never the primary text colour (midnight on cobalt).
    const row = within(band).getByTestId('activity-title-row')
    expect([...row.children].map((el) => el.getAttribute('data-testid'))).toEqual(['activity-back', 'activity-title', 'activity-mark-all'])
    expect(within(band).getByTestId('activity-back').className).toMatch(/\btext-on-header\b/)
    expect(within(band).getByTestId('activity-back').className).toMatch(/\bfocus-visible:outline-header-focus\b/)
    expect(within(band).getByTestId('activity-back').className).toMatch(/\bsize-11\b/)
    expect(within(band).getByTestId('activity-title').className).toMatch(/\btext-on-header\b/)
    expect(within(band).getByTestId('activity-title').className).not.toMatch(/\btruncate\b/)
    const markAll = within(band).getByTestId('activity-mark-all')
    expect(markAll.className).toMatch(/\btext-on-header\b/)
    expect(markAll.className).toMatch(/\bdisabled:text-header-muted\b/)
    expect(markAll.className).toMatch(/\bfocus-visible:outline-header-focus\b/)
    expect(markAll.className).toMatch(/\bmin-h-11\b/)
    for (const el of band.querySelectorAll('button,h1')) expect(el.className).not.toMatch(/\btext-(white|text-primary|accent-edge)\b/)
    const group = screen.getByRole('group', { name: 'Show' })
    expect(band.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const chips = within(group).getAllByRole('button')
    // 007H: All and Conversations only.
    expect(chips.map((b) => b.getAttribute('data-testid'))).toEqual(['activity-filter-all', 'activity-filter-conversations'])
    expect(chips.map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false'])
    for (const gone of ['Mentions', 'Reactions', 'Comments and replies', 'Follows']) expect(within(group).queryByRole('button', { name: gone })).toBeNull()
    // The select of the earlier look is gone.
    expect(screen.queryByRole('combobox')).toBeNull()
    // The Conversations chip carries every unread reply in the conversations, for screen readers too.
    await waitFor(() => expect(screen.getByTestId('activity-conversations-count').textContent).toBe('5'))
    expect(screen.getByTestId('activity-filter-conversations').textContent).toContain(', 5 unread')
  })

  it('a chip is pressed alone and kept in the address; All lists every kind; conversations off: All alone', async () => {
    showRoutes(V2, {
      activityFeed: feed([it_({ kind: 'like' }), it_({ kind: 'mention', commentId: 'm1' }), it_({ kind: 'take', postId: 't7' }), it_({ kind: 'follow', postId: null })]),
    }, '/app/activity')
    expect(await screen.findAllByTestId('activity-row')).toHaveLength(4)
    // conversations off: no Conversations chip, All alone.
    expect(screen.queryByTestId('activity-filter-conversations')).toBeNull()
    expect(within(screen.getByRole('group', { name: 'Show' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['All'])
    const kinds = () => screen.queryAllByTestId('activity-row').map((r) => r.getAttribute('data-kind'))
    expect(kinds()).toEqual(['like', 'mention', 'take', 'follow'])
    cleanup()
    showRoutes({ ...V2, conversations: true, conversationsAvailable: true }, { activityFeed: feed([it_({ kind: 'like' }), it_({ kind: 'follow', postId: null })]) }, '/app/activity')
    expect(await screen.findAllByTestId('activity-row')).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Conversations' }))
    expect(screen.getByRole('button', { name: 'Conversations' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByTestId('location').textContent).toBe('/app/activity?filter=conversations')
    fireEvent.click(screen.getByRole('button', { name: 'All' }))
    expect(kinds()).toEqual(['like', 'follow'])
    expect(screen.getByTestId('location').textContent).toBe('/app/activity')
  })

  it('All keeps Today, Yesterday and Earlier with unread dots and links, each item once across pages', async () => {
    const first = Array.from({ length: 30 }, (_, i) => it_({ postId: `p${i}`, unread: i === 0, at: local(`2026-12-18T10:${String(59 - i).padStart(2, '0')}:00`) }))
    const dup = first[29]
    const activityFeed = vi.fn(async (before?: string | null) => ({ readThrough: null, items: before ? [dup, it_({ kind: 'repost', postId: 'z', at: local('2026-12-16T10:00:00') })] : first }))
    showRoutes(V2, { activityFeed }, '/app/activity')
    const rows = await screen.findAllByTestId('activity-row')
    expect(rows).toHaveLength(30)
    expect(within(rows[0]).getByTestId('activity-unread-dot')).toBeTruthy()
    expect(within(rows[0]).getByRole('link').getAttribute('href')).toBe('/app/post/p0')
    fireEvent.click(screen.getByTestId('activity-load-more'))
    await waitFor(() => expect(screen.getAllByTestId('activity-row')).toHaveLength(31))
    expect(screen.getByTestId('activity-day-today')).toBeTruthy()
    expect(screen.getByTestId('activity-day-earlier')).toBeTruthy()
  })

  it('Conversations: every followed conversation newest first, with unread counts, each a link to the post and its replies', async () => {
    const myConversations = vi.fn(async () => conversations)
    showRoutes(CONV, { activityFeed: feed([it_({})]), myConversations }, '/app/activity')
    await screen.findAllByTestId('activity-row')
    fireEvent.click(screen.getByTestId('activity-filter-conversations'))
    expect(screen.getByTestId('activity-filter-conversations').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByTestId('location').textContent).toBe('/app/activity?filter=conversations')
    const rows = await screen.findAllByTestId('activity-conversation')
    expect(myConversations).toHaveBeenCalledWith(50)
    expect(rows.map((r) => within(r).getByRole('link').getAttribute('href'))).toEqual(['/app/post/p3', '/app/post/p4', '/app/post/p2'])
    expect(rows.map((r) => r.getAttribute('data-unread'))).toEqual(['true', 'true', 'false'])
    expect(within(rows[0]).getByTestId('activity-conversation-unread').textContent).toBe('4')
    expect(within(rows[0]).getByRole('link').textContent).toContain('4 unread replies')
    expect(within(rows[1]).getByRole('link').textContent).toContain('1 unread reply')
    expect(within(rows[2]).queryByTestId('activity-conversation-unread')).toBeNull()
    // The notifications are not drawn under it.
    expect(screen.queryByTestId('activity-row')).toBeNull()
    fireEvent.click(within(rows[0]).getByRole('link'))
    expect(await screen.findByTestId('where')).toBeTruthy()
    expect(screen.getByTestId('where').textContent).toBe('/app/post/p3')
  })

  it('007H: conversation rows with the v2 fields: title, reply count, last reply, thumbnail, newest replies, opening at the newest unread comment', async () => {
    const v2 = [
      {
        postId: 'p3', author: cy, excerpt: 'Sunrise at the lake\nThe light was unreal', lastActivity: local('2026-12-18T13:00:00'), unread: 2,
        replyCount: 12, media: { kind: 'photo', path: 'm/p3.jpg', width: 800, height: 600, posterPath: null } as never,
        latestReplies: [
          { id: 'r2', author: ana, body: 'The colour is unreal.', createdAt: local('2026-12-18T13:00:00') },
          { id: 'r1', author: ben, body: 'Agreed, the best spot.', createdAt: local('2026-12-18T12:00:00') },
        ],
        newestUnreadId: 'r2',
      },
      { postId: 'p4', author: dee, excerpt: 'Back to this spot', lastActivity: local('2026-12-18T09:00:00'), unread: 0, replyCount: 1, media: null, latestReplies: [], newestUnreadId: null },
    ]
    showRoutes(CONV, { activityFeed: feed([it_({})]), myConversations: vi.fn(async () => v2) }, '/app/activity?filter=conversations')
    const rows = await screen.findAllByTestId('activity-conversation')
    expect(rows.map((r) => within(r).getByTestId('activity-conversation-title').textContent)).toEqual(['Sunrise at the lake', 'Back to this spot'])
    expect(within(rows[0]).getByTestId('activity-conversation-replies').textContent).toBe('12 replies')
    expect(within(rows[1]).getByTestId('activity-conversation-replies').textContent).toBe('1 reply')
    expect(within(rows[0]).getByTestId('activity-conversation-last').textContent).toMatch(/^Last reply /)
    expect(within(rows[0]).getByTestId('activity-conversation-thumb')).toBeTruthy()
    expect(within(rows[1]).queryByTestId('activity-conversation-thumb')).toBeNull()
    expect(within(rows[0]).getAllByTestId('activity-conversation-reply').map((r) => r.lastElementChild?.textContent)).toEqual(['Ana Ruiz: The colour is unreal.', 'Ben Ode: Agreed, the best spot.'])
    expect(within(rows[1]).queryByTestId('activity-conversation-latest')).toBeNull()
    expect(within(rows[0]).getByRole('link').getAttribute('href')).toBe('/app/post/p3?comment=r2')
    expect(within(rows[1]).getByRole('link').getAttribute('href')).toBe('/app/post/p4')
  })

  it('007H: today\'s app_my_conversations (no v2 fields) still lists every row, with no reply count, thumbnail or replies invented', async () => {
    showRoutes(CONV, { activityFeed: feed([it_({})]), myConversations: vi.fn(async () => conversations) }, '/app/activity?filter=conversations')
    const rows = await screen.findAllByTestId('activity-conversation')
    expect(rows).toHaveLength(3)
    expect(rows.map((r) => within(r).getByTestId('activity-conversation-title').textContent)).toEqual(['Busy thread', 'One reply', 'Older thread'])
    for (const r of rows) {
      expect(within(r).queryByTestId('activity-conversation-replies')).toBeNull()
      expect(within(r).queryByTestId('activity-conversation-thumb')).toBeNull()
      expect(within(r).queryByTestId('activity-conversation-latest')).toBeNull()
    }
  })

  it('Conversations with none yet: the empty state; with conversations off ?filter=conversations is All', async () => {
    showRoutes(CONV, { activityFeed: feed([it_({})]) }, '/app/activity?filter=conversations')
    expect(await screen.findByText('No conversations yet')).toBeTruthy()
    cleanup()
    const myConversations = vi.fn(async () => conversations)
    showRoutes(V2, { activityFeed: feed([it_({})]), myConversations }, '/app/activity?filter=conversations')
    expect(await screen.findAllByTestId('activity-row')).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('true')
    expect(myConversations).not.toHaveBeenCalled()
  })

  it('Back with no earlier page of the app goes Home', async () => {
    showRoutes(V2, { activityFeed: feed([]) }, '/app/activity')
    fireEvent.click(await screen.findByTestId('activity-back'))
    expect((await screen.findByTestId('where')).textContent).toBe('/app')
  })

  it('design_v2 off: no band and no chips (the select as before), with Conversations among its options', async () => {
    showRoutes({ ...ON, conversations: true, conversationsAvailable: true }, { activityFeed: feed([it_({})]), myConversations: vi.fn(async () => conversations) }, '/app/activity')
    const select = (await screen.findByRole('combobox', { name: 'Show' })) as HTMLSelectElement
    expect(screen.queryByTestId('activity-band')).toBeNull()
    expect(screen.queryByRole('group', { name: 'Show' })).toBeNull()
    // Conversations joins the options once the switches are read (they load after the first paint).
    await waitFor(() => expect(Array.from(select.options).map((o) => o.value)).toEqual(['all', 'conversations']))
    expect(Array.from(select.options).map((o) => o.textContent)).not.toContain('Comments and replies')
    // Still the old look once the switches are known.
    expect(screen.queryByTestId('activity-band')).toBeNull()
    expect(screen.queryByRole('group', { name: 'Show' })).toBeNull()
    fireEvent.change(select, { target: { value: 'conversations' } })
    expect((await screen.findAllByTestId('activity-conversation')).map((r) => within(r).getByRole('link').getAttribute('href'))).toEqual(['/app/post/p3', '/app/post/p4', '/app/post/p2'])
  })
})

describe('design_v3: the calmer Activity', () => {
  const V3 = { ...ON, designV2: true, designV3: true, conversations: true, conversationsAvailable: true }
  const post = (at: string, over: object = {}) => ({ ...it_({ at: local(at), actor: ben, postId: `np-${at}` }), kind: 'post' as const, ...over })
  const kinds = () => screen.getAllByTestId('activity-row').map((r) => r.getAttribute('data-kind'))

  it('mergeFeeds: one list, newest first; while either has more pages, nothing past the point it has been read to', () => {
    const a = it_({ at: local('2026-12-18T14:00:00') })
    const b = it_({ at: local('2026-12-18T10:00:00') })
    const p = post('2026-12-18T12:00:00')
    const q = post('2026-12-18T08:00:00')
    const keys = (r: ReturnType<typeof mergeFeeds>) => r.shown.map((x) => x.key)
    const all = mergeFeeds([a, b], false, [p, q], false)
    expect([keys(all), all.older]).toEqual([[a.key, p.key, b.key, q.key], { items: false, posts: false }])
    // More notifications to read after b: q waits, and the notifications are read next.
    const early = mergeFeeds([a, b], true, [p, q], false)
    expect([keys(early), early.older]).toEqual([[a.key, p.key, b.key], { items: true, posts: false }])
    // More posts to read after p: b waits, and the posts are read next.
    const posts = mergeFeeds([a, b], false, [p], true)
    expect([keys(posts), posts.older]).toEqual([[a.key, p.key], { items: false, posts: true }])
    // Both have more: only the one that stopped later is read next.
    expect(mergeFeeds([a, b], true, [p, q], true).older).toEqual({ items: true, posts: false })
    // No posts at all: the notifications exactly as read.
    expect(mergeFeeds([a, b], true, [], false)).toEqual({ shown: [a, b], older: { items: true, posts: false } })
  })

  it('three tabs, kept in the address: Notifications, Conversations with its unread count, My Activity; ?view=mine opens the last', async () => {
    const over = { activityFeed: feed([it_({})]), myConversations: vi.fn(async () => [{ postId: 'p3', author: cy, excerpt: 'Busy thread', lastActivity: local('2026-12-18T12:00:00'), unread: 4 }]) }
    showRoutes(V3, over, '/app/activity')
    await screen.findByTestId('activity-row')
    const tabs = within(screen.getByRole('group', { name: 'Show' })).getAllByRole('button')
    expect(tabs.map((b) => b.dataset.testid)).toEqual(['activity-filter-all', 'activity-filter-conversations', 'activity-filter-mine'])
    expect(tabs.map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false'])
    expect([tabs[0].textContent, tabs[2].textContent]).toEqual(['Notifications', 'My Activity'])
    await waitFor(() => expect(tabs[1].textContent).toContain(', 4 unread'))
    fireEvent.click(tabs[1])
    expect(await screen.findByText('Busy thread')).toBeTruthy()
    expect(screen.getByTestId('location').textContent).toBe('/app/activity?filter=conversations')
    fireEvent.click(tabs[2])
    expect(tabs[2].getAttribute('aria-pressed')).toBe('true')
    expect(screen.queryByTestId('activity-row')).toBeNull()
    cleanup()
    const myActivity = vi.fn(async () => [])
    showRoutes(V3, { ...over, myActivity }, '/app/activity?view=mine')
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/app/activity?filter=mine'))
    await waitFor(() => expect(myActivity).toHaveBeenCalled())
  })

  it('new posts sit among the notifications in time order; Show earlier reads the list that stopped first and loses nothing', async () => {
    const at = (min: number) => new Date(NOW.getTime() - (min + 1) * 60_000).toISOString()
    // A full page of notifications down to 30 minutes ago, then one more; a new post between and one after them.
    const first = Array.from({ length: 30 }, (_, k) => it_({ at: at(k + 1), postId: `x${k}` }))
    const last = it_({ at: at(60), kind: 'repost', postId: 'last' })
    const activityFeed = vi.fn(async (before?: string | null): Promise<ActivityFeedPage> => ({ readThrough: null, items: before ? [last] : first }))
    const near = { ...post('2026-12-18T12:00:00'), at: at(0) }
    const far = { ...post('2026-12-18T11:00:00'), at: at(45) }
    const activityNewPosts = vi.fn(async () => ({ readThrough: null, items: [near, far] }))
    showRoutes(V3, { activityFeed, activityNewPosts } as unknown as Partial<AppApi>, '/app/activity')
    await waitFor(() => expect(kinds()).toEqual(['post', ...first.map(() => 'like')]))
    fireEvent.click(screen.getByTestId('activity-load-more'))
    await waitFor(() => expect(kinds()).toEqual(['post', ...first.map(() => 'like'), 'post', 'repost']))
    expect(activityFeed.mock.calls[1][0]).toBe(first[29].at)
    expect(activityNewPosts).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('activity-load-more')).toBeNull()
  })

  it('Follow in place on a single follow; a grouped follow and someone already followed are told apart; a failed follow changes nothing', async () => {
    const follow = vi.fn(async (_id: string): Promise<void> => undefined).mockRejectedValueOnce(new Error('offline'))
    const unfollow = vi.fn(async () => undefined)
    const row = (actor: typeof ana, at: string) => it_({ kind: 'follow', postId: null, actor, at: local(at) })
    // Ana alone today; Ben and Cy together yesterday; Dee, already followed, before that.
    const items = [row(ana, '2026-12-18T14:00:00'), row(ben, '2026-12-17T14:00:00'), row(cy, '2026-12-17T13:00:00'), row(dee, '2026-12-10T13:00:00')]
    showRoutes(V3, { activityFeed: feed(items), following: vi.fn(async () => [dee]), follow, unfollow } as unknown as Partial<AppApi>, '/app/activity')
    const button = await screen.findByRole('button', { name: 'Follow Ana Ruiz' })
    expect(screen.getAllByTestId('activity-follow')).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Following Dee Moss, tap to unfollow' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(button)
    await waitFor(() => expect(follow).toHaveBeenCalledTimes(1))
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false))
    expect(button.textContent).toBe('Follow')
    fireEvent.click(button)
    await waitFor(() => expect(button.textContent).toBe('Following'))
    expect(follow.mock.calls[1][0]).toBe('a1')
    // Still on the list: nothing navigated.
    expect(screen.getByTestId('location').textContent).toBe('/app/activity')
    fireEvent.click(button)
    await waitFor(() => expect(button.textContent).toBe('Follow'))
    expect(unfollow).toHaveBeenCalledWith('a1')
  })

  it('no Follow while who the member follows is unknown', async () => {
    showRoutes(V3, { activityFeed: feed([it_({ kind: 'follow', postId: null })]), following: vi.fn(async () => { throw new Error('offline') }) } as unknown as Partial<AppApi>, '/app/activity')
    await screen.findByTestId('activity-row')
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByTestId('activity-follow')).toBeNull()
  })

  it('Mark all as read only when something is unread (a new post counts), then it goes; the dots clear', async () => {
    const markActivityRead = vi.fn(async () => undefined)
    const markAllActivityRead = vi.fn(async () => undefined)
    showRoutes(V3, { activityFeed: feed([it_({})]), activityNewPosts: vi.fn(async () => ({ readThrough: null, items: [post('2026-12-18T12:00:00', { unread: true })] })), markActivityRead, markAllActivityRead } as unknown as Partial<AppApi>, '/app/activity')
    const all = await screen.findByRole('button', { name: 'Mark all as read' })
    expect(screen.getAllByTestId('activity-unread-dot')).toHaveLength(1)
    fireEvent.click(all)
    await waitFor(() => expect(screen.queryByTestId('activity-unread-dot')).toBeNull())
    expect(screen.queryByTestId('activity-mark-all')).toBeNull()
    expect(markAllActivityRead).toHaveBeenCalledTimes(1)
    expect(markActivityRead).toHaveBeenCalledTimes(1)
    cleanup()
    showRoutes(V3, { activityFeed: feed([it_({})]) }, '/app/activity')
    await screen.findByTestId('activity-row')
    expect(screen.queryByTestId('activity-mark-all')).toBeNull()
  })
})
