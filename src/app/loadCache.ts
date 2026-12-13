import { registerSessionCache } from './sessionCaches'

/**
 * SP-UX-002 v1.3 S3 (04-TECHNICAL-IMPACT §7): the short-lived list cache
 * behind `useLoad` (src/app/components.tsx). Coming back to a page shows the
 * last data it loaded at once, then refreshes it.
 *
 * - Opt in per call: `useLoad(load, deps, { cacheKey: 'profile:ada' })`.
 *   Without a cacheKey nothing is read or written (every call today).
 * - Opt out: `{ cache: false }` bypasses the cache entirely, even with a
 *   cacheKey (nothing read, nothing written). Anything whose visibility can
 *   change between two calls (Community Champions: opt-out, blocks) uses it.
 * - `clearLoadCache(prefix)` drops every entry whose key starts with prefix
 *   (all of them for ''), e.g. on opt-out, block and unblock.
 *
 * Entries belong to one account (the data layer they were loaded with), live
 * for LOAD_CACHE_TTL_MS, never reach storage, and go on sign-out or when
 * another account signs in (sessionCaches.ts).
 */
export const LOAD_CACHE_TTL_MS = 3 * 60_000
/** At most this many entries; the oldest goes first. */
const MAX_ENTRIES = 60

export type LoadCacheOptions = {
  /** Where this load's last answer is kept. Omit (the default) for no caching. */
  cacheKey?: string
  /** false: never read or write the cache for this load, whatever cacheKey says. */
  cache?: boolean
}

type Entry = { scope: object | null; value: unknown; at: number }
const entries = new Map<string, Entry>()
registerSessionCache(() => entries.clear())

/** The key to use for a load, or undefined when it must not be cached. */
export function cacheKeyOf(options: LoadCacheOptions | undefined): string | undefined {
  if (!options || options.cache === false) return undefined
  return options.cacheKey || undefined
}

/** A fresh entry for this account and key, or undefined. */
export function readLoadCache<T>(scope: object | null, key: string | undefined): { value: T } | undefined {
  if (!key) return undefined
  const e = entries.get(key)
  if (!e) return undefined
  if (e.scope !== scope || Date.now() - e.at > LOAD_CACHE_TTL_MS) {
    entries.delete(key)
    return undefined
  }
  return { value: e.value as T }
}

export function writeLoadCache(scope: object | null, key: string | undefined, value: unknown): void {
  if (!key) return
  entries.delete(key)
  entries.set(key, { scope, value, at: Date.now() })
  while (entries.size > MAX_ENTRIES) {
    const oldest = entries.keys().next().value
    if (oldest === undefined) break
    entries.delete(oldest)
  }
}

/** Drops every entry whose key starts with prefix ('' or nothing: everything). */
export function clearLoadCache(prefix = ''): void {
  for (const k of Array.from(entries.keys())) if (k.startsWith(prefix)) entries.delete(k)
}

/**
 * SP-PRODUCT-004 v1.1 ("Publish once, see it in both places"; "Delete in place"): after a post is published or
 * deleted, no remembered Home or profile list may show the old set when the member goes back to it.
 */
export function forgetPostLists(): void {
  clearLoadCache('home:')
  clearLoadCache('profile:')
  clearLoadCache('saved')
}
