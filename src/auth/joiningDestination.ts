import { safeNext } from './safeNext'

/**
 * Where a new member was going when they started joining (SP-ACT-001 R1.10
 * follow-up): the shared post they joined from, or the members-area page
 * (a creator profile, a post) that sent them to sign in. After the email is
 * confirmed and first run is done, they land there instead of on Discover.
 *
 * Kept on this device only (seven days), like the pending sign-up and the
 * registration link: the confirmation email's link carries nothing but its
 * one-time code. Confirming on another device lands on Discover, as before.
 *
 * Only a page in the members area on this site is kept (safeNext, then a path
 * under /app/), so a crafted link can never send anyone to another website,
 * nor back into the sign-in or email-link pages. Home (/app) itself is not a
 * destination: first run then ends on Discover. What is stored is checked
 * again when it is read.
 */
const KEY = 'splitpost.joining-destination'
const TTL_MS = 7 * 24 * 60 * 60 * 1000

/** The path to keep, or null when it isn't a members-area page on this site. */
export function joiningDestination(raw: string | null | undefined): string | null {
  const safe = safeNext(raw, '')
  if (!safe) return null
  const path = safe.split(/[?#]/)[0]
  if (!path.startsWith('/app/') || path.replace(/\/+$/, '') === '/app') return null
  return safe
}

/** Keeps a destination (the latest one wins). Returns what was kept, or null if it wasn't a destination. */
export function rememberJoiningDestination(raw: string | null | undefined): string | null {
  const to = joiningDestination(raw)
  if (!to) return null
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ to, at: Date.now() }))
  } catch {
    // Not stored: first run then ends on Discover.
  }
  return to
}

export function storedJoiningDestination(): string | null {
  try {
    const raw = window.localStorage.getItem(KEY)
    if (!raw) return null
    const v = JSON.parse(raw) as { to?: unknown; at?: unknown }
    if (typeof v.to !== 'string' || typeof v.at !== 'number' || Date.now() - v.at > TTL_MS) return null
    return joiningDestination(v.to)
  } catch {
    return null
  }
}

export function forgetJoiningDestination(): void {
  try {
    window.localStorage.removeItem(KEY)
  } catch {
    // Nothing to do.
  }
}

/** Reads and forgets the destination: it is used once, by the confirmed sign-up. */
export function takeJoiningDestination(): string | null {
  const to = storedJoiningDestination()
  forgetJoiningDestination()
  return to
}
