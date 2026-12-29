// TEST ONLY (never deployed): Splitpost v8.3 reaction view on top of the premium scenario (?sp=premium): one more
// reaction so every kind the view draws can be opened, a photo reaction (Lena's) to Marcus's written post (the
// sp005ui text original). The other kinds are already in the scenario: Noor's photo and Hana's video reactions to
// Marcus's ridge photo, Marcus's words on Priya's market haul, Priya's words on his written post. And a landscape video (Lena's, 16:9) with Hana's uploaded video reaction to it, so
// the frame takes the original's shape. Sample words only.
// v8.3 grid (founder, Dec 26: "a landscape video should show in that size and fill the screen"): an interest's Top grid
// (/app/topics/int.food) leads with Lena's landscape video, then a landscape photo after the first pair, so both
// full-width tiles can be photographed.
import type { AppApi, Post, PostReactionInfo, ReactionOriginal } from '../../../src/app/api'

type Person = { id: string; username: string; displayName: string }

export const V83_PHOTO_ON_TEXT = '00000000-0000-4000-b000-000000000083'
export const V83_LANDSCAPE_ORIGINAL = '00000000-0000-4000-b000-000000000084'
export const V83_VIDEO_ON_LANDSCAPE = '00000000-0000-4000-b000-000000000085'
export const V83_RECORDED_ON_PORTRAIT = '00000000-0000-4000-b000-000000000086'
export const V83_LANDSCAPE_PHOTO = '00000000-0000-4000-b000-000000000088'
const PORTRAIT_ORIGINAL = '00000000-0000-4000-b000-000000000087'
const TEXT_ORIGINAL = '00000000-0000-4000-a000-000000000104'

export function withV83ReactView(api: Partial<AppApi>, x: { photo: (p: Post, src: string) => Post; post: (n: number, a: Person, body: string, h: number, over?: Partial<Post>) => Post; lena: Person; marcus: Person; ago: (h: number) => string; lead: Post }): Partial<AppApi> {
  const reaction = { ...x.photo(x.post(83, x.lena, 'Shared this one with the whole street. Gone in ten minutes.', 0.4), '/media/tour/posts/amara-budget.jpg'), id: V83_PHOTO_ON_TEXT }
  const original: ReactionOriginal = { id: TEXT_ORIGINAL, author: x.marcus, body: 'Hot take: the best bread is the one you share.', createdAt: x.ago(40), media: null }
  const landscape: Post = { ...x.post(84, x.lena, 'Rehearsal, from the back row. Turn the sound up.', 3), id: V83_LANDSCAPE_ORIGINAL, media: { kind: 'video', width: 1920, height: 1080, description: null, durationMs: 2000, poster: false } as Post['media'] }
  const hana: Person = { id: '00000000-0000-4000-8000-000000000008', username: 'hana', displayName: 'Hana Sato' }
  const onLandscape: Post = { ...x.post(85, hana, 'I followed the lowest sound. It was the toaster.', 0.5), id: V83_VIDEO_ON_LANDSCAPE, media: { kind: 'video', width: 720, height: 1280, description: null, durationMs: 6000, poster: false } as Post['media'] }
  const landscapeOriginal: ReactionOriginal = { id: landscape.id, author: x.lena, body: landscape.body, createdAt: landscape.createdAt, media: landscape.media }
  // A recorded reaction (Theo's, in the synced player) to a portrait video, for the player's side-by-side layout.
  const theo: Person = { id: '00000000-0000-4000-8000-000000000007', username: 'theo', displayName: 'Theo Adeyemi' }
  const portraitOriginal: ReactionOriginal = { id: PORTRAIT_ORIGINAL, author: x.marcus, body: 'Sunday choir warm-up, from the loft.', createdAt: x.ago(10), media: { kind: 'video', width: 720, height: 1280, description: null, durationMs: 3000, poster: false } }
  const recordedPortrait: Post = { ...x.post(86, theo, 'The harmony at the end got me.', 0.15), id: V83_RECORDED_ON_PORTRAIT, media: { kind: 'video', width: 720, height: 1280, description: null, durationMs: 3000, poster: false } as Post['media'] }
  const landscapePhoto: Post = { ...x.photo(x.post(88, x.lena, 'The canal at dawn, the whole width of it.', 2, { authorInMyClique: false }), '/media/tour/posts/theo-trail.jpg'), id: V83_LANDSCAPE_PHOTO, media: { kind: 'photo', width: 1600, height: 900, description: 'A sample photo' } as Post['media'] }
  const extra = [reaction, landscape, onLandscape, recordedPortrait, landscapePhoto]
  const topics = api.ux13Topics
  const baseSegments = api.takeSegments!
  const baseClips = api.takeClipLinks!
  const baseHome = api.homeFeed!
  const base = api.postReactions!
  return {
    ...api,
    ...(topics
      ? {
          ux13Topics: {
            ...topics,
            topicPosts: async (...args: Parameters<NonNullable<AppApi['ux13Topics']>['topicPosts']>) => {
              const list = ((await topics.topicPosts(...args)) ?? []) as Post[]
              return args[1] || list.length === 0 ? list : [landscape, ...list.slice(0, 2), landscapePhoto, ...list.slice(2)]
            },
          },
        }
      : {}),
    post: async (id: string) => extra.find((p) => p.id === id) ?? ((await api.post!(id)) as Post | null),
    postReactions: async (ids: string[]) => {
      const got = (await base(ids.filter((i) => !extra.some((p) => p.id === i)))) as Record<string, PostReactionInfo>
      const out: Record<string, PostReactionInfo> = { ...got }
      if (ids.includes(reaction.id)) out[reaction.id] = { takes: 0, takeAllowed: false, reaction: { state: 'available', originalCreator: x.marcus, original } }
      if (ids.includes(onLandscape.id)) out[onLandscape.id] = { takes: 0, takeAllowed: false, reaction: { state: 'available', originalCreator: x.lena, original: landscapeOriginal } }
      if (ids.includes(landscape.id)) out[landscape.id] = { takes: 1, takeAllowed: true, reaction: null }
      // Marcus's words on Priya's market haul (v8home.ts): a written reaction to a photo.
      const words = '00000000-0000-4000-b000-000000000032'
      if (ids.includes(words)) out[words] = { takes: 0, takeAllowed: false, reaction: { state: 'available', originalCreator: x.lead.author, original: { id: x.lead.id, author: x.lead.author, body: x.lead.body, createdAt: x.lead.createdAt, media: x.lead.media } } }
      if (ids.includes(recordedPortrait.id)) out[recordedPortrait.id] = { takes: 0, takeAllowed: false, reaction: { state: 'available', originalCreator: x.marcus, original: portraitOriginal } }
      return out
    },
    homeFeed: async (before?: unknown) => {
      const feed = ((await baseHome(before as never)) ?? []) as Post[]
      return before ? feed : [...feed.slice(0, 1), recordedPortrait, ...feed.slice(1)]
    },
    takeSegments: async (ids: string[]) => ({
      ...((await baseSegments(ids.filter((i) => i !== recordedPortrait.id))) as object),
      ...(ids.includes(recordedPortrait.id) ? { [recordedPortrait.id]: [{ position: 1, placement: 'alongside', atMs: 0, text: null, clip: true, durationMs: 3000 }] } : {}),
    }),
    takeClipLinks: async (ids: string[]) => ({ ...((await baseClips(ids)) as object), [`${recordedPortrait.id}:1`]: { src: '/sp005-fixture/reaction.mp4', poster: null } }),
  }
}
