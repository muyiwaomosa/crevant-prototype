// @vitest-environment jsdom
// SP-PRODUCT-003 v3.1 Package E: the Activity Centre. The switch (activity_centre) is off on Staging until the founder
// turns it on; there is then no bell and /app/activity is not found.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { ReactNode } from 'react'
import type { ActivityItem, AppApi, Features, MyActivityItem, MyConversation } from './api'
import { AppApiProvider } from './AppApiContext'
import { ActivityBell, ActivityPage } from './activity'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const features = (over: Partial<Features>) =>
  vi.fn(async () => ({ ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true, ...over }) as Features)
const on = () => features({ activityCentre: true, activityCentreAvailable: true })

function show(over: Partial<AppApi>, node: ReactNode, at = '/app/activity') {
  const api = new Proxy(over, {
    get: (t, k: string) => (k in t ? t[k as keyof AppApi] : () => Promise.reject(new Error(`unexpected call: ${k}`))),
  }) as AppApi
  return render(
    <MemoryRouter initialEntries={[at]}>
      <AppApiProvider api={api}>
        <Routes>
          <Route path="*" element={node} />
        </Routes>
      </AppApiProvider>
    </MemoryRouter>,
  )
}

const ana = { id: 'a1', username: 'ana', displayName: 'Ana Ruiz' }
const ben = { id: 'b1', username: 'ben', displayName: 'Ben Ode' }
const item = (over: Partial<ActivityItem>): ActivityItem => ({
  kind: 'like',
  at: '2026-12-12T10:00:00Z',
  actor: ana,
  postId: 'p1',
  commentId: null,
  excerpt: null,
  isNew: false,
  ...over,
})

describe('Package E: off', () => {
  it('no bell, and the page is not found, with no Activity Centre call', async () => {
    const activitySummary = vi.fn()
    show({ features: features({}), activitySummary }, <><ActivityBell /><ActivityPage fallback={<p>Not found</p>} /></>)
    expect(await screen.findByText('Not found')).toBeTruthy()
    expect(screen.queryByTestId('header-activity')).toBeNull()
    expect(activitySummary).not.toHaveBeenCalled()
  })

  it('a server without Package E (the switch on but not named) shows nothing either', async () => {
    show({ features: features({ activityCentre: true }) }, <ActivityPage fallback={<p>Not found</p>} />)
    expect(await screen.findByText('Not found')).toBeTruthy()
  })
})

describe('Package E: the bell', () => {
  it('counts what is new and unread replies, and links to the Activity Centre', async () => {
    show({ features: on(), activitySummary: vi.fn(async () => ({ fresh: 3, unreadReplies: 2 })) }, <ActivityBell />, '/app')
    const bell = await screen.findByRole('link', { name: 'Activity, 5 new' })
    expect(bell.getAttribute('href')).toBe('/app/activity')
    expect(screen.getByTestId('activity-badge').textContent).toBe('5')
  })

  it('shows 99+ beyond 99 and no badge at zero', async () => {
    const activitySummary = vi.fn(async () => ({ fresh: 100, unreadReplies: 5 }))
    show({ features: on(), activitySummary }, <ActivityBell />, '/app')
    expect((await screen.findByTestId('activity-badge')).textContent).toBe('99+')
    cleanup()
    show({ features: on(), activitySummary: vi.fn(async () => ({ fresh: 0, unreadReplies: 0 })) }, <ActivityBell />, '/app')
    expect(await screen.findByRole('link', { name: 'Activity' })).toBeTruthy()
    expect(screen.queryByTestId('activity-badge')).toBeNull()
  })

  it('reads again with the members area\'s 60 second background refresh', async () => {
    vi.useFakeTimers()
    const activitySummary = vi.fn(async () => ({ fresh: 1, unreadReplies: 0 }))
    show({ features: on(), activitySummary }, <ActivityBell />, '/app')
    await act(async () => void (await vi.advanceTimersByTimeAsync(0)))
    const first = activitySummary.mock.calls.length
    expect(first).toBeGreaterThanOrEqual(1)
    await act(async () => void (await vi.advanceTimersByTimeAsync(30_000)))
    expect(activitySummary.mock.calls.length).toBe(first)
    await act(async () => void (await vi.advanceTimersByTimeAsync(30_000)))
    expect(activitySummary.mock.calls.length).toBe(first + 1)
  })
})

