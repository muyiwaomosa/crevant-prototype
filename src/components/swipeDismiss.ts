import { useCallback, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'

/**
 * Swipe down to dismiss a bottom sheet (SP-UX-001 r2): the shared behaviour
 * behind every Sheet. A drag that starts on the sheet's handle area follows
 * the finger (downwards only), and on release the sheet either closes (far
 * enough, or flicked fast enough) or springs back. Pointer events, so touch,
 * pen and mouse all work the same way. With reduced motion nothing travels on
 * its own: the sheet still follows the finger, but it closes and settles back
 * at once, without an animated slide.
 */

/** How far (px) a drag has to travel to close the sheet: a quarter of its height, between 64 and 160px. */
export function dismissDistance(height: number): number {
  if (!(height > 0)) return 96
  return Math.max(64, Math.min(160, height * 0.25))
}

/** A flick this fast (px per ms, downwards) closes the sheet even when it is short. */
export const DISMISS_VELOCITY = 0.5
/** A flick only counts after a little travel, so a tap never closes the sheet. */
const MIN_FLICK = 16

export function shouldDismiss(dy: number, velocity: number, height: number): boolean {
  if (dy >= dismissDistance(height)) return true
  return dy >= MIN_FLICK && velocity >= DISMISS_VELOCITY
}

export function prefersReducedMotion(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

/** From 900px the sheet is a centred dialog: no swipe there (the close button, Escape and the scrim still work). */
function isDesktop(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 900px)').matches
  } catch {
    return false
  }
}

type Drag = { id: number; startY: number; dy: number; samples: Array<[number, number]> }

const SETTLE = 'transform 220ms cubic-bezier(0.2, 0.9, 0.3, 1.2)'
const LEAVE = 'transform 180ms ease-in'

/**
 * Returns pointer handlers for the drag area. `sheet` is the element that
 * moves, `scrim` the backdrop that fades with it.
 */
export function useSwipeToDismiss({
  sheet,
  scrim,
  onDismiss,
}: {
  sheet: RefObject<HTMLElement | null>
  scrim?: RefObject<HTMLElement | null>
  onDismiss: () => void
}) {
  const drag = useRef<Drag | null>(null)
  const leaving = useRef(false)

  const paint = useCallback(
    (dy: number, transition: string) => {
      const el = sheet.current
      if (!el) return
      el.style.transition = transition
      el.style.transform = dy > 0 ? `translateY(${dy}px)` : ''
      const s = scrim?.current
      if (s) {
        const h = el.getBoundingClientRect().height || 400
        s.style.transition = transition ? transition.replace('transform', 'opacity') : ''
        s.style.opacity = dy > 0 ? String(Math.max(0.2, 1 - dy / h)) : ''
      }
    },
    [sheet, scrim],
  )

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (leaving.current || isDesktop()) return
      if (e.pointerType === 'mouse' && e.button !== 0) return
      // The close button keeps working as a button.
      if ((e.target as HTMLElement).closest?.('button, a, input, textarea, select')) return
      drag.current = { id: e.pointerId, startY: e.clientY, dy: 0, samples: [[performance.now(), e.clientY]] }
      try {
        e.currentTarget.setPointerCapture?.(e.pointerId)
      } catch {
        // Not every environment can capture; the drag still works while the pointer stays on the handle.
      }
      paint(0, '')
    },
    [paint],
  )

  const onPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      const d = drag.current
      if (!d || d.id !== e.pointerId) return
      d.dy = Math.max(0, e.clientY - d.startY)
      d.samples.push([performance.now(), e.clientY])
      if (d.samples.length > 5) d.samples.shift()
      paint(d.dy, '')
    },
    [paint],
  )

  const finish = useCallback(
    (e: ReactPointerEvent<HTMLElement>, cancelled: boolean) => {
      const d = drag.current
      if (!d || d.id !== e.pointerId) return
      drag.current = null
      const [t0, y0] = d.samples[0]
      const dt = performance.now() - t0
      const velocity = dt > 0 ? (e.clientY - y0) / dt : 0
      const height = sheet.current?.getBoundingClientRect().height ?? 0
      const reduce = prefersReducedMotion()
      if (!cancelled && shouldDismiss(d.dy, velocity, height)) {
        leaving.current = true
        if (reduce) {
          leaving.current = false
          onDismiss()
          return
        }
        paint(Math.max(height, d.dy + 1, 400), LEAVE)
        window.setTimeout(() => {
          leaving.current = false
          onDismiss()
        }, 180)
        return
      }
      // Not far or fast enough: back to where it was.
      paint(0, reduce ? '' : SETTLE)
    },
    [onDismiss, paint, sheet],
  )

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp: (e: ReactPointerEvent<HTMLElement>) => finish(e, false),
    onPointerCancel: (e: ReactPointerEvent<HTMLElement>) => finish(e, true),
  }
}
