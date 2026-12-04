// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReadingApi } from './api/reading'
import { ReadingTrackerProvider, useReadingTracker } from './ReadingTracker'
import { START_AFTER_MS } from './readingSession'

const RULES = { maxSessionMs: 1800000, reportEveryMs: 5000, visibleShare: 0.5, interactionWindowMs: 30000, maxIntervals: 50 }

// A controllable IntersectionObserver: tests decide what is on screen.
type Fake = { cb: IntersectionObserverCallback; els: Set<Element> }
let observers: Fake[] = []
class FakeIO {
  private f: Fake
  constructor(cb: IntersectionObserverCallback) {
    this.f = { cb, els: new Set() }
    observers.push(this.f)
  }
  observe(el: Element) { this.f.els.add(el) }
  unobserve(el: Element) { this.f.els.delete(el) }
  disconnect() { this.f.els.clear() }
  takeRecords() { return [] }
}
function show(el: Element, ratio: number) {
  for (const o of observers) {
    if (!o.els.has(el)) continue
    o.cb([{ target: el, isIntersecting: ratio > 0, intersectionRatio: ratio, rootBounds: { height: 800 }, intersectionRect: { height: 100 * ratio } } as unknown as IntersectionObserverEntry], o as never)
  }
}

function fakeApi() {
  const calls: string[] = []
  const api: ReadingApi = {
    start: async () => {
      calls.push('start')
      return { eligible: true, state: { session: 's1', status: 'recording', qualified: false, visibleMs: 0, requiredMs: 6000, replayed: false }, format: 'text', rules: RULES }
    },
    report: async () => {
      calls.push('report')
      return { session: 's1', status: 'recording', qualified: false, visibleMs: 0, requiredMs: 6000, replayed: false }
    },
    end: async () => {
      calls.push('end')
      return { session: 's1', status: 'not_qualified', qualified: false, visibleMs: 0, requiredMs: 6000, replayed: false }
    },
  }
  return { api, calls }
}

function Post({ id, own, page }: { id: string; own?: boolean; page?: boolean }) {
  const ref = useReadingTracker(id, { own, page })
  return (
    <article ref={ref} data-testid={id}>
      <button type="button">Post {id}</button>
    </article>
  )
}

beforeEach(() => {
  vi.useFakeTimers()
  observers = []
  vi.stubGlobal('IntersectionObserver', FakeIO)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('ReadingTrackerProvider', () => {
  it('is inert while app_features does not name reading_sessions as on: no observer, no call', async () => {
    const { api, calls } = fakeApi()
    const r = render(<ReadingTrackerProvider api={api} enabled={false}><Post id="p1" page /></ReadingTrackerProvider>)
    await act(() => vi.advanceTimersByTimeAsync(60000))
    expect(observers).toHaveLength(0)
    expect(calls).toEqual([])
    r.unmount()
    expect(calls).toEqual([])
  })

  it('is inert without the reading API (functions absent)', async () => {
    const r = render(<ReadingTrackerProvider api={null} enabled><Post id="p1" page /></ReadingTrackerProvider>)
    await act(() => vi.advanceTimersByTimeAsync(60000))
    expect(observers).toHaveLength(0)
    r.unmount()
  })

  it('starts after a post is half visible for a second while the member is active, and ends when it leaves', async () => {
    const { api, calls } = fakeApi()
    const r = render(<ReadingTrackerProvider api={api} enabled><Post id="p1" /></ReadingTrackerProvider>)
    const el = r.getByTestId('p1')
    window.dispatchEvent(new Event('scroll'))
    act(() => show(el, 0.6))
    await act(() => vi.advanceTimersByTimeAsync(START_AFTER_MS))
    expect(calls).toEqual(['start'])
    await act(() => vi.advanceTimersByTimeAsync(RULES.reportEveryMs + 1000))
    expect(calls).toContain('report')
    r.unmount()
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(calls.at(-1)).toBe('end')
  })

  it("counts nothing for a post less than half visible, or with no activity, or for the member's own post", async () => {
    const { api, calls } = fakeApi()
    const r = render(<ReadingTrackerProvider api={api} enabled><Post id="p1" /><Post id="p2" own /></ReadingTrackerProvider>)
    window.dispatchEvent(new Event('scroll'))
    act(() => show(r.getByTestId('p1'), 0.3))
    act(() => show(r.getByTestId('p2'), 1))
    await act(() => vi.advanceTimersByTimeAsync(5000))
    expect(calls).toEqual([])
    // Visible now, but the last activity was more than the window ago.
    await act(() => vi.advanceTimersByTimeAsync(40000))
    act(() => show(r.getByTestId('p1'), 1))
    await act(() => vi.advanceTimersByTimeAsync(5000))
    expect(calls).toEqual([])
  })

  it('keyboard or screen reader focus counts as on screen, whatever the scroll position', async () => {
    const { api, calls } = fakeApi()
    const r = render(<ReadingTrackerProvider api={api} enabled><Post id="p1" /></ReadingTrackerProvider>)
    act(() => show(r.getByTestId('p1'), 0.1))
    act(() => r.getByText('Post p1').focus())
    await act(() => vi.advanceTimersByTimeAsync(START_AFTER_MS + 500))
    expect(calls).toEqual(['start'])
  })

  it('the post page counts with no scroll or other input (screen reader users are not excluded)', async () => {
    const { api, calls } = fakeApi()
    render(<ReadingTrackerProvider api={api} enabled><Post id="p1" page /></ReadingTrackerProvider>)
    await act(() => vi.advanceTimersByTimeAsync(START_AFTER_MS + 500))
    expect(calls).toEqual(['start'])
  })
})
