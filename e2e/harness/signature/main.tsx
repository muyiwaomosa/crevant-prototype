// TEST ONLY. Never deployed: it lives outside src and is built only by
// vite --config e2e/harness/signature.vite.config.ts (see e2e/signature-screenshots.cjs).
//
// SP-UX-001 work package A (Cobalt Signature foundation): mounts the REAL
// members area and the REAL sign-in page with an in-memory stand-in for the
// data layer and for Supabase Auth, so the shell, navigation, cards, avatars
// and the password field can be photographed at phone and desktop widths and
// checked with axe. Sample people, posts and numbers only; nothing is sent
// anywhere. /sign-in is signed out; every /app address is signed in.
import '@fontsource-variable/inter'
import '@fontsource-variable/archivo/wdth.css'
import '@fontsource-variable/bricolage-grotesque'
import './harness.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AuthProvider } from '../../../src/auth/AuthProvider'
import MemberRoutes from '../../../src/app/MemberRoutes'
import { AuthLayout } from '../../../src/public/auth/AuthLayout'
import { SignInPage } from '../../../src/public/auth/SignInPage'
import { SetPasswordPage } from '../../../src/public/auth/SetPasswordPage'
import { RegisterPage } from '../../../src/public/auth/RegisterPage'
import type { AppApi, ConnectionProgress, Member, Post, Relationship, UnseenCreator } from '../../../src/app/api'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const ME = { id: id(1), username: 'ada', displayName: 'Ada Okafor' }
const PRIYA = { id: id(2), username: 'priya', displayName: 'Priya Raman' }
const LENA = { id: id(3), username: 'lena', displayName: 'Lena Fischer' }
const MARCUS = { id: id(4), username: 'marcus', displayName: 'Marcus Bell' }
const JORDAN = { id: id(5), username: 'jordan', displayName: 'Jordan Ellis' }
const PICTURES: Record<string, string> = {
  [ME.id]: '/media/tour/people/amara.jpg',
  [PRIYA.id]: '/media/tour/people/priya.jpg',
  [LENA.id]: '/media/tour/people/lena.jpg',
  [MARCUS.id]: '/media/tour/people/marcus.jpg',
  // Jordan has no picture: initials.
}
const now = Date.now()
const ago = (h: number) => new Date(now - h * 3600_000).toISOString()
const post = (n: number, author: typeof ME, body: string, h: number, extra: Partial<Post> = {}): Post => ({
  id: `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  author,
  body,
  createdAt: ago(h),
  likeCount: 4,
  commentCount: 2,
  likedByMe: false,
  authorInMyClique: false,
  isMine: false,
  media: null,
  ...extra,
})
const PHOTOS: Record<string, string> = {}
const photo = (p: Post, src: string): Post => {
  PHOTOS[p.id] = src
  return { ...p, media: { kind: 'photo', width: 1200, height: 900, description: 'A sample photo' } }
}
const feedPosts: Post[] = [
  photo(post(1, PRIYA, 'Lunch bowl today: lemon rice, beans poriyal and a quick tomato rasam. Twenty minutes, start to finish.', 0.1, { authorInMyClique: true }), '/media/tour/posts/kofi-harvest.jpg'),
  post(2, JORDAN, 'Three 20-minute strength sessions you can do in a small flat, no equipment. Which one should I film first?', 3),
  photo(post(3, MARCUS, 'A chair from one sheet of plywood, version 4. Fewer joints, less waste, and it finally holds my weight.', 9), '/media/tour/posts/theo-trail.jpg'),
  post(4, LENA, 'Finished “The Overstory” this weekend. The chapter about the fig tree has stayed with me all day.', 20, { authorInMyClique: true }),
]
const myPosts: Post[] = [
  photo(post(11, ME, 'Sunset over the Lagos lagoon on my last evening home.', 30, { isMine: true }), '/media/tour/posts/amara-budget.jpg'),
  post(12, ME, 'Reading list for December: "Small Things Like These", "Americanah" (again), and a cookbook I have been saving, "Jollof Road". Recommendations welcome.', 50, { isMine: true }),
  post(13, ME, 'Found Scotch bonnets at the Saturday market for the first time this year, so of course it became a pot of pepper soup. Nothing warms a grey London evening faster.', 70, { isMine: true }),
]
const relationship = (m: typeof ME, inMyClique: boolean, latest: number): Relationship => ({
  ...m,
  followedAt: ago(400),
  inMyClique,
  cliqueAddedAt: inMyClique ? ago(300) : null,
  activeSupporter: false,
  muted: false,
  supportChoice: null,
  latestPostAt: ago(latest),
})
const relationships: Relationship[] = [relationship(PRIYA, true, 0.1), relationship(LENA, true, 20), relationship(MARCUS, false, 9), relationship(JORDAN, false, 3)]
const unseen: UnseenCreator[] = [{ ...PRIYA, inMyClique: true, unseenCount: 1, latestUnseenAt: ago(0.1) }]
const LEVELS = [
  { level: 1, name: 'Member', threshold: 0 },
  { level: 2, name: 'Connector', threshold: 100 },
  { level: 3, name: 'Contributor', threshold: 500 },
  { level: 4, name: 'Influencer', threshold: 2500 },
]
const progress: ConnectionProgress = {
  score: 22,
  today: 22,
  level: 1,
  levelName: 'Member',
  nextLevel: 2,
  nextName: 'Connector',
  nextThreshold: 100,
  remaining: 78,
  progressPct: 22,
  qualificationTarget: 2500,
  cliqueMultiplier: 5,
  levels: LEVELS,
  thisMonth: 22,
  dailyLimit: 200,
  meetsQualificationTarget: false,
  unifiedEconomy: true,
  unsettled: 22,
  settled: 0,
  onHold: 0,
  qualified: false,
  qualificationState: 'not_eligible',
  eligibilityPaused: false,
  settledLockedCents: 0,
  settledUnlockedCents: 0,
  onHoldCents: 0,
}
const me: Member = { ...ME, postCount: 3, followerCount: 5, followingCount: 4, followedByMe: false, inMyClique: false, isMe: true }
const members: Record<string, Member> = {
  ada: me,
  priya: { ...PRIYA, postCount: 12, followerCount: 48, followingCount: 30, followedByMe: true, inMyClique: true, isMe: false },
}

const known: Partial<AppApi> = {
  accessState: async () => ({ status: 'active', expiresAt: null }),
  ownProfile: async () => ({ ...ME, createdAt: ago(48) }),
  myDetails: async () => ({ identity: 'both', bio: null, followReason: null, topics: ['food'], onboarded: true }),
  me: async () => ({ id: ME.id, username: ME.username, displayName: ME.displayName, complete: true, followingCount: 4, followerCount: 5, cliqueCount: 2, postCount: 3 }),
  feedbackAccess: async () => ({ available: true, founder: false }),
  moderationAccess: async () => ({ available: true, moderator: false }),
  myPoints: async () => ({ recognized: 22, redeemablePending: 0, redeemableApproved: 0, settled: 0, simulatedPointValueCents: 0, simulatedValueCents: 0 }),
  myPointsHistory: async () => [],
  mySimulatedEarnings: async () => [],
  creatorInsights: async () => null,
  feed: async () => feedPosts,
  homePriority: async () => [],
  following: async () => relationships,
  relationships: async () => relationships,
  unseenCreators: async () => unseen,
  member: async (u: string) => members[u] ?? null,
  memberPosts: async (mid: string) => (mid === ME.id ? myPosts : feedPosts.filter((p) => p.author.id === mid)),
  memberDetails: async (mid: string) =>
    mid === ME.id
      ? { identity: 'both', bio: 'Lagos-born, London-based food writer. Weeknight recipes, market finds and the occasional supper club.', followReason: null, topics: ['food', 'books', 'travel'] }
      : { identity: null, bio: null, followReason: null, topics: [] },
  memberWebsite: async () => null,
  avatarLinks: async (ids: string[]) => Object.fromEntries(ids.filter((i) => PICTURES[i]).map((i) => [i, { url: PICTURES[i], updatedAt: null }])),
  postMeta: async (ids: string[]) =>
    Object.fromEntries(ids.map((pid) => [pid, { topic: 'food', topicLabel: 'Food & cooking', editedAt: null, savedByMe: false, repostCount: 0, repostedByMe: false }])),
  photoLinks: async (ids: string[]) => Object.fromEntries(ids.filter((i) => PHOTOS[i]).map((i) => [i, { feed: PHOTOS[i], full: PHOTOS[i] }])),
  photoStatus: async () => true,
  topics: async () => [
    { id: 'food', label: 'Food & cooking' },
    { id: 'books', label: 'Books & writing' },
    { id: 'travel', label: 'Travel' },
  ] as never,
  myStanding: async () => null,
  myNotices: async () => [],
  features: async () => ({ ads: false, sharing: true, videoPosts: false, videoPlayback: false, photos: true, rewards: true }),
  adFor: async () => null,
  connectionProgress: async () => progress,
  pointsSchedule: async () => [
    { action: 'save', label: 'Save', general: 2, clique: 10, dailyLimit: null },
    { action: 'meaningful_comment', label: 'Meaningful comment', general: 3, clique: 15, dailyLimit: null },
    { action: 'video_completion', label: 'Video watched through', general: 3, clique: 15, dailyLimit: null },
    { action: 'repost', label: 'Share with followers', general: 5, clique: 25, dailyLimit: null },
    { action: 'external_share', label: 'Share that someone engages with', general: 5, clique: 25, dailyLimit: null },
    { action: 'qualified_referral', label: 'Qualified referral', general: 20, clique: null, dailyLimit: null },
  ],
  myReferralCode: async () => null,
  myInviter: async () => null,
  myCreatorSetup: async () => null,
}
const api = new Proxy(known, {
  get: (t, k: string) => (k in t ? t[k as keyof AppApi] : async () => null),
}) as AppApi

const signedOut = window.location.pathname.startsWith('/sign-in') || window.location.pathname.startsWith('/register')
const SESSION = { access_token: 't', refresh_token: 'r', user: { id: ME.id, email: 'ada@example.test' } }
const auth = {
  auth: {
    getSession: async () => ({ data: { session: signedOut ? null : SESSION }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signInWithPassword: async () => ({ data: {}, error: { status: 400, code: 'invalid_credentials' } }),
    updateUser: async () => ({ data: {}, error: null }),
    signOut: async () => ({ error: null }),
  },
} as unknown as SupabaseClient

try {
  // The first-visit guides are seen already: the photographs show the page itself.
  for (const k of [`splitpost.tour.${ME.id}`, `splitpost.welcome.${ME.id}`, `splitpost.first-steps.${ME.id}`]) window.localStorage.setItem(k, k.includes('first-steps') ? 'hidden' : 'seen')
  window.localStorage.setItem(`splitpost.guide.${ME.id}`, 'min')
} catch {
  // Private mode: the guides may show.
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider client={auth}>
      <BrowserRouter>
        <Routes>
          <Route element={<AuthLayout />}>
            <Route path="/sign-in" element={<SignInPage />} />
            <Route path="/register/:code?" element={<RegisterPage open />} />
            <Route path="/auth/set-password" element={<SetPasswordPage />} />
          </Route>
          <Route path="/app/*" element={<MemberRoutes api={api} />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  </StrictMode>,
)
