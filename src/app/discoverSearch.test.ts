import { describe, expect, it, vi } from 'vitest'
import type { Post, Topic } from './api'
import { OUTSIDE_INTERESTS_LABEL, creatorsToDiscover, forYouTiers, matchingTopics, normalizeSearch, searchPostsWithTopics } from './discoverSearch'

// The approved taxonomy (docs/PROFILES.md), as app_topics returns it.
const TOPICS: Topic[] = [
  { slug: 'food', label: 'Food & cooking' },
  { slug: 'money', label: 'Money & business' },
  { slug: 'tech', label: 'Tech' },
  { slug: 'learning', label: 'Learning' },
  { slug: 'music', label: 'Music' },
  { slug: 'film', label: 'Film & TV' },
  { slug: 'comedy', label: 'Comedy' },
  { slug: 'gaming', label: 'Gaming' },
  { slug: 'art', label: 'Art & design' },
  { slug: 'style', label: 'Fashion & beauty' },
  { slug: 'books', label: 'Books & writing' },
  { slug: 'fitness', label: 'Fitness' },
  { slug: 'sports', label: 'Sports' },
  { slug: 'wellness', label: 'Health & wellness' },
  { slug: 'faith', label: 'Faith & Spirituality' },
  { slug: 'travel', label: 'Travel' },
  { slug: 'family', label: 'Family & parenting' },
]
const slugs = (q: string) => matchingTopics(TOPICS, q).map((t) => t.slug)

describe('Discover search: the topics a search names (SP-GAM-002 section 10)', () => {
  it('normalizes case, "&", "and" and punctuation', () => {
    expect(normalizeSearch('  Food & Cooking! ')).toBe('food cooking')
    expect(normalizeSearch('food and cooking')).toBe('food cooking')
    expect(normalizeSearch('Film/TV')).toBe('film tv')
  })

  it('matches a label, any of its words, or a word start, in any case', () => {
    expect(slugs('Fitness')).toEqual(['fitness'])
    expect(slugs('fitness')).toEqual(['fitness'])
    expect(slugs('Food & cooking')).toEqual(['food'])
    expect(slugs('food and cooking')).toEqual(['food'])
    expect(slugs('cooking')).toEqual(['food'])
    expect(slugs('cook')).toEqual(['food'])
    expect(slugs('beauty')).toEqual(['style'])
    expect(slugs('spirituality')).toEqual(['faith'])
    expect(slugs('tv')).toEqual(['film'])
  })

  it('matches the slug, a longer form of a label word, and a topic word among other words', () => {
    expect(slugs('style')).toEqual(['style'])
    expect(slugs('travelling')).toEqual(['travel'])
    expect(slugs('foodie')).toEqual(['food'])
    expect(slugs('sport')).toEqual(['sports'])
    expect(slugs('fitness tips')).toEqual(['fitness'])
    expect(slugs('budget travel ideas')).toEqual(['travel'])
    expect(slugs('music and film')).toEqual(['music', 'film'])
  })

  it('does not match on "and", fragments inside a word, one letter, or unrelated words', () => {
    expect(slugs('and')).toEqual([])
    expect(slugs('an')).toEqual([])
    expect(slugs('in')).toEqual([])
    expect(slugs('ooking')).toEqual([])
    expect(slugs('f')).toEqual([])
    expect(slugs('budget')).toEqual([])
    expect(slugs('the posts')).toEqual([])
    expect(matchingTopics(null, 'food')).toEqual([])
  })
})

const post = (id: string, createdAt: string, topic?: string): Post => ({
  id,
  author: { id: 'a', username: 'a', displayName: 'A' },
  body: id,
  createdAt,
  likeCount: 0,
  commentCount: 0,
  likedByMe: false,
  authorInMyClique: false,
  isMine: false,
  ...(topic ? { topic } : {}),
})

describe('Discover search: posts for a search, with every eligible post of the topics it names', () => {
  it('adds the named topics’ posts (found by their label), each once, newest first, and only that topic’s', async () => {
    const searchPosts = vi.fn(async (q: string) => {
      if (q === 'cooking tips') return [post('tip', '2026-11-20T00:00:00Z', 'money')]
      if (q === 'Food & cooking') return [post('roast', '2026-11-22T00:00:00Z', 'food'), post('other', '2026-11-23T00:00:00Z', 'money'), post('stew', '2026-11-19T00:00:00Z', 'food')]
      return []
    })
    const found = await searchPostsWithTopics({ searchPosts }, 'cooking tips', matchingTopics(TOPICS, 'cooking tips'))
    expect(found?.map((p) => p.id)).toEqual(['roast', 'tip', 'stew'])
    expect(searchPosts.mock.calls.map((c) => c[0])).toEqual(['cooking tips', 'Food & cooking'])
  })

  it('one request when the words are the label itself; none under two letters; null when search is not available', async () => {
    const searchPosts = vi.fn(async () => [post('p', '2026-11-20T00:00:00Z', 'travel'), post('p', '2026-11-20T00:00:00Z', 'travel')])
    expect((await searchPostsWithTopics({ searchPosts }, 'Travel', matchingTopics(TOPICS, 'Travel')))?.map((p) => p.id)).toEqual(['p'])
    expect(searchPosts).toHaveBeenCalledTimes(1)
    expect(await searchPostsWithTopics({ searchPosts }, 'a', [])).toEqual([])
    expect(searchPosts).toHaveBeenCalledTimes(1)
    expect(await searchPostsWithTopics({ searchPosts: async () => null }, 'travel', matchingTopics(TOPICS, 'travel'))).toBeNull()
  })

  it('widens a search by at most three topics', async () => {
    const searchPosts = vi.fn(async () => [])
    await searchPostsWithTopics({ searchPosts }, 'xx', TOPICS)
    expect(searchPosts).toHaveBeenCalledTimes(1 + 3)
  })
})

describe('progressive For you (SP-UX-001 UX-11)', () => {
  it('keeps the server’s order within each tier and asks for people below 6 posts', () => {
    const feed = [
      { id: 'a', tier: 1 as const },
      { id: 'b', tier: 2 as const },
      { id: 'c', tier: 1 as const },
    ]
    const t = forYouTiers(feed)
    expect(t.inInterests.map((p) => p.id)).toEqual(['a', 'c'])
    expect(t.outside.map((p) => p.id)).toEqual(['b'])
    expect(t.wantsPeople).toBe(true)
    expect(forYouTiers(Array.from({ length: 6 }, (_, i) => ({ id: String(i), tier: 1 as const }))).wantsPeople).toBe(false)
    expect(forYouTiers([]).wantsPeople).toBe(true)
    expect(OUTSIDE_INTERESTS_LABEL).toBe('New on Splitpost, outside your interests')
  })

  it('creators to discover: not followed, shared interests first, then everyone else, in the server’s order; never by followers', () => {
    const people = [
      { id: 'popular', followedByMe: false, sharedTopics: 0, followerCount: 900 },
      { id: 'followed', followedByMe: true, sharedTopics: 3, followerCount: 5 },
      { id: 'shares', followedByMe: false, sharedTopics: 1, followerCount: 1 },
      { id: 'new', followedByMe: false, followerCount: 0 },
      { id: 'shares2', followedByMe: false, sharedTopics: 2, followerCount: 2 },
    ]
    expect(creatorsToDiscover(people).map((p) => p.id)).toEqual(['shares', 'shares2', 'popular', 'new'])
    expect(creatorsToDiscover(people, 2).map((p) => p.id)).toEqual(['shares', 'shares2'])
  })
})
