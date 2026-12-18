// @vitest-environment jsdom
// SP-PRODUCT-005F part 2 (activity_feed; founder decisions, Dec 18, 2026): one chronological Activity feed, no tabs,
// Today / Yesterday / Earlier, similar notifications grouped, unread dots, Mark all as read, a compact filter, and
// conversations behind their own header icon. With the switch off (or the server without the feed), Activity is as before.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import type { ActivityFeedItem, ActivityFeedPage, AppApi, Features } from './api'
import { AppApiProvider } from './AppApiContext'
import { ActivityBell, ActivityPage, MessagesLink, MessagesPage } from './activity'
import { feedDays, groupRows } from './activityFeed'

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

  it('the filter narrows what is loaded (default All)', async () => {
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
    fireEvent.change(select, { target: { value: 'mentions' } })
    expect(kinds()).toEqual(['mention'])
    fireEvent.change(select, { target: { value: 'comments' } })
    expect(kinds()).toEqual(['comment', 'reply'])
    fireEvent.change(select, { target: { value: 'reactions' } })
    expect(kinds()).toEqual(['take'])
    fireEvent.change(select, { target: { value: 'follows' } })
    expect(kinds()).toEqual(['follow'])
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
    expect(link.getAttribute('href')).toBe('/app/messages')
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

  it('/app/messages shows the conversations; not found while off', async () => {
    const myConversations = vi.fn(async () => [{ postId: 'p2', author: ben, excerpt: 'Busy thread', lastActivity: local('2026-12-18T10:00:00'), unread: 4 }])
    show({ ...ON, conversations: true, conversationsAvailable: true }, { myConversations }, <MessagesPage fallback={<p>Not found</p>} />, '/app/messages')
    const row = await screen.findByTestId('activity-conversation')
    expect(within(row).getByTestId('activity-continue').getAttribute('href')).toBe('/app/post/p2')
    cleanup()
    show(ON, { myConversations }, <MessagesPage fallback={<p>Not found</p>} />, '/app/messages')
    expect(await screen.findByText('Not found')).toBeTruthy()
  })

  it('the feed has no Conversations tab', async () => {
    show({ ...ON, conversations: true, conversationsAvailable: true }, { activityFeed: feed([]) })
    expect(await screen.findByTestId('activity-feed')).toBeTruthy()
    expect(screen.queryByText('Discussions you follow')).toBeNull()
    expect(screen.queryByRole('tab', { name: 'Conversations' })).toBeNull()
  })
})
