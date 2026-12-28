// TEST ONLY. Never deployed: it lives outside src and is built only to capture
// the five HOW screens of the public website (vite --config
// e2e/harness/website.vite.config.ts, then node e2e/harness/website/shoot.cjs).
//
// Mounts the REAL members area (MemberArea and the real pages: Discover, Home,
// Your Insights, My Split) with an in-memory data layer holding fictional
// sample members, posts and SIMULATED amounts, so the website shows the
// actual interface with clearly illustrative data. Nothing is sent anywhere,
// and no pilot or member data is used. The profile and post pictures are the
// licensed stock photos recorded in src/public/landing/photos.ts.
import '@fontsource-variable/inter'
// SP-PRODUCT-007 Porcelain: DM Sans for controls and text, DM Serif Display for editorial headings (OFL, self-hosted).
import '@fontsource-variable/dm-sans'
import '@fontsource/dm-serif-display/400.css'
import '@fontsource/dm-serif-display/400-italic.css'
import '@fontsource-variable/archivo/wdth.css'
import '@fontsource-variable/bricolage-grotesque'
import './harness.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AuthProvider } from '../../../src/auth/AuthProvider'
import { MemberArea } from '../../../src/app/MemberArea'
import { DiscoverPage, FeedPage } from '../../../src/app/pages'
import { InsightsPage } from '../../../src/app/insights'
import { MySplitPage } from '../../../src/app/split'
import type { AppApi, DiscoverMember, MemberSummary, Post } from '../../../src/app/api'
import { PublicLayout } from '../../../src/public/PublicLayout'
import { JoinPage } from '../../../src/public/JoinPage'
import { JoinSuccess } from '../../../src/public/waitlist/JoinSuccess'
import { VerifyEmailPage } from '../../../src/public/waitlist/VerifyEmailPage'
import type { MountTurnstile } from '../../../src/public/waitlist/turnstile'

// The public waitlist pages with the form switched on (test values only), for
// the /join and confirmation previews. Nothing is sent: the stand-in network
// answers "ok" to a sign up and "verified" to a verification link, and the
// bot check is a stand-in.
const WAITLIST_ENV = {
  VITE_WAITLIST_FORM_ENABLED: 'true',
  VITE_TURNSTILE_SITE_KEY: 'test-only-site-key',
  VITE_PRIVACY_NOTICE_URL: '/privacy',
  VITE_PRIVACY_NOTICE_VERSION: '1.0',
  VITE_WAITLIST_ENDPOINT: 'http://127.0.0.1:54321/functions/v1/join-waitlist',
}
const standInFetch = (async (_url: string, init?: RequestInit) => {
  const body = JSON.parse(String(init?.body ?? '{}')) as { action?: string }
  return new Response(JSON.stringify({ status: body.action === 'verify_email' ? 'verified' : 'ok' }), { status: 200 })
}) as unknown as typeof fetch
const standInTurnstile: MountTurnstile = async (el, _key, onToken) => {
  el.textContent = 'Bot check (test stand-in)'
  window.setTimeout(() => onToken('test-token'), 30)
  return { reset: () => {}, remove: () => {} }
}
const waitlistConfig = { endpoint: WAITLIST_ENV.VITE_WAITLIST_ENDPOINT, turnstileSiteKey: 'test-only-site-key', noticeUrl: '/privacy', noticeVersion: '1.0' }

const TOPICS = [
  { slug: 'faith', label: 'Faith & Spirituality' },
  { slug: 'growth', label: 'Personal Development' },
  { slug: 'business', label: 'Business & Entrepreneurship' },
  { slug: 'food', label: 'Food & cooking' },
]
const label = (slug: string) => TOPICS.find((t) => t.slug === slug)?.label ?? slug
const P = '/media/landing/photos'
const hours = (n: number) => new Date(Date.now() - n * 3600_000).toISOString()

