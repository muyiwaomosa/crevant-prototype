import clsx from 'clsx'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate, useNavigationType, useSearchParams, type Location } from 'react-router-dom'
import { ChevronLeft } from 'lucide-react'
import { useAppApi } from './AppApiContext'
import { loadFeatures, peekFeatures } from './onboarding'
import { SESSION_STORAGE_PREFIX, registerSessionCache } from './sessionCaches'

/**
 * SP-UX-002 v1.3, stream S3 (04-TECHNICAL-IMPACT §7, "Navigation"): Back that
 * goes back inside the app, state in the address, kept scroll positions.
 * Everything here is behind the ux13_navigation switch (app_features; absent
 * means off): with it off, nothing in this file renders or runs.
 */

/** The two S3 switches, read the way every other switch is (app_features, once per page load). Absent means off. */
export function useUx13(): { navigation: boolean; layout: boolean } {
  const api = useAppApi()
  // Read synchronously once loaded, so a page coming back renders its kept state in its first frame.
  const [f, setF] = useState(() => peekFeatures(api))
  useEffect(() => {
    let live = true
    loadFeatures(api).then((x) => live && setF(x))
    return () => {
      live = false
    }
  }, [api])
  return { navigation: f?.ux13Navigation === true, layout: f?.ux13Layout === true }
}

/** A cacheKey for useLoad while ux13_navigation is on; undefined (no caching, as before) otherwise. */
export function useListCacheKey(key: string | null | undefined): string | undefined {
  return useUx13().navigation && key ? key : undefined
}

// ---------------------------------------------------------------------------
// Back.

/**
 * For each history entry seen in this tab: the address it was opened from
 * inside the members area (null: none). Filled by <HistoryTracker>.
 */
const openedFrom = new Map<string, string | null>()
registerSessionCache(() => openedFrom.clear())

/** Whether the entry before this one is a page of the app (so Back can simply go back). */
export function canGoBackInApp(location: Pick<Location, 'key'>): boolean {
  if (openedFrom.has(location.key)) {
    const from = openedFrom.get(location.key)
    return !!from && /^\/app(\/|\?|$)/.test(from)
  }
  // Not seen in this page load (after a reload): the router numbers its own entries; 0 is the one the tab opened on.
  try {
    const idx = (window.history.state as { idx?: unknown } | null)?.idx
    return typeof idx === 'number' && idx > 0
  } catch {
    return false
  }
}

/** The address (path and query) this entry was opened from inside the app, when known. */
export function openedFromInApp(location: Pick<Location, 'key'>): string | null {
  return openedFrom.get(location.key) ?? null
}

/** Remembers where each entry was opened from (mounted once, in the members area's shell). */
export function HistoryTracker() {
  const location = useLocation()
  const type = useNavigationType()
  const last = useRef<Location | null>(null)
  useLayoutEffect(() => {
    const prev = last.current
    if (prev && prev.key !== location.key) {
      if (type === 'PUSH') openedFrom.set(location.key, prev.pathname + prev.search)
      // A replaced entry keeps the one before it.
      else if (type === 'REPLACE' && openedFrom.has(prev.key)) openedFrom.set(location.key, openedFrom.get(prev.key) ?? null)
    }
    last.current = location
  }, [location, type])
  return null
}

/** Back: to the previous entry when it is a page of the app, else to the screen's parent. */
export function useBack(parent: string): () => void {
  const navigate = useNavigate()
  const location = useLocation()
  return useCallback(() => {
    if (canGoBackInApp(location)) navigate(-1)
    else navigate(parent)
  }, [location, navigate, parent])
}

/** The approved Back control: a 44px round button with a chevron ("cover": over a profile cover, 40px on a dark disc). */
export function BackButton({ parent, label = 'Back', tone = 'plain', className }: { parent: string; label?: string; tone?: 'plain' | 'cover'; className?: string }) {
  const back = useBack(parent)
  return (
    <button
      type="button"
      onClick={back}
      aria-label={label}
      title={label}
      data-testid="nav-back"
      className={clsx(
        'grid shrink-0 place-items-center rounded-full transition-colors duration-150 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500',
        tone === 'cover' ? 'size-10 bg-brand-900/60 text-paper hover:bg-brand-900/75' : 'size-11 text-ink-900 hover:bg-ink-100',
        className,
      )}
    >
      <ChevronLeft className="size-[22px]" strokeWidth={2.2} aria-hidden="true" />
    </button>
  )
}

