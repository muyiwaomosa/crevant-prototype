import type { AppApi, Post, Topic } from './api'

/**
 * Discover search (SP-GAM-002 section 10): which approved topics a search is
 * about, and the posts it finds, including every eligible post in those
 * topics. The same topic rule as the people search in the database
 * (20261231000000_discovery_corrections), so "fitness", "Fitness tips",
 * "food and cooking" or "cook" all reach their topic, not only the exact
 * label. Nothing about a search is stored.
 */

/** Words that never pick a topic on their own ("and" is in two labels). */
const IGNORED = new Set(['and', 'the', 'for', 'with', 'about', 'from', 'into', 'post', 'posts', 'people', 'topic', 'topics'])

/** Lower case, "&" and "and" dropped, anything but letters and digits a single space. */
export function normalizeSearch(text: string): string {
  return text
    .toLowerCase()
    .replace(/&|\band\b/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

const wordsOf = (text: string) => normalizeSearch(text).split(' ').filter(Boolean)

/**
 * The topics a search names: the words typed start a word of the label
 * ("cook", "Food & cooking", "food and cooking"), are the topic's slug
 * ("style"), or one meaningful word (3 letters or more) starts a word of the
 * label, or a longer form of one ("travelling", "foodie"). Two letters only
 * match a word start ("tv"); one letter matches nothing.
 */
export function matchingTopics(topics: Topic[] | null | undefined, query: string): Topic[] {
  const q = normalizeSearch(query)
  if (q.length < 2 || !topics) return []
  const words = q.split(' ').filter((w) => w.length >= 3 && !IGNORED.has(w))
  return topics.filter((t) => {
    const label = normalizeSearch(t.label)
    if (` ${label}`.includes(` ${q}`) || t.slug === q) return true
    const labelWords = wordsOf(t.label).filter((w) => !IGNORED.has(w))
    return words.some((w) => w === t.slug || labelWords.some((l) => l.startsWith(w) || (l.length >= 4 && w.startsWith(l))))
  })
}

/** At most this many topics widen one search (each is one more request). */
export const MAX_SEARCH_TOPICS = 3

/**
 * Posts for a search: those matching its words or a topic name (the server's
 * app_search_posts), plus the eligible posts of each topic the search names,
 * found with the topic's own label so this works with every database version.
 * Each post once, newest first. null when post search isn't available.
 */
export async function searchPostsWithTopics(api: Pick<AppApi, 'searchPosts'>, query: string, topics: Topic[]): Promise<Post[] | null> {
  if (query.trim().length < 2) return []
  const byWords = await api.searchPosts(query)
  if (byWords === null) return null
  const extra = await Promise.all(
    topics.slice(0, MAX_SEARCH_TOPICS).map(async (t) => {
      // The server already finds a topic whose name contains the words typed (app_search_posts).
      if (t.label.toLowerCase().includes(query.trim().toLowerCase())) return []
      const found = (await api.searchPosts(t.label)) ?? []
      // The label's words can also match posts in other topics: keep this topic's posts only.
      return found.filter((p) => p.topic === t.slug)
    }),
  )
  const seen = new Set<string>()
  const all: Post[] = []
  for (const p of [...byWords, ...extra.flat()]) {
    if (seen.has(p.id)) continue
    seen.add(p.id)
    all.push(p)
  }
  return all.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id < b.id ? 1 : -1))
}

/**
 * Progressive For you (SP-UX-001 UX-11): the server's tiers, in the server's
 * order (recency and the daily fair rotation, never popularity). Tier 1 is in
 * the member's interests, tier 2 outside them (labelled). When both together
 * have fewer than DISCOVER_ENOUGH posts, a people section follows.
 */
export const DISCOVER_ENOUGH = 6
export const OUTSIDE_INTERESTS_LABEL = 'New on Splitpost, outside your interests'
/** The server's reason for a post Discover chose from the member's own activity (SP-UX-002 M6), only ever sent to them. */
export const ACTIVITY_REASON_PREFIX = "Because you've engaged with posts about "
/** The ranked For you wording for the same source (discover.explanation, 20270111000000, behavioural). */
export const RANKED_ACTIVITY_REASON_PREFIX = "Because you've enjoyed posts about "

export function isActivityReason(reason: string | null | undefined): boolean {
  return !!reason && (reason.startsWith(ACTIVITY_REASON_PREFIX) || reason.startsWith(RANKED_ACTIVITY_REASON_PREFIX))
}

export function forYouTiers<T extends { tier: 1 | 2 }>(feed: T[]): { inInterests: T[]; outside: T[]; wantsPeople: boolean } {
  const inInterests = feed.filter((p) => p.tier === 1)
  const outside = feed.filter((p) => p.tier === 2)
  return { inInterests, outside, wantsPeople: inInterests.length + outside.length < DISCOVER_ENOUGH }
}

/**
 * Creators to discover: people the member doesn't follow, those who share
 * the member's interests first (the server's order within each group), then
 * everyone else. Never ranked by followers, posts or a score.
 */
export function creatorsToDiscover<T extends { followedByMe: boolean; sharedTopics?: number }>(people: T[], limit = 6): T[] {
  const open = people.filter((m) => !m.followedByMe)
  return [...open.filter((m) => (m.sharedTopics ?? 0) > 0), ...open.filter((m) => !((m.sharedTopics ?? 0) > 0))].slice(0, limit)
}
