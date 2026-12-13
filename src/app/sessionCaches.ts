/**
 * Module-level caches that belong to the signed-in account (UX-39).
 *
 * A few things are kept in module state so they survive navigation: cover
 * links, the last For you grid and its scroll position. A second account
 * signing in in the same tab must never see the first one's, so each such
 * cache registers here and everything is cleared on sign-out and whenever
 * the signed-in account changes.
 */
const clearers = new Set<() => void>()

/** Registers a cache to clear on sign-out. Returns a function that unregisters it. */
export function registerSessionCache(clear: () => void): () => void {
  clearers.add(clear)
  return () => {
    clearers.delete(clear)
  }
}

/** Session storage keys the members area writes (scroll positions and the like). */
export const SESSION_STORAGE_PREFIX = 'splitpost.session.'

/** Clears every registered cache and the members area's session storage. */
export function clearSessionCaches(): void {
  for (const clear of clearers) {
    try {
      clear()
    } catch {
      /* one cache failing never keeps the others */
    }
  }
  try {
    const store = window.sessionStorage
    const keys: string[] = []
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i)
      if (k?.startsWith(SESSION_STORAGE_PREFIX)) keys.push(k)
    }
    for (const k of keys) store.removeItem(k)
  } catch {
    /* storage blocked: nothing kept there either */
  }
}

const OWNER_KEY = `${SESSION_STORAGE_PREFIX}owner`

/**
 * Marks the tab's session caches as the given account's. If they were left by another account (or by an older
 * version that kept no owner), they are cleared first. Run when an account is known; a page load, where the account
 * goes from not yet known to known, then keeps the same account's caches (SP-PRODUCT-004: a refresh keeps them).
 */
export function claimSessionCaches(userId: string): void {
  let owner: string | null = null
  let other = false
  try {
    const store = window.sessionStorage
    owner = store.getItem(OWNER_KEY)
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i)
      if (k?.startsWith(SESSION_STORAGE_PREFIX) && k !== OWNER_KEY) other = true
    }
  } catch {
    /* storage blocked */
  }
  if (owner !== userId && (owner !== null || other)) clearSessionCaches()
  try {
    window.sessionStorage.setItem(OWNER_KEY, userId)
  } catch {
    /* storage blocked: nothing kept there either */
  }
}
