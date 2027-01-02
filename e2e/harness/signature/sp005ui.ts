// TEST ONLY (never deployed): the SP-PRODUCT-005 UI corrections scenario (?sp=sp005ui) for local screenshots.
//   &ex=new|progressing|established   My Split's member (the three examples in src/app/splitJourneyFixtures.ts)
//   &engine=revised|off               revised: live_points on with the revised engine in force; off: live_points off
// Each card shows its top comments (the newest two of three, with "View all 3 comments"; founder request, Dec 24).
// Home shows a recorded video reaction (Priya reacting to Lena's video; the video files are served by the screenshot
// script under /sp005-fixture/, from e2e/fixtures/video) and a written reaction (the split card, with 50/50 while
// live_points is on). Sample people and points only; nothing is sent anywhere.
import type { AppApi, Features, Post, PostReactionInfo, ReactionOriginal, TakePiece } from '../../../src/app/api'
import { splitExample, type SplitExampleKey } from '../../../src/app/splitJourneyFixtures'

type Person = { id: string; username: string; displayName: string }

export function sp005uiOverrides(o: { me: Person; priya: Person; lena: Person; marcus: Person; ago: (h: number) => string }): Partial<AppApi> {
  const q = new URLSearchParams(window.location.search)
  const ex = (['new', 'progressing', 'established'].includes(q.get('ex') ?? '') ? q.get('ex') : 'progressing') as SplitExampleKey
  const revised = q.get('engine') !== 'off'
  const x = splitExample(ex)
  const features: Features = {
    ads: false,
    sharing: true,
    videoPosts: true,
    videoPlayback: true,
    photos: true,
    rewards: true,
    reactions: true,
    reactionsAvailable: true,
    reactionIdentity: true,
    takeV2: true,
    takeSequencing: true,
    splitJourney: true,
    livePoints: revised,
    designV2: true,
  } as Features
  const ORIGINAL = '00000000-0000-4000-a000-000000000101'
  const RECORDED = '00000000-0000-4000-a000-000000000102'
  const WRITTEN = '00000000-0000-4000-a000-000000000103'
  const TEXT_ORIGINAL = '00000000-0000-4000-a000-000000000104'
  const base = (id: string, author: Person, body: string, h: number, over: Partial<Post> = {}): Post => ({
    id,
    author,
    body,
    createdAt: o.ago(h),
    likeCount: 12,
    commentCount: 3,
    likedByMe: false,
    authorInMyClique: true,
    isMine: false,
    ...over,
  })
  const videoOriginal: ReactionOriginal = {
    id: ORIGINAL,
    author: o.lena,
    body: 'Sunday market run, in one take.',
    createdAt: o.ago(30),
    media: { kind: 'video', width: 1280, height: 720, description: null, durationMs: 3000, poster: false },
  }
  const textOriginal: ReactionOriginal = { id: TEXT_ORIGINAL, author: o.marcus, body: 'Hot take: the best bread is the one you share.', createdAt: o.ago(40), media: null }
  const recorded = base(RECORDED, o.priya, 'That last turn of the stall is the whole secret.', 2, { media: { kind: 'video', width: 720, height: 1280, description: null, durationMs: 3000, poster: false } as Post['media'] })
  const written = base(WRITTEN, o.priya, 'Completely agree. Sharing is half the flavour.', 5)
  const posts = [recorded, written]
  const info = (reaction: PostReactionInfo['reaction']): PostReactionInfo => ({ takes: 0, takeAllowed: false, reaction })
  const pieces: TakePiece[] = [{ position: 1, placement: 'alongside', atMs: 0, text: null, clip: true, durationMs: 3000 }]
  return {
    livePointsInstalled: async () => revised, // the revised engine, as on Staging
    features: async () => features,
    feed: async (before?: unknown) => (before ? [] : posts),
    homeFeed: async (before?: unknown) => (before ? [] : posts),
    homePriority: async () => [],
    post: async (id: string) => posts.find((p) => p.id === id) ?? null,
    // Founder request (Dec 24): the top comments under each card (the reaction post's three, the newest two shown).
    comments: async (id: string) =>
      id === RECORDED
        ? [
            { id: 'sc1', postId: id, author: o.marcus, body: 'The way you froze at the last stall made me laugh out loud.', createdAt: o.ago(1.8), isMine: false },
            { id: 'sc2', postId: id, author: o.lena, body: 'Thank you for reacting! That stall really is the secret.', createdAt: o.ago(1.2), isMine: false },
            { id: 'sc3', postId: id, author: o.marcus, body: 'Now I need to go to this market on Sunday.', createdAt: o.ago(0.6), isMine: false },
          ]
        : id === WRITTEN
          ? [
              { id: 'sc4', postId: id, author: o.lena, body: 'Agreed, the best loaf is a shared one.', createdAt: o.ago(4), isMine: false },
              { id: 'sc5', postId: id, author: o.marcus, body: 'Glad this landed. Bread for everyone.', createdAt: o.ago(3), isMine: false },
              { id: 'sc6', postId: id, author: o.priya, body: 'Bringing a loaf on Friday.', createdAt: o.ago(2), isMine: false },
            ]
          : [],
    postReactions: async (ids: string[]) =>
      Object.fromEntries(
        ids.map((id) => [
          id,
          id === RECORDED
            ? info({ state: 'available', originalCreator: o.lena, original: videoOriginal })
            : id === WRITTEN
              ? info({ state: 'available', originalCreator: o.marcus, original: textOriginal })
              : info(null),
        ]),
      ),
    takeSegments: async (ids: string[]) => Object.fromEntries(ids.filter((id) => id === RECORDED).map((id) => [id, pieces])),
    takeClipLinks: async () => ({ [`${RECORDED}:1`]: { src: '/sp005-fixture/reaction.mp4', poster: null } }),
    videoLinks: async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, { src: '/sp005-fixture/original.mp4', poster: null }])),
    videoStatus: async () => ({ enabled: true, canTest: false, maxSeconds: 60, maxBytes: 100_000_000, maxSourceBytes: 500_000_000 }),
    myConnections: async () => ({ ...x.connections, inForce: revised }),
    myQualification: async () => ({ ...x.qualification, inForce: revised }),
    myPoints: async () => ({ recognized: x.balance, redeemablePending: 0, redeemableApproved: 0, settled: 0, simulatedPointValueCents: 0, simulatedValueCents: 0 }),
    connectionProgress: async () => null,
    myPointsBySource: async () => null,
    myAchievements: async () => null,
    pointsSchedule: async () => [{ action: 'qualified_referral', label: 'Qualified referral', general: 10, clique: null, dailyLimit: null }],
  } as unknown as Partial<AppApi>
}
