// TEST ONLY (never deployed): the v8 "Other" screens' reads for the premium scenario (?sp=premium): Top reactions
// (&tr=empty | error | missing for its states) and the reactions on a post. Sample people and photos only.
import type { AppApi, Post, PostReactionInfo } from '../../../src/app/api'
import type { TopReaction, TopReactionsWindow } from '../../../src/app/v8/topReactions'

type Person = { id: string; username: string; displayName: string }

export function v8OtherOverrides(o: { original: Post; reactions: Post[]; lead: Post; later: Post; people: Person[]; base: Partial<AppApi> }): Partial<AppApi> {
  const q = new URLSearchParams(window.location.search)
  const tr = q.get('tr')
  const [noor, hana, theo] = o.reactions.map((r) => r.author)
  const item = (r: Post, rank: number, likes: number, original: Post): TopReaction => ({
    id: r.id,
    createdAt: r.createdAt,
    body: r.body,
    media: r.media ? { kind: r.media.kind, source: 'post', width: r.media.width, height: r.media.height, hasPoster: r.media.kind === 'video' ? r.media.poster : false, durationSeconds: r.media.kind === 'video' ? Math.round(r.media.durationMs / 1000) : null } : null,
    reactor: r.author,
    original: { id: original.id, creator: original.author, media: original.media },
    splitWithUsername: original.author.username,
    likeCount: likes + 40,
    likedByMe: false,
    rank,
    windowLikeCount: likes,
  })
  const extra = o.people.slice(0, 4).map((p, i) => ({ ...o.lead, id: `00000000-0000-4000-b000-0000000009${i}0`, author: p, body: ['Same market, different haul. Figs first, always.', 'We are all the person who buys too many tomatoes.', 'My grandmother would approve of this basket.', 'Wild garlic pesto, as promised.'][i], media: null }))
  // v8.3: a words reaction to a words post (no picture on either side), for the thumbnails.
  const wordsOrig = { ...o.lead, id: '00000000-0000-4000-b000-000000000950', author: o.people[1], body: 'Hot take: pineapple belongs on pizza.', media: null }
  const wordsTake = { ...o.lead, id: '00000000-0000-4000-b000-000000000951', author: o.people[3], body: 'Respectfully, absolutely not.', media: null }
  const lists: Record<TopReactionsWindow, TopReaction[]> = {
    today: [item(o.reactions[0], 1, 3512, o.original), item(o.reactions[2], 2, 2704, o.original), item(o.reactions[1], 3, 2133, o.original), ...extra.map((p, i) => item(p, 4 + i, 860 - i * 140, o.lead)), item(wordsTake, 8, 220, wordsOrig)],
    week: [item(o.reactions[1], 1, 9120, o.original), item(o.reactions[0], 2, 8344, o.original), item(o.reactions[2], 3, 4410, o.original), ...extra.map((p, i) => item(p, 4 + i, 2950 - i * 300, o.lead))],
    all: [item(o.reactions[2], 1, 27012, o.original), item(o.reactions[1], 2, 25110, o.original), item(o.reactions[0], 3, 18340, o.original), ...extra.map((p, i) => item(p, 4 + i, 8300 - i * 900, o.lead))],
  }
  void noor
  void hana
  void theo
  return {
    ...(tr === 'missing'
      ? {}
      : {
          topReactions: async (window: TopReactionsWindow) => {
            if (tr === 'error') throw new Error('Top reactions failed')
            return tr === 'empty' ? [] : lists[window]
          },
        }),
    // Activity with activity_feed on (&af=1): new and earlier rows of each kind.
    activityFeed: async (before?: string | null) => {
      if (before) return { readThrough: null, items: [] }
      const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()
      const [a, b, c, d] = o.people
      const row = (key: string, kind: string, actor: Person, h: number, unread: boolean, post: Post | null, excerpt: string | null = null) => ({ key, kind, actor, at: ago(h), unread, postId: post?.id ?? null, commentId: null, excerpt, media: post?.media ?? null })
      return {
        readThrough: null,
        items: [
          row('a1', 'reply', a, 0.3, true, o.lead, 'Save me a few figs for Sunday.'),
          row('a2', 'take', noor, 0.7, true, o.original),
          row('a3', 'like', b, 2, false, o.later),
          row('a4', 'follow', c, 5, false, null),
          row('a5', 'mention', d, 30, false, o.lead, '@ada you have to try this stall.'),
          row('a6', 'repost', hana, 50, false, o.original),
        ],
      }
    },
    // v8 small reads (PR 447): Insights totals (&it=missing hides them) and Activity new posts (&np=missing).
    insightsTotals: async (days: number | null) => {
      if (q.get('it') === 'missing') return null
      const n = days ?? 7
      const series = Array.from({ length: Math.min(n, 28) }, (_, i) => ({ day: new Date(Date.now() - (Math.min(n, 28) - 1 - i) * 864e5).toISOString().slice(0, 10), count: [5, 12, 3, 9, 14, 3, 3][i % 7] }))
      return { days, totals: { likes: 312 * (n / 7), comments: 48, saves: 64, reactions: 17, reposts: 21 }, previous: days ? { likes: 264 * (n / 7), comments: 48, saves: 55, reactions: 20, reposts: 18 } : null, dailyReactions: series }
    },
    activityNewPosts: async (before?: string | null) => {
      if (q.get('np') === 'missing') return null
      if (before) return { readThrough: null, items: [] }
      const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()
      const [a, , c] = o.people
      return {
        readThrough: null,
        items: [
          { key: 'n1', kind: 'post' as const, at: ago(0.2), actor: noor, postId: o.reactions[0].id, commentId: null, excerpt: o.reactions[0].body, unread: true, media: o.reactions[0].media ?? null },
          { key: 'n2', kind: 'post' as const, at: ago(2), actor: a, postId: o.lead.id, commentId: null, excerpt: o.lead.body, unread: false, media: o.lead.media ?? null },
          { key: 'n3', kind: 'post' as const, at: ago(28), actor: c, postId: o.later.id, commentId: null, excerpt: o.later.body, unread: false, media: o.later.media ?? null },
        ],
      }
    },
    postTakes: async (pid: string) => (pid === o.original.id ? o.reactions : []),
    // React is open on Marcus's photo and Priya's market post (so the React pill and sheet show); the reactions as before.
    postReactions: async (ids: string[]) => {
      const reactionIds = new Set(o.reactions.map((r) => r.id))
      const ORIGINAL = { id: o.original.id, author: o.original.author, body: o.original.body, createdAt: o.original.createdAt, media: o.original.media }
      const rest = (await o.base.postReactions!(ids.filter((i) => !reactionIds.has(i)))) as Record<string, PostReactionInfo>
      const out: Record<string, PostReactionInfo> = { ...rest }
      for (const i of ids) {
        if (reactionIds.has(i)) out[i] = { takes: 0, takeAllowed: false, reaction: { state: 'available', originalCreator: o.original.author, original: ORIGINAL } }
        else if (i === o.original.id || i === o.lead.id) out[i] = { ...(rest[i] ?? { reaction: null }), takes: i === o.original.id ? o.reactions.length : 0, takeAllowed: true }
      }
      return out
    },
  } as Partial<AppApi>
}
