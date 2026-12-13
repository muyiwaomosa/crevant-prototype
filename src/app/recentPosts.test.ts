// @vitest-environment jsdom
// SP-PRODUCT-004 v1.1, "Publish once, see it in both places" and "Keep Home predictable".
import { afterEach, describe, expect, it } from 'vitest'
import type { Post } from './api'
import { clearSessionCaches } from './sessionCaches'
import { RECENT_MS, forgetPublished, recentPublished, rememberPublished, withOwnRecent } from './recentPosts'

afterEach(() => window.sessionStorage.clear())

const post = (id: string, minutesAgo: number, extra: Partial<Post> = {}) =>
  ({ id, createdAt: new Date(Date.UTC(2026, 11, 13, 12, 0) - minutesAgo * 60_000).toISOString(), ...extra }) as Post

describe('recently published ids', () => {
  it('keeps only server-confirmed ids for the member, newest first, once each, for 24 hours', () => {
    const now = 1_800_000_000_000
    rememberPublished('me', 'a', now - 2000)
    rememberPublished('me', 'b', now - 1000)
    rememberPublished('me', 'a', now)
    rememberPublished('other', 'x', now)
    expect(recentPublished('me', now)).toEqual(['a', 'b'])
    expect(recentPublished('me', now + RECENT_MS)).toEqual([])
    forgetPublished('a')
    expect(recentPublished('me', now)).toEqual(['b'])
  })

  it('goes on sign-out with the rest of the session', () => {
    rememberPublished('me', 'a')
    clearSessionCaches()
    expect(recentPublished('me')).toEqual([])
  })
})

describe('withOwnRecent', () => {
  it('places an own post by publication time', () => {
    const page = [post('p1', 1), post('p2', 30), post('p3', 90)]
    expect(withOwnRecent(page, [post('mine', 10)]).map((p) => p.id)).toEqual(['p1', 'mine', 'p2', 'p3'])
    expect(withOwnRecent(page, [post('mine', 0)]).map((p) => p.id)).toEqual(['mine', 'p1', 'p2', 'p3'])
  })

  it('never shows a post twice, including one the page already holds (retries, refresh)', () => {
    const page = [post('p1', 1), post('mine', 10)]
    expect(withOwnRecent(page, [post('mine', 10), post('mine', 10)]).map((p) => p.id)).toEqual(['p1', 'mine'])
  })

  it('does not invent an older own post at the top of a full page; a short page takes it at the end', () => {
    const full = Array.from({ length: 20 }, (_, i) => post(`p${i}`, i))
    expect(withOwnRecent(full, [post('old', 500)]).some((p) => p.id === 'old')).toBe(false)
    expect(withOwnRecent([post('p1', 1)], [post('old', 500)]).map((p) => p.id)).toEqual(['p1', 'old'])
  })

  it('leaves labelled suggestions where they are', () => {
    const page = [post('p1', 1), post('s1', 0, { suggestion: { reason: 'popular' } as Post['suggestion'] }), post('p2', 30)]
    expect(withOwnRecent(page, [post('mine', 10)]).map((p) => p.id)).toEqual(['p1', 's1', 'mine', 'p2'])
  })
})