/** A page's own Back: the approved Back while ux13_navigation is on, else the page's fixed link (children) as before. */
export function NavBack({ parent, children, className }: { parent: string; children: ReactNode; className?: string }) {
  const { navigation } = useUx13()
  if (!navigation) return <>{children}</>
  return <BackButton parent={parent} className={clsx('-ml-2.5 mb-1', className)} />
}

/** Pages with no Back of their own, and where Back goes when there is no page of the app to go back to. */
const SHELL_BACK: Array<[RegExp, string]> = [
  [/^\/app\/settings$/, '/app/profile'],
  [/^\/app\/settings\/[^/]+$/, '/app/settings'],
  [/^\/app\/(account|clique|saved|notices|moderation|ads|control)$/, '/app/settings'],
  [/^\/app\/insights$/, '/app/profile'],
]

/** The parent of a page that gets its Back from the shell, or null. */
export function shellBackParent(pathname: string): string | null {
  const p = pathname.replace(/\/+$/, '') || '/'
  for (const [re, parent] of SHELL_BACK) if (re.test(p)) return parent
  return null
}

/** Back above Settings, every Settings page and Insights (they have no Back of their own). */
export function ShellBack() {
  const { pathname } = useLocation()
  const parent = shellBackParent(pathname)
  if (!parent) return null
  return (
    <div className="-ml-2.5 mb-1" data-testid="shell-back">
      <BackButton parent={parent} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// State in the address.

/**
 * One search parameter as state, kept in the address. While ux13_navigation is
 * on a change is a new history entry (push), so Back undoes it and a reload
 * keeps it; otherwise it replaces the entry, as before.
 */
export function useUrlParamSetter() {
  const [params, setParams] = useSearchParams()
  const { navigation } = useUx13()
  return {
    params,
    push: navigation,
    set: (next: URLSearchParams) => setParams(next, { replace: !navigation }),
  }
}

/**
 * v8.3 Back (founder, Dec 26): a segment or tab of a page (a choice among `choices`) kept in the address as ?param=, so
 * Back from a post opened under it returns to the same segment, and a reload keeps it. A change replaces the entry (the
 * segment belongs to the page: Back leaves the page, as Discover's tabs do, D8), keeping the entry's state; the default
 * (`fallback`, or the first choice) is left out of the address. Anything unknown in the address reads as the default.
 */
export function useUrlChoice<T extends string>(param: string, choices: readonly T[], fallback?: T): [T, (next: T) => void] {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const base = fallback ?? choices[0]
  const raw = params.get(param)
  const value = raw !== null && (choices as readonly string[]).includes(raw) ? (raw as T) : base
  const set = useCallback(
    (next: T) => {
      const p = new URLSearchParams(params)
      if (next === base) p.delete(param)
      else p.set(param, next)
      if (p.toString() === params.toString()) return
      setParams(p, { replace: true, state: location.state, preventScrollReset: true })
    },
    [params, setParams, param, base, location.state],
  )
  return [value, set]
}

// ---------------------------------------------------------------------------
// Kept scroll positions.

const SCROLL_PREFIX = `${SESSION_STORAGE_PREFIX}nav.scroll.`
const positions = new Map<string, number>()
registerSessionCache(() => positions.clear())

function readPosition(key: string): number | null {
  if (positions.has(key)) return positions.get(key) ?? null
  try {
    const v = window.sessionStorage.getItem(SCROLL_PREFIX + key)
    return v === null ? null : Number(v) || 0
  } catch {
    return null
  }
}

function writePosition(key: string, y: number) {
  const v = Math.max(0, Math.round(y))
  positions.set(key, v)
  try {
    window.sessionStorage.setItem(SCROLL_PREFIX + key, String(v))
  } catch {
    /* storage blocked: kept for this page load only */
  }
}

function scrollWindowTo(y: number) {
  try {
    window.scrollTo(0, y)
  } catch {
    /* scrolling is a nicety */
  }
}

/** While Back is putting the page where it was: positions are not recorded (a page still growing is not the member's place). */
let restoring = false

/**
 * Per-entry scroll restoration: each history entry keeps its own position.
 * Back (and a reload) returns to it, retrying while the page's data arrives
 * and holding it while the page settles, and stops as soon as the member
 * scrolls themselves; a new page opens at the top.
 */
export function ScrollRestoration() {
  const location = useLocation()
  const type = useNavigationType()
  const current = useRef(location.key)
  const path = useRef<string | null>(null)
  const cancel = useRef<(() => void) | null>(null)

  useEffect(() => {
    const onScroll = () => {
      if (!restoring) writePosition(current.current, window.scrollY)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    let before: ScrollRestoration | undefined
    try {
      before = window.history.scrollRestoration
      window.history.scrollRestoration = 'manual'
    } catch {
      /* not supported */
    }
    return () => {
      window.removeEventListener('scroll', onScroll)
      cancel.current?.()
      try {
        if (before) window.history.scrollRestoration = before
      } catch {
        /* not supported */
      }
    }
  }, [])

  useLayoutEffect(() => {
    cancel.current?.()
    cancel.current = null
    current.current = location.key
    const samePage = path.current === location.pathname
    path.current = location.pathname
    const y = type === 'POP' ? readPosition(location.key) : null
    if (y !== null) {
      cancel.current = restoreScroll(() => window.scrollY, scrollWindowTo, y, (settled) => {
        // The member's place is where the page ended up (the target, or as near as the page now allows).
        if (settled) writePosition(location.key, window.scrollY)
      })
      return
    }
    // A new page opens at the top; a change within the same page (a tab, a search) stays where it is.
    if (type !== 'POP' && !samePage) scrollWindowTo(0)
  }, [location.key, location.pathname, type])
  return null
}

/** Frames Back keeps trying (about two and a half seconds at 60 Hz) and frames the target must hold before it stops. */
export const RESTORE_MAX_FRAMES = 150
export const RESTORE_HOLD_FRAMES = 20

/**
 * Puts a scroller at `target` and keeps it there while the page settles: each frame, if it is not there (the content
 * is still arriving, or a layout change pulled it back), it is moved again. It stops once the position has held for
 * RESTORE_HOLD_FRAMES frames, after RESTORE_MAX_FRAMES, or the moment the member scrolls themselves (wheel, touch, key,
 * pointer). For the page (page: true) the window's position writes are paused meanwhile, so a page that is momentarily
 * short never overwrites the kept place. Exported for the tests (the scroller is passed in as a getter and a setter).
 */
export function restoreScroll(
  get: () => number,
  set: (v: number) => void,
  target: number,
  done?: (settled: boolean) => void,
  { page = true }: { page?: boolean } = {},
): () => void {
  let stopped = false
  let frames = 0
  let held = 0
  const events = ['wheel', 'touchstart', 'keydown', 'mousedown', 'pointerdown'] as const
  const finish = (settled: boolean) => {
    if (stopped) return
    stopped = true
    if (page) restoring = false
    for (const e of events) window.removeEventListener(e, interrupt)
    done?.(settled)
  }
  const interrupt = () => finish(false)
  for (const e of events) window.addEventListener(e, interrupt, { passive: true })
  if (page) restoring = true
  const raf = typeof window.requestAnimationFrame === 'function' ? window.requestAnimationFrame.bind(window) : null
  const step = () => {
    if (stopped) return
    if (Math.abs(get() - target) > 1) {
      held = 0
      set(target)
    }
    if (Math.abs(get() - target) <= 1) held++
    if (!raf) return finish(true)
    if (held >= RESTORE_HOLD_FRAMES || frames++ >= RESTORE_MAX_FRAMES) return finish(true)
    raf(step)
  }
  step()
  return () => finish(false)
}

/**
 * A horizontal row's own kept position (SP-UX-002 v1.3 AC-2.2-1, ux13_navigation only): each history entry keeps
 * where the row (id, unique on the page) was scrolled to, in session storage, and Back (or a reload) returns to it once
 * the row has its content (ready), retrying while its cards arrive (v8.3: the Home Trending carousel, the Clique strip,
 * Discover's rows). The key is the history entry, the page's address and the row, so one row never takes another
 * page's place. With the switch off, nothing is kept or restored, as before.
 */
export function useKeptScrollX<T extends HTMLElement>(id: string, ready = true) {
  const { navigation } = useUx13()
  const location = useLocation()
  const type = useNavigationType()
  const ref = useRef<T | null>(null)
  const key = keptRowKey(location, id)
  const restored = useRef<{ key: string; el: T } | null>(null)
  const busy = useRef(false)
  const stop = useRef<(() => void) | null>(null)
  // No dependencies: the row may appear in any render (once its data is in); the checks below make the rest a no-op.
  useLayoutEffect(() => {
    const el = ref.current
    if (!navigation || !ready || !el) return
    // Once per entry and per element (a row drawn again, say after its data refreshed, is put back too).
    if (restored.current?.key === key && restored.current.el === el) return
    restored.current = { key, el }
    stop.current?.()
    stop.current = null
    const x = type === 'POP' ? readPosition(key) : null
    if (x === null || x <= 0) return
    busy.current = true
    stop.current = restoreScroll(
      () => el.scrollLeft,
      (v) => {
        try {
          el.scrollLeft = v
        } catch {
          /* scrolling is a nicety */
        }
      },
      x,
      () => {
        busy.current = false
      },
      { page: false },
    )
  })
  useEffect(
    () => () => {
      stop.current?.()
      stop.current = null
      restored.current = null
    },
    [],
  )
  useEffect(() => {
    const el = ref.current
    if (!navigation || !ready || !el) return
    const onScroll = () => {
      if (!busy.current) writePosition(key, el.scrollLeft)
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [navigation, ready, key])
  return ref
}

/** The kept key of a row: the history entry, the page's address and the row's id. */
export function keptRowKey(location: Pick<Location, 'key' | 'pathname' | 'search'>, id: string): string {
  return `${location.key}.x.${location.pathname}${location.search}.${id}`
}

// ---------------------------------------------------------------------------
// Kept open and closed parts of a page.

const OPEN_PREFIX = `${SESSION_STORAGE_PREFIX}nav.open.`
const opened = new Map<string, boolean>()
registerSessionCache(() => opened.clear())

// The entry a tab opened on has no key of its own in the browser's history (the router calls it "default" in every page
// load), so its state is kept for this page load only: a fresh load of the page opens closed.
const ownKey = (key: string) => !key.startsWith('default.')

function readOpen(key: string): boolean | null {
  if (opened.has(key)) return opened.get(key) ?? null
  if (!ownKey(key)) return null
  try {
    const v = window.sessionStorage.getItem(OPEN_PREFIX + key)
    return v === null ? null : v === '1'
  } catch {
    return null
  }
}

function writeOpen(key: string, open: boolean) {
  opened.set(key, open)
  if (!ownKey(key)) return
  try {
    window.sessionStorage.setItem(OPEN_PREFIX + key, open ? '1' : '0')
  } catch {
    /* storage blocked: kept for this page load only */
  }
}

/**
 * Whether a part of the page (id, unique on the page; a panel, say) is open, kept for each history entry the way scroll
 * positions are (SP-UX-002 v1.3 journey 1: Back returns you where you were). Back (or a reload) to an entry shows it as
 * it was left; a new entry (a fresh visit) starts closed, and a change within the page (a filter, a tab) carries the
 * current state to its new entry. Kept in session storage, cleared on sign-out with the other session caches.
 */
export function useKeptOpen(id: string): [boolean, (next: boolean | ((open: boolean) => boolean)) => void] {
  const location = useLocation()
  const type = useNavigationType()
  const key = `${location.key}.${id}`
  const [open, setOpenState] = useState(() => (type === 'POP' ? readOpen(key) : null) ?? false)
  const shown = useRef({ key, open })
  useLayoutEffect(() => {
    if (shown.current.key === key) return
    // Another entry while the page stays: Back shows how that entry was left (closed if never opened); a new one keeps
    // what is on screen.
    const open = type === 'POP' ? (readOpen(key) ?? false) : shown.current.open
    if (type !== 'POP' && open) writeOpen(key, true)
    if (open !== shown.current.open) setOpenState(open)
    shown.current = { key, open }
  }, [key, type])
  const setOpen = useCallback(
    (next: boolean | ((open: boolean) => boolean)) => {
      const value = typeof next === 'function' ? next(shown.current.open) : next
      shown.current = { key: shown.current.key, open: value }
      writeOpen(shown.current.key, value)
      setOpenState(value)
    },
    [],
  )
  return [open, setOpen]
}
