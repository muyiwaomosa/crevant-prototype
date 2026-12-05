import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { D1_DEFAULTS, type ReadingApi, type ReadingState } from './api/reading'
import { createReadingSession, type ReadingSession } from './readingSession'

/**
 * SP-MVP-EXT-001 LR-03: watches text and photo posts on screen and reports
 * qualified viewing to server-issued reading sessions (readingSession.ts has
 * the rules). Inert unless app_features names reading_sessions as on
 * (`enabled`) and the reading API is given; a missing function or the switch
 * turned off makes each session inert at its first call. Separate from
 * ViewTracker (social.post_views), which is never a reward signal and is
 * unchanged.
 *
 * When a post counts as on screen (reading-v3, founder decision D1):
 *   * at least the server's share of it is visible (60 %), or its visible
 *     part covers at least the server's share of the viewport height (60 %),
 *     so a long text post or a tall portrait photo that can never be 60 %
 *     visible still counts (zoomed and magnified screens are not excluded);
 *   * or keyboard or screen reader focus is inside it (document.activeElement);
 *   * or it is the post's own page (`page`): opening the page and staying on
 *     it counts, whatever the scroll position.
 * One post at a time: only the post most in view counts (its own page first,
 * then the post holding focus, then the post with the most of its height on
 * screen). The server enforces it too: it credits each moment of real time to
 * at most one reading session per member.
 * And only while the page is visible, the member has been active within the
 * server's interaction window (scroll, wheel, tap, key or focus change), and
 * the feed is settled: while the page or any scroll container moves faster
 * than the server's scroll settle share of the viewport height a second (a
 * quarter), counting pauses; it resumes once the scrolling settles. A stretch
 * on screen shorter than the server's minimum (1.5 s) is never reported
 * (readingSession.ts). The post page counts as an interaction when it opens.
 *
 * Accessibility, and its limits: slow scrolling (reading while scrolling a
 * line at a time), taps, keys and focus changes all count; a keyboard page
 * jump pauses counting only until the page settles; the post page path
 * qualifies within the rule's time without further input. Limitations to
 * keep in mind: a screen reader in browse mode reading a feed may move its
 * virtual cursor without moving focus or firing events, so after the
 * interaction window it stops counting there (the post page path still
 * works); switch access and voice control users are covered only as far as
 * their tools fire key, pointer or focus events. Text-to-speech speed and
 * reading speed differ from the words-per-second rule.
 */
type Watched = {
  session: ReadingSession
  el: Element
  /** The visible share of the post, its visible height and the viewport's height (px). */
  ratio: number
  visiblePx: number
  viewport: number
  page: boolean
  visibleShare: number
  viewportShare: number
  windowMs: number
}
type Tracker = { observe: (el: Element, postId: string, page: boolean) => () => void }

const TrackerContext = createContext<Tracker | null>(null)

const DEFAULT_WINDOW_MS = 30000
const ACTIVITY_EVENTS = ['wheel', 'pointerdown', 'keydown', 'touchstart', 'focusin'] as const
/** Counting resumes this long after the last fast scroll movement. */
export const SETTLE_MS = 300
// Fine enough to see 60 % of a post (or of the viewport, for a tall one) and which post is most in view.
const THRESHOLDS = Array.from({ length: 21 }, (_, i) => i / 20)

const focusedIn = (el: Element) => typeof document !== 'undefined' && document.activeElement !== null && el.contains(document.activeElement)
/** On screen by the rule: enough of the post, or enough of the viewport covered by it. */
const inView = (w: Watched) =>
  w.ratio > 0 && (w.ratio >= w.visibleShare || (w.viewport > 0 && w.visiblePx >= w.viewport * w.viewportShare))
/** The one post that may count now: its own page, then focus, then the most of its height on screen. */
function leaderOf(map: Map<Element, Watched>): Watched | null {
  let best: Watched | null = null
  let bestRank = -1
  for (const w of map.values()) {
    const rank = w.page ? 3e9 : focusedIn(w.el) ? 2e9 : inView(w) ? w.visiblePx : -1
    if (rank > bestRank) {
      best = w
      bestRank = rank
    }
  }
  return best
}
/** The vertical scroll position of whatever scrolled (the page, or a scroll container). */
function scrollTopOf(target: EventTarget | null): number {
  if (target instanceof Element && target !== document.documentElement && target !== document.body) return target.scrollTop
  return window.scrollY || document.documentElement?.scrollTop || 0
}

