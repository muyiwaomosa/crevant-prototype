// TEST ONLY (never deployed): the premium redesign PR A scenario (?sp=premium) for local screenshots: design_v3 on top
// of the SP-PRODUCT-005 UI scenario (sp005ui.ts: Priya's recorded reaction with its sound control and top comments),
// with full-width photo cards, a Clique of four (two with something new) and three reactions from the Clique to
// Marcus's photo (gathered into the reactions rail). &v3=0 shows the same Home with design_v3 off. Sample people and
// photos only; nothing is sent anywhere.
import type { AppApi, Features, Post, PostReactionInfo, ReactionOriginal } from '../../../src/app/api'
import { sp005uiOverrides } from './sp005ui'

type Person = { id: string; username: string; displayName: string }

export function premiumOverrides(o: {
  me: Person
  priya: Person
  lena: Person
  marcus: Person
  noor: Person
  theo: Person
  hana: Person
  ago: (h: number) => string
  photos: Record<string, string>
  relationships: unknown[]
  relationship: (p: Person, clique: boolean, h: number) => unknown
  progress: unknown
}): Partial<AppApi> {
  const on = new URLSearchParams(window.location.search).get('v3') !== '0'
  const base = sp005uiOverrides(o)
  const id = (n: number) => `00000000-0000-4000-b000-${String(n).padStart(12, '0')}`
  const post = (n: number, author: Person, body: string, h: number, over: Partial<Post> = {}): Post => ({
    id: id(n),
    author,
    body,
    createdAt: o.ago(h),
    likeCount: 18 + n,
    commentCount: 2,
    likedByMe: false,
    authorInMyClique: true,
    isMine: false,
    media: null,
    ...over,
  })
  const photo = (p: Post, src: string): Post => {
    o.photos[p.id] = src
    return { ...p, media: { kind: 'photo', width: 1200, height: 1500, description: 'A sample photo' } }
  }
  const original = photo(post(1, o.marcus, 'First light over the ridge, after a four-hour climb in the dark.', 6, { authorInMyClique: false }), '/media/tour/posts/theo-trail.jpg')
  const ORIGINAL: ReactionOriginal = { id: original.id, author: o.marcus, body: original.body, createdAt: original.createdAt, media: original.media }
  const reactions = [
    photo(post(11, o.noor, 'This is the view I am chasing next month.', 0.6), '/media/tour/posts/kofi-harvest.jpg'),
    post(12, o.hana, 'Four hours in the dark for this. Worth every step.', 1.1, { media: { kind: 'video', width: 720, height: 1280, description: null, durationMs: 24000, poster: false } }),
    photo(post(13, o.theo, 'Same ridge, two winters ago. Still the best.', 1.6), '/media/tour/posts/hana-book.jpg'),
  ]
  const lead = photo(post(2, o.priya, 'Saturday market haul: heirloom tomatoes, wild garlic and the last of the figs.', 0.3, { commentCount: 3 }), '/media/tour/posts/kofi-harvest.jpg')
  const later = photo(post(3, o.lena, 'Golden hour on the canal, shot on a twenty-year-old film camera.', 8, { commentCount: 2 }), '/media/tour/posts/hana-book.jpg')
  const home = async (before?: unknown) => {
    if (before) return []
    const rest = (await base.homeFeed!(undefined as never)) as Post[]
    return [lead, ...reactions, ...rest, later, original]
  }
  const reactionIds = new Set(reactions.map((p) => p.id))
  const info = (reaction: PostReactionInfo['reaction']): PostReactionInfo => ({ takes: 0, takeAllowed: false, reaction })
  const all = async () => [...(await home()), original]
  return {
    ...base,
    features: async () => ({ ...((await base.features!()) as Features), designV2: true, designV3: on, activityCentre: true, activityCentreAvailable: true }),
    activitySummary: async () => ({ fresh: 3, unreadReplies: 0 }),
    // The header's Connection Points, as on the ordinary Home scenario.
    connectionProgress: async () => o.progress,
    feed: home,
    homeFeed: home,
    post: async (pid: string) => (await all()).find((p) => p.id === pid) ?? ((await base.post!(pid)) as Post | null),
    relationships: async () => [...o.relationships, o.relationship(o.noor, true, 0.6), o.relationship(o.hana, true, 1.1), o.relationship(o.theo, true, 1.6)],
    unseenCreators: async () => [
      { ...o.priya, inMyClique: true, unseenCount: 2, latestUnseenAt: o.ago(0.3) },
      { ...o.noor, inMyClique: true, unseenCount: 1, latestUnseenAt: o.ago(0.6) },
      { ...o.hana, inMyClique: true, unseenCount: 1, latestUnseenAt: o.ago(1.1) },
    ],
    comments: async (pid: string) =>
      pid === lead.id
        ? [
            { id: 'pc1', postId: pid, author: o.lena, body: 'Those figs! Save me a few for Sunday.', createdAt: o.ago(0.2), isMine: false },
            { id: 'pc2', postId: pid, author: o.marcus, body: 'Wild garlic season is the best season. Pesto incoming?', createdAt: o.ago(0.1), isMine: false },
            { id: 'pc3', postId: pid, author: o.noor, body: 'Which stall?', createdAt: o.ago(0.05), isMine: false },
          ]
        : ((await base.comments!(pid)) as never),
    postReactions: async (ids: string[]) => {
      const rest = (await base.postReactions!(ids.filter((i) => !reactionIds.has(i)))) as Record<string, PostReactionInfo>
      return { ...rest, ...Object.fromEntries(ids.filter((i) => reactionIds.has(i)).map((i) => [i, info({ state: 'available', originalCreator: o.marcus, original: ORIGINAL })])) }
    },
    photoLinks: async (ids: string[]) => Object.fromEntries(ids.filter((i) => o.photos[i]).map((i) => [i, { feed: o.photos[i], full: o.photos[i] }])),
  } as Partial<AppApi>
}
