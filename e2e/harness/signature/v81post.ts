// TEST ONLY (never deployed): Splitpost v8.1 post skins and stories on top of the premium scenario (?sp=premium).
// &px=1: the read answers (as once 20270131600000 is applied): Priya's market haul has a long story (Auto colour),
// Lena's canal photo the Violet skin, Marcus's ridge the Saffron skin and a short story, and an added written post
// the Midnight skin (an added video shows the video card); Create and Edit post offer the picker and the story field. Without it the read is
// missing (null), as on member Production before the migration. Sample words only; nothing is sent anywhere.
import type { AppApi, Post, PostExtras } from '../../../src/app/api'

export const SAMPLE_STORY = [
  'The market opens at seven, but the good stalls are picked over by half past. I go for the tomatoes first: the striped ones that look bruised and taste like the end of August.',
  'Wild garlic is nearly finished. The woman at the corner stall says one more week, maybe two if it stays cool. I bought far too much and I regret nothing.',
  '## The figs',
  'Every year I tell myself I will make jam. Every year they never make it home. Half of them were gone before I reached the bus stop, and the rest went on the table with a little honey and some salt.',
  '> Buy what is ripe today, not what you planned to cook.',
  'That is the only rule I have kept for ten years of Saturday mornings. Plans are for weekdays. Saturdays are for whatever the farmers decided to bring.',
  'Next week: the first plums, if the rain holds off. I will report back, with a photo, and probably another story about jam I did not make.',
  '---',
  'If you are new to the market, come early, bring cash and a bag that can stand up on its own. Say hello to the bread man. He remembers everyone.',
].join('\n\n')