export function ReadingTrackerProvider({
  api,
  enabled,
  children,
  onState,
}: {
  /** The reading calls (createReadingApi); null keeps the tracker inert. */
  api: ReadingApi | null
  /** Features().readingSessions: the switch is on and the functions exist. */
  enabled: boolean
  children: ReactNode
  onState?: (postId: string, state: ReadingState) => void
}) {
  const active = enabled && api !== null && typeof window !== 'undefined'
  const watched = useRef(new Map<Element, Watched>())
  const observerRef = useRef<IntersectionObserver | null>(null)
  const lastActivity = useRef(Number.NEGATIVE_INFINITY)
  // Counting pauses until this time: the feed was scrolling fast.
  const movingUntil = useRef(Number.NEGATIVE_INFINITY)
  const settleShare = useRef<number>(D1_DEFAULTS.scrollSettleShare)
  const stateRef = useRef(onState)
  stateRef.current = onState

  useEffect(() => {
    if (!active) return
    const map = watched.current
    const now = () => performance.now()
    const pokeAll = () => map.forEach((w) => w.session.poke())
    const touch = () => {
      lastActivity.current = now()
      pokeAll()
    }
    // Scroll speed, per scroll container: faster than the settle share of the viewport height a second pauses counting.
    const last = new Map<EventTarget, { top: number; t: number }>()
    let settleTimer: ReturnType<typeof setTimeout> | null = null
    const onScroll = (e: Event) => {
      const t = now()
      const target = e.target ?? window
      const top = scrollTopOf(e.target)
      const prev = last.get(target)
      last.set(target, { top, t })
      const viewport = window.innerHeight || 1
      // The movement since the previous sample (at least one frame apart, so no sample looks infinitely fast).
      if (prev && t - prev.t < 1000 && (Math.abs(top - prev.top) / Math.max(t - prev.t, 16)) * 1000 > viewport * settleShare.current) {
        movingUntil.current = t + SETTLE_MS
        if (settleTimer !== null) clearTimeout(settleTimer)
        settleTimer = setTimeout(() => {
          settleTimer = null
          pokeAll()
        }, SETTLE_MS + 1)
      }
      touch()
    }
    window.addEventListener('scroll', onScroll, { passive: true, capture: true })
    for (const e of ACTIVITY_EVENTS) window.addEventListener(e, touch, { passive: true, capture: true })
    document.addEventListener('visibilitychange', pokeAll)
    const onLeave = () => map.forEach((w) => w.session.dispose())
    window.addEventListener('pagehide', onLeave)
    let observer: IntersectionObserver | null = null
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            const w = map.get(entry.target)
            if (!w) continue
            w.ratio = entry.isIntersecting ? entry.intersectionRatio : 0
            w.viewport = entry.rootBounds?.height ?? window.innerHeight
            w.visiblePx = entry.isIntersecting ? entry.intersectionRect.height : 0
          }
          // Which post is most in view may have changed: every session re-checks.
          pokeAll()
        },
        { threshold: THRESHOLDS },
      )
      map.forEach((_, el) => observer!.observe(el))
    }
    observerRef.current = observer
    return () => {
      window.removeEventListener('scroll', onScroll, { capture: true })
      for (const e of ACTIVITY_EVENTS) window.removeEventListener(e, touch, { capture: true })
      if (settleTimer !== null) clearTimeout(settleTimer)
      document.removeEventListener('visibilitychange', pokeAll)
      window.removeEventListener('pagehide', onLeave)
      observer?.disconnect()
      observerRef.current = null
      map.forEach((w) => w.session.dispose())
      map.clear()
    }
  }, [active])

  const observe = useCallback(
    (el: Element, postId: string, page: boolean) => {
      if (!active || !api) return () => undefined
      const map = watched.current
      const now = () => performance.now()
      if (page) lastActivity.current = now()
      const w: Watched = {
        el,
        ratio: 0,
        visiblePx: 0,
        viewport: 0,
        page,
        visibleShare: D1_DEFAULTS.visibleShare,
        viewportShare: D1_DEFAULTS.viewportShare,
        windowMs: DEFAULT_WINDOW_MS,
        session: createReadingSession({
          api,
          postId,
          now,
          signals: () => ({
            // On screen by the rule, and the one post most in view (only one post counts at a time).
            onScreen: leaderOf(map) === w,
            pageVisible: document.visibilityState === 'visible',
            activeUntil: lastActivity.current + w.windowMs,
            settled: now() >= movingUntil.current,
          }),
          onRules: (r) => {
            w.visibleShare = r.visibleShare
            w.viewportShare = r.viewportShare
            w.windowMs = r.interactionWindowMs
            settleShare.current = r.scrollSettleShare
          },
          onState: (s) => stateRef.current?.(postId, s),
        }),
      }
      map.set(el, w)
      observerRef.current?.observe(el)
      w.session.poke()
      return () => {
        w.session.dispose()
        observerRef.current?.unobserve(el)
        map.delete(el)
        // Another post may now be the one most in view.
        map.forEach((x) => x.session.poke())
      }
    },
    [active, api],
  )

  const value = useMemo(() => (active ? { observe } : null), [active, observe])
  return <TrackerContext.Provider value={value}>{children}</TrackerContext.Provider>
}

/**
 * A ref callback for a post's element. Does nothing outside an enabled
 * ReadingTrackerProvider, for the member's own posts (the server refuses them
 * too) and for videos (they use video sessions). `page`: the post's own page.
 */
export function useReadingTracker(postId: string, opts: { own?: boolean; video?: boolean; page?: boolean } = {}) {
  const tracker = useContext(TrackerContext)
  const cleanup = useRef<(() => void) | null>(null)
  const skip = !tracker || opts.own === true || opts.video === true
  const page = opts.page === true
  useEffect(() => () => cleanup.current?.(), [])
  return useCallback(
    (el: Element | null) => {
      cleanup.current?.()
      cleanup.current = null
      if (el && !skip && tracker) cleanup.current = tracker.observe(el, postId, page)
    },
    [tracker, postId, skip, page],
  )
}