const me: MemberSummary = { id: 'me', username: 'maya_learns', displayName: 'Maya Chen' }
type Person = MemberSummary & { bio: string; topics: string[]; avatar: string; followed: boolean; clique: boolean }
const people: Person[] = [
  { id: 'u1', username: 'clarabakes', displayName: 'Clara Bennett', bio: 'Small-batch sourdough and a Saturday market stall.', topics: ['food', 'business'], avatar: `${P}/hero-baker-160.webp`, followed: true, clique: true },
  { id: 'u2', username: 'amira_reflects', displayName: 'Amira Haddad', bio: 'Morning reflections and a weekly study circle.', topics: ['faith', 'growth'], avatar: `${P}/community-1-160.webp`, followed: true, clique: true },
  { id: 'u3', username: 'daniel_builds', displayName: 'Daniel Mensah', bio: 'What I learned growing a small design studio.', topics: ['business', 'growth'], avatar: `${P}/community-2-160.webp`, followed: true, clique: true },
  { id: 'u4', username: 'leah_grows', displayName: 'Leah Park', bio: 'Habits, journaling and slow progress.', topics: ['growth'], avatar: `${P}/community-3-160.webp`, followed: false, clique: false },
  { id: 'u5', username: 'george_mentors', displayName: 'George Adams', bio: 'Forty years in small business. Ask me anything.', topics: ['business'], avatar: `${P}/community-4-160.webp`, followed: false, clique: false },
]
const by = (id: string) => people.find((p) => p.id === id)!
const myTopics = ['faith', 'growth', 'business']

const photo = (w: number, h: number, description: string) => ({ kind: 'photo' as const, width: w, height: h, description })
function post(id: string, author: MemberSummary, body: string, h: number, extra: Partial<Post> = {}): Post {
  return { id, author, body, createdAt: hours(h), likeCount: 12, commentCount: 3, likedByMe: false, authorInMyClique: false, isMine: false, ...extra }
}
const PHOTOS: Record<string, string> = {
  d1: `${P}/usecase-faith-800.webp`,
  d2: `${P}/usecase-growth-800.webp`,
  h1: `${P}/hero-bread-960.webp`,
  h2: `${P}/usecase-faith-800.webp`,
  h3: `${P}/usecase-business-800.webp`,
}
const discoverPosts: Array<Post & { topic: string }> = [
  { ...post('d1', by('u2'), 'This week our study circle read Psalm 23 together outside. Three things it taught us about rest.', 2, { media: photo(800, 1000, 'Two friends reading together on the grass.'), likeCount: 41, commentCount: 9 }), topic: 'faith' },
  { ...post('d2', by('u4'), 'I ran my first small workshop on journaling. What I would keep, and what I would change next time.', 5, { media: photo(800, 1000, 'A woman leading a small workshop.'), likeCount: 27, commentCount: 6 }), topic: 'growth' },
  { ...post('d3', by('u5'), 'Before you hire your first employee, write down the three jobs you would hand over first.', 9, { likeCount: 33, commentCount: 12 }), topic: 'business' },
]
const home: Post[] = [
  post('h1', by('u1'), "Finally got the rise right, just in time for Saturday's market. Thank you all for the tips on my last post!", 1, { authorInMyClique: true, media: photo(960, 600, 'A fresh sourdough loaf on a linen cloth.'), likeCount: 248, commentCount: 36 }),
  post('h2', by('u2'), 'Short reflection for the week: rest is not a reward for finishing. It is part of the work.', 3, { authorInMyClique: true, media: photo(800, 1000, 'Two friends reading together.'), likeCount: 64, commentCount: 11 }),
  post('h3', by('u3'), 'Filming a short series on pricing your first client project. Episode one goes up tomorrow.', 6, { authorInMyClique: true, media: photo(800, 1000, 'A phone on a tripod filming a short talk.'), likeCount: 39, commentCount: 7 }),
]

const member = (p: Person): DiscoverMember => ({
  id: p.id,
  username: p.username,
  displayName: p.displayName,
  postCount: 14,
  followerCount: 120 + p.id.charCodeAt(1) * 3,
  followedByMe: p.followed,
  inMyClique: p.clique,
  details: { identity: null, bio: p.bio, followReason: null, topics: p.topics },
  sharedTopics: p.topics.filter((t) => myTopics.includes(t)).length,
})

