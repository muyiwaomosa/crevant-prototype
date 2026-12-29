// TEST ONLY (never deployed): the premium redesign PR A scenario (?sp=premium) for local screenshots: design_v3 on top
// of the SP-PRODUCT-005 UI scenario (sp005ui.ts: Priya's recorded reaction with its sound control and top comments),
// with full-width photo cards, a Clique of four (two with something new) and three reactions from the Clique to
// Marcus's photo (gathered into the reactions rail). &v3=0 shows the same Home with design_v3 off. Sample people and
// photos only; nothing is sent anywhere.
import TAXONOMY from '../../../docs/sp-ux-002/v1.3/taxonomy/content-taxonomy.v0.3.json'
import type { AppApi, Features, Post, PostReactionInfo, ReactionOriginal } from '../../../src/app/api'
import { sp005uiOverrides } from './sp005ui'
import { v8OtherOverrides } from './v8other'
import { premiumSplitOverrides } from './premiumSplit'
import { withV8Home } from './v8home'
import { withV8Discover } from './v8discover'
import { withV81Post } from './v81post'
import { withV83ReactView } from './v83reactview'
import { withV83CommentPhotos } from './v83commentPhotos'
import { withPush } from './push'

type Person = { id: string; username: string; displayName: string }

/** The other switches on Staging (Dec 24), as the founder sees the app there. */
const STAGING_SWITCHES: Partial<Features> = {
  ux13Navigation: true,
  ux13Layout: true,
  ux13PostLayout: true,
  ux13ThreeTopics: true,
  ux13MyInterests: true,
  ux13Discover: true,
  ux13Feedback: true,
  feedbackRecognition: true,
  communityChampions: true,
  visualFirst: true,
  profileReactions: true,
  profileReposts: true,
  profileGrid: true,
  composerV2: true,
  mentions: true,
  creatorStyling: true,
  takeCapture: true,
  liveCamera: true,
  mySplitTabs: true,
  conversations: true,
  conversationsAvailable: true,
}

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
  const q = new URLSearchParams(window.location.search)
  const on = q.get('v3') !== '0'
  const staging = q.get('stg') !== '0'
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
  const api = {
    ...base,
    // The switches on Staging next to design_v3 (Dec 24), so the screens look as they do there; &stg=0 leaves them out.
    features: async () => ({ ...((await base.features!()) as Features), designV2: true, designV3: on, activityCentre: true, activityCentreAvailable: true, followLists: true, followListsPublic: true, ...(staging ? STAGING_SWITCHES : {}), ...(q.get('af') === '1' ? { activityFeed: true } : {}) }),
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
    // The conversation on Priya's post (conversations on, as on Staging): the same three comments in the threaded view, so
    // a comment can be checked without "Share as your reaction" (founder decision, Dec 27: reactions are videos only).
    conversation: async (pid: string) =>
      pid === lead.id
        ? {
            postId: pid,
            enabled: true,
            isCreator: false,
            state: 'none' as const,
            readAt: o.ago(1),
            unread: 0,
            pinnedId: null,
            comments: [
              { id: 'pc1', parentId: null, rootId: null, author: o.lena, replyTo: null, body: 'Those figs! Save me a few for Sunday.', createdAt: o.ago(0.2), isMine: false, hidden: false },
              { id: 'pc2', parentId: null, rootId: null, author: o.marcus, replyTo: null, body: 'Wild garlic season is the best season. Pesto incoming?', createdAt: o.ago(0.1), isMine: false, hidden: false },
              { id: 'pc3', parentId: 'pc1', rootId: 'pc1', author: o.noor, replyTo: o.lena, body: 'Which stall?', createdAt: o.ago(0.05), isMine: false, hidden: false },
            ],
          }
        : null,
    postReactions: async (ids: string[]) => {
      const rest = (await base.postReactions!(ids.filter((i) => !reactionIds.has(i)))) as Record<string, PostReactionInfo>
      return { ...rest, ...Object.fromEntries(ids.filter((i) => reactionIds.has(i)).map((i) => [i, info({ state: 'available', originalCreator: o.marcus, original: ORIGINAL })])) }
    },
    photoLinks: async (ids: string[]) => Object.fromEntries(ids.filter((i) => o.photos[i]).map((i) => [i, { feed: o.photos[i], full: o.photos[i] }])),
    // PR B: Discover's blended For you and the profiles (&empty=1: every Discover read answers nothing).
    ...discoverAndProfiles(o, { post, photo, original, lead, later, reactions, empty: q.get('empty') === '1' }),
    // v8 "Other" screens (v8other.ts): Top reactions and the reactions on a post.
    ...v8OtherOverrides({ original, reactions, lead, later, people: [o.priya, o.lena, o.theo, o.noor], base }),
  } as Partial<AppApi>
  // v8 Home (design_v3): the reactions rails and strips (v8home.ts).
  // Splitpost v8.1 (v81post.ts): post skins and stories (&px=1).
  const v8 = withV81Post(withV83ReactView(withV8Home(api, { original, lead, later, reactions, photo, post, lena: o.lena, marcus: o.marcus, priya: o.priya }), { photo, post, lena: o.lena, marcus: o.marcus, ago: o.ago, lead }), { lead, later, original })
  // v8 My Split + Champions (TEST ONLY): sample Community Champions boards.
  // v8.1 Discover (&disc=long) and the Clique member screen's catch-up read (v8discover.ts).
  const v81 = withV8Discover(v8, { post, photo, priya: o.priya, marcus: o.marcus, noor: o.noor, lena: o.lena })
  // v8.3 photos in comments (&cp=1, v83commentPhotos.ts): comment_photos on and photo comments on Priya's market haul.
  // Phone notifications (&push=1, push.ts).
  const v83 = withPush(withV83CommentPhotos(v81, { leadId: lead.id, me: o.me, lena: o.lena, marcus: o.marcus, noor: o.noor, ago: o.ago }))
  // Create: the taxonomy's own categories and topics, and people to mention.
  const create: Partial<AppApi> = {
    postLabelOptions: async () => ({
      subjects: TAXONOMY.interests.map((i) => ({ id: i.id, label: i.label, legacySlug: i.id.replace('int.', ''), sensitivity: i.sensitivity })),
      topics: TAXONOMY.topics.filter((t) => t.status !== 'deprecated').map((t) => ({ id: t.id, label: t.label, subject: t.interest, sensitivity: t.sensitivity })),
      purposes: [],
      suggested: { subjects: ['int.food', 'int.travel'], topics: [], purposes: [] },
    }),
    mentionSuggestions: async (text: string) => [o.priya, o.noor, o.hana, o.lena, o.theo, o.marcus].filter((m) => `${m.username} ${m.displayName}`.toLowerCase().includes(text)).map((m) => ({ ...m, connected: true })) as never,
  }
  return { ...v83, ...create, ...premiumSplitOverrides(v83, [o.priya.id, o.marcus.id, o.noor.id, o.lena.id, o.theo.id, o.hana.id, null, o.me.id, null, null]) }
}

