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

export function setThemeChoice(choice: ThemeChoice): void {
  try {
    if (choice === 'system') window.localStorage.removeItem(THEME_KEY)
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
