import type { Post } from './api'
import { SESSION_STORAGE_PREFIX } from './sessionCaches'

/**
 * SP-PRODUCT-004 v1.1, "Publish once, see it in both places": immediate feedback for the member's own posts that the
 * server has confirmed in this tab. Home itself is server-backed: with home_own_posts on (20270127700000), Home's list
 * holds the member's own posts on every device and session, whatever their age. This only bridges the moment between
 * publishing and the next server page, and covers a server where the switch is off or the migration is missing:
 * only ids the server confirmed (phase live) are kept, each post is read back from the server before it is shown (a
 * deleted or hidden one simply doesn't come back), and Home places it by publication time, once, reconciled by id.
 * Once Home's own list holds a post, it is forgotten here (settlePublished). No age or count limit decides what may
 * appear.
 *
 * Kept in session storage under the members area's prefix: it survives a refresh, and goes on sign-out with the
 * rest of the session (clearSessionCaches). Ids and times only; never content.
 */
const KEY = `${SESSION_STORAGE_PREFIX}recent-posts`

type Entry = { id: string; member: string; at: number }

function read(): Entry[] {
  try {
    const raw = window.sessionStorage.getItem(KEY)
    const v: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(v) ? v.filter((e): e is Entry => !!e && typeof e.id === 'string' && typeof e.member === 'string' && typeof e.at === 'number') : []
  } catch {
    return []
  }
}

function write(entries: Entry[]): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(entries))
  } catch {
    /* storage blocked: Home still shows the post after the next server round trip on the profile */
  }
}

/** The server confirmed this post (live). */
export function rememberPublished(member: string, id: string, now = Date.now()): void {
  write([{ id, member, at: now }, ...read().filter((e) => e.id !== id)])
}

/** The post was deleted (or must otherwise not come back). */
export function forgetPublished(id: string): void {
  const all = read()
  if (all.some((e) => e.id === id)) write(all.filter((e) => e.id !== id))
}

/**
 * This member's confirmed post ids still waiting for Home's own list, newest first. With `since`, only those
 * confirmed at or after it (a full page can't place anything older; its own page further down will hold it).
 */
export function recentPublished(member: string, since = -Infinity): string[] {
  return read()
    .filter((e) => e.member === member && e.at >= since)
    .map((e) => e.id)
}

/** Home's own list now holds these posts: they no longer need bridging. */
export function settlePublished(ids: Iterable<string>): void {
  const done = new Set(ids)
  const all = read()
  if (all.some((e) => done.has(e.id))) write(all.filter((e) => !done.has(e.id)))
}

/**
 * Places the member's own recent posts into a Home page by publication time, each once. A post that the page
 * already holds is never added again. One older than the page's last post is left for its own place further down
 * (it is not invented at the top), unless the page is the whole list (shorter than a full page).
 */
export function withOwnRecent(page: Post[], own: Post[], pageSize = 20): Post[] {
  if (own.length === 0) return page
  const have = new Set(page.map((p) => p.id))
  const out = [...page]
  const dated = (p: Post) => Date.parse(p.createdAt)
  const full = page.filter((p) => !p.suggestion).length >= pageSize
  const lastAt = page.length > 0 ? Math.min(...page.filter((p) => !p.suggestion).map(dated)) : -Infinity
  for (const p of [...own].sort((a, b) => dated(b) - dated(a))) {
    if (have.has(p.id)) continue
    if (full && dated(p) < lastAt) continue
    const at = out.findIndex((q) => !q.suggestion && dated(q) < dated(p))
    if (at === -1) out.push(p)
    else out.splice(at, 0, p)
    have.add(p.id)
  }
  return out
}
