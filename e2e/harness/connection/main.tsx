// TEST ONLY. Never deployed: it lives outside src and is built only by
// scripts/e2e/connection-screenshots.sh (vite --config e2e/harness/connection.vite.config.ts).
//
// Mounts the REAL members area with an in-memory stand-in for the data layer,
// answering the SP-GAM-002 functions (app_connection_progress,
// app_points_schedule, app_latest_award, app_member_connection,
// app_my_referral_journey) with sample values, so the Home card, the post
// feedback, My Split and the profile level can be photographed and checked
// for accessibility. Sample people and numbers only; nothing is sent anywhere.
// ?gam=off answers every new function as "not deployed" (null). SP-GAM-003
// states: ?limit=1 (today's limit reached), ?qualified=1 (qualified, rewards
// unlocked), ?unified=0 (member Production: the one-currency economy off).
// SP-UX-002 UX-41: an award writes a ledger row that app_my_points_history
// reads back (so the float equals the ledger amount); ?paused=1 (rewards
// paused in app_features: no awards, no CP indicator), ?pending=1 (a referral
// pending review, shown apart), ?score=N (the starting score, for a level).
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
import { BoostPage } from '../../../src/app/boost'
import type { AppApi, ConnectionProgress, Member, MyProgress, PointsEntry, Post } from '../../../src/app/api'

const q = new URLSearchParams(window.location.search)
const off = q.get('gam') === 'off'
const limit = q.get('limit') === '1'
const qualifiedNow = q.get('qualified') === '1'
const unified = q.get('unified') !== '0'
const paused = q.get('paused') === '1'
const pendingRef = q.get('pending') === '1'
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
  post('20000000-0000-4000-8000-000000000003', CREATOR, 'The 12-minute flat-friendly warm-up, start to finish.', 5, {
    authorInMyClique: true,
    media: { kind: 'video', width: 1280, height: 720, description: 'A 12-minute warm-up in a small flat', durationMs: 42000, poster: true },
  }),
  post('20000000-0000-4000-8000-000000000002', CREATOR2, 'Finished “The Overstory” this weekend. The chapter about the fig tree has stayed with me all day.', 7),
]
const POSTER =
  'data:image/svg+xml,' +
  encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><rect width="1280" height="720" fill="#2a3b5c"/><circle cx="640" cy="360" r="90" fill="#a8d9cf"/></svg>')
