import { useEffect, useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { updateOnPull } from './appUpdate'
import { loadsWaiting, refreshPage, workInProgress } from './pageRefresh'

/** How far the finger pulls down, in CSS pixels, before letting go refreshes. */
export const PULL_DISTANCE = 80
const SPIN_AT_LEAST_MS = 600
const SPIN_AT_MOST_MS = 8000

/**
 * Only an app opened from an iPhone or iPad home screen needs this: Apple gives it no pull to refresh and no reload
 * button. Every other browser has its own, and two would refresh twice.
 */
export function needsPullToRefresh(w: Window = window): boolean {
  return (w.navigator as Navigator & { standalone?: boolean }).standalone === true
}

/** Whether a touch starts on the page itself: not on a layer over it, nor inside something already scrolled down. */
function onThePage(target: EventTarget | null): boolean {
  let el = target instanceof Element ? target : null
  if (!el?.closest('[data-testid="member-shell"]') || el.closest('[role="dialog"]')) return false
  for (; el && el !== document.body; el = el.parentElement) {
    if (el.scrollTop > 0 || getComputedStyle(el).position === 'fixed') return false
  }
  return true
}

/** Pull down at the top of a page to refresh it. The page's own bounce is the system's; this adds the spinner and the refresh. */
export function PullToRefresh() {
  return needsPullToRefresh() ? <Puller /> : null
}

function Puller() {
  const [pull, setPull] = useState(0)
  const [spinning, setSpinning] = useState(false)
  const busy = useRef(false)
  useEffect(() => {
    let start: { x: number; y: number } | null = null
    let down = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const show = (d: number) => {
      down = d
      setPull(d)
    }
    const stop = () => {
      start = null
      show(0)
    }
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return stop()
      if (busy.current || window.scrollY > 0 || !onThePage(e.target) || workInProgress()) return
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY }
    }
    const onMove = (e: TouchEvent) => {
      if (!start) return
      if (e.touches.length !== 1 || window.scrollY > 0) return stop()
      const dx = Math.abs(e.touches[0].clientX - start.x)
      const dy = e.touches[0].clientY - start.y
      // Sideways (a carousel) or up (reading on) isn't a pull.
      if (down === 0 && (dx > 10 || dy < -10) && dx >= dy) return stop()
      show(Math.max(0, dy))
    }
    const onEnd = () => {
      const far = !!start && down >= PULL_DISTANCE
      stop()
      if (!far || !refreshPage()) return
      updateOnPull()
      busy.current = true
      setSpinning(true)
      const began = Date.now()
      const check = () => {
        const t = Date.now() - began
        if (t < SPIN_AT_MOST_MS && (t < SPIN_AT_LEAST_MS || loadsWaiting() > 0)) {
          timer = setTimeout(check, 100)
          return
        }
        busy.current = false
        setSpinning(false)
      }
      timer = setTimeout(check, 100)
    }
    const passive = { passive: true }
    document.addEventListener('touchstart', onStart, passive)
    document.addEventListener('touchmove', onMove, passive)
    document.addEventListener('touchend', onEnd)
    document.addEventListener('touchcancel', stop)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('touchstart', onStart)
      document.removeEventListener('touchmove', onMove)
      document.removeEventListener('touchend', onEnd)
      document.removeEventListener('touchcancel', stop)
    }
  }, [])
  const part = spinning ? 1 : Math.min(1, pull / PULL_DISTANCE)
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+8px)] z-50 flex justify-center">
      {part > 0.1 && (
        <span
          data-testid="pull-to-refresh"
          data-state={spinning ? 'refreshing' : part >= 1 ? 'ready' : 'pulling'}
          className="grid size-10 place-items-center rounded-full bg-surface-elevated text-brand-700 shadow-md ring-1 ring-hairline"
          style={{ opacity: part }}
        >
          <RefreshCw
            className={spinning ? 'size-5 animate-spin motion-reduce:animate-none' : 'size-5'}
            style={spinning ? undefined : { transform: `rotate(${Math.round(part * 270)}deg)` }}
            aria-hidden="true"
          />
          {spinning && <span className="sr-only">Refreshing…</span>}
        </span>
      )}
    </div>
  )
}