/** PR B (TEST ONLY): Discover's reads and the profile reads, from the same sample people and photos. */
function discoverAndProfiles(
  o: Parameters<typeof premiumOverrides>[0],
  x: { post: (n: number, a: Person, body: string, h: number, over?: Partial<Post>) => Post; photo: (p: Post, src: string) => Post; original: Post; lead: Post; later: Post; reactions: Post[]; empty: boolean },
): Partial<AppApi> {
  const sam: Person = { id: '00000000-0000-4000-8000-000000000009', username: 'sam', displayName: 'Sam Okoro' }
  const jordan: Person = { id: '00000000-0000-4000-8000-000000000005', username: 'jordan', displayName: 'Jordan Ellis' }
  const more = [
    x.photo(x.post(21, o.marcus, 'Sunday rehearsal, from the back row.', 20, { authorInMyClique: false }), '/media/tour/posts/kofi-harvest.jpg'),
    x.photo(x.post(22, o.marcus, 'The choir loft before anyone arrives.', 40, { authorInMyClique: false }), '/media/tour/posts/hana-book.jpg'),
    x.photo(x.post(23, sam, 'Morning loaves, still warm.', 3, { authorInMyClique: false }), '/media/tour/posts/amara-budget.jpg'),
    x.photo(x.post(24, sam, 'Rye, three ways.', 30, { authorInMyClique: false }), '/media/tour/posts/theo-trail.jpg'),
    x.photo(x.post(25, o.lena, 'Canal mornings.', 12, { authorInMyClique: true }), '/media/tour/posts/theo-trail.jpg'),
    x.post(26, jordan, 'Three things I learned running my first ultra: eat early, walk the hills, and thank every volunteer.', 5, { authorInMyClique: false }),
  ]
  const popular = [x.lead, ...x.reactions, x.later, x.original, ...more]
  const topic = (id: string, label: string) => ({ id, label, sensitivity: 'standard' as const, synonyms: [] })
  const interest = (id: string, label: string, description: string, topics: Array<[string, string]>) => ({ ...topic(id, label), description, legacySlug: null, topics: topics.map(([i, l]) => topic(i, l)) })
  const catalog = [
    interest('int.food', 'Food & cooking', 'Recipes, markets and the people who cook.', [['int.food.bread', 'Baking'], ['int.food.markets', 'Markets']]),
    interest('int.photo', 'Photography', 'Light, places and the stories behind each shot.', [['int.photo.street', 'Street'], ['int.photo.film', 'Film']]),
    interest('int.outdoors', 'Outdoors', 'Trails, ridges and long days outside.', [['int.outdoors.hiking', 'Hiking'], ['int.outdoors.running', 'Running']]),
    interest('int.music', 'Music', 'Choirs, rehearsals and Sunday recordings.', [['int.music.choir', 'Choir']]),
  ]
  const card = (p: Person, i: number, isNewCreator: boolean) => ({
    ...p,
    statement: null,
    statementSource: null,
    postingTopics: [[{ id: 'int.music.choir', label: 'Choir', legacySlug: null }], [{ id: 'int.food.bread', label: 'Baking', legacySlug: null }], [{ id: 'int.outdoors.running', label: 'Running', legacySlug: null }], [{ id: 'int.photo.film', label: 'Film', legacySlug: null }]][i % 4],
    reason: 'new_to_explore' as const,
    followedByMe: false,
    inMyClique: false,
    isNewCreator,
  })
  if (x.empty)
    return {
      discoverFeed: async () => [],
      ux13Topics: {
        topicCatalog: async () => ({ available: true, interests: [] }),
        myInterests: async () => ({ available: true, nodes: [], suggestionsOn: true }),
        setMyInterests: async () => ({ available: true, nodes: [], suggestionsOn: true }),
        topicPosts: async () => [],
        popularPosts: async () => [],
        searchAll: async () => ({ creators: [], topics: [], posts: [] }),
        discoverCreators: async () => [],
      },
      discoverTopicPosts: async () => [],
    } as Partial<AppApi>
  return {
    discoverFeed: async () => [{ ...more[0], tier: 1 as const }, { ...more[2], tier: 1 as const }, { ...more[5], tier: 2 as const }],
    ux13Topics: {
      topicCatalog: async () => ({ available: true, interests: catalog }),
      myInterests: async () => ({ available: true, nodes: [{ id: 'int.food', consented: true }, { id: 'int.photo.street', consented: true }, { id: 'int.outdoors.hiking', consented: true }], suggestionsOn: true }),
      setMyInterests: async (nodes: string[]) => ({ available: true, nodes: nodes.map((id) => ({ id, consented: true })), suggestionsOn: true }),
      topicPosts: async () => popular.slice(0, 6),
      popularPosts: async () => popular,
      // v8 search results: a creator to follow and one followed, an interest and one of its topics, then posts.
      searchAll: async () => ({
        creators: [{ ...o.marcus, followedByMe: false, inMyClique: false }, { ...sam, followedByMe: true, inMyClique: false }],
        topics: [
          { id: 'int.food', kind: 'interest' as const, label: 'Food & cooking', interest: 'int.food', interestLabel: 'Food & cooking' },
          { id: 'int.food.bread', kind: 'topic' as const, label: 'Baking', interest: 'int.food', interestLabel: 'Food & cooking' },
        ],
        posts: popular.slice(0, 4),
      }),
      // The rail covers every mosaic: three pictures (Marcus), two (Sam), one (Theo), none (Hana: a video with no poster).
      discoverCreators: async () => [card(o.marcus, 0, false), card(sam, 1, false), card(o.theo, 3, false), card(o.hana, 2, false), card(jordan, 2, true), card({ id: '00000000-0000-4000-8000-000000000010', username: 'ines', displayName: 'Inès Moreau' }, 3, true)],
    },
    memberPostsOfKind: async (mid: string, kind: string, before?: unknown) => (before || kind === 'reactions' ? [] : popular.filter((p) => p.author.id === mid)),
    // The founder's Discover concept: an interest's Discover posts (people the member does not follow).
    discoverTopicPosts: async () => [more[1], more[3], more[0], more[2], more[5], ...popular.filter((p) => p.author.id !== o.me.id && !more.includes(p))].filter((p) => p.author.id !== o.me.id),
    memberPostCounts: async () => ({ originals: 48, reactions: 6, reposts: 2 }),
    memberDetails: async (mid: string) => ({
      identity: null,
      bio: mid === o.me.id ? 'Lagos-born, London-based food writer. Weeknight recipes and market finds.' : 'Street photographer in Toronto. Hidden coastlines and the stories behind each shot.',
      followReason: null,
      topics: [],
    }),
    followList: async (mid: string, kind: string) =>
      [o.lena, o.noor, o.theo, sam].map((p, i) => ({ ...p, followedAt: o.ago(2 + i * 9), followedByMe: kind === 'followers' && mid !== o.me.id ? i < 2 : true })),
  } as Partial<AppApi>
}
