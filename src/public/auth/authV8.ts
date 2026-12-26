import { createContext, useContext } from 'react'
import { effectiveThemeChoice, resolvesDark, useDeviceDark, useThemeChoice, useThemeChosen } from '../../app/theme'

/**
 * v8.3: the account screens (sign in, register, the email link, passwords) and the setup screens shown before the
 * members area knows its switches (the 18+ check, finishing joining, the welcome screens, the name step, a policy
 * update) in the v8 look.
 *
 * These screens come before any switch can be read: app_features answers members only, and a visitor opening an
 * invitation link has no account yet. So they cannot follow design_v3 the way the members area does. They follow it
 * as far as this device knows: on by default (design_v3 is on in Production), and off on a device whose members area
 * last saw design_v3 off (rememberDesignV3, written by useDesignV2). Turning design_v3 off in the Control Center
 * therefore brings the classic account screens back for every member who opens the app once; a brand-new visitor
 * sees v8 until the build is rolled back (Vercel instant rollback), which is the release's documented undo.
 *
 * Only the look changes: no field, check, call, message or legal wording depends on it.
 */
export const DESIGN_V3_SEEN_KEY = 'splitpost.design-v3-seen'

/** Whether the account screens use the v8 look on this device. */
export function authV8On(): boolean {
  try {
    return window.localStorage.getItem(DESIGN_V3_SEEN_KEY) !== 'off'
  } catch {
    return true
  }
}

/** Kept by the members area once it has read design_v3, so the account screens match it next time on this device. */
export function rememberDesignV3(on: boolean): void {
  try {
    window.localStorage.setItem(DESIGN_V3_SEEN_KEY, on ? 'on' : 'off')
  } catch {
    // Without storage the account screens keep the default look.
  }
}

/** The skin, as the members area picks it under design_v3: Light unless the member chose Dark (or System, on a dark device). */
export function useAuthV8Dark(): boolean {
  const choice = useThemeChoice()
  const chosen = useThemeChosen()
  const deviceDark = useDeviceDark()
  return resolvesDark(effectiveThemeChoice(choice, chosen, true), deviceDark)
}

/** Set by AuthV8Frame: an AuthCard inside it draws only its card, not a second frame. */
export const AuthV8FrameContext = createContext(false)
export const useInAuthV8Frame = () => useContext(AuthV8FrameContext)
