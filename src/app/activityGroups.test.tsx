// @vitest-environment jsdom
// SP-PRODUCT-004 (Activity concept, design_v2): Notifications grouped into Today and Earlier, each with the person's
// picture. Without design_v2 the list is exactly as before.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { ActivityItem, AppApi, Features } from './api'
import { AppApiProvider } from './AppApiContext'
import { ActivityPage, groupByDay } from './activity'

afterEach(() => cleanup())

const ana = { id: 'a1', username: 'ana', displayName: 'Ana Ruiz' }
const item = (at: string, over: Partial<ActivityItem> = {}): ActivityItem => ({ kind: 'like', at, actor: ana, postId: 'p1', commentId: null, excerpt: null, isNew: false, ...over })

describe('groupByDay', () => {
  const now = new Date('2026-12-15T15:00:00')
  it('splits at local midnight, keeps the order inside each group, and leaves an empty group out', () => {
    const a = item(new Date('2026-12-15T14:00:00').toISOString())
    const b = item(new Date('2026-12-15T00:05:00').toISOString())
    const c = item(new Date('2026-12-14T23:55:00').toISOString())
    expect(groupByDay([a, b, c], now).map((g) => [g.label, g.items.length])).toEqual([['Today', 2], ['Earlier', 1]])
    expect(groupByDay([c], now).map((g) => g.label)).toEqual(['Earlier'])
    expect(groupByDay([a], now).map((g) => g.label)).toEqual(['Today'])
  })
})

function show(f: Partial<Features>, items: ActivityItem[]) {
  const over: Partial<AppApi> = {
    features: vi.fn(async () => ({ ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true, activityCentre: true, activityCentreAvailable: true, ...f }) as Features),
    activity: vi.fn(async () => ({ seenAt: null, items })),
    markActivitySeen: vi.fn(async () => undefined),
    activitySummary: vi.fn(async () => ({ fresh: 0, unreadReplies: 0 })),
  }
  const api = new Proxy(over, { get: (t, k: string) => (k in t ? t[k as keyof AppApi] : async () => null) }) as AppApi
  return render(
    <MemoryRouter initialEntries={['/app/activity']}>
      <AppApiProvider api={api}>
        <Routes>
          <Route path="*" element={<ActivityPage fallback={<p>Not found</p>} />} />
        </Routes>
      </AppApiProvider>
    </MemoryRouter>,
  )
}

describe('Notifications', () => {
  const today = item(new Date().toISOString(), { kind: 'follow', postId: null })
  const old = item('2026-01-02T10:00:00Z')

  it('design_v2 on: Today, then Earlier, each a labelled list, rows with the person\'s picture', async () => {
    show({ designV2: true }, [today, old])
    const t = await screen.findByTestId('activity-group-today')
    const e = screen.getByTestId('activity-group-earlier')
    expect(within(t).getByRole('heading', { name: 'Today' })).toBeTruthy()
    expect(within(e).getByRole('heading', { name: 'Earlier' })).toBeTruthy()
    expect(t.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(t).getAllByTestId('activity-item')).toHaveLength(1)
    expect(within(e).getAllByTestId('activity-item')).toHaveLength(1)
    expect(within(t).getByRole('list', { name: 'Notifications, today' })).toBeTruthy()
    // The picture links to the person; the row still names them in words.
    expect(within(t).getAllByRole('link').some((l) => l.getAttribute('href') === '/app/u/ana')).toBe(true)
    expect(within(t).getByTestId('activity-item').textContent).toContain('Ana Ruiz')
  })

  it('design_v2 off: one list, as before', async () => {
    show({}, [today, old])
    expect(await screen.findAllByTestId('activity-item')).toHaveLength(2)
    expect(screen.queryByTestId('activity-group-today')).toBeNull()
    expect(screen.getByRole('list', { name: 'Notifications' })).toBeTruthy()
  })
})
