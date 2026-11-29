// TEST ONLY. Never deployed: it lives outside src and is built only by
// scripts/e2e/connection-screenshots.sh (vite --config e2e/harness/connection.vite.config.ts).
//
// Mounts the REAL members area with an in-memory stand-in for the data layer,
// answering the SP-GAM-002 functions (app_connection_progress,
// app_points_schedule, app_latest_award, app_member_connection,
// app_my_referral_journey) with sample values, so the Home card, the post
// feedback, My Split and the profile level can be photographed and checked
// for accessibility. Sample people and numbers only; nothing is sent anywhere.
// ?gam=off answers every new function as "not deployed" (null).
import '@fontsource-variable/inter'
import '@fontsource-variable/archivo/wdth.css'
import '@fontsource-variable/bricolage-grotesque'
import './harness.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { MemberArea } from '../../../src/app/MemberArea'
import { FeedPage, MemberPage } from '../../../src/app/pages'
import { MySplitPage } from '../../../src/app/split'
import type { AppApi, ConnectionProgress, Member, MyProgress, Post } from '../../../src/app/api'

const off = new URLSearchParams(window.location.search).get('gam') === 'off'
const ME = { id: '00000000-0000-4000-8000-00000000a001', username: 'maya_cooks', displayName: 'Maya Chen' }
const CREATOR = { id: '00000000-0000-4000-8000-00000000c001', username: 'daniel_trains', displayName: 'Daniel Okafor' }
const CREATOR2 = { id: '00000000-0000-4000-8000-00000000c002', username: 'priya_reads', displayName: 'Priya Natarajan' }
const now = Date.now()
const ago = (h: number) => new Date(now - h * 3600_000).toISOString()
const post = (id: string, author: typeof ME, body: string, h: number, extra: Partial<Post> = {}): Post => ({
  id, author, body, createdAt: ago(h), likeCount: 4, commentCount: 2, likedByMe: false, authorInMyClique: false, isMine: false, media: null, ...extra,
})
const feedPosts: Post[] = [
  post('20000000-0000-4000-8000-000000000001', CREATOR, 'Three 20-minute strength sessions you can do in a small flat, no equipment. Which one should I film first?', 3, { authorInMyClique: true }),
  post('20000000-0000-4000-8000-000000000002', CREATOR2, 'Finished “The Overstory” this weekend. The chapter about the fig tree has stayed with me all day.', 7),
]
const LEVELS = [
  { level: 1, name: 'Member', threshold: 0 },
  { level: 2, name: 'Connector', threshold: 100 },
  { level: 3, name: 'Contributor', threshold: 500 },
  { level: 4, name: 'Influencer', threshold: 2500 },
  { level: 5, name: 'Ambassador', threshold: 10000 },
  { level: 6, name: 'Champion', threshold: 25000 },
]
let score = 1234
let today = 12
const progress = (): ConnectionProgress => ({
  score, today, level: 3, levelName: 'Contributor', nextLevel: 4, nextName: 'Influencer', nextThreshold: 2500, remaining: 2500 - score,
  progressPct: Math.floor(((score - 500) / 2000) * 100), qualificationTarget: 2500, cliqueMultiplier: 5, levels: LEVELS,
})
const money = (a: number, l: number) => ({ accumulatedCents: a, lockedCents: l, eligibleCents: 0, settledCents: 0, pausedCents: 0 })
const myProgress: MyProgress = {
  enabled: true,
  goodStanding: true,
  creator: { status: 'in_progress', qualifiedAt: null, goalsSince: ago(72), steps: [{ metric: 'original_posts', value: 2, target: 20 }] },
  consumer: { status: 'in_progress', qualifiedAt: null, goalsSince: ago(72), steps: [{ metric: 'clique_creators', value: 3, target: 10 }] },
  notices: [],
  earnings: { creator: money(0, 0), consumer: money(1240, 1240) },
}
const daniel: Member = { ...CREATOR, postCount: 14, followerCount: 212, followingCount: 40, followedByMe: true, inMyClique: true, isMe: false }