const goal = (metric: string, value: number, target: number) => ({ metric, value, target })
const progress = {
  enabled: true as const,
  goodStanding: true,
  creator: {
    status: 'in_progress' as const,
    qualifiedAt: null,
    goalsSince: hours(24 * 20),
    steps: [goal('original_posts', 9, 12), goal('posting_weeks', 3, 4), goal('genuine_followers', 41, 50), goal('clique_connections', 6, 10), goal('returning_supporters', 4, 5)],
  },
  consumer: {
    status: 'in_progress' as const,
    qualifiedAt: null,
    goalsSince: hours(24 * 20),
    steps: [goal('clique_creators', 2, 3), goal('meaningful_engagements', 18, 25), goal('engaged_creators', 4, 5), goal('supporting_weeks', 3, 4), goal('external_shares', 2, 3)],
  },
  notices: [],
  earnings: {
    creator: { accumulatedCents: 1840, lockedCents: 1840, pausedCents: 0, eligibleCents: 0, settledCents: 0 },
    consumer: { accumulatedCents: 620, lockedCents: 620, pausedCents: 0, eligibleCents: 0, settledCents: 0 },
  },
}

const impl: Partial<AppApi> = {
  accessState: async () => ({ status: 'active', expiresAt: null }),
  ownProfile: async () => ({ id: me.id, createdAt: hours(24 * 21), username: me.username, displayName: me.displayName }),
  me: async () => ({ ...me, complete: true, followingCount: 3, followerCount: 41, cliqueCount: 3, postCount: 9 }) as never,
  topics: async () => TOPICS,
  myDetails: async () => ({ identity: null, bio: null, followReason: null, topics: myTopics, onboarded: true }),
  feed: async () => home,
  homePriority: async () => [],
  relationships: async () =>
    people
      .filter((p) => p.clique)
      .map((p) => ({ ...p, followedAt: hours(300), inMyClique: true, cliqueAddedAt: hours(200), activeSupporter: true, muted: false, supportChoice: null, latestPostAt: hours(2) })) as never,
  following: async () => people.filter((p) => p.followed).map((p) => ({ id: p.id, username: p.username, displayName: p.displayName, followedAt: hours(300), inMyClique: p.clique, cliqueAddedAt: p.clique ? hours(200) : null })),
  unseenCreators: async () => [{ id: 'u1', unseen: 1 }, { id: 'u2', unseen: 2 }] as never,
  discover: async (q, topic) =>
    people
      .filter((p) => !p.followed)
      .filter((p) => !q || p.displayName.toLowerCase().includes(q.toLowerCase()))
      .filter((p) => !topic || p.topics.includes(topic))
      .map(member),
  discoverPosts: async (topic) =>
    discoverPosts
      .filter((d) => (topic ? d.topic === topic : myTopics.includes(d.topic)))
      .map((d) => ({ ...d, reason: `Because you're interested in ${label(d.topic)}` })),
  searchPosts: async () => [],
  postMeta: async (ids) =>
    Object.fromEntries(ids.map((id) => [id, { topic: null, topicLabel: null, editedAt: null, savedByMe: id === 'h1', repostCount: id === 'h1' ? 19 : 2, repostedByMe: false }])),
  avatarLinks: async (ids) => Object.fromEntries(ids.filter((id) => people.some((p) => p.id === id)).map((id) => [id, { url: by(id).avatar, updatedAt: null }])),
  photoLinks: async (ids) => Object.fromEntries(ids.filter((id) => PHOTOS[id]).map((id) => [id, { feed: PHOTOS[id], full: PHOTOS[id] }])),
  noteSearch: async () => undefined,
  noteSearchSelection: async () => undefined,
  noteOpen: async () => undefined,
  markViewed: async () => undefined,
  follow: async () => undefined,
  cliqueAdd: async () => undefined,
  // Your Insights (sample numbers; earnings SIMULATED).
  creatorInsights: async (days) => ({
    days,
    attention: {
      followers: 41,
      new_followers: 7,
      new_followers_before: 4,
      sources: { discover: 4, profile: 2, invite: 1 },
      reached: 32,
      posts: 3,
      top_posts: [
        { id: 'p1', excerpt: 'Three questions to ask before you price your first project', topic: 'business', views: 96, comments: 11, saves: 14, reposts: 3, shares: 5 },
        { id: 'p2', excerpt: 'My morning journaling routine, in five minutes', topic: 'growth', views: 61, comments: 6, saves: 9, reposts: 1, shares: 2 },
      ],
    },
    retention: { followers: 41, active_supporters: 9, clique: 6, returning: 4, connections_this_week: 12, connections_last_week: 8 },
    money: { actual_income_cents: 0, simulated_by_month: [{ month: '2026-11-01', creator_cents: 1840 }], ads_with_your_posts: [] },
  }),
  audience: async () => ({ followerCount: 41, cliqueCount: 6, activeSupporterCount: 9, newFollowers7d: 7, newFollowersPrev7d: 4, followSources: { discover: 4, profile: 2, invite: 1 }, supportIntentCount: 3, supportByChoice: {}, posts28d: 9 }),
  myContributionInsights: async () => ({ connections_this_week: 12, connections_last_week: 8, referrals: { joined: 1, waiting_review: 1, approved: 0, not_approved: 0 }, opportunities: [] }),
  // My Split (every amount SIMULATED; Connection Points are not money).
  myProgress: async () => progress,
  myPoints: async () => ({ recognized: 46, redeemablePending: 10, redeemableApproved: 0, settled: 0, simulatedPointValueCents: 0, simulatedValueCents: 0 }),
  myPointsHistory: async () => [
    { id: 3, action: 'save', points: 2, redeemable: false, status: 'recognized', createdAt: hours(1), creator: { username: 'clarabakes', displayName: 'Clara Bennett' }, postId: 'h1' },
    { id: 2, action: 'comment', points: 3, redeemable: false, status: 'recognized', createdAt: hours(5), creator: { username: 'amira_reflects', displayName: 'Amira Haddad' }, postId: 'h2' },
    { id: 1, action: 'share', points: 2, redeemable: false, status: 'recognized', createdAt: hours(26), creator: { username: 'daniel_builds', displayName: 'Daniel Mensah' }, postId: 'h3' },
  ],
  mySimulatedEarnings: async () => [{ month: '2026-11-01', creatorCents: 1840 }],
  features: async () => null,
  feedbackAccess: async () => ({ available: false, founder: false }),
}
const api = new Proxy(impl, {
  get: (target, key: string) => (key in target ? target[key as keyof AppApi] : async () => null),
}) as AppApi

