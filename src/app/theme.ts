import { useSyncExternalStore } from 'react'

/**
 * SP-PRODUCT-004 dark mode (concepts approved Dec 15): while design_v2 is on, the app follows the device's light or
 * dark setting by default, and the member can choose Light or Dark instead in Settings, Appearance. The choice is
 * kept on this device only (nothing is sent to the server). Only colours change: no data, call or reward depends on it.
 */
export type ThemeChoice = 'system' | 'light' | 'dark'
export const THEME_KEY = 'splitpost.theme'
export const THEME_ATTRIBUTE = 'data-theme'
export const DARK_QUERY = '(prefers-color-scheme: dark)'

const listeners = new Set<() => void>()
function notify() {
  for (const l of listeners) l()
}

export function readThemeChoice(): ThemeChoice {
  try {
    const v = window.localStorage.getItem(THEME_KEY)
    return v === 'light' || v === 'dark' ? v : 'system'
  } catch {
    return 'system'
  }
}

/**
 * v8 redesign (design_v3): Light is the default skin. Whether the member has made a choice on this device at all
 * (`splitpost.theme` present): with design_v3 on and no choice, the app is Light; Match device is then an explicit
 * choice, kept as "system" (setThemeChoice(…, { explicit: true })). With design_v3 off nothing reads this.
 */
export function themeChosen(): boolean {
  try {
    const v = window.localStorage.getItem(THEME_KEY)
    return v === 'light' || v === 'dark' || v === 'system'
  } catch {
    return false
  }
}

/** The choice that applies: with design_v3 on and nothing chosen on this device, Light (v8's default skin). */
export function effectiveThemeChoice(choice: ThemeChoice, chosen: boolean, v3: boolean): ThemeChoice {
  return v3 && !chosen ? 'light' : choice
}

export function setThemeChoice(choice: ThemeChoice, opts: { explicit?: boolean } = {}): void {
  try {
    if (choice === 'system' && !opts.explicit) window.localStorage.removeItem(THEME_KEY)
    else window.localStorage.setItem(THEME_KEY, choice)
  } catch {
    // Private browsing without storage: the choice lasts until the page closes.
  }
  current = choice
  notify()
}

let current: ThemeChoice | null = null
function subscribe(l: () => void) {
  listeners.add(l)
  const onStorage = (e: StorageEvent) => {
    if (e.key === THEME_KEY) {
      current = readThemeChoice()
      notify()
    }
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(l)
    window.removeEventListener('storage', onStorage)
  }
}

export function useThemeChoice(): ThemeChoice {
  return useSyncExternalStore(
    subscribe,
    () => (current ??= readThemeChoice()),
    () => 'system',
  )
}

/** Whether a choice is stored on this device (see themeChosen), kept current. */
export function useThemeChosen(): boolean {
  return useSyncExternalStore(subscribe, themeChosen, () => false)
}

/** Whether the device asks for dark, kept current. */
export function useDeviceDark(): boolean {
  return useSyncExternalStore(
    (l) => {
      const mql = typeof window.matchMedia === 'function' ? window.matchMedia(DARK_QUERY) : null
      mql?.addEventListener?.('change', l)
      return () => mql?.removeEventListener?.('change', l)
    },
    () => (typeof window.matchMedia === 'function' ? window.matchMedia(DARK_QUERY).matches : false),
    () => false,
  )
}

export function resolvesDark(choice: ThemeChoice, deviceDark: boolean): boolean {
  return choice === 'dark' || (choice === 'system' && deviceDark)
}

/** For tests: forget the remembered choice so the next read comes from storage. */
export function resetThemeForTests(): void {
  current = null
}
