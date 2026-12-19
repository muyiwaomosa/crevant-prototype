// TEST ONLY (never deployed): the SP-PRODUCT-005 UI corrections scenario (?sp=sp005ui) for local screenshots.
//   &ex=new|progressing|established   My Split's member (the three examples in src/app/splitJourneyFixtures.ts)
//   &engine=revised|off               revised: live_points on with the revised engine in force; off: live_points off
//   &sources=1                        My Split's points by source: the example's sources, and its pending points through
//                                     the one balance (clique_loyalty on, as on Staging)
//   &ret=1                            with &sources=1: the server also reports the creator return award (a creator_return
//                                     source). A future server state only: that award is not in force anywhere.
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
  const withSources = q.get('sources') === '1'
  const withReturn = withSources && q.get('ret') === '1'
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
    ...(withSources ? { cliqueLoyalty: true } : {}),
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
    features: async () => features,
    feed: async (before?: unknown) => (before ? [] : posts),
    homeFeed: async (before?: unknown) => (before ? [] : posts),
    homePriority: async () => [],
    post: async (id: string) => posts.find((p) => p.id === id) ?? null,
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
    myPointsBySource: async () =>
      withSources
        ? withReturn
          ? { ...x.sources, sources: [{ key: 'creator_return', label: null, side: 'creator', points: 3 }, ...x.sources.sources], creator: x.sources.creator + 3, total: x.sources.total + 3, returnAward: true }
          : x.sources
        : null,
    ...(withSources
      ? {
          pointsBalance: async () => ({ balance: x.balance, pending: x.pending, redeemable: false, lifetime: null, periodEligible: null, simulatedEarningsCents: null, supporterQualificationRetired: false }),
          loyaltySummary: async () => null,
          pointsActivity: async () => [],
        }
      : {}),
    myAchievements: async () => null,
    pointsSchedule: async () => [{ action: 'qualified_referral', label: 'Qualified referral', general: 10, clique: null, dailyLimit: null }],
  } as unknown as Partial<AppApi>
}
