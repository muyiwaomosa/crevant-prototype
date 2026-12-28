// TEST ONLY. Never deployed: it lives outside src and is built only by
// vite --config e2e/harness/profile.vite.config.ts (see e2e/profile-screenshots.cjs).
//
// Founder profile directive: mounts the REAL members area with an in-memory
// stand-in for the data layer and for Supabase Auth, so the refined profile,
// Edit profile, the Profile picture sheet, first run's photo step and the
// surfaces a picture propagates to can be photographed at phone and desktop
// widths. Every person, post and picture here is a clearly labelled local
// sample fixture; nothing is read from or sent to any server.
//
//   ?pic=0      Ada (the signed-in member) has no picture yet: initials
//   ?sp=photo   Ada is on first run's optional photo step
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
import MemberRoutes from '../../../src/app/MemberRoutes'
import type { AppApi, Member, Post, Relationship, UnseenCreator } from '../../../src/app/api'
import type { CreatorProfile } from '../../../src/app/api/creatorProfile'

const q = new URLSearchParams(window.location.search)
const SP = q.get('sp') ?? ''
const NO_PIC = q.get('pic') === '0'
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const ME = { id: id(1), username: 'ada', displayName: 'Ada Okafor' }
const PRIYA = { id: id(2), username: 'priya', displayName: 'Priya Raman' }
const LENA = { id: id(3), username: 'lena', displayName: 'Lena Fischer' }
const NOOR = { id: id(6), username: 'noor', displayName: 'Noor Haddad' }
const PICTURES: Record<string, string> = {
  ...(NO_PIC ? {} : { [ME.id]: '/media/tour/people/amara.jpg' }),
  [PRIYA.id]: '/media/tour/people/priya.jpg',
  [LENA.id]: '/media/tour/people/lena.jpg',
  [NOOR.id]: '/media/tour/people/noor.jpg',
}
const COVERS: Record<string, string> = {
  [ME.id]: '/media/tour/posts/theo-trail.jpg',
  [PRIYA.id]: '/media/tour/posts/kofi-harvest.jpg',
  [NOOR.id]: '/media/tour/posts/hana-book.jpg',
}
const now = Date.now()
const ago = (h: number) => new Date(now - h * 3600_000).toISOString()
let n = 0
const post = (author: typeof ME, body: string, h: number, extra: Partial<Post> = {}): Post => ({
  id: `20000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
  author,
  body,
  createdAt: ago(h),
  likeCount: 6,
  commentCount: 2,
  likedByMe: false,
  authorInMyClique: author.id === PRIYA.id,
  isMine: author.id === ME.id,
  media: null,
  ...extra,
})
const PHOTOS: Record<string, string> = {}
const photo = (p: Post, src: string): Post => {
  PHOTOS[p.id] = src
  return { ...p, media: { kind: 'photo', width: 1200, height: 900, description: 'A sample photo' } }
}
const POSTS: Record<string, Post[]> = {
  [ME.id]: [
    photo(post(ME, 'Sunset over the Lagos lagoon on my last evening home.', 30), '/media/tour/posts/amara-budget.jpg'),
    post(ME, 'Pepper soup for a grey evening: the recipe card is in my highlights. Tell me how yours turns out.', 26),
    post(ME, 'Reading list for December: three novels and a cookbook I have been saving.', 50),
  ],
  [PRIYA.id]: [
    photo(post(PRIYA, 'Lunch bowl today: lemon rice, beans poriyal and a quick tomato rasam. Twenty minutes, start to finish.', 0.4), '/media/tour/posts/kofi-harvest.jpg'),
    post(PRIYA, 'Batch-cooking Sunday: three sauces that turn into nine weeknight dinners. Thread below.', 20),
    photo(post(PRIYA, 'Market haul: curry leaves, fresh turmeric and the first mangoes of the season.', 44), '/media/tour/posts/hana-book.jpg'),
  ],
  [NOOR.id]: [post(NOOR, 'One-pot jollof for four, with the smoky bottom layer everyone fights over.', 5)],
}
const member = (m: typeof ME, extra: Partial<Member>): Member => ({ ...m, postCount: 3, followerCount: 0, followingCount: 0, followedByMe: false, inMyClique: false, isMe: false, ...extra })
const MEMBERS: Record<string, Member> = {
  ada: member(ME, { followerCount: 214, followingCount: 87, isMe: true }),
  priya: member(PRIYA, { postCount: 48, followerCount: 1286, followingCount: 152, followedByMe: true, cliqueCount: 0 }),
  noor: member(NOOR, { postCount: 1, followerCount: 32, followingCount: 4 }),
}
const DETAILS: Record<string, { identity: null; bio: string | null; followReason: string | null; topics: string[] }> = {
  [ME.id]: { identity: null, bio: 'Lagos-born, London-based food writer. Weeknight recipes, market finds and the occasional supper club.', followReason: null, topics: ['food', 'books', 'travel'] },
  [PRIYA.id]: {
    identity: null,
    bio: 'Home cook and recipe developer. Twenty-minute South Indian dinners for busy weeknights.',
    followReason: 'A new weeknight recipe every Tuesday, tested in a tiny kitchen.',
    // Personal interests: private personalization, never shown on her profile.
    topics: ['fitness', 'music'],
  },
  [NOOR.id]: { identity: null, bio: 'Sample creator: West African cooking, one pot at a time.', followReason: null, topics: [] },
}
const TOPICS = [
  { slug: 'food', label: 'Food & cooking' },
  { slug: 'family', label: 'Family & parenting' },
  { slug: 'travel', label: 'Travel' },
  { slug: 'books', label: 'Books & writing' },
  { slug: 'fitness', label: 'Health & fitness' },
  { slug: 'music', label: 'Music' },
]
// What each creator made public (app_creator_profile and app_member_creator_topics). Ada shows nothing yet.
const PUBLIC_CREATOR: Record<string, Partial<CreatorProfile>> = {
  [PRIYA.id]: {
    purposes: [{ id: 'pur.educate', label: null }, { id: 'pur.inspire', label: null }],
    subjects: [{ id: 's.cooking', kind: 'interest', label: 'Home cooking' }, { id: 's.meal', kind: 'interest', label: 'Meal prep' }],
  },
  [NOOR.id]: { purposes: [{ id: 'pur.express', label: null }], subjects: [{ id: 's.cooking', kind: 'interest', label: 'Home cooking' }] },
}
const POSTING: Record<string, string[]> = { [PRIYA.id]: ['food', 'family', 'travel'], [NOOR.id]: ['food'], [ME.id]: ['food', 'travel'] }
const creatorProfile = (mid: string): CreatorProfile => ({
  available: true,
  purposes: [],
  subjects: [],
  outcomes: [],
  background: [],
  description: null,
  visibility: null,
  ...PUBLIC_CREATOR[mid],
})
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
const relationships = [relationship(PRIYA, true, 0.4), relationship(LENA, true, 20), relationship(NOOR, false, 5)]
const unseen: UnseenCreator[] = [{ ...PRIYA, inMyClique: true, unseenCount: 1, latestUnseenAt: ago(0.4) }]
const feed = [POSTS[PRIYA.id][0], post(LENA, 'Finished “The Overstory” this weekend. The chapter about the fig tree has stayed with me all day.', 3), POSTS[NOOR.id][0]]
const milestones = { welcomeCompletedAt: ago(30), tourCompletedAt: null, tourDismissedAt: ago(29) }
const coverStatus = () => ({ enabled: true, width: 1500, height: 600, maxBytes: 307200, cover: { focalX: 0.5, focalY: 0.55, updatedAt: ago(2) }, changesLeftToday: 8 })

const prefs = new Proxy(
  {
    taxonomy: async () => null,
    creatorProfile: async (mid: string) => creatorProfile(mid),
    myCreatorProfile: async () => ({ ...creatorProfile(ME.id), visibility: { purposes: false, subjects: false, outcomes: false, description: false } }),
  } as Record<string, unknown>,
  { get: (t, k: string) => (k in t ? t[k] : async () => null) },
)

const known: Partial<AppApi> = {
  accessState: async () => ({ status: 'active', expiresAt: null }),
  ownProfile: async () => ({ ...ME, createdAt: ago(48) }) as never,
  myMilestones: async () => ({ ...milestones }),
  markMilestone: async () => ({ ...milestones }),
  officialAccount: async () => null,
  officialFeed: async () => [],
  myDetails: async () => ({ ...DETAILS[ME.id], onboarded: true }) as never,
  me: async () => ({ id: ME.id, username: ME.username, displayName: ME.displayName, complete: true, followingCount: 87, followerCount: 214, cliqueCount: 2, postCount: 3 }),
  features: async () => ({ ads: false, sharing: true, videoPosts: false, videoPlayback: false, photos: true, rewards: true, focusAreas: true, memberPreferences: true, creatorProfiles: true }) as never,
  memberPreferences: prefs as never,
  feed: async () => feed,
  feedResurfaced: async () => [],
  homePriority: async () => [],
  following: async () => relationships,
  relationships: async () => relationships,
  unseenCreators: async () => unseen,
  member: async (u: string) => MEMBERS[u] ?? null,
  memberPosts: async (mid: string) => POSTS[mid] ?? [],
  memberDetails: async (mid: string) => DETAILS[mid] ?? { identity: null, bio: null, followReason: null, topics: [] },
  memberWebsite: async (mid: string) => (mid === PRIYA.id ? 'https://example.com/priya-cooks' : null),
  memberCreatorTopics: async (mid: string) => POSTING[mid] ?? [],
  sampleCreators: async () => [{ id: NOOR.id, username: NOOR.username, displayName: NOOR.displayName }] as never,
  avatarLinks: async (ids: string[]) => Object.fromEntries(ids.filter((i) => PICTURES[i]).map((i) => [i, { url: PICTURES[i], updatedAt: null }])),
  coverStatus: async () => coverStatus() as never,
  coverLinks: async (ids: string[]) => Object.fromEntries(ids.filter((i) => COVERS[i]).map((i) => [i, { url: COVERS[i], focalX: 0.5, focalY: 0.55, updatedAt: ago(2) }])) as never,
  photoLinks: async (ids: string[]) => Object.fromEntries(ids.filter((i) => PHOTOS[i]).map((i) => [i, { feed: PHOTOS[i], full: PHOTOS[i] }])),
  photoStatus: async () => true,
  postMeta: async (ids: string[]) => Object.fromEntries(ids.map((pid) => [pid, { topic: 'food', topicLabel: 'Food & cooking', editedAt: null, savedByMe: false, repostCount: 0, repostedByMe: false }])),
  videoLinks: async () => ({}),
  comments: async () => [],
  topics: async () => TOPICS,
  feedbackAccess: async () => ({ available: true, founder: false }),
  moderationAccess: async () => ({ available: true, moderator: false }),
  myStanding: async () => null,
  myNotices: async () => [],
  adFor: async () => null,
  myTourProgress: async () => null,
  myReferralCode: async () => null,
  myInviter: async () => null,
  myCreatorSetup: async () => null,
  publicPreviewsAllowed: async () => true,
  uploadAvatar: async () => {
    await new Promise((r) => setTimeout(r, 1500))
  },
}
const api = new Proxy(known, {
  get: (t, k: string) => (k in t ? t[k as keyof AppApi] : async () => null),
}) as AppApi

const SESSION = { access_token: 't', refresh_token: 'r', user: { id: ME.id, email: 'ada@example.test' } }
const auth = {
  auth: {
    getSession: async () => ({ data: { session: SESSION }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signOut: async () => ({ error: null }),
  },
} as unknown as SupabaseClient

try {
  // The first-visit guides are seen already: the photographs show the page itself.
  for (const k of [`splitpost.tour.${ME.id}`, `splitpost.welcome.${ME.id}`]) window.localStorage.setItem(k, 'seen')
  window.localStorage.setItem(`splitpost.first-steps.${ME.id}`, 'hidden')
  window.localStorage.setItem(`splitpost.guide.${ME.id}`, 'min')
  if (SP === 'photo') window.localStorage.setItem(`splitpost.first-run.${ME.id}`, 'photo')
  else window.localStorage.removeItem(`splitpost.first-run.${ME.id}`)
} catch {
  // Private mode: the guides may show.
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider client={auth}>
      <BrowserRouter>
        <Routes>
          <Route path="/app/*" element={<MemberRoutes api={api} />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  </StrictMode>,
)
