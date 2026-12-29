// TEST ONLY (never deployed): v8 Home on top of the premium scenario (?sp=premium, design_v3 on): the Reactions rail
// (app_reactions_feed), Top reactions (app_top_reactions), and reaction strips under Marcus's photo (three reactions)
// and Priya's market haul (two). &v8rx=0 leaves the two reads out (as on member Production: the rails hide).
// Sample people and photos only; nothing is sent anywhere.
import type { AppApi, Post, PostMedia, PostReactionInfo } from '../../../src/app/api'

type Person = { id: string; username: string; displayName: string }
type ReactionItem = {
  id: string
  createdAt: string
  body: string
  media: { kind: 'photo' | 'video'; source: 'post' | 'sequence'; width: number | null; height: number | null; hasPoster: boolean; durationSeconds: number | null } | null
  reactor: Person
  original: { id: string; creator: Person; media: PostMedia | null }
  splitWithUsername: string
  likeCount: number
  likedByMe: boolean
}

export function withV8Home(
  api: Partial<AppApi>,
  x: { original: Post; lead: Post; later: Post; reactions: Post[]; photo: (p: Post, src: string) => Post; post: (n: number, a: Person, body: string, h: number, over?: Partial<Post>) => Post; lena: Person; marcus: Person; priya: Person },
): Partial<AppApi> {
  const q = new URLSearchParams(window.location.search)
  const reads = q.get('v8rx') !== '0'
  // Two reactions to Priya's market haul (Lena's photo, Marcus's words).
  const onLead = [
    x.photo(x.post(31, x.lena, 'Same figs, my kitchen, an hour later.', 0.2, { likeCount: 860, authorInMyClique: true }), '/media/tour/posts/amara-budget.jpg'),
    x.post(32, x.marcus, 'Wild garlic pesto, every spring. No exceptions.', 0.25, { likeCount: 41, authorInMyClique: false }),
  ]
  const takes: Record<string, Post[]> = { [x.original.id]: x.reactions.map((p, i) => ({ ...p, likeCount: [2140, 860, 312][i] ?? p.likeCount })), [x.lead.id]: onLead }
  const item = (p: Post, original: Post, likes: number): ReactionItem => ({
    id: p.id,
    createdAt: p.createdAt,
    body: p.body,
    media: p.media ? { kind: p.media.kind, source: 'post', width: p.media.width, height: p.media.height, hasPoster: false, durationSeconds: p.media.kind === 'video' ? Math.round((p.media.durationMs ?? 0) / 1000) : null } : null,
    reactor: p.author,
    original: { id: original.id, creator: original.author, media: original.media ?? null },
    splitWithUsername: original.author.username,
    likeCount: likes,
    likedByMe: false,
  })
  // v8.3: words reactions too (to a photo, as "SUCH A CUTIE" on Production, and words to words), for the thumbnails.
  const wordsPost = x.post(41, x.marcus, 'Hot take: the best pesto is made with wild garlic, not basil.', 2, { likeCount: 64 })
  const cutie = x.post(42, x.priya, 'Such a cutie', 0.4, { likeCount: 1 })
  const agree = x.post(43, x.lena, 'Agree. And a squeeze of lemon, always.', 1.4, { likeCount: 27 })
  const rail = [item(onLead[0], x.lead, 860), item(cutie, x.later, 1), item(x.reactions[0], x.original, 2140), item(x.reactions[1], x.original, 0), item(agree, wordsPost, 27), item(x.reactions[2], x.original, 312), item(onLead[1], x.lead, 41)]
  const top = [
    { ...item(x.reactions[0], x.original, 2140), rank: 1, windowLikeCount: 3480 },
    { ...item(x.reactions[1], x.original, 1500), rank: 2, windowLikeCount: 2710 },
    { ...item(onLead[0], x.lead, 860), rank: 3, windowLikeCount: 1240 },
    { ...item(x.reactions[2], x.original, 312), rank: 4, windowLikeCount: 512 },
  ]
  const baseReactions = api.postReactions!
  return {
    ...api,
    post: async (id: string) => onLead.find((p) => p.id === id) ?? ((await api.post!(id)) as Post | null),
    postReactions: async (ids: string[]) => {
      const got = (await baseReactions(ids)) as Record<string, PostReactionInfo>
      const out: Record<string, PostReactionInfo> = { ...got }
      for (const id of ids) {
        const own = takes[id]
        const isOriginal = id === x.original.id || id === x.lead.id || id === x.later.id
        if (own || isOriginal) out[id] = { ...(got[id] ?? { reaction: null }), takes: own?.length ?? 0, takeAllowed: true }
      }
      return out
    },
    postTakes: async (id: string) => takes[id] ?? [],
    ...(reads ? { reactionsFeed: async () => rail, topReactions: async () => top } : {}),
  } as Partial<AppApi>
}
