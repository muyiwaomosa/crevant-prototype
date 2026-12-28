import { useEffect } from 'react'
import type { Features } from './api'
import { useFeaturesState } from './onboarding'
import './designV2.css'
import './designV2Dark.css'
import './designV3.css'
// v8 redesign (design_v3): its tokens and shell, after designV3.css so they replace that look. Gated the same way.
import './designV8.css'
import { rememberDesignV3 } from '../public/auth/authV8'
import { THEME_ATTRIBUTE, effectiveThemeChoice, resolvesDark, useDeviceDark, useThemeChoice, useThemeChosen } from './theme'

/** The root element's attribute that switches on the new visual system's tokens (designV2.css). */
export const DESIGN_ATTRIBUTE = 'data-design'
/** The root element's attribute for the premium redesign's tokens (designV3.css), on top of data-design="v2". */
export const DESIGN_V3_ATTRIBUTE = 'data-design-v3'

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
  // Premium redesign, PR A (design_v3): its tokens on top of the design_v2 system. Off, unknown or on leaving the members
  // area, the attribute is removed and nothing in designV3.css matches.
  const v3 = features?.designV3 === true
  // v8.3: the account screens, shown before any switch can be read, follow what this device last saw (authV8.ts).
  const known = !!features
  useEffect(() => {
    if (known) rememberDesignV3(v3)
  }, [known, v3])
  useEffect(() => {
    const root = document.documentElement
    if (v3) root.setAttribute(DESIGN_V3_ATTRIBUTE, 'on')
    else root.removeAttribute(DESIGN_V3_ATTRIBUTE)
    return () => root.removeAttribute(DESIGN_V3_ATTRIBUTE)
  }, [v3])
  // Dark mode (theme.ts, designV2Dark.css): only with the new visual system; the device's setting unless the member chose.
  const choice = useThemeChoice()
  const chosen = useThemeChosen()
  const deviceDark = useDeviceDark()
  // v8 redesign (design_v3): Light is the default skin when nothing is chosen on this device (theme.ts).
  const dark = on && resolvesDark(effectiveThemeChoice(choice, chosen, features?.designV3 === true), deviceDark)
  useEffect(() => {
    const root = document.documentElement
    if (dark) root.setAttribute(THEME_ATTRIBUTE, 'dark')
    else root.removeAttribute(THEME_ATTRIBUTE)
    return () => root.removeAttribute(THEME_ATTRIBUTE)
  }, [dark])
  // Premium redesign, PR B: the browser's own bar (Android Chrome, installed app) takes the design_v3 ground, the v8.1
  // tinted porcelain page or the navy of dark mode, instead of index.html's ivory; put back as it was when design_v3 is off.
  useEffect(() => {
    if (!v3) return
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (!meta) return
    const before = meta.content
    meta.content = dark ? V8_GROUND.dark : V8_GROUND.light
    return () => {
      meta.content = before
    }
  }, [v3, dark])
}

/** The design_v3 ground (designV3.css --sp3-ground), for the browser's theme colour. */
export const V3_GROUND = { light: '#ffffff', dark: '#0c1631' } as const
/** The v8 ground (designV8.css --v8-bg), which replaces it while design_v3 is on: the browser's theme colour. */
export const V8_GROUND = { light: '#f3f6fc', dark: '#123566' } as const

/** Whether the new visual system is on, for the few screens whose markup (not only colours) changes with it. */
export function useDesignV2On(): boolean {
  return useFeaturesState()?.designV2 === true
}

/** Whether the premium redesign (design_v3) is on, for the screens whose markup changes with it (shell, Home, cards). */
export function useDesignV3On(): boolean {
  return useFeaturesState()?.designV3 === true
}
