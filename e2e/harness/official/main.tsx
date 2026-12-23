// TEST ONLY. Never deployed: it lives outside src and is built only by
// scripts/e2e/official-screenshots.sh (vite --config e2e/harness/official.vite.config.ts).
//
// Mounts the REAL members area (MemberArea and its pages) with an in-memory
// stand-in for the data layer, so the official account (20261225000000) can
// be photographed as members and the founder see it: the welcome post at the
// top of Home, the Official badge on the profile, and the Control Center
// panel. Sample people and numbers only; nothing is sent anywhere.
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
import { MemberArea } from '../../../src/app/MemberArea'
import { ControlCenterPage } from '../../../src/app/insights'
import { FeedPage, MemberPage } from '../../../src/app/pages'
import type { AppApi, FounderOfficial, Member, OfficialItem, Post } from '../../../src/app/api'

const ME = { id: '00000000-0000-4000-8000-00000000a001', username: 'maya_cooks', displayName: 'Maya Chen' }
const OFFICIAL = { id: '00000000-0000-4000-8000-00000000f0f0', username: 'splitpost', displayName: 'Splitpost' }
const CREATOR = { id: '00000000-0000-4000-8000-00000000c001', username: 'daniel_trains', displayName: 'Daniel Okafor' }
const CREATOR2 = { id: '00000000-0000-4000-8000-00000000c002', username: 'priya_reads', displayName: 'Priya Natarajan' }
const now = Date.now()
const ago = (h: number) => new Date(now - h * 3600_000).toISOString()

const WELCOME_BODY = [
  'Welcome to Splitpost. Here is how it works:',
  '',
  'Discover: Find valuable content and people who share your interests.',
  'Connect: Build meaningful relationships through following and your Clique.',
  'Create: Share your knowledge, creativity and experiences.',
  'Contribute: Help others grow through meaningful engagement, sharing and genuine referrals.',
  'Earn: Understand how eligible contributions, qualification, review and rewards allocation work together.',
  '',
  'You follow Splitpost for updates. You can unfollow any time.',
].join('\n')

