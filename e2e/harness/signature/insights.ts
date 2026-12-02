// TEST ONLY (the signature harness): SP-UX-001 UX-19 profile covers and UX-24
// Post insights and top posts, with sample figures. ?ih= picks a state:
//   (none)     covers switched off (the default), Post insights from the detail read
//   cover      covers on: Ada has a custom cover, as does Priya
//   nocover    covers on, Ada has none yet
//   video      Post insights for a video post, with first-watch estimates
//   fewvideo   a video with fewer than 5 sessions
//   basic      the detail read isn't deployed (the fallback)
//   notop      every top post is under the threshold
// ?quiet=1 (main.tsx) keeps a post under the viewer threshold.
// ?ps= SP-UX-002 UX-45 Post Connection Score: on (cards and the Insights section), quiet (section below
// the viewer threshold); absent, the switch is off and nothing is returned (the default).
import type { AppApi, CoverStatus, PostConnectionScoreDetail, PostInsightsDetail, TopPosts, VideoAttention } from '../../../src/app/api'

type Who = { id: string; username: string; displayName: string }

export function insightsOverrides({ me, priya, ago }: { me: Who; priya: Who; ago: (h: number) => string }): Partial<AppApi> {
  const q = new URLSearchParams(window.location.search)
  const IH = q.get('ih') ?? ''
  const QUIET = q.has('quiet')
  const PS = q.get('ps') ?? ''
  const postScore: PostConnectionScoreDetail = {
    suppressed: false,
    threshold: 5,
    score: 44,
    contributors: 9,
    scorePerContributor: 4.9,
    breakdown: [
      { type: 'meaningful_comment', count: 5, weight: 3, points: 15 },
      { type: 'save', count: 4, weight: 2, points: 8 },
      { type: 'repost', count: 2, weight: 5, points: 10 },
      { type: 'verified_share', count: 1, weight: 5, points: 5 },
      { type: 'video_watch', count: 2, weight: 3, points: 6 },
    ],
  }
  const video: VideoAttention = {
    estimate: true,
    suppressed: IH === 'fewvideo',
    threshold: 5,
    sessions: IH === 'fewvideo' ? null : 23,
    averageWatchMs: IH === 'fewvideo' ? null : 41_200,
    totalWatchMs: IH === 'fewvideo' ? null : 947_600,
    completionRate: IH === 'fewvideo' ? null : 0.4783,
    averagePctWatched: IH === 'fewvideo' ? null : 0.68,
    retention: IH === 'fewvideo' ? null : [1, 0.98, 0.96, 0.93, 0.9, 0.87, 0.83, 0.8, 0.78, 0.74, 0.7, 0.68, 0.65, 0.62, 0.6, 0.57, 0.55, 0.52, 0.5, 0.48],
  }
  const nulls = <T extends object>(o: T) => Object.fromEntries(Object.keys(o).map((k) => [k, null])) as T
  const detail: PostInsightsDetail = {
    suppressed: false,
    threshold: 5,
    mediaKind: IH === 'video' || IH === 'fewvideo' ? 'video' : null,
    overview: {
      uniqueViewers: 42,
      engagedViewers: 13,
      passiveViewers: 29,
      engagementRate: 13 / 42,
      likes: 11,
      comments: 5,
      saves: 4,
      reposts: 2,
      shareTaps: 3,
      sharers: 2,
      verifiedShares: 1,
      shareLinkVisitors: 2,
      shareLinkVisitorsEngaged: 1,
      totalViews: null,
    },
    audience: { existingConnectionViewers: 31, discoveryViewers: 11, cliqueViewers: 6, generalViewers: 36, newViewers: 9, returningViewers: 33 },
    attention: { video: IH === 'video' || IH === 'fewvideo' ? video : null, viewingTimeMs: null },
    notMeasured: ['total_views', 'repeat_viewing', 'viewing_time'],
  }
  const suppressed: PostInsightsDetail = { ...detail, suppressed: true, overview: nulls(detail.overview), audience: nulls(detail.audience), attention: { video: null, viewingTimeMs: null } }
  const top: TopPosts = {
    days: 30,
    threshold: 5,
    belowThreshold: IH === 'notop' ? 3 : 1,
    posts:
      IH === 'notop'
        ? []
        : [
            { id: '20000000-0000-4000-8000-000000000006', excerpt: 'Pepper soup for a grey evening: the recipe card is in my highlights.', topic: 'food', createdAt: ago(26), uniqueViewers: 42, engagedViewers: 13, engagementRate: 13 / 42, likes: 11, comments: 5, saves: 4, reposts: 2, shareTaps: 3 },
            { id: '20000000-0000-4000-8000-000000000013', excerpt: 'Found Scotch bonnets at the Saturday market for the first time this year', topic: 'food', createdAt: ago(70), uniqueViewers: 27, engagedViewers: 6, engagementRate: 6 / 27, likes: 8, comments: 2, saves: 1, reposts: 0, shareTaps: 0 },
            { id: '20000000-0000-4000-8000-000000000011', excerpt: 'Sunset over the Lagos lagoon on my last evening home.', topic: 'travel', createdAt: ago(30), uniqueViewers: 9, engagedViewers: 2, engagementRate: 2 / 9, likes: 3, comments: 0, saves: 1, reposts: 0, shareTaps: 0 },
          ],
  }
  const coversOn = IH === 'cover' || IH === 'nocover'
  let mine = IH === 'cover' ? { focalX: 0.5, focalY: 0.62 } : null
  const status = (): CoverStatus => ({ enabled: coversOn, width: 1500, height: 600, maxBytes: 307200, cover: mine ? { ...mine, updatedAt: ago(2) } : null, changesLeftToday: 8 })
  const COVER = '/media/tour/posts/theo-trail.jpg'
  // The eye (decision F3): every visible post at 5 viewers or more shows its count; ?quiet=1 keeps them under it.
  const viewerCounts = (ids: string[]) =>
    Object.fromEntries(
      ids
        .filter((id) => /^[0-9a-f-]{36}$/.test(id))
        // Ada's Pepper soup post shows the same 42 viewers as its Post insights.
        .map((id) => [id, id === '20000000-0000-4000-8000-000000000006' ? 42 : 5 + (parseInt(id.slice(-2), 16) % 60)]),
    )
  return {
    // Decision 5: support intentions show in My Split (Potential monthly support), never on Insights.
    audience: async () => ({
      followerCount: 128,
      cliqueCount: 12,
      activeSupporterCount: 9,
      newFollowers7d: 6,
      newFollowersPrev7d: 4,
      followSources: { discover: 4, search: 2 },
      supportIntentCount: 5,
      supportByChoice: { usd_5: 3, usd_10: 1, not_sure: 1 },
      posts28d: 7,
    }),
    postConnectionScores: async (ids: string[]) => (PS === 'on' ? Object.fromEntries(ids.map((id, i) => [id, [42, 18, 1042, 27][i % 4]])) : {}),
    postConnectionScoreDetail: async () =>
      PS === 'on' ? postScore : PS === 'quiet' ? { ...postScore, suppressed: true, score: null, contributors: null, scorePerContributor: null, breakdown: [] } : null,
    postViewerCounts: async (ids: string[]) => (IH === 'basic' ? null : QUIET ? {} : viewerCounts(ids)),
    postInsightsDetail: async () => (IH === 'basic' ? null : QUIET ? suppressed : detail),
    myTopPosts: async () => (IH === 'basic' ? null : top),
    coverStatus: async () => status(),
    coverLinks: async (ids: string[]) => {
      if (!coversOn) return {}
      const out: Record<string, { url: string; focalX: number; focalY: number; updatedAt: string | null }> = {}
      if (ids.includes(me.id) && mine) out[me.id] = { url: COVER, ...mine, updatedAt: ago(2) }
      if (ids.includes(priya.id)) out[priya.id] = { url: '/media/tour/posts/kofi-harvest.jpg', focalX: 0.5, focalY: 0.4, updatedAt: ago(5) }
      return out
    },
    uploadCover: async () => {
      await new Promise((r) => setTimeout(r, 1200))
      mine = { focalX: 0.5, focalY: 0.5 }
    },
    setCoverFocus: async (x: number, y: number) => {
      mine = { focalX: x, focalY: y }
      return status()
    },
    removeCover: async () => {
      mine = null
      return true
    },
  }
}
