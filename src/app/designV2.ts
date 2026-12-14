import { useEffect, useState } from 'react'
import type { Features } from './api'
import { useFeaturesState } from './onboarding'
import './designV2.css'

/** The root element's attribute that switches on the new visual system's tokens (designV2.css). */
export const DESIGN_ATTRIBUTE = 'data-design'

/**
 * SP-PRODUCT-004 v1.1 Phase 2: while the design_v2 switch is on, the root element carries data-design="v2" and the
 * new tokens apply to every screen; off, unknown or on leaving the members area, it is removed and the app looks as
 * before. Only the look changes: no data, call or reward depends on it.
 */
export function useDesignV2(features: Features | null | undefined): void {
  const on = features?.designV2 === true
  useEffect(() => {
    const root = document.documentElement
    if (on) root.setAttribute(DESIGN_ATTRIBUTE, 'v2')
    else root.removeAttribute(DESIGN_ATTRIBUTE)
    return () => root.removeAttribute(DESIGN_ATTRIBUTE)
  }, [on])
}

/** Whether the new visual system is on, for the few screens whose markup (not only colours) changes with it. */
export function useDesignV2On(): boolean {
  return useFeaturesState()?.designV2 === true
}

/**
 * How deliberate a scroll must be before the header changes (VISUAL-BASELINE.md). Below `top` the strip always shows.
 * Otherwise it folds only after the member has scrolled `intent` pixels down from where they last turned, and comes
 * back only after `intent` pixels up; while a fold or unfold is animating (`settleMs`) scroll movement is ignored.
 */
export const FOLD = { top: 80, intent: 32, settleMs: 320 } as const

/**
 * VISUAL-BASELINE.md: true while the member is scrolling down past the top of the page (the header's points strip then
 * folds away), false near the top or once they deliberately scroll back up.
 *
 * Jitter fix (Staging, Dec 14): the strip used to fold by changing the header's height, which moved the page, which
 * the browser answered with a scroll adjustment, which unfolded the strip again, in a loop. The strip no longer
 * changes the layout (MemberArea's FoldingPointsStrip), and this hook no longer reacts to small or self-caused
 * movement: it uses hysteresis from the turning point, clamps rubber-band overscroll at either end, and ignores scroll
 * while the header is settling. Any of the three alone stops the loop.
 */
export function useFoldOnScroll(enabled: boolean): boolean {
  const [folded, setFolded] = useState(false)
  useEffect(() => {
    if (!enabled) {
      setFolded(false)
      return
    }
    const root = document.documentElement
    const position = () => {
      const max = Math.max(0, root.scrollHeight - window.innerHeight)
      return Math.min(Math.max(window.scrollY, 0), max || Math.max(window.scrollY, 0))
    }
    let state = false
    let turn = position()
    let settleUntil = 0
    const set = (next: boolean, y: number) => {
      turn = y
      if (next === state) return
      state = next
      settleUntil = performance.now() + FOLD.settleMs
      setFolded(next)
    }
    const onScroll = () => {
      const y = position()
      if (y < FOLD.top) return set(false, y)
      if (performance.now() < settleUntil) {
        turn = y
        return
      }
      if (state) {
        // Folded: follow the member down; unfold once they have come back up deliberately.
        if (y > turn) turn = y
        else if (turn - y >= FOLD.intent) set(false, y)
      } else {
        if (y < turn) turn = y
        else if (y - turn >= FOLD.intent) set(true, y)
      }
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [enabled])
  return folded
}
