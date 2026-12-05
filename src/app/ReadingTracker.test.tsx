// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReadingApi } from './api/reading'
import { ReadingTrackerProvider, useReadingTracker } from './ReadingTracker'
import { START_AFTER_MS } from './readingSession'

const RULES = { maxSessionMs: 1800000, reportEveryMs: 5000, visibleShare: 0.6, viewportShare: 0.6, interactionWindowMs: 30000, maxIntervals: 50, minStretchMs: 1500, scrollSettleShare: 0.25 }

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
/** `ratio` of the post visible, covering `px` of an 800 px viewport (default: a 100 px post). */
function show(el: Element, ratio: number, px = 100 * ratio) {
  for (const o of observers) {
    if (!o.els.has(el)) continue
    o.cb([{ target: el, isIntersecting: ratio > 0, intersectionRatio: ratio, rootBounds: { height: 800 }, intersectionRect: { height: px } } as unknown as IntersectionObserverEntry], o as never)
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

// reading-v3 (founder decision D1): one post at a time, settled viewing, glimpses dropped, 60 % of the post or the viewport.
function postsApi() {
  const calls: { fn: string; post?: string; intervals?: [number, number][] }[] = []
  const sessions = new Map<string, string>()
  const st = (session: string) => ({ session, status: 'recording' as const, qualified: false, visibleMs: 0, requiredMs: 60000, replayed: false })
  const api: ReadingApi = {
    start: async (post) => {
      calls.push({ fn: 'start', post })
      sessions.set(`s-${post}`, post)
      return { eligible: true, state: st(`s-${post}`), format: 'text', rules: RULES }
    },
    report: async (s, _id, intervals) => {
      calls.push({ fn: 'report', post: sessions.get(s), intervals })
      return st(s)
    },
    end: async (s, _id, intervals) => {
      calls.push({ fn: 'end', post: sessions.get(s), intervals })
      return { ...st(s), status: 'not_qualified' }
    },
  }
  return { api, calls }
}
const counted = (calls: ReturnType<typeof postsApi>['calls'], post: string) =>
  calls.filter((c) => c.post === post && c.fn !== 'start').flatMap((c) => c.intervals ?? []).reduce((a, [s, e]) => a + e - s, 0)
function scrollTo(y: number) {
  Object.defineProperty(window, 'scrollY', { value: y, configurable: true, writable: true })
  window.dispatchEvent(new Event('scroll'))
}

describe('ReadingTrackerProvider, reading-v3 rules', () => {
  afterEach(() => {
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true, writable: true })
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
  })

  it('rapid scrolling never counts: no session starts while the feed moves fast, and counting starts once it settles', async () => {
    const { api, calls } = postsApi()
    const r = render(<ReadingTrackerProvider api={api} enabled><Post id="p1" /></ReadingTrackerProvider>)
    act(() => show(r.getByTestId('p1'), 1))
    // 400 px every 100 ms: 4000 px a second, far above a quarter of the viewport (768 px / 4) a second.
    for (let i = 1; i <= 30; i++) {
      act(() => scrollTo(i * 400))
      await act(() => vi.advanceTimersByTimeAsync(100))
    }
    expect(calls).toEqual([])
    // Settled: the session starts a second later and counts.
    await act(() => vi.advanceTimersByTimeAsync(START_AFTER_MS + 6000))
    expect(calls[0]).toEqual({ fn: 'start', post: 'p1' })
    expect(counted(calls, 'p1')).toBeGreaterThan(0)
    r.unmount()
  })

  it('slow scrolling (reading while the feed creeps) still counts', async () => {
    const { api, calls } = postsApi()
    const r = render(<ReadingTrackerProvider api={api} enabled><Post id="p1" /></ReadingTrackerProvider>)
    act(() => show(r.getByTestId('p1'), 1))
    // 10 px every 100 ms: 100 px a second, under 192 px a second.
    for (let i = 1; i <= 80; i++) {
      act(() => scrollTo(i * 10))
      await act(() => vi.advanceTimersByTimeAsync(100))
    }
    expect(calls[0]).toEqual({ fn: 'start', post: 'p1' })
    expect(counted(calls, 'p1')).toBeGreaterThanOrEqual(5000)
    r.unmount()
  })

  it('a 1.2 s glimpse is dropped: the session reports nothing', async () => {
    const { api, calls } = postsApi()
    const r = render(<ReadingTrackerProvider api={api} enabled><Post id="p1" /></ReadingTrackerProvider>)
    window.dispatchEvent(new Event('pointerdown'))
    act(() => show(r.getByTestId('p1'), 1))
    await act(() => vi.advanceTimersByTimeAsync(START_AFTER_MS))
    expect(calls).toEqual([{ fn: 'start', post: 'p1' }])
    await act(() => vi.advanceTimersByTimeAsync(1200))
    act(() => show(r.getByTestId('p1'), 0))
    await act(() => vi.advanceTimersByTimeAsync(10000))
    r.unmount()
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(calls.map((c) => c.fn)).toEqual(['start', 'end'])
    expect(counted(calls, 'p1')).toBe(0)
  })

  it('two posts on screen: only the one most in view counts; the other takes over when it leaves', async () => {
    const { api, calls } = postsApi()
    const r = render(<ReadingTrackerProvider api={api} enabled><Post id="p1" /><Post id="p2" /></ReadingTrackerProvider>)
    window.dispatchEvent(new Event('pointerdown'))
    act(() => show(r.getByTestId('p1'), 0.7, 280))
    act(() => show(r.getByTestId('p2'), 1, 400))
    await act(() => vi.advanceTimersByTimeAsync(START_AFTER_MS + 6000))
    expect(calls.filter((c) => c.fn === 'start').map((c) => c.post)).toEqual(['p2'])
    expect(counted(calls, 'p1')).toBe(0)
    act(() => show(r.getByTestId('p2'), 0))
    await act(() => vi.advanceTimersByTimeAsync(START_AFTER_MS + 6000))
    expect(calls.filter((c) => c.fn === 'start').map((c) => c.post)).toEqual(['p2', 'p1'])
    expect(counted(calls, 'p1')).toBeGreaterThan(0)
    r.unmount()
  })

  it('a tall post that cannot be 60 % visible counts when it covers 60 % of the viewport', async () => {
    const { api, calls } = postsApi()
    const r = render(<ReadingTrackerProvider api={api} enabled><Post id="p1" /></ReadingTrackerProvider>)
    window.dispatchEvent(new Event('pointerdown'))
    // 30 % of a 2000 px post: 600 px, 75 % of the 800 px viewport.
    act(() => show(r.getByTestId('p1'), 0.3, 600))
    await act(() => vi.advanceTimersByTimeAsync(START_AFTER_MS))
    expect(calls).toEqual([{ fn: 'start', post: 'p1' }])
    r.unmount()
  })

  it('a tall post covering only half the viewport (and 20 % visible) does not count', async () => {
    const { api, calls } = postsApi()
    const r = render(<ReadingTrackerProvider api={api} enabled><Post id="p1" /></ReadingTrackerProvider>)
    window.dispatchEvent(new Event('pointerdown'))
    act(() => show(r.getByTestId('p1'), 0.2, 400))
    await act(() => vi.advanceTimersByTimeAsync(START_AFTER_MS + 5000))
    expect(calls).toEqual([])
    r.unmount()
  })

  it('a hidden page (background tab, locked phone) never counts', async () => {
    const { api, calls } = postsApi()
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    const r = render(<ReadingTrackerProvider api={api} enabled><Post id="p1" /></ReadingTrackerProvider>)
    window.dispatchEvent(new Event('pointerdown'))
    act(() => show(r.getByTestId('p1'), 1))
    await act(() => vi.advanceTimersByTimeAsync(20000))
    expect(calls).toEqual([])
    r.unmount()
  })
})