const client = {
  auth: {
    getSession: async () => ({ data: { session: { access_token: 't', refresh_token: 'r', user: { id: me.id, email: 'maya@example.test' } } }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
  },
} as unknown as SupabaseClient

// The first-visit guides, tour and tips are seen already: the screenshots show the pages themselves.
try {
  for (const k of [`splitpost.tour.${me.id}`, `splitpost.welcome.${me.id}`, `splitpost.first-steps.${me.id}`]) localStorage.setItem(k, k.includes('first-steps') ? 'hidden' : 'seen')
  localStorage.setItem(`splitpost.guide.${me.id}`, 'min')
  for (const t of ['split', 'insights', 'points', 'journey', 'home', 'discover']) localStorage.setItem(`splitpost.tip.${t}`, '1')
} catch {
  // Private mode: the guides may show.
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider client={client}>
      <BrowserRouter>
        <Routes>
          <Route element={<PublicLayout />}>
            <Route path="join" element={<JoinPage env={WAITLIST_ENV} mount={standInTurnstile} fetchImpl={standInFetch} />} />
            <Route
              path="join/submitted"
              element={
                <section aria-labelledby="join-success-title" className="px-4 py-12 sm:px-6 sm:py-20">
                  <JoinSuccess />
                </section>
              }
            />
            <Route path="waitlist/verify" element={<VerifyEmailPage configOverride={waitlistConfig} fetchImpl={standInFetch} />} />
          </Route>
          <Route path="app" element={<MemberArea api={api} />}>
            <Route index element={<FeedPage />} />
            <Route path="discover" element={<DiscoverPage />} />
            <Route path="insights" element={<InsightsPage />} />
            <Route path="split" element={<MySplitPage />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  </StrictMode>,
)
