import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react'
import type { ReadingApi, ReadingState } from './api/reading'
import { createReadingSession, type ReadingSession } from './readingSession'

/**
 * SP-MVP-EXT-001 LR-03 foundations: watches text and photo posts on screen
 * and reports qualified viewing to server-issued reading sessions
 * (readingSession.ts has the rules). NOT MOUNTED on any member screen yet.
 * Inert unless app_features names reading_sessions as on (`enabled`) and the
 * reading API is given; a missing function or the switch turned off makes
 * each session inert at its first call. Separate from ViewTracker
 * (social.post_views), which is never a reward signal and is unchanged.
 *
 * When a post counts as on screen:
 *   * at least the server's share of it is visible (default half), or, for a
 *     post taller than the screen, it fills at least half the viewport (so
 *     zoomed and magnified screens are not excluded);
 *   * or keyboard or screen reader focus is inside it (document.activeElement);
 *   * or it is the post's own page (`page`): opening the page and staying on
 *     it counts, whatever the scroll position.
 * And only while the page is visible and the member has been active within
 * the server's interaction window (scroll, wheel, tap, key or focus change).
 * The post's own page counts as an interaction when it opens.
 *
 * Accessibility, and its limits: nothing depends on scroll speed alone (a
 * scroll is one kind of activity among taps, keys and focus changes), and the
 * post page path qualifies within the rule's time without further input.
 * Limitations to keep in mind before switching it on: a screen reader in
 * browse mode reading a feed may move its virtual cursor without moving
 * focus or firing events, so after the interaction window it stops counting
 * there (the post page path still works); switch access and voice control
 * users are covered only as far as their tools fire key, pointer or focus
 * events. Text-to-speech speed and reading speed differ from the illustrative
 * words-per-second rule. These need testing with assistive technology users
 * before the founder sets values.
 */
type Watched = { session: ReadingSession; ratio: number; fills: boolean; page: boolean; visibleShare: number; windowMs: number }
type Tracker = { observe: (el: Element, postId: string, page: boolean) => () => void }

const TrackerContext = createContext<Tracker | null>(null)

const DEFAULT_SHARE = 0.5
const DEFAULT_WINDOW_MS = 30000
const ACTIVITY_EVENTS = ['scroll', 'wheel', 'pointerdown', 'keydown', 'touchstart', 'focusin'] as const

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
            const viewport = entry.rootBounds?.height ?? window.innerHeight
            w.fills = entry.isIntersecting && viewport > 0 && entry.intersectionRect.height >= viewport / 2
            w.session.poke()
          }
        },
        { threshold: [0, 0.25, 0.5, 0.75, 1] },
      )
      map.forEach((_, el) => observer!.observe(el))
    }
    observerRef.current = observer
    return () => {
      for (const e of ACTIVITY_EVENTS) window.removeEventListener(e, touch, { capture: true })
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
        ratio: 0,
        fills: false,
        page,
        visibleShare: DEFAULT_SHARE,
        windowMs: DEFAULT_WINDOW_MS,
        session: createReadingSession({
          api,
          postId,
          now,
          signals: () => {
            const focused = typeof document !== 'undefined' && document.activeElement !== null && el.contains(document.activeElement)
            return {
              onScreen: w.page || focused || w.fills || w.ratio >= w.visibleShare,
              pageVisible: document.visibilityState === 'visible',
              activeUntil: lastActivity.current + w.windowMs,
            }
          },
          onRules: (r) => {
            w.visibleShare = r.visibleShare
            w.windowMs = r.interactionWindowMs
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
