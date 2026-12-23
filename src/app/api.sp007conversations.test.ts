// SP-PRODUCT-007H: app_my_conversations' additive v2 fields are read only where present (today's answer reads exactly as
// before); SP-PRODUCT-007G: the loyalty engine's points day zone is read from app_earning_rules where sent.
import { describe, expect, it } from 'vitest'
import { toEarningRules, toMyConversations } from './api'

const author = { id: 'a1', username: 'ana', display_name: 'Ana Ruiz' }

describe('toMyConversations', () => {
  it('today’s answer: the five fields, and no v2 field invented', () => {
    const [c] = toMyConversations([{ post_id: 'p1', author, excerpt: 'Hello', last_activity: '2026-12-18T10:00:00Z', unread: 2 }])
    expect(c).toEqual({ postId: 'p1', author: { id: 'a1', username: 'ana', displayName: 'Ana Ruiz' }, excerpt: 'Hello', lastActivity: '2026-12-18T10:00:00Z', unread: 2 })
    expect('replyCount' in c || 'media' in c || 'latestReplies' in c || 'newestUnreadId' in c).toBe(false)
  })

  it('the v2 answer: reply count, media, at most two well-formed newest replies, the newest unread comment', () => {
    const [c] = toMyConversations([
      {
        post_id: 'p1', author, excerpt: 'Hello', last_activity: null, unread: 0, reply_count: 12, media: null, newest_unread_id: null,
        latest_replies: [
          { id: 'r3', author, body: 'Newest', created_at: '2026-12-18T10:00:00Z' },
          { id: 'r2', author: null, body: 'No author: left out', created_at: '2026-12-18T09:00:00Z' },
          { id: 'r1', author, body: 'Older', created_at: '2026-12-18T08:00:00Z' },
          { id: 'r0', author, body: 'Beyond two', created_at: '2026-12-18T07:00:00Z' },
        ],
      },
      { post_id: 'p2', author, excerpt: '', last_activity: null, unread: 1, reply_count: -3, newest_unread_id: 'r9' },
      { post_id: 7, author, excerpt: 'bad id' },
    ])
    expect(c.replyCount).toBe(12)
    expect(c.media).toBeNull()
    expect(c.newestUnreadId).toBeNull()
    expect(c.latestReplies!.map((r) => r.id)).toEqual(['r3', 'r1'])
    const all = toMyConversations([{ post_id: 'p2', author, excerpt: '', last_activity: null, unread: 1, reply_count: -3, newest_unread_id: 'r9' }])
    expect(all[0].replyCount).toBe(0)
    expect(all[0].newestUnreadId).toBe('r9')
    expect(toMyConversations([{ post_id: 7, author }])).toEqual([])
    expect(toMyConversations(null)).toEqual([])
  })
})

describe('toEarningRules: the loyalty points day zone', () => {
  it('reads loyalty.time_zone where sent, null otherwise', () => {
    expect(toEarningRules({ loyalty: { version: 'l1', base_points: 4, time_zone: 'America/Toronto' } }).loyalty?.timeZone).toBe('America/Toronto')
    expect(toEarningRules({ loyalty: { version: 'l1', base_points: 4 } }).loyalty?.timeZone).toBeNull()
  })
})