const known: Partial<AppApi> = {
  accessState: async () => ({ status: 'active', expiresAt: null }),
  ownProfile: async () => ({ ...ME, createdAt: ago(48) }),
  myDetails: async () => ({ identity: null, bio: null, followReason: null, topics: ['food'], onboarded: true }),
  me: async () => ({ id: ME.id, username: ME.username, displayName: ME.displayName, complete: true, followingCount: 3, followerCount: 2, cliqueCount: 1, postCount: 0 }),
  feedbackAccess: async () => ({ available: true, founder: false }),
  feed: async () => feedPosts,
  homePriority: async () => [],
  following: async () => [],
  unseenCreators: async () => [],
  member: async (u: string) => (u === CREATOR.username ? daniel : null),
  memberPosts: async () => feedPosts.slice(0, 1),
  memberDetails: async () => ({ identity: null, bio: 'Short home workouts, filmed in a small flat.', followReason: null, topics: [] }),
  memberWebsite: async () => null,
  avatarLinks: async () => ({}),
  postMeta: async (ids: string[]) =>
    Object.fromEntries(ids.map((id) => [id, { topic: null, topicLabel: null, editedAt: null, savedByMe: false, repostCount: 1, repostedByMe: false }])),
  like: async () => undefined,
  save: async () => undefined,
  photoLinks: async () => ({}),
  videoLinks: async () => ({}),
  topics: async () => [],
  myStanding: async () => null,
  myNotices: async () => [],
  photoStatus: async () => false,
  videoStatus: async () => null,
  features: async () => ({ ads: false, sharing: true, videoPosts: false, videoPlayback: false, photos: false, rewards: true }),
  adFor: async () => null,
  myProgress: async () => myProgress,
  myPoints: async () => ({ recognized: 970, redeemablePending: 0, redeemableApproved: 270, settled: 0, simulatedPointValueCents: 0, simulatedValueCents: 315 }),
  myPointsHistory: async () => [
    { id: 3, action: 'meaningful_comment', points: 15, redeemable: false, status: 'recognized', createdAt: ago(2), creator: { username: CREATOR.username, displayName: CREATOR.displayName }, postId: null },
    { id: 2, action: 'save', points: 2, redeemable: false, status: 'recognized', createdAt: ago(20), creator: { username: CREATOR2.username, displayName: CREATOR2.displayName }, postId: null },
  ],
  mySimulatedEarnings: async () => null,
  myReferralCode: async () => 'MAYA-7Q2K',
  myInviter: async () => null,
  myCreatorSetup: async () => null,
  // SP-GAM-002
  connectionProgress: async () => (off ? null : progress()),
  pointsSchedule: async () =>
    off
      ? null
      : [
          { action: 'like', label: 'Like a post', general: 1, clique: 5, dailyLimit: 50 },
          { action: 'save', label: 'Save a post', general: 2, clique: 10, dailyLimit: 30 },
          { action: 'meaningful_comment', label: 'Meaningful comment', general: 3, clique: 15, dailyLimit: 20 },
          { action: 'repost', label: 'Repost', general: 5, clique: 25, dailyLimit: 10 },
          { action: 'external_share', label: 'Share outside Splitpost', general: 5, clique: 25, dailyLimit: 10 },
          { action: 'original_post', label: 'Original post', general: 10, clique: null, dailyLimit: 3 },
          { action: 'qualified_referral', label: 'Qualified referral', general: 20, clique: null, dailyLimit: null },
        ],
  latestAward: async (postId: string) => {
    if (off) return null
    const clique = feedPosts.find((p) => p.id === postId)?.authorInMyClique ?? false
    score += clique ? 5 : 1
    today += clique ? 5 : 1
    return { status: 'recognized', points: clique ? 5 : 1, clique }
  },
  memberConnection: async (id: string) => (off || id !== CREATOR.id ? null : { score: 3180, level: 4, levelName: 'Influencer', nextThreshold: 10000, progressPct: 9 }),
  myReferralJourney: async () => (off ? null : { registered: 5, emailVerified: 4, pendingQualification: 2, qualifiedPendingReview: 1, pointsAwarded: 1, rejected: 1 }),
}
const api = new Proxy(known, {
  get: (t, k: string) => (k in t ? t[k as keyof AppApi] : async () => null),
}) as AppApi

try {
  for (const k of [`splitpost.tour.${ME.id}`, `splitpost.welcome.${ME.id}`, `splitpost.first-steps.${ME.id}`]) window.localStorage.setItem(k, k.includes('first-steps') ? 'hidden' : 'seen')
  window.localStorage.setItem(`splitpost.guide.${ME.id}`, 'min')
  window.localStorage.setItem(`splitpost.milestones.${ME.id}`, JSON.stringify({ met: [], status: { consumer: 'in_progress', creator: 'in_progress' } }))
} catch {
  // Private mode: the guides may show.
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/app" element={<MemberArea api={api} />}>
          <Route index element={<FeedPage />} />
          <Route path="split" element={<MySplitPage />} />
          <Route path="u/:username" element={<MemberPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  </StrictMode>,
)
