/** Where a sign-up waiting for confirmation is remembered on this device (src/public/auth/emailRecovery.tsx). */
export const PENDING_SIGNUP_KEY = 'splitpost.pending-signup'

/**
 * IR-1: removes any name an earlier version kept with a pending sign-up, on this browser only (no page can clear
 * another device's storage). Keeps the email and its time, so recovery still works; an entry that can't be read
 * is removed whole. Runs before the first render of every entry point (boot).
 */
export function scrubStoredSignUpName(storage: Storage | null = typeof window === 'undefined' ? null : window.localStorage): void {
  try {
    const raw = storage?.getItem(PENDING_SIGNUP_KEY)
    if (!storage || raw == null) return
    let v: unknown
    try {
      v = JSON.parse(raw)
    } catch {
      return storage.removeItem(PENDING_SIGNUP_KEY)
    }
    if (!v || typeof v !== 'object') return storage.removeItem(PENDING_SIGNUP_KEY)
    const { email, at } = v as { email?: unknown; at?: unknown }
    if (Object.keys(v).some((k) => k !== 'email' && k !== 'at')) {
      if (typeof email === 'string' && email && typeof at === 'number') storage.setItem(PENDING_SIGNUP_KEY, JSON.stringify({ email, at }))
      else storage.removeItem(PENDING_SIGNUP_KEY)
    }
  } catch {
    // Storage unavailable: nothing was kept.
  }
}

