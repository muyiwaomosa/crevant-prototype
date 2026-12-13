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
 * VISUAL-BASELINE.md: true while the member is scrolling down past the top of the page (the header's points strip then
 * folds away), false near the top or as soon as they scroll back up. Small movements are ignored.
 */
export function useFoldOnScroll(enabled: boolean): boolean {
  const [folded, setFolded] = useState(false)
  useEffect(() => {
    if (!enabled) {
      setFolded(false)
      return
    }
    let last = window.scrollY
    const onScroll = () => {
      const y = window.scrollY
      if (y < 80) setFolded(false)
      else if (y > last + 8) setFolded(true)
      else if (y < last - 8) setFolded(false)
      else return
      last = y
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [enabled])
  return folded
}
