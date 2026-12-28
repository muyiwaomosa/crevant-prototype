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
import { AuthLayout } from '../../../src/public/auth/AuthLayout'
import { SignInPage } from '../../../src/public/auth/SignInPage'
import { SetPasswordPage } from '../../../src/public/auth/SetPasswordPage'
import { RegisterPage } from '../../../src/public/auth/RegisterPage'
import type { AppApi, AudienceInsights, BoostOverview, Comment, ConnectionProgress, DiscoverEmptyReason, DiscoverMember, Member, MemberMilestones, OfficialItem, PointsScheduleItem, Post, Relationship, ResurfacedPost, TieredPost, UnseenCreator } from '../../../src/app/api'
import { wpfOverrides } from './wpf'
import { insightsOverrides } from './insights'
import { sp005uiOverrides } from './sp005ui'
import { premiumOverrides } from './premium'
import { v8ProfileOverrides } from './v8profile'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const ME = { id: id(1), username: 'ada', displayName: 'Ada Okafor' }
const PRIYA = { id: id(2), username: 'priya', displayName: 'Priya Raman' }
const LENA = { id: id(3), username: 'lena', displayName: 'Lena Fischer' }
const MARCUS = { id: id(4), username: 'marcus', displayName: 'Marcus Bell' }
const JORDAN = { id: id(5), username: 'jordan', displayName: 'Jordan Ellis' }
const NOOR = { id: id(6), username: 'noor', displayName: 'Noor Haddad' }
const THEO = { id: id(7), username: 'theo', displayName: 'Theo Adeyemi' }
const HANA = { id: id(8), username: 'hana', displayName: 'Hana Sato' }
const SAM = { id: id(9), username: 'sam', displayName: 'Sam Okoro' }
const PICTURES: Record<string, string> = {
  [ME.id]: '/media/tour/people/amara.jpg',
  [PRIYA.id]: '/media/tour/people/priya.jpg',
  [LENA.id]: '/media/tour/people/lena.jpg',
  [MARCUS.id]: '/media/tour/people/marcus.jpg',
  [NOOR.id]: '/media/tour/people/noor.jpg',
  [THEO.id]: '/media/tour/people/theo.jpg',
  [HANA.id]: '/media/tour/people/hana.jpg',
  // Jordan has no picture: initials.
}
// SP-UX-001 work packages B and D: ?sp= picks a scenario.
//   welcome          a brand-new account: setup (SP-ACT-001 R1.10: no welcome cards on first run)
//   tour             a member who has not taken the tour (started from Help; Home offers none)
//   tiers            Discover: tier 1, tier 2 under its label, creators to discover
//   tier2            Discover: only posts outside the member's interests
//   follows_everyone | no_recent_posts | no_topics   Discover's empty reasons
//   nofigures        the tour without the server's figures
//   tourlegacy       SP-UX-002: a member left the twelve-stop tour (interactive-1) at Share; it resumes at Engage and repost
//   noboost          Boost your score before app_boost_overview (the schedule and progress)
//   boostlimit       Boost your score at the daily limit
//   lists            SP-UX-002 M4 (UX-44): others' Followers / Following lists switched on
//   reposts          SP-UX-002 M4: Home from app_home_feed_page (one card per original post, consolidated
//                    attribution, All / Following / My Clique) and visitor Reposts with profile_reposts on
const SP = new URLSearchParams(window.location.search).get('sp') ?? ''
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
// SP-UX-001 C: Lena's post resurfaced on Home by Marcus's share (and two others').
const resurfaced: ResurfacedPost[] = [
  {
    ...photo(post(5, LENA, 'Golden hour on the canal, shot on a twenty-year-old film camera. Three rolls, eleven keepers.', 40, { authorInMyClique: true, commentCount: 3 }), '/media/tour/posts/hana-book.jpg'),
    activityAt: ago(0.05),
    resurfacedAt: ago(0.05),
    sharedBy: MARCUS,
    otherSharers: 2,
  },
]
const feedPosts: Post[] = [
  photo(post(1, PRIYA, 'Lunch bowl today: lemon rice, beans poriyal and a quick tomato rasam. Twenty minutes, start to finish.', 0.1, { authorInMyClique: true }), '/media/tour/posts/kofi-harvest.jpg'),
  post(2, JORDAN, 'Three 20-minute strength sessions you can do in a small flat, no equipment. Which one should I film first?', 3),
  photo(post(3, MARCUS, 'A chair from one sheet of plywood, version 4. Fewer joints, less waste, and it finally holds my weight.', 9), '/media/tour/posts/theo-trail.jpg'),
  post(4, LENA, 'Finished “The Overstory” this weekend. The chapter about the fig tree has stayed with me all day.', 20, { authorInMyClique: true }),
]
const comments: Record<string, Comment[]> = {
  [feedPosts[1].id]: [
    { id: 'k1', postId: feedPosts[1].id, author: PRIYA, body: 'The kettlebell one, please. My flat is tiny and this is exactly what I need.', createdAt: ago(2.5), isMine: false },
    { id: 'k2', postId: feedPosts[1].id, author: LENA, body: 'Seconding Priya. Bonus points if it works before 7am without waking the neighbours.', createdAt: ago(1.2), isMine: false },
  ],
}
const insights = (n: number): AudienceInsights =>
  n < 5
    ? { suppressed: true, threshold: 5, uniqueViewers: null, engagedViewers: null, passiveViewers: null, engagementRate: null, followerViewers: null, nonFollowerViewers: null, cliqueViewers: null, generalViewers: null }
    : { suppressed: false, threshold: 5, uniqueViewers: n, engagedViewers: 9, passiveViewers: n - 9, engagementRate: 9 / n, followerViewers: 31, nonFollowerViewers: n - 31, cliqueViewers: 6, generalViewers: n - 6 }