export function withV81Post(api: Partial<AppApi>, x: { lead: Post; later: Post; original: Post }): Partial<AppApi> {
  const q = new URLSearchParams(window.location.search)
  if (q.get('px') !== '1') return { ...api, postExtras: async () => null }
  const saved: Record<string, PostExtras> = {
    [x.lead.id]: { skin: null, story: SAMPLE_STORY },
    [x.later.id]: { skin: 'violet', story: null },
    [x.original.id]: { skin: 'saffron', story: 'Four hours in the dark, headlamps off for the last twenty minutes.\n\n> Worth every step.' },
  }
  // Two more originals so every card kind shows: a written post (Midnight) and a video.
  const marcus = x.original.author
  const at = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()
  const text: Post = { ...x.lead, id: '00000000-0000-4000-b000-000000000081', author: marcus, body: 'Wild garlic season is the best season. Pesto every Sunday until it runs out.', createdAt: at(0.5), media: null, commentCount: 4, likeCount: 212 }
  // &shape=square|portrait: the video's shape (landscape 1920 x 1080 by default), to compare the reaction recorder.
  const shape = q.get('shape')
  const [vw, vh] = shape === 'square' ? [1080, 1080] : shape === 'portrait' ? [1080, 1920] : [1920, 1080]
  const video: Post = { ...x.lead, id: '00000000-0000-4000-b000-000000000082', author: x.later.author, body: 'Rehearsal, from the back row. Turn the sound up.', createdAt: at(0.7), media: { kind: 'video', width: vw, height: vh, description: null, durationMs: 2000, poster: false } as Post['media'], likeCount: 96 }
  saved[text.id] = { skin: 'midnight', story: null }
  // v8.3 (Dec 27, TEST ONLY): a landscape photo post (a 16:9 poster: the post page frames it as the Home card does), the
  // landscape video and a recorded video reaction (its video is take clips, no media of its own) in Trending.
  const poster: Post = { ...x.lead, id: '00000000-0000-4000-b000-0000000000c3', author: marcus, body: 'Premiere night. The poster went up this morning.', createdAt: at(0.8), media: { kind: 'photo', width: 1920, height: 1080, description: 'A film poster' } as Post['media'], likeCount: 340 }
  const recorded: Post = { ...x.lead, id: '00000000-0000-4000-b000-0000000000c4', author: x.later.author, body: 'Such a cutie', createdAt: at(0.9), media: null, likeCount: 58 }
  const POSTER_SRC = '/media/tour/posts/theo-trail.jpg'
  const homeFeed = async (before?: unknown) => {
    const feed = ((await api.homeFeed?.(before as never)) ?? []) as Post[]
    if (before) return feed
    const [first, ...rest] = feed
    return first ? [first, text, video, poster, ...rest] : feed
  }
  const recordedOf = { state: 'available', originalCreator: x.lead.author, original: { id: x.lead.id, author: x.lead.author, body: x.lead.body, createdAt: x.lead.createdAt, media: x.lead.media } }
  const topics = api.ux13Topics
  // &tfirst=poster|recorded: which of the three leads Trending (the video by default), so each can be photographed whole.
  const three = q.get('tfirst') === 'poster' ? [poster, recorded, video] : q.get('tfirst') === 'recorded' ? [recorded, poster, video] : [video, recorded, poster]
  const trending = topics?.popularPosts ? { ...topics, popularPosts: async (...a: Parameters<NonNullable<typeof topics.popularPosts>>) => [...three, ...(((await topics.popularPosts!(...a)) ?? []) as Post[])] } : topics
  // &react=1: the video (landscape), the written post and Priya's story can be reacted to (take_allowed), as an ordinary member's
  // post is in Production, so React on Home and on the post page can be compared.
  const reactable = q.get('react') === '1' ? new Set([video.id, text.id, x.lead.id]) : new Set<string>()
  const postReactions = async (ids: string[]) => {
    const rest = ((await api.postReactions?.(ids.filter((i) => !reactable.has(i) && i !== recorded.id))) ?? {}) as Record<string, unknown>
    return {
      ...rest,
      ...Object.fromEntries(ids.filter((i) => reactable.has(i)).map((i) => [i, { takes: 0, takeAllowed: true, reaction: null }])),
      ...(ids.includes(recorded.id) ? { [recorded.id]: { takes: 0, takeAllowed: false, reaction: recordedOf } } : {}),
    }
  }
  return {
    ...api,
    postReactions: postReactions as AppApi['postReactions'],
    homeFeed,
    feed: homeFeed,
    post: async (id: string) => (id === text.id ? text : id === video.id ? video : id === poster.id ? poster : id === recorded.id ? recorded : ((await api.post?.(id)) ?? null)),
    ux13Topics: trending,
    photoLinks: async (ids: string[]) => ({ ...(((await api.photoLinks?.(ids.filter((i) => i !== poster.id))) ?? {}) as object), ...(ids.includes(poster.id) ? { [poster.id]: { feed: POSTER_SRC, full: POSTER_SRC } } : {}) }),
    // The recorded reaction's clips (take_sequencing on, below): its first clip's poster (&rxposter=0: none, so its frame).
    takeSegments: async (ids: string[]) => ({
      ...(((await api.takeSegments?.(ids.filter((i) => i !== recorded.id))) ?? {}) as object),
      ...(ids.includes(recorded.id) ? { [recorded.id]: [{ position: 1, placement: 'alongside', atMs: 0, text: null, clip: true, durationMs: 3000 }] } : {}),
    }) as Awaited<ReturnType<NonNullable<AppApi['takeSegments']>>>,
    takeClipLinks: async (ids: string[]) => ({
      ...(((await api.takeClipLinks?.(ids.filter((i) => i !== recorded.id))) ?? {}) as object),
      ...(ids.includes(recorded.id) ? { [`${recorded.id}:1`]: { src: '/sp005-fixture/reaction.mp4', poster: q.get('rxposter') === '0' ? null : '/media/tour/posts/kofi-harvest.jpg' } } : {}),
    }),
    features: async () => ({ ...(((await api.features?.()) ?? {}) as object), takeSequencing: true }) as Awaited<ReturnType<AppApi['features']>>,
    videoLinks: async (ids: string[]) => ({ ...(((await api.videoLinks?.(ids.filter((i) => i !== video.id))) ?? {}) as object), ...(ids.includes(video.id) ? { [video.id]: { src: '/sp005-fixture/original.mp4', poster: null } } : {}) }),
    postExtras: async (ids: string[]) => {
      return Object.fromEntries(ids.filter((i) => saved[i]).map((i) => [i, saved[i]]))
    },
    setPostExtras: async (id: string, skin: string | null, story: string | null) => {
      if (skin || story) saved[id] = { skin, story }
      else delete saved[id]
    },
  }
}
