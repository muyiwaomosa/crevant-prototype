import { useCallback, useSyncExternalStore } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { useFeedbackAccess } from '../feedback'

/**
 * The founder's own preview of the test ads (founder, Dec 30, 2026; docs/AD-TEST.md): Home as members would get it, on this
 * device only, before the notice is required and whatever the switch says. Kept for the signed-in account on this device; it
 * does nothing unless the database says that account is the founder, and Home asks it again (founderAdTest is founder only).
 * A preview sends nothing to the ad counts.
 *
 * wait: turned on here, but the database hasn't said yet who this is. Nothing shows and nothing is counted until it has.
 */
export type AdPreview = 'on' | 'off' | 'wait'

export const adPreviewKey = (userId: string) => `splitpost.ad-preview.${userId}`
const listeners = new Set<() => void>()
const subscribe = (f: () => void) => {
  listeners.add(f)
  window.addEventListener('storage', f)
  return () => {
    listeners.delete(f)
    window.removeEventListener('storage', f)
  }
}
/** Where the device keeps nothing (private browsing), the choice lasts until the app closes. */
const unsaved = new Map<string, boolean>()
function read(key: string | null): boolean {
  if (!key) return false
  try {
    return window.localStorage.getItem(key) === 'on'
  } catch {
    return unsaved.get(key) === true
  }
}

export function useAdPreview(): { state: AdPreview; founder: boolean; set: (on: boolean) => void } {
  const { session } = useAuth()
  const { founder, ready } = useFeedbackAccess()
  const id = session?.user.id
  const key = id ? adPreviewKey(id) : null
  const chosen = useSyncExternalStore(subscribe, () => read(key), () => false)
  const set = useCallback(
    (on: boolean) => {
      if (!key) return
      try {
        if (on) window.localStorage.setItem(key, 'on')
        else window.localStorage.removeItem(key)
      } catch {
        unsaved.set(key, on)
      }
      listeners.forEach((f) => f())
    },
    [key],
  )
  return { state: !chosen ? 'off' : !ready ? 'wait' : founder ? 'on' : 'off', founder, set }
}