const LEVELS = [
  { level: 1, name: 'Member', threshold: 0 },
  { level: 2, name: 'Connector', threshold: 100 },
  { level: 3, name: 'Contributor', threshold: 500 },
  { level: 4, name: 'Influencer', threshold: 2500 },
  { level: 5, name: 'Ambassador', threshold: 10000 },
  { level: 6, name: 'Champion', threshold: 25000 },
]
let score = q.get('score') ? Number(q.get('score')) : qualifiedNow ? 3180 : 1234
let today = limit ? 200 : 12
const progress = (): ConnectionProgress => ({
  score,
  today,
  ...(score >= 2500
    ? { level: 4, levelName: 'Influencer', nextLevel: 5, nextName: 'Ambassador', nextThreshold: 10000, remaining: 10000 - score, progressPct: Math.floor(((score - 2500) / 7500) * 100) }
    : { level: 3, levelName: 'Contributor', nextLevel: 4, nextName: 'Influencer', nextThreshold: 2500, remaining: 2500 - score, progressPct: Math.floor(((score - 500) / 2000) * 100) }),
  qualificationTarget: 2500,
  cliqueMultiplier: 5,
  levels: LEVELS,
  thisMonth: 340 + (today - 12),
  dailyLimit: 200,
  meetsQualificationTarget: qualifiedNow,
  unifiedEconomy: unified,
  unsettled: 340,
  settled: score - 340,
  onHold: qualifiedNow ? 0 : 40,
  qualified: qualifiedNow,
  qualificationState: qualifiedNow ? 'qualified' : 'not_eligible',
  eligibilityPaused: false,
  settledLockedCents: qualifiedNow ? 0 : 1240,
  settledUnlockedCents: qualifiedNow ? 1240 : 0,
  onHoldCents: qualifiedNow ? 0 : 55,
})
// The ledger (app_my_points_history): newest first. Each award the stand-in server writes is a row.
let ledgerId = 3
const ledger: PointsEntry[] = [
  { id: 3, action: 'meaningful_comment', points: 15, redeemable: false, status: 'recognized', createdAt: ago(2), creator: { username: CREATOR.username, displayName: CREATOR.displayName }, postId: null },
  { id: 2, action: 'save', points: 2, redeemable: false, status: 'recognized', createdAt: ago(20), creator: { username: CREATOR2.username, displayName: CREATOR2.displayName }, postId: null },
]
if (pendingRef) ledger.unshift({ id: 1000, action: 'qualified_referral', points: 20, redeemable: true, status: 'pending_review', createdAt: ago(1), creator: null, postId: null })
const awarded = new Map<string, number>()
// Read by e2e/points-feedback-screenshots.cjs to check the float equals the ledger row.
;(window as unknown as { __ledger: PointsEntry[] }).__ledger = ledger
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
  topics: async () => [],
  myStanding: async () => null,
  myNotices: async () => [],
  photoStatus: async () => false,
  features: async () => ({ ads: false, sharing: true, videoPosts: false, videoPlayback: false, photos: false, rewards: !paused }),
  adFor: async () => null,
  myProgress: async () => myProgress,
  myPoints: async () => ({ recognized: 970, redeemablePending: 0, redeemableApproved: 270, settled: 0, simulatedPointValueCents: 0, simulatedValueCents: 315 }),
  myPointsHistory: async () => ledger.map((r) => ({ ...r })),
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
          { action: 'like', label: 'Like a post', general: 0, clique: 0, dailyLimit: 10 },
          { action: 'save', label: 'Save a post', general: 2, clique: 10, dailyLimit: 5 },
          { action: 'meaningful_comment', label: 'Meaningful comment', general: 3, clique: 15, dailyLimit: 5 },
          { action: 'video_completion', label: 'Qualified video completion', general: 3, clique: 15, dailyLimit: 5 },
          { action: 'repost', label: 'Repost', general: 5, clique: 25, dailyLimit: 3 },
          { action: 'external_share', label: 'Verified share', general: 5, clique: 25, dailyLimit: 3 },
          { action: 'qualified_referral', label: 'Qualified referral', general: 20, clique: null, dailyLimit: 2 },
        ],
  latestAward: async (postId: string, action: string) => {
    if (off) return null
    if (paused) return { status: 'none', points: 0, clique: false }
    if (limit) return { status: 'limit_reached', points: 0, clique: false }
    const clique = feedPosts.find((p) => p.id === postId)?.authorInMyClique ?? false
    const key = `${postId}:${action}`
    // Once per member, post and action (sim.award): an unsave and save again reads the same row back.
    if (!awarded.has(key)) {
      const pts = action === 'save' ? (clique ? 10 : 2) : 0
      if (pts === 0) return { status: 'none', points: 0, clique }
      ledgerId += 1
      ledger.unshift({ id: ledgerId, action, points: pts, redeemable: false, status: 'recognized', createdAt: new Date().toISOString(), creator: null, postId })
      awarded.set(key, pts)
      score += pts
      today += pts
    }
    return { status: 'recognized', points: awarded.get(key)!, clique }
  },
  videoSessionStart: async () => (off ? null : { eligible: true, session: 'harness-session', durationMs: 42000, requiredMs: 37800, minSeconds: 10 }),
  videoSessionReport: async (_s: string, _i: Array<[number, number]>, final: boolean) => {
    if (off) return null
    if (!final) return { status: 'recorded', coveragePct: 50, points: 0, clique: false }
    score += 15
    today += 15
    return { status: 'recognized', coveragePct: 95, points: 15, clique: true }
  },
  shareLink: async () => (off ? null : '6f1c2b8a-4d3e-4f5a-9b7c-1d2e3f4a5b6c'),
  openShared: async () => (off ? null : { post: null }),
  videoLinks: async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, { src: '/harness-video.webm', poster: POSTER }])),
  videoStatus: async () => null,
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
          <Route path="boost" element={<BoostPage />} />
          <Route path="u/:username" element={<MemberPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  </StrictMode>,
)
