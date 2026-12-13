import { useEffect } from 'react'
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