describe('Package E: the Activity Centre', () => {
  it('Notifications: each kind in words with its link, new ones marked; opening it marks Notifications seen', async () => {
    const markActivitySeen = vi.fn(async () => undefined)
    const activity = vi.fn(async () => ({
      seenAt: null,
      items: [
        item({ kind: 'reply', commentId: 'c1', excerpt: 'Good point', isNew: true }),
        item({ kind: 'follow', actor: ben, postId: null }),
        item({ kind: 'take', postId: 't1' }),
        item({ kind: 'mention', commentId: 'c2' }),
      ],
    }))
    show({ features: on(), activity, markActivitySeen }, <ActivityPage fallback={<p>Not found</p>} />)
    const rows = await screen.findAllByTestId('activity-item')
    expect(rows.map((r) => r.getAttribute('data-kind'))).toEqual(['reply', 'follow', 'take', 'mention'])
    expect(within(rows[0]).getByRole('link', { name: 'replied to your comment' }).getAttribute('href')).toBe('/app/post/p1?comment=c1')
    expect(within(rows[0]).getByText('New')).toBeTruthy()
    expect(within(rows[0]).getByText('Good point')).toBeTruthy()
    expect(within(rows[1]).getByRole('link', { name: 'started following you' }).getAttribute('href')).toBe('/app/u/ben')
    expect(within(rows[2]).getByRole('link', { name: 'added their take on your post' }).getAttribute('href')).toBe('/app/post/t1')
    expect(within(rows[3]).getByRole('link', { name: 'mentioned you' }).getAttribute('href')).toBe('/app/post/p1?comment=c2')
    await waitFor(() => expect(markActivitySeen).toHaveBeenCalledTimes(1))
    expect(activity).toHaveBeenCalledWith(null, 30)
  })

  it('Notifications: a full page offers earlier ones, read before the last', async () => {
    const page = Array.from({ length: 30 }, (_, i) => item({ at: `2026-12-12T10:${String(59 - i).padStart(2, '0')}:00Z`, actor: { ...ana, id: `a${i}` } }))
    const activity = vi.fn(async (before?: string | null) => ({ seenAt: null, items: before ? [item({ kind: 'repost', at: '2026-12-11T10:00:00Z' })] : page }))
    show({ features: on(), activity, markActivitySeen: vi.fn(async () => undefined) }, <ActivityPage fallback={null} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Show earlier' }))
    await waitFor(() => expect(screen.getAllByTestId('activity-item')).toHaveLength(31))
    expect(activity).toHaveBeenLastCalledWith('2026-12-12T10:30:00Z', 30)
    expect(screen.queryByRole('button', { name: 'Show earlier' })).toBeNull()
  })

  it('Notifications: nothing yet says what will appear', async () => {
    show({ features: on(), activity: vi.fn(async () => ({ seenAt: null, items: [] })), markActivitySeen: vi.fn(async () => undefined) }, <ActivityPage fallback={null} />)
    expect(await screen.findByText('Nothing new yet')).toBeTruthy()
  })

  it('Conversations: unread first with Continue links, and the member\'s recent comments', async () => {
    const convs: MyConversation[] = [
      { postId: 'p1', author: ana, excerpt: 'Quiet thread', lastActivity: '2026-12-12T11:00:00Z', unread: 0 },
      { postId: 'p2', author: ben, excerpt: 'Busy thread', lastActivity: '2026-12-12T10:00:00Z', unread: 4 },
    ]
    const mine: MyActivityItem[] = [
      { kind: 'like', at: '2026-12-12T09:00:00Z', postId: 'p3', commentId: null, excerpt: null, author: ana, postExcerpt: 'x' },
      { kind: 'comment', at: '2026-12-12T08:00:00Z', postId: 'p2', commentId: 'c9', excerpt: 'I said this', author: ben, postExcerpt: 'Busy thread' },
    ]
    show({ features: on(), activity: vi.fn(async () => ({ seenAt: null, items: [] })), markActivitySeen: vi.fn(async () => undefined), myConversations: vi.fn(async () => convs), myActivity: vi.fn(async () => mine) }, <ActivityPage fallback={null} />)
    fireEvent.click(await screen.findByRole('tab', { name: 'Conversations' }))
    const rows = await screen.findAllByTestId('activity-conversation')
    expect(rows.map((r) => within(r).getByTestId('activity-continue').textContent)).toEqual(['4 unread', 'Continue'])
    expect(within(rows[0]).getByTestId('activity-continue').getAttribute('href')).toBe('/app/post/p2')
    expect(screen.getByRole('link', { name: 'I said this' }).getAttribute('href')).toBe('/app/post/p2?comment=c9')
  })

  it('My Activity: the member\'s own comments, takes, reposts, likes and saves on their posts', async () => {
    const mine: MyActivityItem[] = [
      { kind: 'save', at: '2026-12-12T09:00:00Z', postId: 'p3', commentId: null, excerpt: null, author: ana, postExcerpt: 'Bread' },
      { kind: 'take', at: '2026-12-12T08:00:00Z', postId: 'p4', commentId: null, excerpt: 'My take', author: ben, postExcerpt: 'Soup' },
    ]
    show({ features: on(), activity: vi.fn(async () => ({ seenAt: null, items: [] })), markActivitySeen: vi.fn(async () => undefined), myActivity: vi.fn(async () => mine) }, <ActivityPage fallback={null} />)
    fireEvent.click(await screen.findByRole('tab', { name: 'My Activity' }))
    const rows = await screen.findAllByTestId('my-activity-item')
    expect(rows.map((r) => r.textContent?.replace(/\s+/g, ' '))).toEqual([expect.stringContaining("You saved Ana Ruiz's post"), expect.stringContaining("You added your take on Ben Ode's post")])
    expect(within(rows[0]).getByText('Bread')).toBeTruthy()
    expect(within(rows[1]).getByText('My take')).toBeTruthy()
  })

  it('tabs: arrow keys move between them', async () => {
    show({ features: on(), activity: vi.fn(async () => ({ seenAt: null, items: [] })), markActivitySeen: vi.fn(async () => undefined), myConversations: vi.fn(async () => []), myActivity: vi.fn(async () => []) }, <ActivityPage fallback={null} />)
    const first = await screen.findByRole('tab', { name: 'Notifications' })
    expect(first.getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(first, { key: 'ArrowLeft' })
    expect(screen.getByRole('tab', { name: 'My Activity' }).getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(screen.getByRole('tab', { name: 'My Activity' }), { key: 'ArrowRight' })
    expect(screen.getByTestId('activity-tabs').getAttribute('data-tab')).toBe('notifications')
  })
})

describe('Package E: opening Notifications', () => {
  it('clears the bell\'s whole count at once (staging acceptance run #28, E1)', async () => {
    show(
      {
        features: on(),
        activitySummary: vi.fn(async () => ({ fresh: 3, unreadReplies: 1 })),
        activity: vi.fn(async () => ({ seenAt: null, items: [] })),
        markActivitySeen: vi.fn(async () => undefined),
      },
      <>
        <ActivityBell />
        <ActivityPage fallback={null} />
      </>,
    )
    expect(await screen.findByRole('link', { name: 'Activity' })).toBeTruthy()
    await waitFor(() => expect(screen.queryByTestId('activity-badge')).toBeNull())
  })
})
