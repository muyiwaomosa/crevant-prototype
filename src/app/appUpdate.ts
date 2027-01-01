import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { workInProgress } from './pageRefresh'
import { usePublishing } from './publishingStore'

/**
 * Keeping an app left open up to date (founder, Jan 1, 2027: an iPhone kept an old Splitpost for days). A phone keeps a
 * home screen app in memory and shows the same page again, so a release never reaches it until it is closed. When a
 * member comes back after a while, this asks for the app's own page and compares the files it names with the ones
 * already loaded. Newer: the page loads again where the member is, unless that could lose something they're doing.
 *
 * It only reads the public page every visit starts with; nothing about the member is sent.
 */

/** Away for less than this (copying a code, reading a message) never starts the page over. */
export const AWAY_MS = 30_000
const RETRY_MS = 2000
const TRIED = 'splitpost-update-tried'

const ASSET = /\/assets\/[\w.-]+\.(?:js|css)/g
const filesIn = (html: string) => Array.from(new Set(html.match(ASSET) ?? [])).sort()

/** The files of the live version, when it isn't the one this page is running; null when it is, or can't be told. */
export async function newerVersion(doc: Document = document): Promise<string | null> {
  const running = new Set(Array.from(doc.querySelectorAll('script[src], link[href]')).flatMap((e) => filesIn(e.getAttribute('src') ?? e.getAttribute('href') ?? '')))
  // A development server names no built files: nothing to compare.
  if (running.size === 0) return null
  const res = await fetch('/', { cache: 'no-store' })
  if (!res.ok) return null
  const live = filesIn(await res.text())
  if (!live.some((f) => f.endsWith('.js')) || live.every((f) => running.has(f))) return null
  return live.join(' ')
}

/** Anything a fresh page could lose or interrupt, beyond what stops a refresh: a camera or full-screen layer, a picked photo, sound playing. */
export function midTask(doc: Document = document): boolean {
  if (workInProgress(doc)) return true
  if (doc.querySelector('[aria-modal="true"]:not([data-policy-layer])')) return true
  if (doc.querySelector('img[src^="blob:"], video[src^="blob:"]')) return true
  return Array.from(doc.querySelectorAll('video')).some((v) => !v.paused && !v.muted)
}

/** Loads the page again for a version, once: if the reload still brings the old one, it isn't tried over and over. */
function reloadFor(version: string, reload: () => void): boolean {
  try {
    if (window.sessionStorage.getItem(TRIED) === version) return false
    window.sessionStorage.setItem(TRIED, version)
  } catch {
    // Without storage a repeat can't be ruled out, so the member's own reload is left to do it.
    return false
  }
  reload()
  return true
}

const reloadPage = () => window.location.reload()

// The mounted app's own check, for pull to refresh.
let checkNow: (() => void) | null = null
/** Pull to refresh asks for a newer app too, not only newer posts. */
export const updateOnPull = () => checkNow?.()

export function AppUpdate({ reload = reloadPage }: { reload?: () => void }) {
  const publishing = usePublishing()
  // A post on its way, or one that failed and can still be retried, lives only in this page.
  const unfinished = useRef(false)
  unfinished.current = publishing?.entries.some((e) => e.job.snapshot.phase !== 'live') ?? false
  const reloadRef = useRef(reload)
  reloadRef.current = reload
  const waiting = useRef<string | null>(null)
  const { pathname } = useLocation()

  useEffect(() => {
    let left: number | null = document.visibilityState === 'hidden' ? Date.now() : null
    let touched = false
    let gone = false
    let timer: ReturnType<typeof setTimeout> | undefined

    const apply = () => {
      if (gone || !waiting.current || document.visibilityState === 'hidden' || unfinished.current || midTask()) return
      reloadFor(waiting.current, reloadRef.current)
    }
    const check = (pulled: boolean, again = true) => {
      newerVersion().then(
        (v) => {
          waiting.current = v
          // Already using the app again: it waits for the next page they open.
          if (pulled || !touched) apply()
        },
        // A phone just woken up may not be online yet.
        () => {
          if (again && !gone) timer = setTimeout(() => check(pulled, false), RETRY_MS)
        },
      )
    }
    const onVisibility = () => {
      clearTimeout(timer)
      if (document.visibilityState === 'hidden') {
        left = Date.now()
        return
      }
      const away = left === null ? 0 : Date.now() - left
      left = null
      if (away < AWAY_MS) return
      touched = false
      check(false)
    }
    const onTouch = () => {
      touched = true
    }
    const pull = () => check(true, false)
    checkNow = pull
    document.addEventListener('visibilitychange', onVisibility)
    const using = ['pointerdown', 'touchstart', 'keydown', 'wheel'] as const
    for (const e of using) document.addEventListener(e, onTouch, { capture: true, passive: true })
    return () => {
      gone = true
      clearTimeout(timer)
      if (checkNow === pull) checkNow = null
      document.removeEventListener('visibilitychange', onVisibility)
      for (const e of using) document.removeEventListener(e, onTouch, { capture: true })
    }
  }, [])

  // A newer version that had to wait: the next page opened is a fresh start anyway.
  const first = useRef(pathname)
  useEffect(() => {
    if (first.current === pathname) return
    first.current = pathname
    // After the new page has drawn, so a camera or sheet it opens counts.
    const t = setTimeout(() => {
      if (waiting.current && !unfinished.current && !midTask()) reloadFor(waiting.current, reloadRef.current)
    }, 50)
    return () => clearTimeout(t)
  }, [pathname])
  return null
}