const post = (id: string, author: typeof ME, body: string, h: number, extra: Partial<Post> = {}): Post => ({
  id,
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

const welcome: OfficialItem = { ...post('10000000-0000-4000-8000-000000000001', OFFICIAL, WELCOME_BODY, 1), likeCount: 0, commentCount: 0, officialKind: 'welcome', deliveredAt: ago(1), editedAt: null }
const feedPosts: Post[] = [
  post('20000000-0000-4000-8000-000000000001', CREATOR, 'Three 20-minute strength sessions you can do in a small flat, no equipment. Which one should I film first?', 3, { authorInMyClique: true }),
  post('20000000-0000-4000-8000-000000000002', CREATOR2, 'Finished “The Overstory” this weekend. The chapter about the fig tree has stayed with me all day.', 7),
]
const official: FounderOfficial = {
  setUp: true,
  account: { ...OFFICIAL, followers: 46, automaticFollows: 41, setUpAt: ago(240) },
  eligible: 44,
  posts: [
    { id: 'a2', kind: 'announcement', body: 'For creators: posting topics are live. Choose up to three on your profile so the right people find you.', mediaKind: null, audience: { cohorts: ['creator'], minMemberDays: 7 }, publishedAt: ago(20), editedAt: null, withdrawnAt: null, recipients: 12, dismissed: 3, hidden: false },
    { id: 'a1', kind: 'announcement', body: 'Discover now has topics and search. Tell us what you would like to find next.', mediaKind: 'photo', audience: {}, publishedAt: ago(70), editedAt: ago(60), withdrawnAt: null, recipients: 41, dismissed: 9, hidden: false },
    { id: welcome.id, kind: 'welcome', body: WELCOME_BODY, mediaKind: null, audience: {}, publishedAt: ago(240), editedAt: null, withdrawnAt: null, recipients: 41, dismissed: 17, hidden: false },
  ],
  actions: [
    { id: 4, occurredAt: ago(20), action: 'published', postId: 'a2', kind: 'announcement', mediaKind: null, recipients: 12 },
    { id: 3, occurredAt: ago(60), action: 'edited', postId: 'a1', kind: 'announcement', mediaKind: null, recipients: null },
    { id: 2, occurredAt: ago(70), action: 'published', postId: 'a1', kind: 'announcement', mediaKind: 'photo', recipients: 41 },
    { id: 1, occurredAt: ago(240), action: 'account_set_up', postId: null, kind: null, mediaKind: null, recipients: null },
  ],
}
const officialMember: Member = {
  ...OFFICIAL, postCount: 3, followerCount: 46, followingCount: 0, followedByMe: true, inMyClique: false, isMe: false,
}
const officialPosts: Post[] = [
  post(feedPosts[0].id.replace('2', '3'), OFFICIAL, 'For creators: posting topics are live. Choose up to three on your profile so the right people find you.', 20),
  post(feedPosts[1].id.replace('2', '3'), OFFICIAL, 'Discover now has topics and search. Tell us what you would like to find next.', 70),
  welcome,
]

const known: Partial<AppApi> = {
  accessState: async () => ({ status: 'active', expiresAt: null }),
  ownProfile: async () => ({ ...ME, createdAt: ago(48) }),
  myDetails: async () => ({ identity: null, bio: null, followReason: null, topics: ['food'], onboarded: true }),
  me: async () => ({ id: ME.id, username: ME.username, displayName: ME.displayName, complete: true, followingCount: 3, followerCount: 2, cliqueCount: 1, postCount: 0 }),
  feedbackAccess: async () => ({ available: true, founder: true }),
  officialAccount: async () => OFFICIAL,
  officialFeed: async () => [welcome],
  dismissOfficial: async () => undefined,
  founderOfficial: async () => official,
  founderOfficialAudienceCount: async () => 44,
  feed: async () => feedPosts,
  homePriority: async () => [],
  following: async () => [],
  unseenCreators: async () => [],
  member: async (u: string) => (u === OFFICIAL.username ? officialMember : null),
  memberPosts: async (id: string) => (id === OFFICIAL.id ? officialPosts : []),
  memberDetails: async () => ({ identity: null, bio: 'Updates from the Splitpost team.', followReason: null, topics: [] }),
  memberWebsite: async () => null,
  avatarLinks: async () => ({}),
  postMeta: async () => ({}),
  photoLinks: async () => ({}),
  videoLinks: async () => ({}),
  topics: async () => [],
  myStanding: async () => null,
  myNotices: async () => [],
  photoStatus: async () => false,
  videoStatus: async () => null,
  features: async () => null,
  adFor: async () => null,
  myProgress: async () => null,
  myPoints: async () => null,
  founderOverview: async () => null,
  founderRegistration: async () => null,
  founderInvitationLinks: async () => [],
  founderSwitches: async () => null,
  founderGoals: async () => null,
  founderActivation: async () => null,
  founderVideoStatus: async () => null,
  founderMemberRequests: async () => [],
  founderWaitlist: async () => null,
  myReferralCode: async () => null,
  myInviter: async () => null,
  myCreatorSetup: async () => null,
}
// Anything else the pages ask for: "not available here" (the pages already handle a missing feature).
const api = new Proxy(known, {
  get: (t, k: string) => (k in t ? t[k as keyof AppApi] : async () => null),
}) as AppApi

try {
  // The first-visit guides are seen already: the photographs show the page itself.
  for (const k of [`splitpost.tour.${ME.id}`, `splitpost.welcome.${ME.id}`, `splitpost.first-steps.${ME.id}`]) window.localStorage.setItem(k, k.includes('first-steps') ? 'hidden' : 'seen')
  window.localStorage.setItem(`splitpost.guide.${ME.id}`, 'min')
} catch {
  // Private mode: the guides may show.
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/app" element={<MemberArea api={api} />}>
          <Route index element={<FeedPage />} />
          <Route path="u/:username" element={<MemberPage />} />
          <Route path="control" element={<ControlCenterPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  </StrictMode>,
)
