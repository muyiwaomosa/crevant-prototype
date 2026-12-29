// TEST ONLY (never deployed): the v8 Profile + Create screens under ?sp=premium (design_v3 on; &v3=0 off). Noor's
// profile (/app/u/noor) with a cover, a topic, Member since, photo and text posts and two reactions; your own profile
// with Member since, posts, reactions and saved posts. Sample people and photos only; nothing is sent anywhere.
import type { AppApi, Member, Post, PostReactionInfo, ReactionOriginal } from '../../../src/app/api'

type Person = { id: string; username: string; displayName: string }

export function v8ProfileOverrides(o: {
  me: Person
  noor: Person
  priya: Person
  hana: Person
  marcus: Person
  ago: (h: number) => string
  photos: Record<string, string>
  base: Partial<AppApi>
}): Partial<AppApi> {
  const id = (n: number) => `00000000-0000-4000-c000-${String(n).padStart(12, '0')}`
  const post = (n: number, author: Person, body: string, h: number, likes: number, src?: string): Post => {
    if (src) o.photos[id(n)] = src
    return {
      id: id(n),
      author,
      body,
      createdAt: o.ago(h),
      likeCount: likes,
      commentCount: 3,
      likedByMe: false,
      authorInMyClique: false,
      isMine: author.id === o.me.id,
      media: src ? { kind: 'photo', width: 1200, height: 1500, description: 'A sample photo' } : null,
    }
  }
  const noorPosts = [
    post(1, o.noor, 'A sketchbook in every bag', 3, 391, '/media/tour/posts/hana-book.jpg'),
    post(2, o.noor, 'Draw one leaf, life-size', 20, 109, '/media/tour/posts/kofi-harvest.jpg'),
    post(3, o.noor, 'Ten-minute prompt: the view from your window, no erasing.', 30, 88),
    post(4, o.noor, 'Cheap materials, honest pages', 50, 240, '/media/tour/posts/theo-trail.jpg'),
    post(5, o.noor, 'The cat sat still for exactly four minutes', 70, 512, '/media/tour/posts/amara-budget.jpg'),
  ]
  const original = post(20, o.priya, 'Same bag, plus a sketchbook now.', 40, 2100, '/media/tour/posts/kofi-harvest.jpg')
  const ORIGINAL: ReactionOriginal = { id: original.id, author: o.priya, body: original.body, createdAt: original.createdAt, media: original.media }
  const noorReactions = [post(6, o.noor, 'Same bag, plus a sketchbook. It goes everywhere now.', 6, 2100, '/media/tour/posts/hana-book.jpg'), post(7, o.noor, 'Messy pages are how we learn.', 26, 1600)]
  const myPosts = [
    post(11, o.me, 'Three things that went okay today', 24, 54),
    post(12, o.me, 'Pepper soup for a grey evening', 72, 22, '/media/tour/posts/amara-budget.jpg'),
    post(13, o.me, 'Market morning, last of the figs', 120, 31, '/media/tour/posts/kofi-harvest.jpg'),
  ]
  const myReactions = [post(14, o.me, 'Drew a leaf. It is a bit wonky, but it is mine.', 10, 54, '/media/tour/posts/theo-trail.jpg'), post(15, o.me, 'Three okay things, written down.', 50, 22)]
  const reactionIds = new Set([...noorReactions, ...myReactions].map((p) => p.id))
  const noor: Member = { ...o.noor, postCount: 7, followerCount: 1240, followingCount: 310, followedByMe: false, inMyClique: false, isMe: false }
  const all = [...noorPosts, ...noorReactions, ...myPosts, ...myReactions, original]
  const info = (): PostReactionInfo => ({ takes: 0, takeAllowed: false, reaction: { state: 'available', originalCreator: o.priya, original: ORIGINAL } })
  // v8.2 (&px=1, with the post extras read): two of Noor's posts and one of yours carry a long-form story (Stories tab).
  const storied = new Set([noorPosts[0].id, noorPosts[3].id, myPosts[1].id])
  const px = new URLSearchParams(window.location.search).get('px') === '1'
  const baseExtras = o.base.postExtras
  return {
    ...(px && baseExtras
      ? {
          postExtras: async (ids: string[]) => {
            const got = ((await baseExtras(ids)) ?? {}) as Record<string, { skin: string | null; story: string | null }>
            for (const i of ids) if (storied.has(i)) got[i] = { skin: got[i]?.skin ?? null, story: 'A longer story behind this post, in the creator\'s own words.' }
            return got
          },
        }
      : {}),
    member: async (u: string) => (u === 'noor' ? noor : ((await o.base.member!(u)) as Member | null)),
    memberPostsOfKind: async (mid: string, kind: string, before?: unknown) => {
      if (before) return []
      if (mid === o.noor.id) return kind === 'reactions' ? noorReactions : noorPosts
      if (mid === o.me.id) return kind === 'reactions' ? myReactions : myPosts
      return (await o.base.memberPostsOfKind!(mid, kind as 'originals', before as never)) as Post[]
    },
    memberPostCounts: async (mid: string) => (mid === o.noor.id ? { originals: 5, reactions: 2, reposts: 0 } : mid === o.me.id ? { originals: 3, reactions: 2, reposts: 0 } : { originals: 0, reactions: 0, reposts: 0 }),
    memberDetails: async (mid: string) => ({
      identity: null,
      bio: mid === o.noor.id ? "A sketchbook in every bag. Ten-minute drawing prompts, honest pages, and cheap materials for people who think they can't draw." : null,
      followReason: null,
      topics: [],
    }),
    memberCreatorTopics: async (mid: string) => (mid === o.noor.id ? ['books'] : []),
    coverLinks: async (ids: string[]) => (ids.includes(o.noor.id) ? { [o.noor.id]: { url: '/media/tour/posts/hana-book.jpg', focalX: 0.5, focalY: 0.5, updatedAt: o.ago(4) } } : {}),
    // The v8 Member since read (memberSince: an ISO time; null hides the line).
    memberSince: async (mid: string) => (mid === o.me.id ? '2026-12-02T10:00:00Z' : mid === o.noor.id ? '2026-03-14T10:00:00Z' : null),
    savedPosts: async (before?: unknown) => (before ? [] : [...noorPosts.slice(0, 2), original, noorPosts[3]]),
    post: async (pid: string) => all.find((p) => p.id === pid) ?? ((await o.base.post!(pid)) as Post | null),
    postReactions: async (ids: string[]) => {
      const rest = (await o.base.postReactions!(ids.filter((i) => !reactionIds.has(i)))) as Record<string, PostReactionInfo>
      return { ...rest, ...Object.fromEntries(ids.filter((i) => reactionIds.has(i)).map((i) => [i, info()])) }
    },
  } as Partial<AppApi>
}