// ?quiet=1 shows the post insights below the threshold.
const QUIET = new URLSearchParams(window.location.search).has('quiet')
const myPosts: Post[] = [
  // UX-43: Ada's own posts are on her Profile, never on her own Home.
  post(6, ME, 'Pepper soup for a grey evening: the recipe card is in my highlights. Tell me how yours turns out.', 26, { isMine: true, commentCount: 5, likeCount: 11 }),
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
// The server's six levels (sim.connection_levels, gam2-v1).
const LEVELS = [
  { level: 1, name: 'Member', threshold: 0 },
  { level: 2, name: 'Connector', threshold: 100 },
  { level: 3, name: 'Contributor', threshold: 500 },
  { level: 4, name: 'Influencer', threshold: 2500 },
  { level: 5, name: 'Ambassador', threshold: 10000 },
  { level: 6, name: 'Champion', threshold: 25000 },
]
const progress: ConnectionProgress = {
  score: 1240,
  // The store's today matches the overview's (UX-41 derives what is left today from both), so ?sp=boostlimit is at the limit everywhere.
  today: SP === 'boostlimit' ? 200 : 18,
  level: 3,
  levelName: 'Contributor',
  nextLevel: 4,
  nextName: 'Influencer',
  nextThreshold: 2500,
  remaining: 1260,
  progressPct: 37,
  qualificationTarget: 2500,
  cliqueMultiplier: 5,
  levels: LEVELS,
  thisMonth: 340,
  dailyLimit: 200,
  meetsQualificationTarget: false,
  unifiedEconomy: true,
  unsettled: 1240,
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

const TOPIC_OF: Record<string, [string, string]> = {}
const tiered = (p: Post, tier: 1 | 2, topic: [string, string], reason: string): TieredPost => {
  TOPIC_OF[p.id] = topic
  return { ...p, tier, reason, topic: topic[0], topicLabel: topic[1] } as TieredPost
}
const FOOD: [string, string] = ['food', 'Food & cooking']
const TRAVEL: [string, string] = ['travel', 'Travel']
const BOOKS: [string, string] = ['books', 'Books & writing']
const FITNESS: [string, string] = ['fitness', 'Health & fitness']
const tierOne = [
  tiered(photo(post(31, NOOR, 'Saturday market haul: fresh okra, scotch bonnets and the first clementines of the season. Soup tonight, stew tomorrow.', 2), '/media/tour/posts/kofi-harvest.jpg'), 1, FOOD, 'Because you’re interested in Food & cooking'),
  tiered(post(32, HANA, 'Three cookbooks that taught me more than any class: “Salt Fat Acid Heat”, “Jerusalem” and “Ottolenghi Simple”. What would you add?', 6), 1, BOOKS, 'Because you’re interested in Books & writing'),
]
const tierTwo = [
  tiered(photo(post(33, THEO, 'Ridge walk before sunrise. Forty minutes up, worth every step for this light.', 4), '/media/tour/posts/theo-trail.jpg'), 2, TRAVEL, 'New on Splitpost, outside your interests: Travel'),
  tiered(post(34, SAM, 'Ten-minute mobility routine for desk days: hips, shoulders, then a slow walk round the block.', 11), 2, FITNESS, 'New on Splitpost, outside your interests: Health & fitness'),
]
// SP-UX-002 UX-38 (?sp=grid): a fuller For you grid with photo, video and text tiles in all three grounds.
const video = (p: Post, seconds: number): Post => ({ ...p, media: { kind: 'video', width: 1280, height: 720, description: null, durationMs: seconds * 1000, poster: false } })
const GRID_PEOPLE = [NOOR, HANA, THEO, SAM, PRIYA, LENA, MARCUS, JORDAN]
const GRID_TEXT = [
  'What is one small habit that changed your week? Mine: a ten-minute walk after lunch.',
  'Hot take: the best jollof is the one at the party you nearly skipped.',
  'Notes from a slow Sunday: bread proved, floors swept, one chapter read.',
  'Looking for a beginner-friendly climbing gym in south London. Tips welcome.',
  'The rain finally stopped, so the allotment got its first dig of the season.',
]
const PICS = ['/media/tour/posts/kofi-harvest.jpg', '/media/tour/posts/theo-trail.jpg', '/media/tour/posts/hana-book.jpg', '/media/tour/posts/amara-budget.jpg']
const GRID_TEXT_AT = [1, 5, 9, 13, 16] // spread so all three grounds show
const gridFeed: TieredPost[] = Array.from({ length: 18 }, (_, i) => {
  const isText = GRID_TEXT_AT.includes(i)
  const n = 40 + i
  const who = GRID_PEOPLE[i % GRID_PEOPLE.length]
  const base = post(n, who, isText ? GRID_TEXT[GRID_TEXT_AT.indexOf(i)] : 'A moment from this week, shared with the people who get it.', 1 + i)
  const p = isText ? base : i % 6 === 2 ? video(base, 37 + i * 11) : photo(base, PICS[i % PICS.length])
  // The first is stored as a tall 9:16 photo: its post page shows it full width in a 4:5 box, cropped from the centre in the feed only (SP-UX-003 UX-04).
  const shaped = i === 0 && p.media?.kind === 'photo' ? { ...p, media: { ...p.media, width: 900, height: 1600 } } : p
  return tiered(shaped, i < 12 ? 1 : 2, i < 12 ? FOOD : TRAVEL, i < 12 ? 'Because you’re interested in Food & cooking' : 'New on Splitpost, outside your interests: Travel')
})
const DISCOVER_FEED: Record<string, TieredPost[]> = {
  grid: gridFeed,
  tiers: [...tierOne, ...tierTwo],
  tier2: tierTwo,
  follows_everyone: [],
  no_recent_posts: [],
  no_topics: [],
}
const person = (m: typeof ME, topics: string[], shared: number, postCount: number, bio: string | null): DiscoverMember =>
  ({ ...m, postCount, followerCount: 3, followedByMe: false, inMyClique: false, details: { identity: null, bio, followReason: null, topics }, sharedTopics: shared }) as DiscoverMember
const PEOPLE: DiscoverMember[] =
  SP === 'follows_everyone'
    ? []
    : [
        person(NOOR, ['food', 'travel'], 1, 12, 'Weeknight West African cooking, one pot at a time.'),
        person(HANA, ['books'], 1, 5, 'Reading notes and the occasional recipe.'),
        person(THEO, ['travel'], 0, 8, 'Hills, trails and early starts.'),
        person(SAM, [], 0, 0, null),
      ]
// The gam2-v1 figures (20261230000000), labelled as in the approved preview.
const SCHEDULE: PointsScheduleItem[] = [
  { action: 'like', label: 'Like', general: 0, clique: 0, dailyLimit: 10 },
  { action: 'save', label: 'Save', general: 2, clique: 10, dailyLimit: 5 },
  { action: 'meaningful_comment', label: 'Meaningful comment', general: 3, clique: 15, dailyLimit: 5 },
  { action: 'video_completion', label: 'Video watched through', general: 3, clique: 15, dailyLimit: 5 },
  { action: 'repost', label: 'Share with followers', general: 5, clique: 25, dailyLimit: 3 },
  { action: 'external_share', label: 'Share that someone engages with', general: 5, clique: 25, dailyLimit: 3 },
  { action: 'qualified_referral', label: 'Qualified referral', general: 20, clique: null, dailyLimit: 2 },
]
// Boost your score (UX-22): app_boost_overview with the gam2-v1 figures (20261231500000).
const boost = (): BoostOverview => ({
  ruleVersion: 'gam2-v1',
  rewardsPaused: false,
  timeZone: 'America/Toronto',
  actions: [
    { action: 'like', label: 'Like', earns: false, general: 0, clique: null, dailyLimit: null, usedToday: null, leftToday: null },
    { action: 'save', label: 'Save a post', earns: true, general: 2, clique: 10, dailyLimit: 5, usedToday: 1, leftToday: 4 },
    { action: 'meaningful_comment', label: 'Thoughtful comment', earns: true, general: 3, clique: 15, dailyLimit: 5, usedToday: 2, leftToday: 3 },
    { action: 'video_completion', label: 'Watch a video through', earns: true, general: 3, clique: 15, dailyLimit: 5, usedToday: 0, leftToday: 5 },
    { action: 'repost', label: 'Repost', earns: true, general: 5, clique: 25, dailyLimit: 3, usedToday: 0, leftToday: 3 },
    { action: 'external_share', label: 'Share outside Splitpost', earns: true, general: 5, clique: 25, dailyLimit: 3, usedToday: 0, leftToday: 3 },
    { action: 'original_post', label: 'Original post', earns: false, general: 0, clique: null, dailyLimit: null, usedToday: null, leftToday: null },
    { action: 'qualified_referral', label: 'Invite a friend', earns: true, general: 20, clique: null, dailyLimit: 2, usedToday: 0, leftToday: 2 },
  ],
  dailyIssuance: SP === 'boostlimit' ? { limit: 200, usedToday: 200, leftToday: 0 } : { limit: 200, usedToday: 18, leftToday: 182 },
  creatorDailyLimit: 100,
  clique: { multiplier: 5, minAgeHours: 24, ready: 2, waiting: 0 },
  video: { minSeconds: 10, requiredShare: 0.9 },
  shareRequiresVerification: true,
  duplicateWindowDays: 7,
  commentMinChars: 20,
  progress: {
    score: 1240, qualifyingScore: 1240, qualificationTarget: 2500, meetsQualificationTarget: false, level: 3, levelName: 'Contributor',
    nextLevel: 4, nextName: 'Influencer', nextThreshold: 2500, remaining: 1260, progressPct: 37, today: SP === 'boostlimit' ? 200 : 18, thisMonth: 340,
  },
  levels: LEVELS,
  recent: [
    { action: 'repost', points: 25, clique: true, status: 'recognized', createdAt: ago(2), creator: { username: PRIYA.username, displayName: PRIYA.displayName }, postId: null },
    { action: 'meaningful_comment', points: 3, clique: false, status: 'recognized', createdAt: ago(5), creator: { username: JORDAN.username, displayName: JORDAN.displayName }, postId: null },
    { action: 'save', points: 10, clique: true, status: 'pending_review', createdAt: ago(9), creator: { username: LENA.username, displayName: LENA.displayName }, postId: null },
  ],
})
const milestones: MemberMilestones = {
  welcomeCompletedAt: SP === 'welcome' ? null : ago(30),
  tourCompletedAt: null,
  tourDismissedAt: SP === 'tour' || SP === 'nofigures' || SP === 'tourlegacy' ? null : ago(29),
}

const OFFICIAL = { id: id(20), username: 'splitpost', displayName: 'Splitpost' }
const WELCOME_POST: OfficialItem = {
  ...post(40, OFFICIAL, [
    'Welcome to Splitpost. Here is how it works:',
    '',
    'Discover: Find valuable content and people who share your interests.',
    'Connect: Build meaningful relationships through following and your Clique.',
    'Create: Share your knowledge, creativity and experiences.',
    'Contribute: Help others grow through meaningful engagement, sharing and genuine referrals.',
    'Earn: Understand how eligible contributions, qualification, review and rewards allocation work together.',
    '',
    'You follow Splitpost for updates. You can unfollow any time.',
  ].join('\n'), 1),
  officialKind: 'welcome',
  deliveredAt: ago(1),
  editedAt: null,
}

const known: Partial<AppApi> = {
  accessState: async () => ({ status: 'active', expiresAt: null }),
  ownProfile: async () => (SP === 'welcome' ? { id: ME.id, username: null, displayName: null, createdAt: ago(0.1) } : { ...ME, createdAt: ago(48) }) as never,
  myMilestones: async () => ({ ...milestones }),
  officialAccount: async () => (SP === 'official' ? OFFICIAL : null),
  officialFeed: async () => (SP === 'official' ? [WELCOME_POST] : []),
  markMilestone: async () => ({ ...milestones }),
  discoverFeed: async () => DISCOVER_FEED[SP] ?? [...tierOne, ...tierTwo],
  discoverEmptyReason: async () => (SP === 'tier2' ? 'outside_interests_only' : SP in DISCOVER_FEED && DISCOVER_FEED[SP].length === 0 ? (SP as DiscoverEmptyReason) : null),
  discover: async () => PEOPLE,
  pointsSchedule: async () => (SP === 'nofigures' ? null : SCHEDULE),
  myDetails: async () => ({ identity: 'both', bio: null, followReason: null, topics: ['food'], onboarded: true }),
  me: async () => ({ id: ME.id, username: ME.username, displayName: ME.displayName, complete: true, followingCount: 4, followerCount: 5, cliqueCount: 2, postCount: 3 }),
  feedbackAccess: async () => ({ available: true, founder: false }),
  moderationAccess: async () => ({ available: true, moderator: false }),
  myPoints: async () => ({ recognized: 22, redeemablePending: 0, redeemableApproved: 0, settled: 0, simulatedPointValueCents: 0, simulatedValueCents: 0 }),
  myPointsHistory: async () => [],
  mySimulatedEarnings: async () => [],
  creatorInsights: async () => null,
  feed: async () => feedPosts,
  // SP-UX-001 r2: Post insights (/app/post/:id/insights) reads the post first.
  post: async (pid: string) => [...feedPosts, ...myPosts, ...resurfaced, ...gridFeed, ...tierOne, ...tierTwo].find((p) => p.id === pid) ?? null,
  feedResurfaced: async () => resurfaced,
  comments: async (pid: string) => comments[pid] ?? [],
  postInsights: async () => insights(QUIET ? 3 : 42),
  myAudienceSummary: async () => ({ ...insights(QUIET ? 3 : 118), days: 30, posts: 3 }),
  publicPreviewsAllowed: async () => true,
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
    Object.fromEntries(ids.map((pid) => [pid, { topic: (TOPIC_OF[pid] ?? FOOD)[0], topicLabel: (TOPIC_OF[pid] ?? FOOD)[1], editedAt: null, savedByMe: false, repostCount: 0, repostedByMe: false }])),
  // Videos keep their designed cobalt tile here: no files to link to.
  videoLinks: async () => ({}),
  photoLinks: async (ids: string[]) => Object.fromEntries(ids.filter((i) => PHOTOS[i]).map((i) => [i, { feed: PHOTOS[i], full: PHOTOS[i] }])),
  photoStatus: async () => true,
  topics: async () => [
    { slug: 'food', label: 'Food & cooking' },
    { slug: 'books', label: 'Books & writing' },
    { slug: 'travel', label: 'Travel' },
    { slug: 'fitness', label: 'Health & fitness' },
  ],
  myStanding: async () => null,
  myNotices: async () => [],
  features: async () => ({ ads: false, sharing: true, videoPosts: false, videoPlayback: false, photos: true, rewards: true }),
  adFor: async () => null,
  connectionProgress: async () => (SP === 'nofigures' ? null : progress),
  boostOverview: async () => (SP === 'nofigures' || SP === 'noboost' ? null : boost()),
  myTourProgress: async () => null,
  markTourStep: async () => null,
  myReferralCode: async () => null,
  myInviter: async () => null,
  myCreatorSetup: async () => null,
}
// SP-UX-001 work package F: profile identity, the Shared tab and My Split (?h= picks a state).
Object.assign(known, wpfOverrides({ me: ME, people: [PRIYA, LENA, MARCUS], feedPosts, progress, members, ago }))
// SP-UX-001 UX-19 and UX-24: covers (off unless ?ih=cover or nocover), Post insights' detail read and top posts.
Object.assign(known, insightsOverrides({ me: ME, priya: PRIYA, ago }))
// SP-UX-001 B: the nofigures scenario keeps the server's figures away, whatever F's states set.
// An empty Home: a new member who follows nobody yet.
if (SP === 'emptyhome')
  Object.assign(known, {
    feed: async () => [],
    feedResurfaced: async () => [],
    suggested: async () => PEOPLE,
    me: async () => ({ id: ME.id, username: ME.username, displayName: ME.displayName, complete: true, followingCount: 0, followerCount: 0, cliqueCount: 0, postCount: 0 }),
  })
// SP-UX-002 M4 (20261231700000): Home's one-entry-per-post list. Posts by people Ada doesn't follow come in
// through reposts by people she does, named once per card; Priya and Lena are her Clique.
if (SP === 'reposts') {
  const viaRepost = (p: Post, h: number, reposters: Post['author'][], count: number): Post => ({ ...p, activityAt: ago(h), repostedBy: reposters[0], reposters, reposterCount: count })
  const reposted = [
    viaRepost(photo(post(21, NOOR, 'Market morning in Marrakech: the spice stall that has been in one family for four generations.', 30, { likeCount: 58, commentCount: 12 }), '/media/tour/posts/hana-book.jpg'), 1.5, [MARCUS, PRIYA], 3),
    viaRepost(post(22, THEO, 'Trail notes: 14 km, two river crossings, and the best flat white at the end.', 50, { likeCount: 23, commentCount: 5 }), 5, [LENA, JORDAN], 2),
    viaRepost(post(23, SAM, 'A short thread on keeping sourdough alive while travelling. Yes, it came on the plane.', 70, { likeCount: 9, commentCount: 1 }), 12, [PRIYA], 1),
  ]
  const at = (p: Post) => Date.parse(p.activityAt ?? p.createdAt)
  const clique = new Set([PRIYA.id, LENA.id])
  Object.assign(known, {
    homeFeed: async (before: unknown, filter = 'all') =>
      before
        ? []
        : [...feedPosts, ...reposted]
            // UX-43: never the member's own posts.
            .filter((p) => !p.isMine)
            .filter((p) => filter !== 'clique' || clique.has(p.author.id) || (p.reposters ?? []).some((r) => clique.has(r.id)))
            .sort((a, b) => at(b) - at(a)),
    homePriority: async () => [],
    post: async (pid: string) => [...feedPosts, ...myPosts, ...reposted].find((p) => p.id === pid) ?? null,
    features: async () => ({ ads: false, sharing: true, videoPosts: false, videoPlayback: false, photos: true, rewards: true, profileReposts: true }),
    memberShares: async (memberId: string, before: unknown) =>
      before ? [] : memberId === PRIYA.id ? [{ ...reposted[0], activityAt: ago(2) }, { ...reposted[2], activityAt: ago(12) }] : memberId === ME.id ? [{ ...feedPosts[2], activityAt: ago(1) }] : [],
  })
}
// SP-UX-002 M4 (UX-44): Followers / Following, newest follow first; your own always, others' while switched on.
{
  const people = [PRIYA, LENA, MARCUS, JORDAN, NOOR, THEO, HANA, SAM]
  const following = new Set([PRIYA.id, LENA.id, MARCUS.id, JORDAN.id])
  Object.assign(known, {
    followList: async (memberId: string, kind: string, query?: string) => {
      const q = (query ?? '').trim().toLowerCase()
      const list = (kind === 'following' && memberId === ME.id ? people.filter((p) => following.has(p.id)) : memberId === ME.id ? people : [ME, ...people.slice(0, 5)])
        .map((p, i) => ({ ...p, followedAt: ago(2 + i * 9), followedByMe: following.has(p.id) }))
      return list.filter((p) => !q || p.username.includes(q) || p.displayName.toLowerCase().includes(q))
    },
    unfollow: async () => undefined,
    follow: async () => undefined,
  })
  if (SP === 'lists' || SP === 'reposts') {
    const features = known.features
    Object.assign(known, { features: async () => ({ ...(await features!()), profileReposts: SP === 'reposts', followLists: true, followListsPublic: true }) })
  }
}
if (SP === 'nofigures') Object.assign(known, { connectionProgress: async () => null, pointsSchedule: async () => null, boostOverview: async () => null })
// SP-PRODUCT-005 UI corrections: the reaction card, its picture in picture and My Split's three examples (sp005ui.ts).
if (SP === 'sp005ui') Object.assign(known, sp005uiOverrides({ me: ME, priya: PRIYA, lena: LENA, marcus: MARCUS, ago }))
// Premium redesign PR A (?sp=premium, design_v3; &v3=0 for the same Home with it off): premium.ts.
if (SP === 'premium') Object.assign(known, premiumOverrides({ me: ME, priya: PRIYA, lena: LENA, marcus: MARCUS, noor: NOOR, theo: THEO, hana: HANA, ago, photos: PHOTOS, relationships, relationship, progress }))
// v8 Profile + Create (bucket profile-create): Noor's profile, your own profile's tabs, covers and Member since.
if (SP === 'premium') Object.assign(known, v8ProfileOverrides({ me: ME, noor: NOOR, priya: PRIYA, hana: HANA, marcus: MARCUS, ago, photos: PHOTOS, base: { ...known } }))
// &vid=1: video posts play a clip (the preview script serves /__preview/clip.webm) with video_autoplay on, to photograph
// a video autoplaying muted (its sound button and progress line). Sample clip only; nothing is sent anywhere.
if (new URLSearchParams(window.location.search).get('vid') === '1') {
  const features = known.features!
  Object.assign(known, {
    videoLinks: async (ids: string[]) => Object.fromEntries(ids.map((i) => [i, { src: '/__preview/clip.webm', poster: null }])),
    features: async () => ({ ...(await features()), videoPosts: true, videoPlayback: true, videoAutoplay: true }),
  })
  // The first post on Home is a video here.
  const homeFeed = known.homeFeed!
  Object.assign(known, {
    homeFeed: async (...args: Parameters<AppApi['homeFeed']>) => {
      const list = (await homeFeed(...args)) as Post[]
      return list.map((p, i) => (i === 0 ? { ...p, media: { kind: 'video', width: 720, height: 1280, description: null, durationMs: 12000, poster: false } } : p))
    },
  })
}
// SP-PRODUCT-006A (?sp=signature): the Signature look (design_v2) on the ordinary Home, with the Activity bell; add
// &paused=1 for paused points. Sample people and points only.
if (SP === 'signature') {
  const features = known.features
  const q = new URLSearchParams(window.location.search)
  Object.assign(known, {
    features: async () => ({ ...(await features!()), designV2: true, activityCentre: true, activityCentreAvailable: true, rewards: q.get('paused') !== '1' }),
    activitySummary: async () => ({ fresh: 3, unreadReplies: 0 }),
  })
}
// SP-PRODUCT-007 (?sp=porcelain): Porcelain Discover (Posts, Topics, Creators tabs) and the one profile layout, with
// design_v2, ux13_discover and profile_reactions on. Sample people, topics and posts only.
if (SP === 'porcelain') {
  const features = known.features
  const people = [PRIYA, LENA, MARCUS, JORDAN, NOOR, THEO]
  const bios: Record<string, string> = {
    [PRIYA.id]: 'Street photographer in Toronto. Hidden coastlines and the stories behind each shot.',
    [LENA.id]: 'Bakes bread at dawn, writes about it by noon.',
    [MARCUS.id]: 'Choir director. Rehearsal notes and Sunday recordings.',
    [NOOR.id]: 'Long-distance runner and trail mapper.',
  }
  const card = (p: typeof PRIYA, i: number) => ({
    ...p,
    statement: bios[p.id] ?? null,
    statementSource: bios[p.id] ? ('bio' as const) : null,
    postingTopics: [[{ id: 'top.photo', label: 'Photography', legacySlug: null }], [{ id: 'top.bread', label: 'Baking', legacySlug: null }], [], [{ id: 'top.run', label: 'Running', legacySlug: null }]][i % 4],
    reason: 'new_to_explore' as const,
    followedByMe: i === 1,
    inMyClique: false,
    isNewCreator: i % 3 === 2,
  })
  const interest = (id: string, label: string, n: number) => ({ id, label, sensitivity: 'standard' as const, synonyms: [], description: null, legacySlug: null, topics: Array.from({ length: n }, (_, k) => ({ id: `${id}.${k}`, label: `${label} ${k + 1}`, sensitivity: 'standard' as const, synonyms: [] })) })
  const q = new URLSearchParams(window.location.search)
  Object.assign(known, {
    features: async () => ({ ...(await features!()), designV2: true, ux13Discover: true, profileReactions: true, profileReposts: true, activityCentre: true, activityCentreAvailable: true }),
    activitySummary: async () => ({ fresh: 3, unreadReplies: 0 }),
    memberPostsOfKind: async (mid: string, kind: string, before?: unknown) =>
      before ? [] : kind === 'reactions' ? [] : mid === ME.id ? myPosts : feedPosts.filter((p) => p.author.id === mid),
    memberPostCounts: async () => ({ originals: 284, reactions: 12, reposts: 3 }),
    memberDetails: async (mid: string) => ({ identity: null, bio: mid === ME.id ? 'Lagos-born, London-based food writer. Weeknight recipes, market finds and the occasional supper club.' : (bios[mid] ?? null), followReason: null, topics: [] }),
    memberWebsite: async (mid: string) => (q.get('nolink') ? null : mid === ME.id ? 'https://example.com/ada' : 'https://example.com/priya'),
    savedPosts: async () => feedPosts.slice(0, 4),
    ux13Topics: {
      topicCatalog: async () => ({ available: true, interests: [interest('int.food', 'Food & cooking', 6), interest('int.sports', 'Sports', 9), interest('int.music', 'Music', 7), interest('int.travel', 'Travel', 4), interest('int.books', 'Books & writing', 5), interest('int.faith', 'Faith', 3)] }),
      myInterests: async () => ({ available: true, nodes: [], suggestionsOn: true }),
      setMyInterests: async () => ({ available: true, nodes: [], suggestionsOn: true }),
      topicPosts: async () => [],
      popularPosts: async () => feedPosts.slice(0, 12),
      searchAll: async () => ({ creators: people.slice(0, 3).map((p) => ({ ...p, followedByMe: false, inMyClique: false })), topics: [], posts: feedPosts.slice(0, 4) }),
      discoverCreators: async () => people.map(card),
    },
  })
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
  // The welcome and tour scenarios start as a new account would.
  if (SP === 'welcome') window.localStorage.removeItem(`splitpost.welcome.${ME.id}`)
  if (SP === 'tour' || SP === 'nofigures' || SP === 'tourlegacy') window.localStorage.removeItem(`splitpost.tour.${ME.id}`)
  // Each photograph starts the interactive tour afresh (no stop remembered from the last one).
  window.localStorage.removeItem(`splitpost.tour-step.${ME.id}`)
  if (SP === 'tourlegacy') window.localStorage.setItem(`splitpost.tour-step.${ME.id}`, JSON.stringify({ version: 'interactive-1', step: 'share' }))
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
