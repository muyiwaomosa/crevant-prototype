// @vitest-environment jsdom
import { clearLoadCache } from './loadCache'
import { clearHandoffs } from './playbackHandoff'
import { recentPublished, rememberPublished } from './recentPosts'
import { AdvertisePage, PrivacyPage as MemberPrivacyPage } from './account'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { PublicPostPage } from '../public/PublicPostPage'
import { POINTS_COPY } from './pointsCopy'
import type { LoyaltyAward, LoyaltySummary, PointsActivityEntry, PointsBalance } from './api/loyalty'
import type { ReadingState } from './api/reading'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AuthProvider } from '../auth/AuthProvider'
import {
  AppApiError,
  displayNameProblem,
  messageFor,
  normalizeWebsite,
  websiteLabel,
  toAppError,
  toPost,
  usernameProblem,
  type AppApi,
  type WaitlistOverview,
  type PointsEntry,
  type PostCursor,
  type FeedFilter,
  type CreatorSetup,
  type PostLabelOptions,
  type PostLabels,
  type Inviter,
  type RegistrationSettings,
  type InvitationLink,
  type MyAdvertising,
  type AdvertisingRequest,
  type Features,
  type FounderSwitches,
  type FounderMemberRequest,
  type FeedbackEntry,
  type PhotoLinks,
  type PostMedia,
  type DeviceKind,
  type VideoLinks,
  type VideoPurpose,
  type FeedbackItem,
  type Comment,
  type AudienceInsights,
  type ResurfacedPost,
  type MyDetails,
  type OwnProfile,
  type Post,
  type ProfileDetails,
  type MemberNotice,
  type MemberRecord,
  type ModAppeal,
  type Ad,
  type AdCategory,
  type AdExclusion,
  type AdsAdmin,
  type Advertiser,
  type Campaign,
  type CampaignLifecycle,
  type CampaignReport,
  type ContributionInsights,
  type ConnectionProgress,
  type PointsScheduleItem,
  type LatestAward,
  type MemberConnection,
  type ReferralJourney,
  type VideoReport,
  type VideoSession,
  type CreatorInsights,
  type FounderOverview,
  type FounderProgram,
  type FounderGoals,
  type MyProgress,
  type ProgressionQueue,
  type QualificationStatus,
  type MemberMilestones,
  type TourProgress,
  type BoostOverview,
  type PostConnectionScoreDetail,
  type TieredPost,
  type DiscoverEmptyReason,
  type FinishJoiningInput,
  type FinishJoiningOutcome,
  type JoiningStatus,
  type RegistrationOutcome,
  LIMITS,
  type EarningRules,
  type TakePiece,
} from './api'
import { replaceDisclosure } from './cliqueLimit'
import { MemberArea, joiningCode } from './MemberArea'
import { PostItem } from './components'
import MemberRoutes from './MemberRoutes'
import { CatchUpRoute, newPostsLabel, relationshipLine } from './v8/catchUpV8'
import { POLICY_REACCEPTANCE_WORDING, whatChanged } from './policyUpdate'
import { POLICY_UPDATED_MESSAGE } from '../public/policies/served'
import { APPROVED_MEMBER_POLICIES } from '../public/policies/approved'
import { ModerationAppealsPage, ModerationQueuePage, ModerationReportPage } from './moderation'
import { NoticesPage } from './governance'
import { AdsManagePage, campaignStory } from './ads'
import { ControlCenterPage, InsightsPage, attentionStory, contributionStory, founderStory, moneyStory, overviewCsv, retentionStory } from './insights'
import { FeedbackEntryPage, FeedbackInboxPage, FeedbackPage, featureFor } from './feedback'
import { MyFeedbackPage } from './quickFeedback'
import { fitWithin } from './photoPrep'
import { MAX_SECONDS } from './videoPrep'
import { mediaKindOf } from './media'
import { CUE_LABEL_MS, VideoTestPage, clampRatio } from './video'
import { mediaFrameRatio } from './mediaFrame'

// The browser's photo preparation (canvas) doesn't exist in jsdom: stand in for it.
vi.mock('./photoPrep', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./photoPrep')>()
  return {
    ...actual,
    preparePhoto: vi.fn(async (file: File) => {
      if (file.name.endsWith('.txt')) throw new (await import('./api')).AppApiError('photo_type')
      return { blob: new Blob(['jpeg'], { type: 'image/jpeg' }), preview: 'blob:preview', width: 1600, height: 1067 }
    }),
  }
})
// Video preparation needs WebCodecs and mediabunny, which jsdom lacks: the
// check and conversion stand in (a file named *.hevc can't be converted), the
// rest of the pipeline (upload, the server check, the poster) runs as written.
vi.mock('./videoPrep', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./videoPrep')>()
  const { AppApiError } = await import('./api')
  return {
    ...actual,
    prepareAndUpload: (api: AppApi, file: File, purpose: VideoPurpose, on: Parameters<typeof actual.prepareAndUpload>[3], signal?: AbortSignal) =>
      actual.prepareAndUpload(api, file, purpose, on, signal, {
        check: async (f: Blob) => {
          if ((f as File).name?.endsWith('.long.mp4')) throw new AppApiError('video_too_long')
          const hevc = (f as File).name?.endsWith('.hevc')
          return { container: 'mp4', codec: hevc ? 'hevc' : 'avc', audioCodec: 'aac', width: 1920, height: 1080, seconds: 20, bytes: f.size, bitsPerSecond: 2e6, canDecode: !hevc }
        },
        convert: async (f: Blob, c: import('./videoPrep').VideoCheck, onProgress: (p: number) => void) => {
          if (!c.canDecode) throw new AppApiError('video_hevc')
          onProgress(0.5)
          onProgress(1)
          return { file: f, check: c, converted: true, output: { width: 1280, height: 720, bytes: f.size }, dropped: [] }
        },
        poster: async () => new Blob(['jpeg'], { type: 'image/jpeg' }),
      }),
  }
})
import { clampOffset, coverScale, sourceRect } from './avatars'
import { AppNotFound, CliquePage, ComposePage, POSTED_TOAST, DiscoverPage, FeedPage, MemberPage, PostPage, PrivacySettingsPage, ProfilePage, SavedPage, SettingsPage, WelcomePage, mergeFeed, notByMember } from './pages'
import { GuideReplays, HelpPage } from './guide'
import { AccountPage } from '../public/auth/AccountPage'
import { Achievements, MySplitPage, NextActions, RewardsReviewPage } from './split'
import { PostInsightsPage } from './postInsights'
import { FollowListPage } from './followLists'
import { BoostPage } from './boost'
import { SplitpostJourney } from './progression'
import { recognitionText } from './recognition'
import { LEGACY_STEPS, TOUR_SANDBOXED, TOUR_STEPS, TOUR_VERSION, findAnchor, isSandboxed, sandboxApi, type TourFigures } from './tour'
import { HOW_POINTS_WORK } from './loyaltyCopy'
import { formatDuration } from './videoPrep'

afterEach(() => {
  cleanup()
  window.localStorage.clear()
  window.sessionStorage.clear()
})

/** A member who already went through the four welcome screens on this device (welcomeScreens.tsx). */
const seenWelcome = (id = 'me') => window.localStorage.setItem(`splitpost.welcome-screens.${id}`, 'done')

/** Walks the four welcome screens with Next, then "Let's get started". */
async function walkWelcome() {
  const region = await screen.findByTestId('welcome-screens')
  for (let i = 0; i < 3; i++) fireEvent.click(within(region).getByRole('button', { name: 'Next' }))
  fireEvent.click(within(region).getByRole('button', { name: "Let's get started" }))
  await waitFor(() => expect(screen.queryByTestId('welcome-screens')).toBeNull())
}

/**
 * SP-PRODUCT-007 (visual first, Dec 23): every new original post has a photo or a video. Attaches a photo in the
 * composer (fakeApi with photos: true) and waits until Publish no longer asks for one.
 */
async function attachPhoto(name = 'a.jpg') {
  fireEvent.change(await screen.findByTestId('media-input'), { target: { files: [new File([new Uint8Array(2000)], name, { type: 'image/jpeg' })] } })
  await waitFor(() => expect(screen.queryByTestId('composer-needs-media')).toBeNull())
}

/** Founder directive B3: the optional photo step ends first run; "I'll do this later" goes straight in without a picture. */
async function skipPhotoStep() {
  const step = await screen.findByTestId('first-run-photo')
  expect(within(step).getByRole('heading', { name: "Let's put a face to your name." })).toBeTruthy()
  fireEvent.click(within(step).getByRole('button', { name: "I'll do this later" }))
  await waitFor(() => expect(screen.queryByTestId('first-run-photo')).toBeNull())
}

// ---------------------------------------------------------------------------
// An in-memory stand-in for the database functions, with the same rules.

type Row = { id: string; username: string | null; displayName: string | null; createdAt: string }

function fakeApi(
  meId = 'me',
  opts: {
    profile?: Partial<Row> | null
    creators?: number
    /** Profile details (20261123000000): 'done' (default, setup finished), 'new' (setup not done yet) or 'absent' (a database without them). */
    details?: 'done' | 'new' | 'absent'
    /** Moderation (20261124000000): 'absent' for a database without it. */
    moderation?: 'present' | 'absent'
    moderator?: boolean
    /** Feedback (20261126000000): 'absent' for a database without it. */
    feedback?: 'present' | 'absent'
    founder?: boolean
    /** BL-009: whether the database would allow invitations (the launch gate). Off unless a test says so. */
    waitlistMaySend?: boolean
    /** Photo posts (20261127000000): on only when a test says so. */
    photos?: boolean
    /** Video posts (20261213000000): on only when a test says so; tester: may run the device test. */
    video?: boolean
    tester?: boolean
  } = {},
) {
  const users = new Map<string, Row>()
  const add = (id: string, username: string | null, displayName: string | null) =>
    users.set(id, { id, username, displayName, createdAt: '2026-11-17T10:00:00Z' })
  if (opts.profile !== null) {
    const pr = opts.profile ?? {}
    add(meId, 'username' in pr ? (pr.username ?? null) : 'mia', 'displayName' in pr ? (pr.displayName ?? null) : 'Mia')
  }
  for (let i = 1; i <= (opts.creators ?? 11); i++) add(`c${i}`, `creator_${i}`, `Creator ${i}`)
  const posts: Array<{ id: string; author: string; body: string; at: number; deleted: boolean; hidden?: boolean; media?: PostMedia }> = []
  const follows = new Set<string>()
  const followedAt = new Map<string, number>()
  const views = new Set<string>()
  const marks: Array<{ ids: string[]; basis: string }> = []
  const clique = new Set<string>()
  // Relationships (20261201000000): mutes, follow sources, Support Intent.
  const mutes = new Set<string>()
  const followSources = new Map<string, string | undefined>()
  const supportIntents = new Map<string, string>()
  // Content (20261202000000): topics, edits, saves, reposts.
  const postTopics = new Map<string, string>()
  const edits = new Map<string, Array<{ previousBody: string; previousTopic: string | null; editedAt: string }>>()
  const saves = new Map<string, number>()
  const reposts = new Set<string>()
  const shares: Array<{ id: string; channel: string }> = []
  const searchNotes: Array<Record<string, unknown>> = []
  const previews = { allowed: true }
  const rewards = {
    points: null as null | {
      recognized: number
      redeemablePending: number
      redeemableApproved: number
      settled: number
      simulatedPointValueCents: number
      simulatedValueCents: number
    },
    history: [] as Array<{
      id: number
      action: string
      points: number
      redeemable: boolean
      status: string
      createdAt: string
      creator: { username: string; displayName: string } | null
      postId: string | null
    }>,
    earnings: null as null | Array<{ month: string; creatorCents: number }>,
    queue: [] as Array<{ awardId: number; referrer: string | null; referred: string | null; firstFollow: string | null; createdAt: string; reviewReasons?: string[] | null; founderRelated?: boolean }>,
    reviewed: [] as Array<{ id: number; approve: boolean }>,
    revenue: [] as Array<{ month: string; kind: string; creatorId: string | null; netCents: number; note: string }>,
    closed: [] as string[],
    overview: null as null | {
      recognized: number
      redeemablePending: number
      redeemableApproved: number
      settled: number
      revenueCents: number
      creatorCents: number
      poolCents: number
      splitpostCents: number
      openPoolCents: number
      paused: boolean
      ruleVersion: string
    },
  }
  // SP-GAM-002: every new function is absent (null) unless a test sets it.
  // Policy re-acceptance (20261231200000): null (a database without it) unless a test sets a status.
  const policy = { status: null as null | { required: Record<string, string> | null; outstanding: string[] }, accepts: [] as Array<{ wording: string; versions: Record<string, string> }>, fail: null as null | string }
  // SP-ACT-001 R1.6 (20270119000000): null (a database without it) unless a test sets a status.
  const joining = { status: null as JoiningStatus | null, calls: [] as FinishJoiningInput[], outcome: 'active' as FinishJoiningOutcome, fail: null as null | string }
  // SP-UX-001 (20261231400000): null (a database without it) unless a test sets it.
  const ux = {
    milestones: null as MemberMilestones | null,
    marks: [] as string[],
    markFails: false,
    feed: null as TieredPost[] | null,
    reason: null as DiscoverEmptyReason | null,
    feedCalls: 0,
    // SP-UX-001 refinement (20261231500000): null means "not deployed".
    tourProgress: null as TourProgress | null,
    boost: null as BoostOverview | null,
    boostFails: false,
    /** Unique viewers by post (decision F3); null means app_post_viewer_counts is not deployed. */
    viewerCounts: null as Record<string, number> | null,
    viewerCountCalls: [] as string[][],
    /** Post Connection Scores by post (UX-45); null means app_post_connection_scores is not deployed. */
    postScores: null as Record<string, number> | null,
    postScoreCalls: [] as string[][],
    postScoreDetail: null as PostConnectionScoreDetail | null,
  }
  const gam = {
    progress: null as ConnectionProgress | null,
    schedule: null as PointsScheduleItem[] | null,
    /** null: app_latest_award is not deployed. */
    award: null as LatestAward | null,
    awardCalls: [] as Array<{ postId: string; action: string }>,
    members: null as Record<string, MemberConnection | null> | null,
    memberCalls: [] as string[],
    referrals: null as ReferralJourney | null,
    progressCalls: 0,
    // SP-GAM-003: null means "not deployed".
    videoStart: null as VideoSession | null,
    videoStarts: [] as string[],
    /** Answers to app_video_session_report, in order (the last one repeats). */
    videoAnswers: null as VideoReport[] | null,
    videoReports: [] as Array<{ session: string; intervals: Array<[number, number] | [number, number, number]>; final: boolean }>,
    shareToken: null as string | null,
    shareLinkCalls: [] as Array<{ postId: string; channel: string }>,
    openShared: null as { post: string | null } | null,
    openCalls: [] as string[],
  }
  const likes = new Set<string>()
  const comments: Array<{ id: string; post: string; author: string; body: string; at: number; deleted: boolean }> = []
  let clock = Date.parse('2026-11-17T12:00:00Z')
  let n = 0
  const requests = new Map<string, { id: string; body: string }>()
  const key = (a: string, b: string) => `${a}>${b}`
  const summary = (id: string) => {
    const u = users.get(id)!
    return { id, username: u.username!, displayName: u.displayName! }
  }
  const complete = () => {
    const u = users.get(meId)
    if (!u?.username || !u.displayName) throw new AppApiError('profile_incomplete')
  }
  const toP = (p: (typeof posts)[number]): Post => ({
    id: p.id,
    author: summary(p.author),
    body: p.body,
    createdAt: new Date(p.at).toISOString(),
    likeCount: [...likes].filter((k) => k.endsWith(`>${p.id}`)).length,
    commentCount: comments.filter((c) => c.post === p.id && !c.deleted).length,
    likedByMe: likes.has(key(meId, p.id)),
    authorInMyClique: clique.has(key(meId, p.author)),
    isMine: p.author === meId,
    media: p.media ?? null,
  })
  const live = (id: string) => {
    const p = posts.find((x) => x.id === id && !x.deleted)
    if (!p) throw new AppApiError('not_found')
    return p
  }
  const failures: Partial<Record<keyof AppApi, AppApiError>> = {}
  // Profile details, with the database's rules (identity is descriptive only).
  const topicList = [
    { slug: 'food', label: 'Food & cooking' },
    { slug: 'money', label: 'Money & business' },
    { slug: 'tech', label: 'Tech' },
    { slug: 'music', label: 'Music' },
    { slug: 'travel', label: 'Travel' },
    { slug: 'books', label: 'Books & writing' },
  ]
  const detailsMode = opts.details ?? 'done'
  const details = new Map<string, MyDetails>()
  const websites = new Map<string, string>()
  if (detailsMode === 'done') details.set(meId, { identity: null, bio: null, followReason: null, topics: [], onboarded: true })
  const savedDetails: ProfileDetails[] = []
  const detailsOf = (id: string): ProfileDetails => {
    const d = details.get(id)
    return d
      ? { identity: d.identity, bio: d.bio, followReason: d.followReason, topics: [...d.topics] }
      : { identity: null, bio: null, followReason: null, topics: [] }
  }
  // Reports and moderation, with the database's rules.
  type FakeReport = {
    id: string
    reporter: string
    targetType: 'post' | 'profile' | 'comment'
    targetId: string
    owner: string
    reason: string
    details: string | null
    snapshot: Record<string, string | null>
    status: 'open' | 'hidden' | 'dismissed' | 'restored'
    at: number
  }
  const reports: FakeReport[] = []
  const ads = {
    next: null as Ad | null,
    calls: [] as Array<{ surface: string; postId?: string }>,
    events: [] as Array<{ id: string; kind: string }>,
    categories: [
      { slug: 'software_apps', label: 'Software & apps', chosen: false, excluded: false },
      { slug: 'travel', label: 'Travel & experiences', chosen: false, excluded: false },
    ] as AdCategory[],
    prefCalls: [] as Array<{ category: string; state: string }>,
    cleared: 0,
    exclusions: [] as AdExclusion[],
    admin: null as AdsAdmin | null,
    savedAdvertisers: [] as Array<Partial<Advertiser>>,
    savedCampaigns: [] as Array<Partial<Campaign>>,
    reviews: [] as Array<{ id: string; approve: boolean }>,
    statuses: [] as Array<{ id: string; status: string; reason?: string }>,
    report: null as CampaignReport | null,
    lifecycle: null as CampaignLifecycle[] | null,
  }
  const intel = {
    creator: null as CreatorInsights | null,
    contribution: null as ContributionInsights | null,
    overview: null as FounderOverview | null,
    program: null as FounderProgram | null,
    opens: [] as string[],
  }
  // Waitlist review and invitations (BL-009).
  const wl: WaitlistOverview = {
    applicants: [
      { waitlistId: 'w1', email: 'ava@example.test', joinedAt: '2026-11-20T00:00:00Z', verifiedAt: '2026-11-20T01:00:00Z', groups: ['supporter'], intent: 'discover',
        platform: null, audienceBand: null, introducedByCreator: false, source: 'site', fromCreatorLink: false, decision: 'pending', cohort: null, expiresAt: '2026-12-20T00:00:00Z' },
      { waitlistId: 'w2', email: 'ben@example.test', joinedAt: '2026-11-21T00:00:00Z', verifiedAt: '2026-11-21T01:00:00Z', groups: ['active_creator'], intent: 'create',
        platform: 'youtube', audienceBand: '1k_10k', introducedByCreator: true, source: null, fromCreatorLink: true, decision: 'pending', cohort: null, expiresAt: '2026-12-21T00:00:00Z' },
    ],
    invitations: { providerAccepted: 0, delivered: 0, awaitingConfirmation: 0, sending: 0, failed: 0, bounced: 0, complained: 0, replaced: 0,
      accepted: 0, onboarded: 0, expired: 0, open: 0, fromCreatorLinks: 0 },
    recent: [
      { id: 'inv-x', email: 'old@example.test', cohort: 'fan', createdAt: '2026-11-01T00:00:00Z', status: 'expired', replaceable: true, error: null },
    ],
    maySend: opts.waitlistMaySend ?? false,
    lastImportAt: null,
    pendingDeletions: 0,
    pendingOutcomes: 0,
  }
  // Unified onboarding, privacy requests and switches (20261211000000, 20261212000000).
  // Creator post labels (20270117000000): absent (null options) unless a test sets them.
  const labels = {
    options: null as PostLabelOptions | null,
    byPost: new Map<string, PostLabels>(),
    calls: [] as Array<{ id: string; labels: PostLabels }>,
  }
  const onb = {
    setup: { postingTopics: [] as string[], posts: 0, followers: 0, joinedThroughMyLink: 0 } as CreatorSetup | null,
    inviter: null as Inviter | null,
    topicCalls: [] as string[][],
    registration: {
      paused: true,
      totalCap: 200,
      dailyCap: 25,
      perReferrerDailyCap: 5,
      registeredTotal: 0,
      registeredToday: 0,
      externalAccessApproved: false,
      updatedAt: null,
    } as RegistrationSettings,
    registrationCalls: [] as Array<{ paused: boolean; reason: string }>,
    links: [] as InvitationLink[],
    advertising: { requests: [], campaigns: [] } as MyAdvertising,
    adRequests: [] as AdvertisingRequest[],
    report: null as CampaignReport | null,
    // visualFirst: Staging's state (SP-PRODUCT-007); the off state (Production today, founder decision B1) has its own tests.
    features: { ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true, followLists: true, visualFirst: true } as Features,
    switches: [
      { feature: 'ads', enabled: true, updatedAt: '2026-12-01T00:00:00Z' },
      { feature: 'sharing', enabled: true, updatedAt: '2026-12-01T00:00:00Z' },
      { feature: 'video_posts', enabled: false, updatedAt: '2026-12-01T00:00:00Z' },
    ] as FounderSwitches['switches'],
    switchCalls: [] as Array<{ feature: string; enabled: boolean; reason: string }>,
    requests: [] as FounderMemberRequest[],
    resolved: [] as Array<{ id: number; completed: boolean; note: string }>,
    deleted: [] as Array<{ id: number; username: string }>,
  }
  const governance = {
    blocks: [] as Array<{ id: string; username: string; displayName: string; blockedAt: string }>,
    blockCalls: [] as Array<{ id: string; block: boolean }>,
    standing: null as null | { standing: 'restricted' | 'suspended'; endsAt: string | null },
    notices: [] as MemberNotice[],
    appealed: [] as Array<{ noticeId: number; body: string }>,
    enforced: [] as Array<{
      memberId: string
      level: string
      reason: string
      reportId: string | null
      days: number | null
      immediate?: boolean
      note?: string
    }>,
    lifted: [] as number[],
    record: null as MemberRecord | null,
    appeals: [] as ModAppeal[],
    decided: [] as Array<{ id: string; reverse: boolean }>,
  }
  const modActions: Array<{ action: string; report: string; note: string | null }> = []
  const moderationPresent = opts.moderation !== 'absent'
  const isModerator = { value: opts.moderator ?? false }
  const requireModerator = () => {
    complete()
    if (!isModerator.value) throw new AppApiError('not_moderator')
  }
  const hiddenProfiles = new Set<string>()
  // Photo posts, with the database's and the function's rules.
  const photo = {
    on: opts.photos ?? false,
    uploads: new Map<string, { width: number; height: number; used: boolean }>(),
    calls: [] as string[],
    linkCalls: [] as string[][],
    links: (id: string): PhotoLinks | null => ({ feed: `https://pics.test/${id}-feed.jpg`, full: `https://pics.test/${id}.jpg` }),
    checks: [] as number[],
  }
  // Video posts (20261213000000), with the database's and the server's rules.
  const video = {
    on: opts.video ?? false,
    playback: true,
    tester: opts.tester ?? false,
    uploads: new Map<string, { purpose: string; bytes: number; stored: boolean; used: boolean; poster: boolean }>(),
    calls: [] as string[],
    /** What the server check finds (a test can make it refuse). */
    verify: null as null | AppApiError,
    tests: [] as Array<{ device: DeviceKind; passed: boolean; notes: string | null; at: string }>,
    capBytes: null as number | null,
  }
  // Progression (20261217000000): off unless a test turns it on.
  const progression = {
    my: { enabled: false } as MyProgress,
    goals: { catalogue: { creator: ['original_posts'], consumer: ['shares'] }, versions: [], qualified: { creator: 0, consumer: 0 } } as FounderGoals,
    setCalls: [] as Array<{ audience: string; targets: Record<string, number>; reason: string }>,
    settleCalls: [] as string[],
    queue: { members: [], holds: [], decisions: [] } as ProgressionQueue,
    decisions: [] as Array<{ memberId: string; decision: string; reason: string }>,
    actions: [] as Array<Record<string, unknown>>,
  }
  // Feedback, with the database's rules.
  const feedbackPresent = opts.feedback !== 'absent'
  const isFounder = { value: opts.founder ?? false }
  const feedback: Array<FeedbackItem & { requestId: string; notes: FeedbackEntry['notes']; history: FeedbackEntry['history'] }> = []
  const feedbackCalls: Array<{ category: string; feature: string; body: string; requestId: string }> = []
  const requireFounder = () => {
    complete()
    if (!isFounder.value) throw new AppApiError('not_founder')
  }
  // Profile pictures: id -> link. Uploads and removals are recorded.
  const pictures = new Map<string, string>()
  const pictureCalls: string[] = []
  const storage = { unused: 0, bytes: 0, plans: new Map<string, string>() }
  const shared = (id: string) => detailsOf(id).topics.filter((t) => detailsOf(meId).topics.includes(t)).length
  // Pilot membership (20261122000000): active unless a test says otherwise.
  const access: { status: 'active' | 'none' | 'revoked' | 'expired' | 'attestation_required'; expiresAt: string | null; registration?: RegistrationOutcome } = { status: 'active', expiresAt: null }
  // Pages on (time, id), newest first, like app_feed_page (20261130000000).
  const newestFirst = (a: { at: number; id: string }, b: { at: number; id: string }) => b.at - a.at || (b.id < a.id ? -1 : b.id > a.id ? 1 : 0)
  const afterCursor = (p: { at: number; id: string }, c?: { createdAt: string; id: string }) =>
    !c || p.at < Date.parse(c.createdAt) || (p.at === Date.parse(c.createdAt) && p.id < c.id)
  const maybeFail = (name: keyof AppApi) => {
    if (failures[name]) throw failures[name]
  }

  const api: AppApi = {
    async accessState() {
      maybeFail('accessState')
      return { status: access.status, expiresAt: access.expiresAt, ...(access.registration ? { registration: access.registration } : {}) }
    },
    async attestAdult() {
      maybeFail('attestAdult')
      if (access.status === 'attestation_required') access.status = 'active'
    },
    async myReferralCode() {
      maybeFail('myReferralCode')
      return '0123456789abcdef'
    },
    async ownProfile(): Promise<OwnProfile | null> {
      const u = users.get(meId)
      return u ? { id: u.id, createdAt: u.createdAt, username: u.username, displayName: u.displayName } : null
    },
    async saveProfile({ username, displayName }) {
      if ([...users.values()].some((u) => u.id !== meId && u.username === username)) throw new AppApiError('username_taken')
      const u = users.get(meId)!
      u.username = username
      u.displayName = displayName.trim()
    },
    async me() {
      const u = users.get(meId)!
      return {
        id: meId,
        username: u.username,
        displayName: u.displayName,
        complete: Boolean(u.username && u.displayName),
        followingCount: [...follows].filter((k) => k.startsWith(`${meId}>`)).length,
        followerCount: [...follows].filter((k) => k.endsWith(`>${meId}`)).length,
        cliqueCount: [...clique].filter((k) => k.startsWith(`${meId}>`)).length,
        postCount: posts.filter((p) => p.author === meId && !p.deleted).length,
      }
    },
    async feed(before, filter = 'all') {
      complete()
      return posts
        .filter(
          (p) =>
            !p.deleted &&
            !mutes.has(key(meId, p.author)) &&
            (filter === 'clique' ? clique.has(key(meId, p.author)) : p.author === meId || follows.has(key(meId, p.author))) &&
            afterCursor(p, before),
        )
        .sort(newestFirst)
        .slice(0, 20)
        .map(toP)
    },
    // 20261231700000 (Home, one entry per original post): not deployed in these tests unless a test overrides it.
    async homeFeed() {
      return null
    },
    // 20261231700000 (UX-44): Followers / Following, your own always; others' only while followListsPublic is on.
    async followList(id, kind, query, before) {
      complete()
      if (id !== meId && onb.features.followListsPublic !== true) throw new AppApiError('not_found')
      const q = (query ?? '').trim().toLowerCase()
      return [...follows]
        .map((k) => k.split('>'))
        .filter(([a, b]) => (kind === 'followers' ? b === id : a === id))
        .map(([a, b], i) => ({ other: kind === 'followers' ? a : b, at: new Date(Date.parse('2026-11-20T00:00:00Z') + (followedAt.get(key(a, b)) ?? i) * 60_000).toISOString() }))
        .filter(({ other }) => users.get(other)?.displayName && !governance.blocks.some((x) => x.id === other))
        .map(({ other, at }) => ({ ...summary(other), followedAt: at, followedByMe: follows.has(key(meId, other)) }))
        .filter((r) => !q || r.username.toLowerCase().includes(q) || r.displayName.toLowerCase().includes(q))
        .filter((r) => !before || r.followedAt < before)
        .sort((x, y) => y.followedAt.localeCompare(x.followedAt) || (y.id < x.id ? -1 : 1))
        .slice(0, 30)
    },
    async member(username) {
      complete()
      const u = [...users.values()].find((x) => x.username === username && x.displayName)
      if (!u || governance.blocks.some((b) => b.id === u.id)) return null
      return {
        ...summary(u.id),
        postCount: posts.filter((p) => p.author === u.id && !p.deleted).length,
        followerCount: [...follows].filter((k) => k.endsWith(`>${u.id}`)).length,
        followingCount: [...follows].filter((k) => k.startsWith(`${u.id}>`)).length,
        followedByMe: follows.has(key(meId, u.id)),
        inMyClique: clique.has(key(meId, u.id)),
        isMe: u.id === meId,
        cliqueCount: [...clique].filter((k) => k.endsWith(`>${u.id}`)).length,
        activeSupporterCount: 0,
        iAmActiveSupporter: false,
        mutedByMe: mutes.has(key(meId, u.id)),
      }
    },
    async memberPosts(id, before) {
      complete()
      return posts
        .filter((p) => !p.deleted && p.author === id && afterCursor(p, before))
        .sort(newestFirst)
        .map(toP)
    },
    async post(id) {
      complete()
      const p = posts.find((x) => x.id === id && !x.deleted)
      return p ? toP(p) : null
    },
    async comments(postId): Promise<Comment[]> {
      complete()
      return comments
        .filter((c) => c.post === postId && !c.deleted)
        .map((c) => ({ id: c.id, postId, author: summary(c.author), body: c.body, createdAt: new Date(c.at).toISOString(), isMine: c.author === meId }))
    },
    async discover(query, topic) {
      complete()
      const q = (query ?? '').trim().toLowerCase()
      const withDetails = detailsMode !== 'absent'
      return [...users.values()]
        .filter((u) => u.id !== meId && u.username && u.displayName && (!q || u.username.includes(q) || u.displayName.toLowerCase().includes(q)))
        .filter((u) => !withDetails || !topic || detailsOf(u.id).topics.includes(topic))
        .map((u) => ({
          ...summary(u.id),
          postCount: posts.filter((p) => p.author === u.id && !p.deleted).length,
          followerCount: [...follows].filter((k) => k.endsWith(`>${u.id}`)).length,
          followedByMe: follows.has(key(meId, u.id)),
          inMyClique: clique.has(key(meId, u.id)),
          ...(withDetails ? { details: detailsOf(u.id), sharedTopics: shared(u.id) } : {}),
        }))
        .sort((a, b) => (b.sharedTopics ?? 0) - (a.sharedTopics ?? 0))
    },
    async topics() {
      if (detailsMode === 'absent') return null
      complete()
      return topicList
    },
    async myDetails() {
      if (detailsMode === 'absent') return null
      complete()
      return details.get(meId) ?? { identity: null, bio: null, followReason: null, topics: [], onboarded: false }
    },
    async saveDetails(d) {
      if (detailsMode === 'absent') throw new AppApiError('not_available')
      complete()
      maybeFail('saveDetails')
      if ((d.bio ?? '').trim().length > 160) throw new AppApiError('bio_too_long')
      if (d.topics.length > 5) throw new AppApiError('too_many_topics')
      savedDetails.push({ ...d, topics: [...d.topics] })
      details.set(meId, {
        identity: d.identity,
        bio: d.bio?.trim() || null,
        followReason: d.followReason?.trim() || null,
        topics: [...new Set(d.topics)],
        onboarded: true,
      })
    },
    async memberDetails(id) {
      if (detailsMode === 'absent') return null
      complete()
      return users.get(id)?.displayName ? detailsOf(id) : null
    },
    async myWebsite() {
      complete()
      return websites.get(meId) ?? null
    },
    async setMyWebsite(url) {
      complete()
      const n = normalizeWebsite(url)
      if ('error' in n) throw new AppApiError('website_invalid')
      if (n.url) websites.set(meId, n.url)
      else websites.delete(meId)
      return n.url
    },
    async memberWebsite(id) {
      complete()
      return websites.get(id) ?? null
    },
    async photoStatus() {
      complete()
      return photo.on
    },
    async uploadPhoto(jpeg) {
      photo.calls.push('upload')
      maybeFail('uploadPhoto')
      if (!photo.on) throw new AppApiError('photos_unavailable')
      if (jpeg.type !== 'image/jpeg') throw new AppApiError('photo_not_usable')
      const id = `u${++n}`
      photo.uploads.set(id, { width: 1600, height: 1067, used: false })
      return { uploadId: id, width: 1600, height: 1067 }
    },
    async createPhotoPost(body, requestId, uploadId, description) {
      photo.calls.push(`publish:${uploadId}:${requestId}`)
      maybeFail('createPhotoPost')
      complete()
      const prior = requests.get(requestId)
      if (prior) return prior.id
      const u = photo.uploads.get(uploadId)
      if (!u || u.used) throw new AppApiError('upload_not_ready')
      if ([...body.trim()].length > 2000) throw new AppApiError('too_long')
      u.used = true
      const id = `p${String(++n).padStart(3, '0')}`
      posts.push({
        id,
        author: meId,
        body: body.trim(),
        at: (clock += 1000),
        deleted: false,
        media: { kind: 'photo', width: u.width, height: u.height, description: description?.trim() || null },
      })
      requests.set(requestId, { id, body: body.trim() })
      return id
    },
    async photoLinks(ids) {
      photo.linkCalls.push([...ids])
      const out: Record<string, PhotoLinks> = {}
      for (const id of ids) {
        const p = posts.find((x) => x.id === id && !x.deleted && x.media)
        const l = p ? photo.links(id) : null
        if (l) out[id] = l
      }
      return out
    },
    async requestPhotoCleanup() {
      photo.calls.push('cleanup')
    },
    async modReportPhoto(reportId) {
      requireModerator()
      const r = reports.find((x) => x.id === reportId)
      return r?.snapshot.media_full_path ? { feed: 'https://pics.test/reported-feed.jpg', full: 'https://pics.test/reported.jpg', description: null } : null
    },
    async mediaStatus() {
      requireModerator()
      return {
        photosEnabled: photo.on,
        capBytes: 1_000_000_000,
        usedBytes: 52_428_800,
        photoPosts: posts.filter((p) => p.media && !p.deleted).length,
        queued: 2,
        oldestQueuedAt: null,
        failing: 1,
        gaveUp: 0,
        held: 1,
        heldOpenOver30Days: 1,
        lastScheduledAt: new Date(Date.now() - 3 * 3600_000).toISOString(),
        lastRunAt: null,
        lastRunFailed: false,
        egressReviewGb: 10,
        egressPauseGb: 20,
        checks: [],
      }
    },
    async modMediaDrain() {
      requireModerator()
      photo.calls.push('mod-drain')
      return { deleted: 2, failed: 0 }
    },
    async runPhotoCheck(seed) {
      if (!isFounder.value) throw new AppApiError('not_founder')
      photo.checks.push(seed)
      return { ms: 600 + seed, ok: true }
    },
    async videoStatus() {
      complete()
      return {
        enabled: video.on,
        canTest: video.tester || isFounder.value,
        maxSeconds: 300,
        maxBytes: 115343360,
        maxSourceBytes: 2147483648,
        dailyLimit: 5,
        postedToday: posts.filter((x) => x.author === meId && x.media?.kind === 'video').length,
        memberCapBytes: 1073741824,
        memberUsedBytes: 0,
      }
    },
    async beginVideoUpload(bytes, durationMs, purpose) {
      video.calls.push(`begin:${purpose}`)
      maybeFail('beginVideoUpload')
      if (purpose === 'post' && !video.on) throw new AppApiError('videos_unavailable')
      if (purpose === 'device_test' && !(video.tester || isFounder.value)) throw new AppApiError('not_tester')
      if (bytes > 115343360) throw new AppApiError('video_too_large')
      if (durationMs > 300000) throw new AppApiError('video_too_long')
      const id = `v${++n}`
      video.uploads.set(id, { purpose, bytes, stored: false, used: false, poster: false })
      return { uploadId: id, bucket: 'post-videos', path: `${meId}/${id}.mp4`, token: 'signed-token', chunkBytes: 6 * 1024 * 1024 }
    },
    async uploadVideoFile(ticket, _file, onProgress) {
      video.calls.push(`upload:${ticket.uploadId}`)
      maybeFail('uploadVideoFile')
      onProgress(0.5)
      onProgress(1)
    },
    async verifyVideo(uploadId) {
      video.calls.push(`verify:${uploadId}`)
      const u = video.uploads.get(uploadId)
      if (!u) throw new AppApiError('not_found')
      if (video.verify) throw video.verify
      u.stored = true
      return { width: 1280, height: 720, durationMs: 20000, bytes: u.bytes }
    },
    async uploadVideoPoster(uploadId) {
      video.calls.push(`poster:${uploadId}`)
      const u = video.uploads.get(uploadId)
      if (u) u.poster = true
    },
    async createVideoPost(body, requestId, uploadId) {
      video.calls.push(`publish:${uploadId}:${requestId}`)
      maybeFail('createVideoPost')
      complete()
      const prior = requests.get(requestId)
      if (prior) return prior.id
      if (!video.on) throw new AppApiError('videos_unavailable')
      const u = video.uploads.get(uploadId)
      if (!u || !u.stored || u.used || u.purpose !== 'post') throw new AppApiError('upload_not_ready')
      u.used = true
      const id = `p${String(++n).padStart(3, '0')}`
      posts.push({
        id,
        author: meId,
        body: body.trim(),
        at: (clock += 1000),
        deleted: false,
        media: { kind: 'video', width: 1280, height: 720, description: null, durationMs: 20000, poster: u.poster },
      })
      requests.set(requestId, { id, body: body.trim() })
      return id
    },
    async videoLinks(ids) {
      video.calls.push(`links:${ids.join(',')}`)
      const out: Record<string, VideoLinks> = {}
      // Playback has its own switch: pausing uploads never hides published videos.
      if (!video.playback) return out
      for (const id of ids) {
        const p = posts.find((x) => x.id === id && !x.deleted && x.media?.kind === 'video')
        if (p) out[id] = { src: `https://videos.test/${id}.mp4`, poster: p.media?.kind === 'video' && p.media.poster ? `https://videos.test/${id}-poster.jpg` : null }
      }
      return out
    },
    async videoTestLink(uploadId) {
      const u = video.uploads.get(uploadId)
      if (!u || u.purpose !== 'device_test' || !u.stored) throw new AppApiError('not_found')
      return { src: `https://videos.test/${uploadId}.mp4`, poster: null }
    },
    async modReportVideo(reportId) {
      requireModerator()
      const r = reports.find((x) => x.id === reportId)
      return r?.snapshot.media_kind === 'video' ? { src: 'https://videos.test/reported.mp4', poster: null } : null
    },
    async founderVideoStatus() {
      requireFounder()
      const latest: Partial<Record<DeviceKind, { device: DeviceKind; passed: boolean; notes: string | null; at: string }>> = {}
      for (const t of video.tests) latest[t.device] = t
      // Since 20261220000000 (the founder's release decision) only the cap gates video; device tests are diagnostic.
      const ready = video.capBytes !== null
      return {
        enabled: video.on,
        playbackEnabled: video.playback,
        delivery7d: { links: 3, videoBytes: 30000000 },
        delivery30d: { links: 9, videoBytes: 90000000 },
        ready,
        capBytes: video.capBytes,
        usedBytes: 0,
        videoPosts: 0,
        testUploads24h: 0,
        latest,
        recent: [...video.tests].reverse(),
      }
    },
    async founderVideoEmergencyStop(reason) {
      requireFounder()
      if (reason.trim().length < 3) throw new AppApiError('reason_required')
      video.on = false
      video.playback = false
    },
    async founderRecordDeviceTest(device, passed, notes) {
      requireFounder()
      video.tests.push({ device, passed, notes: notes.trim() || null, at: new Date((clock += 1000)).toISOString() })
    },
    async founderSetVideoCap(gb) {
      requireFounder()
      if (!Number.isInteger(gb) || gb < 1 || gb > 1000) throw new AppApiError('invalid_request')
      video.capBytes = gb * 1073741824
    },
    async feedbackAccess() {
      if (!feedbackPresent) return { available: false, founder: false }
      complete()
      return { available: true, founder: isFounder.value }
    },
    async sendFeedback(input, requestId) {
      feedbackCalls.push({ ...input, requestId })
      maybeFail('sendFeedback')
      if (!feedbackPresent) throw new AppApiError('not_available')
      complete()
      const body = input.body.trim()
      if (!['problem', 'improvement', 'praise'].includes(input.category)) throw new AppApiError('invalid_category')
      if ([...body].length < 10) throw new AppApiError('feedback_too_short')
      if ([...body].length > 1000) throw new AppApiError('too_long')
      const same = feedback.find((f) => f.requestId === requestId)
      if (same) return same.id
      if (feedback.filter((f) => f.submitterUsername === users.get(meId)!.username).length >= 3) throw new AppApiError('rate_limited')
      clock += 1000
      const at = new Date(clock).toISOString()
      const u = users.get(meId)!
      const id = `fb${++n}`
      feedback.unshift({
        id,
        category: input.category,
        feature: input.feature,
        body,
        status: 'new',
        cohort: 'tester',
        submitterUsername: u.username,
        submitterName: u.displayName,
        noteCount: 0,
        createdAt: at,
        updatedAt: at,
        requestId,
        notes: [],
        history: [],
      })
      return id
    },
    async feedbackInbox(filters) {
      requireFounder()
      return feedback
        .filter(
          (f) =>
            (!filters.category || f.category === filters.category) &&
            (!filters.status || f.status === filters.status) &&
            (!filters.cohort || f.cohort === filters.cohort),
        )
        .map(({ requestId: _r, notes, history: _h, ...f }) => ({ ...f, noteCount: notes.length }))
    },
    async feedbackEntry(id) {
      requireFounder()
      const f = feedback.find((x) => x.id === id)
      if (!f) return null
      const { requestId: _r, noteCount: _n, ...rest } = f
      return { ...rest, notes: [...f.notes], history: [...f.history] }
    },
    async setFeedbackStatus(id, status) {
      requireFounder()
      const f = feedback.find((x) => x.id === id)
      if (!f) throw new AppApiError('not_found')
      if (f.status === status) return
      f.history.push({ action: 'status_changed', from: f.status, to: status, by: 'Mia', at: new Date(clock).toISOString() })
      f.status = status
    },
    async addFeedbackNote(id, note) {
      requireFounder()
      const f = feedback.find((x) => x.id === id)
      if (!f) throw new AppApiError('not_found')
      if (!note.trim()) throw new AppApiError('note_required')
      f.notes.push({ body: note.trim(), author: 'Mia', createdAt: new Date(clock).toISOString() })
      f.history.push({ action: 'note_added', from: null, to: null, by: 'Mia', at: new Date(clock).toISOString() })
    },
    async moderationAccess() {
      if (!moderationPresent) return { available: false, moderator: false }
      complete()
      return { available: true, moderator: isModerator.value }
    },
    async report(targetType, targetId, reason, details) {
      if (!moderationPresent) throw new AppApiError('not_available')
      complete()
      maybeFail('report')
      let owner: string
      let snapshot: Record<string, string | null>
      if (targetType === 'post') {
        const p = posts.find((x) => x.id === targetId && !x.deleted)
        if (!p) throw new AppApiError('not_found')
        owner = p.author
        snapshot = { body: p.body, author_username: users.get(p.author)!.username, author_display_name: users.get(p.author)!.displayName }
      } else if (targetType === 'comment') {
        const c = comments.find((x) => x.id === targetId && !x.deleted)
        if (!c) throw new AppApiError('not_found')
        owner = c.author
        snapshot = { body: c.body, author_username: users.get(c.author)!.username, author_display_name: users.get(c.author)!.displayName }
      } else {
        const u = users.get(targetId)
        if (!u?.displayName) throw new AppApiError('not_found')
        owner = targetId
        snapshot = { username: u.username, display_name: u.displayName, bio: detailsOf(targetId).bio, follow_reason: detailsOf(targetId).followReason }
      }
      if (owner === meId) throw new AppApiError('cannot_report_self')
      if (reports.some((r) => r.reporter === meId && r.targetType === targetType && r.targetId === targetId && r.status === 'open'))
        throw new AppApiError('already_reported')
      reports.push({
        id: `r${reports.length + 1}`,
        reporter: meId,
        targetType,
        targetId,
        owner,
        reason,
        details: details?.trim() || null,
        snapshot,
        status: 'open',
        at: (clock += 1000),
      })
    },
    async modQueue(status) {
      requireModerator()
      const priority = (r: FakeReport) => (r.reason === 'violence' || r.reason === 'self_harm' ? 1 : 0)
      return reports
        .filter((r) => (status === 'open' ? r.status === 'open' : r.status !== 'open'))
        .sort((a, b) => priority(b) - priority(a) || a.at - b.at)
        .map((r) => ({
          id: r.id,
          targetType: r.targetType,
          targetId: r.targetId,
          reason: r.reason as never,
          priority: priority(r) === 1,
          hasDetails: r.details !== null,
          excerpt: r.snapshot.body ?? r.snapshot.bio ?? r.snapshot.display_name ?? '',
          targetUsername: r.snapshot.author_username ?? r.snapshot.username ?? null,
          openReportsForTarget: reports.filter((o) => o.targetId === r.targetId && o.status === 'open').length,
          status: r.status,
          createdAt: new Date(r.at).toISOString(),
          resolvedAt: r.status === 'open' ? null : new Date(r.at).toISOString(),
        }))
    },
    async modReport(id) {
      requireModerator()
      const r = reports.find((x) => x.id === id)
      if (!r) return null
      const p = r.targetType === 'post' ? posts.find((x) => x.id === r.targetId) : undefined
      const targetState =
        r.targetType === 'post'
          ? !p
            ? 'gone'
            : p.hidden
              ? 'hidden'
              : p.deleted
                ? 'deleted_by_author'
                : 'live'
          : hiddenProfiles.has(r.targetId)
            ? 'hidden'
            : 'live'
      return {
        id: r.id,
        targetType: r.targetType,
        targetId: r.targetId,
        reason: r.reason as never,
        priority: r.reason === 'violence' || r.reason === 'self_harm',
        details: r.details,
        snapshot: r.snapshot,
        status: r.status,
        createdAt: new Date(r.at).toISOString(),
        resolvedAt: null,
        dataPurged: false,
        targetState,
        currentBody: p && !p.deleted ? p.body : null,
        openReportsForTarget: reports.filter((o) => o.targetId === r.targetId && o.status === 'open').length,
        targetOwnerId: r.owner,
      }
    },
    async modHide(id, note) {
      requireModerator()
      const r = reports.find((x) => x.id === id)
      if (!r) throw new AppApiError('not_found')
      if (r.targetType === 'post') {
        const p = posts.find((x) => x.id === r.targetId && !x.deleted)
        if (!p) throw new AppApiError('not_live')
        p.deleted = true
        p.hidden = true
      } else {
        if (hiddenProfiles.has(r.targetId)) throw new AppApiError('not_live')
        hiddenProfiles.add(r.targetId)
      }
      for (const o of reports) if (o.targetId === r.targetId && o.status === 'open') o.status = 'hidden'
      modActions.push({ action: 'hide', report: id, note: note?.trim() || null })
    },
    async modRestore(id, note) {
      requireModerator()
      const r = reports.find((x) => x.id === id)!
      if (r.targetType === 'post') {
        const p = posts.find((x) => x.id === r.targetId && x.hidden)
        if (!p) throw new AppApiError('not_hidden')
        p.deleted = false
        p.hidden = false
      } else if (!hiddenProfiles.delete(r.targetId)) throw new AppApiError('not_hidden')
      for (const o of reports) if (o.targetId === r.targetId && (o.status === 'open' || o.status === 'hidden')) o.status = 'restored'
      modActions.push({ action: 'restore', report: id, note: note?.trim() || null })
    },
    async modDismiss(id, note) {
      requireModerator()
      const r = reports.find((x) => x.id === id)!
      if (r.status !== 'open') throw new AppApiError('not_open')
      for (const o of reports) if (o.targetId === r.targetId && o.status === 'open') o.status = 'dismissed'
      modActions.push({ action: 'dismiss', report: id, note: note?.trim() || null })
    },
    async avatarLinks(ids) {
      maybeFail('avatarLinks')
      return Object.fromEntries(
        ids.filter((id) => pictures.has(id) && users.get(id)?.displayName).map((id) => [id, { url: pictures.get(id)!, updatedAt: null }]),
      )
    },
    async uploadAvatar(jpeg) {
      complete()
      maybeFail('uploadAvatar')
      pictureCalls.push(`upload:${jpeg.type}`)
      pictures.set(meId, `https://pics.test/${meId}-${pictureCalls.length}.jpg`)
    },
    async removeAvatar() {
      complete()
      maybeFail('removeAvatar')
      pictureCalls.push('remove')
      pictures.delete(meId)
    },
    async modStoragePreview() {
      requireModerator()
      const planId = `plan-${storage.plans.size + 1}`
      const phrase = `DELETE ${storage.unused} FILES`
      storage.plans.set(planId, phrase)
      return { planId, fileCount: storage.unused, totalBytes: storage.bytes, confirmPhrase: phrase, expiresAt: '2026-11-20T00:15:00Z' }
    },
    async modStorageCleanup(planId, confirm) {
      requireModerator()
      if (storage.plans.get(planId) !== confirm) throw new AppApiError('confirmation_mismatch')
      storage.plans.delete(planId)
      const deleted = storage.unused
      storage.unused = 0
      return { deleted, confirmed: deleted }
    },
    async suggested() {
      if (detailsMode === 'absent') return []
      complete()
      return (await api.discover())
        .filter((m) => !m.followedByMe)
        .sort((a, b) => (b.sharedTopics ?? 0) - (a.sharedTopics ?? 0))
        .slice(0, 10)
    },
    async following() {
      complete()
      return [...follows]
        .filter((k) => k.startsWith(`${meId}>`))
        .map((k) => k.split('>')[1])
        .map((id) => ({
          ...summary(id),
          followedAt: '2026-11-17T11:00:00Z',
          inMyClique: clique.has(key(meId, id)),
          cliqueAddedAt: clique.has(key(meId, id)) ? '2026-11-17T11:30:00Z' : null,
        }))
    },
    async createPost(body, requestId) {
      complete()
      const b = body.trim()
      // Like the server: a repeated request id returns the post it already made.
      const seen = requestId ? requests.get(`post:${requestId}`) : undefined
      if (seen) {
        if (seen.body !== b) throw new AppApiError('request_reused')
        return seen.id
      }
      if (!b) throw new AppApiError('empty')
      const id = `p${++n}`
      posts.push({ id, author: meId, body: b, at: (clock += 1000), deleted: false })
      if (requestId) requests.set(`post:${requestId}`, { id, body: b })
      return id
    },
    async deletePost(id) {
      const p = posts.find((x) => x.id === id && !x.deleted && x.author === meId)
      if (!p) throw new AppApiError('not_found')
      p.deleted = true
    },
    async follow(id, source) {
      if (id === meId) throw new AppApiError('cannot_follow_self')
      if (!follows.has(key(meId, id))) {
        followedAt.set(key(meId, id), (clock += 1))
        followSources.set(key(meId, id), source)
        mutes.delete(key(meId, id))
      }
      follows.add(key(meId, id))
    },
    async mute(id) {
      maybeFail('mute')
      if (!follows.has(key(meId, id))) throw new AppApiError('not_following')
      mutes.add(key(meId, id))
    },
    async unmute(id) {
      mutes.delete(key(meId, id))
    },
    // Like app_home_priority: unseen Clique posts of the last 7 days, newest first, at most 10.
    async homePriority() {
      complete()
      return posts
        .filter(
          (p) =>
            !p.deleted &&
            clique.has(key(meId, p.author)) &&
            !mutes.has(key(meId, p.author)) &&
            !views.has(key(meId, p.id)) &&
            p.at >= (followedAt.get(key(meId, p.author)) ?? 0) &&
            p.at >= clock - 7 * 86400000,
        )
        .sort(newestFirst)
        .slice(0, 10)
        .map(toP)
    },
    async relationships() {
      complete()
      return (await api.following()).map((f) => ({
        ...f,
        activeSupporter: false,
        muted: mutes.has(key(meId, f.id)),
        supportChoice: (supportIntents.get(key(meId, f.id)) ?? null) as 'usd_3' | 'usd_5' | 'usd_10' | 'not_sure' | null,
        latestPostAt: null,
      }))
    },
    async audience() {
      complete()
      const mine = [...supportIntents].filter(([k]) => k.endsWith(`>${meId}`))
      return {
        followerCount: [...follows].filter((k) => k.endsWith(`>${meId}`)).length,
        cliqueCount: [...clique].filter((k) => k.endsWith(`>${meId}`)).length,
        activeSupporterCount: 0,
        newFollowers7d: [...follows].filter((k) => k.endsWith(`>${meId}`)).length,
        newFollowersPrev7d: 0,
        followSources: {},
        supportIntentCount: mine.length,
        supportByChoice: Object.fromEntries(mine.map(([, c]) => [c, mine.filter(([, x]) => x === c).length])),
        posts28d: posts.filter((p) => p.author === meId && !p.deleted).length,
      }
    },
    async supportIntent(id) {
      complete()
      return (supportIntents.get(key(meId, id)) ?? null) as 'usd_3' | 'usd_5' | 'usd_10' | 'not_sure' | null
    },
    async postMeta(ids) {
      complete()
      const out: Record<
        string,
        { topic: string | null; topicLabel: string | null; editedAt: string | null; savedByMe: boolean; repostCount: number; repostedByMe: boolean }
      > = {}
      for (const id of ids) {
        const p = posts.find((x) => x.id === id && !x.deleted)
        if (!p) continue
        const t = postTopics.get(id) ?? null
        out[id] = {
          topic: t,
          topicLabel: t ? (topicList.find((x) => x.slug === t)?.label ?? t) : null,
          editedAt: edits.get(id)?.[0]?.editedAt ?? null,
          savedByMe: saves.has(key(meId, id)),
          repostCount: [...reposts].filter((k) => k.endsWith(`>${id}`)).length,
          repostedByMe: reposts.has(key(meId, id)),
        }
      }
      return out
    },
    async postLabelOptions() {
      return labels.options
    },
    async postCreatorLabels(id) {
      if (!labels.options) return null
      const p = posts.find((x) => x.id === id && !x.deleted && x.author === meId)
      return p ? (labels.byPost.get(id) ?? { subject: null, topics: [], purpose: null }) : null
    },
    async setPostLabels(id, l) {
      if (!labels.options) throw new AppApiError('not_available')
      const p = posts.find((x) => x.id === id && !x.deleted && x.author === meId)
      if (!p) throw new AppApiError('not_found')
      if (l.topics.length > 2) throw new AppApiError('too_many_post_topics')
      const slug = labels.options.subjects.find((x) => x.id === l.subject)?.legacySlug ?? null
      if (l.subject && postTopics.has(id) && postTopics.get(id) !== slug) throw new AppApiError('subject_mismatch')
      labels.calls.push({ id, labels: l })
      labels.byPost.set(id, l)
      return l
    },
    async setPostTopic(id, topic) {
      const p = posts.find((x) => x.id === id && !x.deleted && x.author === meId)
      if (!p || postTopics.has(id)) throw new AppApiError('not_found')
      if (!topicList.some((t) => t.slug === topic)) throw new AppApiError('unknown_topic')
      postTopics.set(id, topic)
    },
    async editPost(id, body, topic) {
      maybeFail('editPost')
      const p = posts.find((x) => x.id === id && !x.deleted && x.author === meId)
      if (!p) throw new AppApiError('not_found')
      const b = body.trim()
      if (!b && !p.media) throw new AppApiError('empty')
      if (b === p.body && (topic ?? null) === (postTopics.get(id) ?? null)) return
      edits.set(id, [
        { previousBody: p.body, previousTopic: postTopics.get(id) ?? null, editedAt: new Date((clock += 1000)).toISOString() },
        ...(edits.get(id) ?? []),
      ])
      p.body = b
      if (topic) postTopics.set(id, topic)
      else postTopics.delete(id)
    },
    async postEdits(id) {
      return edits.get(id) ?? []
    },
    async save(id) {
      maybeFail('save')
      live(id)
      if (!saves.has(key(meId, id))) saves.set(key(meId, id), (clock += 1000))
    },
    async unsave(id) {
      saves.delete(key(meId, id))
    },
    async savedPosts(before) {
      complete()
      return [...saves]
        .filter(([k]) => k.startsWith(`${meId}>`))
        .map(([k, at]) => ({ p: posts.find((x) => x.id === k.split('>')[1] && !x.deleted), at }))
        .filter((x): x is { p: (typeof posts)[number]; at: number } => !!x.p)
        .sort((a, b) => b.at - a.at)
        .filter((x) => !before || x.at < Date.parse(before.createdAt))
        .map((x) => ({ ...toP(x.p), activityAt: new Date(x.at).toISOString() }))
    },
    // Discovery (20261203000000), with the database's rules.
    async discoverPosts(topic) {
      complete()
      const mineT = detailsOf(meId).topics
      const perAuthor = new Map<string, number>()
      return posts
        .filter((p) => !p.deleted && p.author !== meId && !follows.has(key(meId, p.author)) && !mutes.has(key(meId, p.author)))
        .filter((p) => {
          const t = postTopics.get(p.id)
          return !!t && (topic ? t === topic : mineT.length === 0 || mineT.includes(t))
        })
        .sort(newestFirst)
        .filter((p) => {
          const n = (perAuthor.get(p.author) ?? 0) + 1
          perAuthor.set(p.author, n)
          return n <= 2
        })
        .map((p) => {
          const label = topicList.find((t) => t.slug === postTopics.get(p.id))?.label ?? ''
          return {
            ...toP(p),
            reason: topic
              ? `In ${label}, the topic you chose`
              : mineT.length > 0
                ? `Because you're interested in ${label}`
                : `New in ${label}. Choose interests to tailor this`,
          }
        })
    },
    async searchPosts(q) {
      complete()
      if (q.trim().length < 2) throw new AppApiError('invalid_query')
      const w = q.trim().toLowerCase()
      return posts
        .filter((p) => !p.deleted && !mutes.has(key(meId, p.author)))
        .filter(
          (p) =>
            p.body.toLowerCase().includes(w) ||
            (topicList
              .find((t) => t.slug === postTopics.get(p.id))
              ?.label.toLowerCase()
              .includes(w) ??
              false),
        )
        .sort(newestFirst)
        // As app_search_posts: each post with its topic.
        .map((p) => ({ ...toP(p), ...(postTopics.get(p.id) ? { topic: postTopics.get(p.id) } : {}) }))
    },
    async recordShare(id, channel) {
      shares.push({ id, channel })
    },
    async noteSearch(surface, hadResults, topic) {
      searchNotes.push({ surface, hadResults, topic: topic ?? null })
    },
    async noteSearchSelection(surface, topic) {
      searchNotes.push({ surface, selected: true, topic: topic ?? null })
    },
    async creatorInsights() {
      return intel.creator
    },
    async myContributionInsights() {
      return intel.contribution
    },
    async founderOverview() {
      if (!isFounder.value) throw new AppApiError('not_founder')
      return intel.overview
    },
    async founderProgram() {
      if (!isFounder.value) throw new AppApiError('not_founder')
      return intel.program
    },
    async noteOpen(postId) {
      intel.opens.push(postId)
    },
    async myCreatorSetup() {
      complete()
      return onb.setup
    },
    async setCreatorTopics(t) {
      complete()
      if (t.length > 3) throw new AppApiError('too_many_posting_topics')
      onb.topicCalls.push(t)
      if (onb.setup) onb.setup = { ...onb.setup, postingTopics: [...new Set(t)] }
      return [...new Set(t)]
    },
    async memberCreatorTopics() {
      return []
    },
    async myInviter() {
      complete()
      return onb.inviter
    },
    async founderRegistration() {
      requireFounder()
      return onb.registration
    },
    async founderSetRegistration(x, reason) {
      requireFounder()
      onb.registrationCalls.push({ paused: x.paused, reason })
      onb.registration = { ...onb.registration, ...x }
    },
    async founderCreateInvitationLink(maxUses, days, creatorUsername) {
      requireFounder()
      const code = `${onb.links.length + 1}`.padStart(16, 'a')
      onb.links.unshift({
        code,
        creatorUsername: creatorUsername?.trim() || null,
        cohort: 'fan',
        uses: 0,
        maxUses,
        expiresAt: new Date(Date.now() + days * 86400000).toISOString(),
        revokedAt: null,
        createdAt: new Date().toISOString(),
        registered: 0,
      })
      return code
    },
    async founderInvitationLinks() {
      requireFounder()
      return onb.links
    },
    async founderRevokeInvitationLink(code) {
      requireFounder()
      onb.links = onb.links.map((l) => (l.code === code ? { ...l, revokedAt: new Date().toISOString() } : l))
    },
    async founderWaitlist() {
      requireFounder()
      return { ...wl, applicants: wl.applicants.map((a) => ({ ...a })) }
    },
    async founderWaitlistDecide(ids, decision, cohort) {
      requireFounder()
      if (decision === 'approved' && !cohort) throw new AppApiError('invalid_cohort')
      let n = 0
      wl.applicants = wl.applicants.map((a) => (ids.includes(a.waitlistId) ? (n++, { ...a, decision, cohort: decision === 'approved' ? cohort ?? null : null }) : a))
      return n
    },
    async founderWaitlistForget(id) {
      requireFounder()
      wl.applicants = wl.applicants.filter((a) => a.waitlistId !== id)
      wl.pendingDeletions += 1
    },
    async founderWaitlistForgetEmail(email) {
      requireFounder()
      const before = wl.applicants.length
      wl.applicants = wl.applicants.filter((a) => a.email !== email.trim().toLowerCase())
      return { status: 'deleted', removed_here: before - wl.applicants.length, waitlist_deleted: 1 }
    },
    async founderWaitlistImport() {
      requireFounder()
      return { status: 'imported', imported: 0, skipped: 0 }
    },
    async founderWaitlistRecruitment() {
      requireFounder()
      return { status: 'read', details_requested: 0, details_stored: 0, summary_stored: 1 }
    },
    async founderWaitlistSend() {
      requireFounder()
      if (!wl.maySend) return { status: 'closed', sent: 0 }
      const sent = wl.applicants.filter((a) => a.decision === 'approved').length
      wl.applicants = wl.applicants.filter((a) => a.decision !== 'approved')
      wl.invitations = { ...wl.invitations, providerAccepted: wl.invitations.providerAccepted + sent, awaitingConfirmation: wl.invitations.awaitingConfirmation + sent, open: wl.invitations.open + sent }
      return { status: 'sent', sent }
    },
    // SP-PRODUCT-005A invitation waves (20270129700000): absent in these journeys, so the panel keeps its single send
    // (src/app/waitlistWaves.test.tsx covers the waves).
    founderWaitlistWaves: async () => null,
    async founderWaitlistWave() {
      throw new AppApiError('not_available')
    },
    async founderWaitlistReplace(id) {
      requireFounder()
      wl.recent = wl.recent.map((r) => (r.id === id ? { ...r, status: 'replaced', replaceable: false } : r))
      return { status: 'replaced', sent: 1, failed: 0 }
    },
    // The official account (20261225000000): not set up in these journeys
    // (src/app/official.test.tsx covers it).
    officialAccount: async () => null,
    // Sample creators (20270121000000): none in these journeys (src/app/sampleCreators.test.tsx covers them).
    sampleCreators: async () => [],
    officialFeed: async () => [],
    dismissOfficial: async () => undefined,
    founderOfficial: async () => null,
    founderOfficialAudienceCount: async () => 0,
    founderOfficialPublish: async () => {
      throw new AppApiError('official_not_set_up')
    },
    founderOfficialEdit: async () => undefined,
    founderOfficialWithdraw: async () => undefined,
    async requestAdvertising(r) {
      complete()
      if (onb.advertising.requests.some((x) => x.status === 'pending')) throw new AppApiError('request_pending')
      onb.adRequests.push(r)
      const id = `req-${onb.adRequests.length}`
      onb.advertising = {
        ...onb.advertising,
        requests: [
          { id, name: r.name, status: 'pending', reviewNote: null, objective: r.objective, requestedAt: new Date().toISOString() },
          ...onb.advertising.requests,
        ],
      }
      return id
    },
    async myAdvertising() {
      complete()
      return onb.advertising
    },
    async myCampaignReport() {
      if (!onb.report) throw new AppApiError('not_found')
      return onb.report
    },
    async features() {
      return onb.features
    },
    async myProgress() {
      return progression.my
    },
    async founderGoals() {
      requireFounder()
      return progression.goals
    },
    async founderSetGoals(audience, targets, reason) {
      requireFounder()
      if (reason.trim().length < 3) throw new AppApiError('reason_required')
      if (progression.goals.catalogue[audience].some((m) => !Number.isInteger(targets[m]) || targets[m] < 1)) throw new AppApiError('every_goal_needs_a_value')
      progression.setCalls.push({ audience, targets, reason })
      const id = progression.goals.versions.length + 1
      progression.goals = { ...progression.goals, versions: [{ id, audience, targets, reason, setAt: '2026-11-26T10:00:00Z' }, ...progression.goals.versions] }
      return id
    },
    async founderProgressionQueue() {
      requireFounder()
      return progression.queue
    },
    async founderProgressionReport() {
      requireFounder()
      return {
        definitions: { creator_denominator: 'Members who published', consumer_denominator: 'Active members' },
        creator: { denominator: 4, milestones: { original_posts: 1 } },
        consumer: { denominator: 10, milestones: { shares: 2 } },
        statuses: { creator: { under_review: 1 }, consumer: {} },
        referrals: { qualifiedReferrals: 7, membersWithTarget: 1, theoreticalMaxQualifyingConsumers: 1, note: 'Each referral counts once.' },
        integrity: { open_holds: 0, account_holds: 0, revocations: 0, restorations: 0, revenue_corrections: 0, allocation_corrections: 0 },
        money: { heldCreatorCents: 0, openPoolCents: 0 },
      }
    },
    async founderDecideQualification(d) {
      requireFounder()
      if (d.reason.trim().length < 3) throw new AppApiError('reason_required')
      progression.decisions.push({ memberId: d.memberId, decision: d.decision, reason: d.reason })
      progression.queue = {
        ...progression.queue,
        members: progression.queue.members.map((m) => (m.memberId === d.memberId && m.audience === d.audience ? { ...m, status: d.decision === 'revoked' ? 'revoked' : 'qualified' } : m)),
      }
    },
    async myDeletionConsequences() {
      return { recognitionPoints: 4, eligiblePoints: 100, openSimulatedCents: 1240 }
    },
    async founderActivation() {
      requireFounder()
      const m = (activated: number, denominator: number, definition: string) => ({ definition, denominatorDefinition: 'Active pilot members', denominator, activated })
      return {
        effectiveFrom: '2026-11-26',
        transitionUntil: '2026-12-26',
        creator: m(2, 10, 'Published an eligible original post and has a meaningful audience connection'),
        consumer: m(3, 10, 'Follows three creators, one in their Clique, one meaningful engagement'),
        consumerPrevious: m(4, 8, 'Previous metric'),
        advertiser: m(1, 2, 'Approved, with a delivered test campaign'),
        comparability: 'Not comparable with the previous metric.',
      }
    },
    async founderPlaceHold(h) {
      requireFounder()
      if (h.scope === 'account' && (h.justification ?? '').trim().length < 10) throw new AppApiError('justification_required')
      progression.actions.push({ action: 'hold', ...h })
      return 1
    },
    async founderReleaseHold() {
      requireFounder()
    },
    async founderCorrectRevenue(c) {
      requireFounder()
      progression.actions.push({ action: 'correct_revenue', ...c })
      return 1
    },
    async founderCorrectAllocation(c) {
      requireFounder()
      progression.actions.push({ action: 'correct_allocation', ...c })
      return 1
    },
    async founderSettleEligible(reason) {
      requireFounder()
      if (reason.trim().length < 3) throw new AppApiError('reason_required')
      progression.settleCalls.push(reason)
      return { creatorEntries: 1, consumerAllocations: 0 }
    },
    async founderSwitches() {
      requireFounder()
      return {
        switches: onb.switches,
        registrationPaused: onb.registration.paused,
        externalAccessApproved: false,
        rewardsPaused: false,
        photosEnabled: false,
        recent: onb.switchCalls.map((c) => ({ feature: c.feature, enabled: c.enabled, reason: c.reason, changedAt: new Date().toISOString() })).reverse(),
      }
    },
    async founderSetSwitch(feature, enabled, reason) {
      requireFounder()
      if (reason.trim().length < 3) throw new AppApiError('reason_required')
      if (feature === 'video_posts' && enabled) {
        if (video.capBytes === null) throw new AppApiError('video_not_ready')
        video.on = true
      }
      if (feature === 'video_posts' && !enabled) video.on = false
      onb.switchCalls.push({ feature, enabled, reason })
      onb.switches = onb.switches.map((x) => (x.feature === feature ? { ...x, enabled } : x))
    },
    async submitMemberRequest(kind, details) {
      complete()
      if (onb.requests.some((r) => r.kind === kind && r.status === 'open' && r.username === (users.get(meId)?.username ?? null)))
        throw new AppApiError('request_open')
      const id = onb.requests.length + 1
      onb.requests.unshift({
        id,
        kind,
        status: 'open',
        createdAt: new Date().toISOString(),
        resolvedAt: null,
        details: details.trim() || null,
        username: users.get(meId)?.username ?? null,
        displayName: users.get(meId)?.displayName ?? null,
      })
      return id
    },
    async myMemberRequests() {
      complete()
      return onb.requests
        .filter((r) => r.username === (users.get(meId)?.username ?? null))
        .map(({ id, kind, status, createdAt, resolvedAt }) => ({ id, kind, status, createdAt, resolvedAt }))
    },
    async withdrawMemberRequest(id) {
      onb.requests = onb.requests.map((r) => (r.id === id && r.status === 'open' ? { ...r, status: 'withdrawn', resolvedAt: new Date().toISOString() } : r))
    },
    async founderMemberRequests() {
      requireFounder()
      return onb.requests
    },
    async founderResolveMemberRequest(id, completed, note) {
      requireFounder()
      if (!note.trim()) throw new AppApiError('note_required')
      onb.resolved.push({ id, completed, note })
      onb.requests = onb.requests.map((r) => (r.id === id ? { ...r, status: completed ? 'completed' : 'declined', resolvedAt: new Date().toISOString() } : r))
    },
    async founderDeleteMember(id, username) {
      requireFounder()
      const r = onb.requests.find((x) => x.id === id)
      if (!r || r.kind !== 'deletion' || r.status !== 'open') throw new AppApiError('not_found')
      if (r.username !== username.trim().toLowerCase()) throw new AppApiError('confirmation_mismatch')
      onb.deleted.push({ id, username })
      onb.requests = onb.requests.map((x) => (x.id === id ? { ...x, status: 'completed', details: null, username: null, displayName: null } : x))
      return { postsRemoved: 1, awardsForfeited: 2 }
    },
    async adFor(surface, postId) {
      ads.calls.push({ surface, postId })
      const a = ads.next
      return a && a.placement === surface ? a : null
    },
    async adEvent(id, kind) {
      ads.events.push({ id, kind })
    },
    async adCategories() {
      return ads.categories
    },
    async setAdPreference(category, state) {
      ads.prefCalls.push({ category, state })
      ads.categories = ads.categories.map((c) => (c.slug === category ? { ...c, chosen: state === 'chosen', excluded: state === 'excluded' } : c))
    },
    async clearAdPreferences() {
      ads.cleared += 1
      ads.categories = ads.categories.map((c) => ({ ...c, chosen: false, excluded: false }))
      ads.exclusions = []
    },
    async myAdExclusions() {
      return ads.exclusions
    },
    async removeAdExclusion(kind, target) {
      ads.exclusions = ads.exclusions.filter((x) => !(x.kind === kind && x.target === target))
    },
    async founderAds() {
      if (!isFounder.value) throw new AppApiError('not_founder')
      return ads.admin
    },
    async founderSaveAdvertiser(a) {
      ads.savedAdvertisers.push(a)
      return 'adv-new'
    },
    async founderReviewAdvertiser(id, approve) {
      ads.reviews.push({ id, approve })
      if (ads.admin)
        ads.admin = { ...ads.admin, advertisers: ads.admin.advertisers.map((x) => (x.id === id ? { ...x, status: approve ? 'approved' : 'declined' } : x)) }
    },
    async founderSaveCampaign(c) {
      ads.savedCampaigns.push(c)
      return 'camp-new'
    },
    async founderSetCampaignStatus(id, status, reason) {
      ads.statuses.push(reason === undefined ? { id, status } : { id, status, reason })
      if (ads.admin) ads.admin = { ...ads.admin, campaigns: ads.admin.campaigns.map((x) => (x.id === id ? { ...x, status } : x)) }
    },
    async founderCampaignReport() {
      return ads.report!
    },
    async founderAdsLifecycle() {
      return ads.lifecycle
    },
    adCreativeUrl(path) {
      return `https://media.test/ad-creatives/${path}`
    },
    async founderRecordConversions() {},
    async founderAttributeCampaignRevenue() {
      return { contentCents: 10000, feedCents: 0 }
    },
    async founderAdDemand() {
      return [{ category: 'software_apps', label: 'Software & apps', members: null }]
    },
    async block(id) {
      governance.blockCalls.push({ id, block: true })
      const u = users.get(id)
      if (u) governance.blocks.push({ id, username: u.username ?? '', displayName: u.displayName ?? '', blockedAt: new Date().toISOString() })
    },
    async unblock(id) {
      governance.blockCalls.push({ id, block: false })
      governance.blocks = governance.blocks.filter((b) => b.id !== id)
    },
    async myBlocks() {
      return governance.blocks
    },
    async myStanding() {
      return governance.standing
    },
    async myNotices() {
      return governance.notices
    },
    async markNoticesRead() {
      governance.notices = governance.notices.map((n) => ({ ...n, read: true }))
    },
    async appeal(noticeId, body) {
      governance.appealed.push({ noticeId, body })
      governance.notices = governance.notices.map((n) => (n.id === noticeId ? { ...n, appealStatus: 'open', canAppeal: false } : n))
    },
    async modEnforce(memberId, level, reason, reportId, days, note, immediate) {
      requireModerator()
      governance.enforced.push({ memberId, level, reason, reportId: reportId ?? null, days: days ?? null, ...(immediate ? { immediate, note } : {}) })
    },
    async modLift(id) {
      requireModerator()
      governance.lifted.push(id)
    },
    async modMemberRecord() {
      requireModerator()
      return governance.record
    },
    async modAppeals(status) {
      requireModerator()
      return governance.appeals.filter((a) => (status === 'open' ? a.status === 'open' : a.status !== 'open'))
    },
    async modDecideAppeal(id, reverse) {
      requireModerator()
      governance.decided.push({ id, reverse })
      governance.appeals = governance.appeals.map((a) => (a.id === id ? { ...a, status: reverse ? 'reversed' : 'upheld' } : a))
    },
    async myPoints() {
      return rewards.points
    },
    async myPointsHistory() {
      return rewards.history
    },
    async connectionProgress() {
      gam.progressCalls++
      return gam.progress
    },
    async pointsSchedule() {
      return gam.schedule
    },
    async latestAward(postId, action) {
      gam.awardCalls.push({ postId, action })
      return gam.award
    },
    async memberConnection(memberId) {
      gam.memberCalls.push(memberId)
      return gam.members ? (gam.members[memberId] ?? null) : null
    },
    async myReferralJourney() {
      return gam.referrals
    },
    async myPolicyStatus() {
      return policy.status
    },
    async acceptCurrentPolicies(wording, versions) {
      if (policy.fail) throw new AppApiError(policy.fail)
      policy.accepts.push({ wording, versions })
      policy.status = { required: policy.status?.required ?? null, outstanding: [] }
      return policy.status
    },
    async joiningStatus() {
      return joining.status
    },
    async finishJoining(input) {
      joining.calls.push(input)
      if (joining.fail) throw new AppApiError(joining.fail)
      if (joining.outcome === 'active') {
        access.status = 'active'
        delete access.registration
      }
      return joining.outcome
    },
    // SP-UX-001 baseline (20261231400000): not deployed unless a test sets ux.milestones.
    async myMilestones() {
      return ux.milestones ? { ...ux.milestones } : null
    },
    async markMilestone(kind) {
      if (!ux.milestones || ux.markFails) throw new AppApiError(ux.markFails ? 'network' : 'invalid_request')
      ux.marks.push(kind)
      const now = new Date().toISOString()
      const m = ux.milestones
      // The first time only: a replay never moves it.
      if (kind === 'welcome_completed') m.welcomeCompletedAt ??= now
      if (kind === 'tour_completed') m.tourCompletedAt ??= now
      if (kind === 'tour_dismissed') m.tourDismissedAt ??= now
      return { ...m }
    },
    async memberShares() {
      return null
    },
    async feedResurfaced() {
      return null
    },
    async discoverFeed() {
      ux.feedCalls++
      return ux.feed
    },
    async discoverEmptyReason() {
      return ux.feed === null ? null : ux.reason
    },
    async discoverSettings() {
      return null
    },
    async setDiscoverPersonalised() {
      throw new Error('not in this fake')
    },
    async resetDiscoverLearning() {
      throw new Error('not in this fake')
    },
    async postInsights() {
      return null
    },
    async myAudienceSummary() {
      return null
    },
    // SP-UX-001 refinement (20261231500000): not deployed in these tests unless a test overrides a method.
    async coverStatus() {
      return null
    },
    async coverLinks() {
      return null
    },
    async uploadCover() {
      throw new AppApiError('covers_unavailable')
    },
    async setCoverFocus() {
      return null
    },
    async removeCover() {
      return null
    },
    async modRemoveCover() {
      return null
    },
    async boostOverview() {
      if (ux.boostFails) throw new AppApiError('network')
      return ux.boost
    },
    async postInsightsDetail() {
      return null
    },
    async postConnectionScores(ids) {
      ux.postScoreCalls.push(ids)
      if (!ux.postScores) return null
      const scores = ux.postScores
      return Object.fromEntries(ids.filter((id) => (scores[id] ?? 0) > 0).map((id) => [id, scores[id]]))
    },
    async postConnectionScoreDetail() {
      return ux.postScoreDetail
    },
    async postViewerCounts(ids) {
      ux.viewerCountCalls.push(ids)
      if (!ux.viewerCounts) return null
      const counts = ux.viewerCounts
      return Object.fromEntries(ids.filter((id) => (counts[id] ?? 0) >= 5).map((id) => [id, counts[id]]))
    },
    async myTopPosts() {
      return null
    },
    async myTourProgress() {
      if (!ux.tourProgress) return null
      const m = ux.milestones
      return { ...ux.tourProgress, tourCompletedAt: m?.tourCompletedAt ?? null, tourDismissedAt: m?.tourDismissedAt ?? null }
    },
    async markTourStep(version, step) {
      if (!ux.tourProgress) return null
      if (ux.tourProgress.tourVersion !== version || ux.tourProgress.tourStep !== step) ux.tourProgress = { ...ux.tourProgress, tourVersion: version, tourStep: step, tourStepAt: new Date().toISOString() }
      return { ...ux.tourProgress }
    },
    async videoSessionStart(postId) {
      gam.videoStarts.push(postId)
      return gam.videoStart
    },
    async videoSessionReport(session, intervals, final) {
      gam.videoReports.push({ session, intervals, final })
      if (!gam.videoAnswers) return null
      return gam.videoAnswers.length > 1 ? gam.videoAnswers.shift()! : gam.videoAnswers[0]
    },
    async shareLink(postId, channel) {
      gam.shareLinkCalls.push({ postId, channel })
      return gam.shareToken
    },
    async openShared(token) {
      gam.openCalls.push(token)
      return gam.openShared
    },
    async mySimulatedEarnings() {
      return rewards.earnings
    },
    async founderReferralQueue() {
      return rewards.queue
    },
    async founderReviewReferral(id, approve) {
      rewards.reviewed.push({ id, approve })
      rewards.queue = rewards.queue.filter((q) => q.awardId !== id)
    },
    async founderRewardsOverview() {
      return rewards.overview
    },
    async founderRecordSimRevenue(month, kind, creatorId, netCents, note) {
      rewards.revenue.push({ month, kind, creatorId, netCents, note })
    },
    async founderCloseMonth(month) {
      rewards.closed.push(month)
      return { poolCents: 2000, points: 100, members: 1, allocatedCents: 2000 }
    },
    async publicPreviewsAllowed() {
      return previews.allowed
    },
    async setPublicPreviews(allowed) {
      previews.allowed = allowed
    },
    async repost(id) {
      const p = posts.find((x) => x.id === id && !x.deleted)
      if (!p) throw new AppApiError('not_found')
      if (p.author === meId) throw new AppApiError('cannot_repost_own')
      reposts.add(key(meId, id))
    },
    async unrepost(id) {
      reposts.delete(key(meId, id))
    },
    async recordSupportIntent(id, choice) {
      maybeFail('recordSupportIntent')
      if (id === meId) throw new AppApiError('invalid_request')
      if (choice === 'withdrawn') supportIntents.delete(key(meId, id))
      else supportIntents.set(key(meId, id), choice)
    },
    async unfollow(id) {
      follows.delete(key(meId, id))
      clique.delete(key(meId, id))
    },
    async cliqueAdd(id) {
      maybeFail('cliqueAdd')
      if (!follows.has(key(meId, id))) throw new AppApiError('not_following')
      if (clique.has(key(meId, id))) return
      clique.add(key(meId, id))
    },
    async cliqueRemove(id) {
      clique.delete(key(meId, id))
    },
    // Same checks and order as public.app_clique_replace; all or nothing.
    async cliqueReplace(removeId, addId) {
      maybeFail('cliqueReplace')
      if (addId === meId) throw new AppApiError('cannot_add_self')
      if (removeId === addId || !clique.has(key(meId, removeId))) throw new AppApiError('not_in_clique')
      if (clique.has(key(meId, addId))) throw new AppApiError('already_in_clique')
      if (!follows.has(key(meId, addId))) throw new AppApiError('not_following')
      clique.delete(key(meId, removeId))
      clique.add(key(meId, addId))
    },
    async like(id) {
      maybeFail('like')
      live(id)
      likes.add(key(meId, id))
    },
    async unlike(id) {
      likes.delete(key(meId, id))
    },
    async addComment(postId, body, requestId) {
      const seen = requestId ? requests.get(`comment:${requestId}`) : undefined
      if (seen) {
        if (seen.body !== `${postId}:${body.trim()}`) throw new AppApiError('request_reused')
        return seen.id
      }
      live(postId)
      const id = `k${++n}`
      comments.push({ id, post: postId, author: meId, body: body.trim(), at: (clock += 1000), deleted: false })
      if (requestId) requests.set(`comment:${requestId}`, { id, body: `${postId}:${body.trim()}` })
      return id
    },
    async deleteComment(id) {
      const c = comments.find((x) => x.id === id && x.author === meId && !x.deleted)
      if (!c) throw new AppApiError('not_found')
      c.deleted = true
    },
    // Viewed state, with the database's rules: unseen = published at or after
    // the follow, not deleted, not viewed; counts capped at 10; My Clique
    // first, then newest unseen; catch-up newest 20 shown oldest first.
    async unseenCreators() {
      complete()
      return [...follows]
        .filter((k) => k.startsWith(`${meId}>`))
        .map((k) => k.split('>')[1])
        .map((id) => ({ id, unseen: unseenOf(id) }))
        .filter((c) => c.unseen.length > 0)
        .map((c) => ({
          ...summary(c.id),
          inMyClique: clique.has(key(meId, c.id)),
          unseenCount: Math.min(c.unseen.length, 10),
          latestUnseenAt: new Date(c.unseen[0].at).toISOString(),
        }))
        .sort((a, b) => Number(b.inMyClique) - Number(a.inMyClique) || b.latestUnseenAt.localeCompare(a.latestUnseenAt) || a.id.localeCompare(b.id))
    },
    async catchUp(creatorId, before) {
      complete()
      maybeFail('catchUp')
      if (!follows.has(key(meId, creatorId))) return []
      return unseenOf(creatorId)
        .filter((p) => !before || p.at < Date.parse(before.createdAt) || (p.at === Date.parse(before.createdAt) && p.id < before.id))
        .slice(0, 20)
        .reverse()
        .map(toP)
    },
    async markViewed(ids, basis) {
      complete()
      maybeFail('markViewed')
      marks.push({ ids: [...ids], basis })
      if (ids.length > 50) throw new AppApiError('too_many')
      let added = 0
      for (const id of new Set(ids)) {
        const p = posts.find((x) => x.id === id && !x.deleted)
        if (!p || p.author === meId || views.has(key(meId, id))) continue
        views.add(key(meId, id))
        added++
      }
      return added
    },
  }
  // A creator's unseen posts for the signed-in member, newest first (ties by id).
  const unseenOf = (creatorId: string) =>
    posts
      .filter((p) => p.author === creatorId && !p.deleted && p.at >= (followedAt.get(key(meId, creatorId)) ?? 0) && !views.has(key(meId, p.id)))
      .sort((a, b) => b.at - a.at || b.id.localeCompare(a.id))
  const seedPost = (author: string, body: string, at?: number) => {
    const id = `p${String(++n).padStart(3, '0')}`
    posts.push({ id, author, body, at: at ?? (clock += 1000), deleted: false })
    return id
  }
  const setDetails = (id: string, d: Partial<MyDetails>) =>
    details.set(id, { identity: null, bio: null, followReason: null, topics: [], onboarded: true, ...details.get(id), ...d })
  const seedReport = (r: Omit<FakeReport, 'id' | 'status' | 'at'>) => {
    const id = `r${reports.length + 1}`
    reports.push({ ...r, id, status: 'open', at: (clock += 1000) })
    return id
  }
  return {
    api,
    labels,
    photo,
    video,
    posts,
    feedback,
    feedbackCalls,
    isFounder,
    seedPost,
    follows,
    clique,
    mutes,
    followSources,
    supportIntents,
    postTopics,
    edits,
    saves,
    reposts,
    shares,
    searchNotes,
    previews,
    rewards,
    gam,
    policy,
    joining,
    ux,
    progression,
    governance,
    ads,
    intel,
    onb,
    commentStore: comments,
    failures,
    key,
    views,
    marks,
    followedAt,
    access,
    setDetails,
    websites,
    savedDetails,
    details,
    reports,
    modActions,
    isModerator,
    seedReport,
    pictures,
    pictureCalls,
    storage,
  }
}

const SESSION = { access_token: 't', refresh_token: 'r', user: { id: 'me', email: 'mia@example.test' } }
function fakeAuthClient() {
  return {
    auth: {
      getSession: async () => ({ data: { session: SESSION }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
  } as unknown as SupabaseClient
}

function renderApp(path: string, api: AppApi) {
  return render(
    <AuthProvider client={fakeAuthClient()}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="app" element={<MemberArea api={api} />}>
            <Route index element={<FeedPage />} />
            <Route path="discover" element={<DiscoverPage />} />
            <Route path="new" element={<ComposePage />} />
            <Route path="post/:id" element={<PostPage />} />
            <Route path="u/:username" element={<MemberPage />} />
            <Route path="u/:username/:list" element={<FollowListPage />} />
            <Route path="clique" element={<CliquePage />} />
            <Route path="saved" element={<SavedPage />} />
            <Route path="welcome" element={<WelcomePage />} />
            <Route path="split" element={<MySplitPage />} />
            <Route path="split/review" element={<RewardsReviewPage />} />
            {/* As in MemberRoutes: v8.1's Clique member screen while design_v3 is on, today's catch-up otherwise. */}
            <Route path="catch-up/:username" element={<CatchUpRoute />} />
            <Route path="profile" element={<ProfilePage />} />
            <Route path="insights" element={<InsightsPage />} />
            <Route path="help" element={<HelpPage />} />
            <Route path="account" element={<AccountPage inShell extra={<GuideReplays />} />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="settings/privacy" element={<PrivacySettingsPage />} />
            <Route path="post/:id/insights" element={<PostInsightsPage />} />
            <Route path="boost" element={<BoostPage />} />
            <Route path="moderation" element={<ModerationQueuePage />} />
            <Route path="moderation/appeals" element={<ModerationAppealsPage />} />
            <Route path="moderation/:id" element={<ModerationReportPage />} />
            <Route path="notices" element={<NoticesPage />} />
            <Route path="ads" element={<AdsManagePage />} />
            <Route path="control" element={<ControlCenterPage />} />
            <Route path="advertise" element={<AdvertisePage />} />
            <Route path="privacy" element={<MemberPrivacyPage />} />
            <Route path="video-test" element={<VideoTestPage />} />
            <Route path="feedback" element={<FeedbackPage />} />
            <Route path="feedback/mine" element={<MyFeedbackPage />} />
            <Route path="feedback/inbox" element={<FeedbackInboxPage />} />
            <Route path="feedback/inbox/:id" element={<FeedbackEntryPage />} />
            <Route path="*" element={<AppNotFound />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  )
}

// ---------------------------------------------------------------------------

/**
 * The goal-based journey, next actions and achievements: no longer on My Split
 * (SP-GAM-002) but kept, so their behaviour is still checked here directly.
 */
function renderJourney(progress: MyProgress | null) {
  if (!progress?.enabled) throw new Error('renderJourney needs progression on')
  return render(
    <MemoryRouter>
      <div data-testid="split-progression">
        <SplitpostJourney progress={progress} />
        <NextActions progress={progress} />
        <Achievements progress={progress} />
      </div>
    </MemoryRouter>,
  )
}

// SP-PRODUCT-007 Quick Picks (Dec 23): the Create tab opens the Create a post sheet; a tile is the member's own tap.
async function quickPick(name = 'Photo: take a photo') {
  fireEvent.click(within(screen.getByTestId('member-bar')).getByRole('link', { name: 'Create' }))
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Create a post' })).getByRole('button', { name }))
}

describe('data layer helpers', () => {
  it('checks usernames and display names like the database does', () => {
    expect(usernameProblem('mia_23')).toBeNull()
    expect(usernameProblem('ab')).toMatch(/3 to 30/)
    expect(usernameProblem('Mia')).toMatch(/lowercase/)
    expect(usernameProblem('admin')).toMatch(/reserved/)
    expect(displayNameProblem('Mia Chen')).toBeNull()
    expect(displayNameProblem('   ')).toMatch(/Add the name/)
    expect(displayNameProblem('x'.repeat(51))).toMatch(/50/)
  })

  it('turns database errors into known codes and plain messages, never raw database text', () => {
    expect(toAppError({ message: 'clique_full' }).code).toBe('clique_full')
    expect(toAppError({ message: 'rate_limited' }).code).toBe('rate_limited')
    expect(toAppError({ message: 'not_in_clique' }).code).toBe('not_in_clique')
    expect(toAppError({ message: 'already_in_clique' }).code).toBe('already_in_clique')
    expect(toAppError({ message: 'not_following' }).code).toBe('not_following')
    expect(toAppError({ code: '23505', message: 'duplicate key value violates unique constraint "profiles_username_unique"' }).code).toBe('username_taken')
    expect(toAppError({ code: '23514', message: 'new row violates check constraint "posts_body_valid"' }).code).toBe('posts_body_valid')
    expect(toAppError({ message: 'a stack trace mentioning empty things' }).code).toBe('unknown')
    expect(toAppError({ message: 'TypeError: Failed to fetch' }).code).toBe('network')
    // An unknown error keeps only the SQLSTATE, for diagnosis (the message stays generic).
    const timeout = toAppError({ code: '57014', message: 'canceling statement due to statement timeout' })
    expect([timeout.code, timeout.sqlstate]).toEqual(['unknown', '57014'])
    expect(messageFor(timeout)).toBe('Something went wrong. Please try again.')
    expect(toAppError({ code: 'PGRST301', message: 'x' }).sqlstate).toBeUndefined()
    expect(messageFor(new AppApiError('clique_full'))).toMatch(/full for now/)
    expect(messageFor(new Error('relation "social.posts" does not exist'))).toBe('Something went wrong. Please try again.')
  })

  it('maps database rows to posts, including counts sent as text', () => {
    const p = toPost({
      id: 'p1',
      author_id: 'a',
      author_username: 'aye',
      author_display_name: 'Aye',
      body: 'hi',
      created_at: '2026-11-17T12:00:00Z',
      like_count: '3',
      comment_count: 2,
      liked_by_me: true,
      author_in_my_clique: false,
      is_mine: false,
    })
    expect(p).toMatchObject({ likeCount: 3, commentCount: 2, author: { username: 'aye', displayName: 'Aye' } })
  })
})

describe('pilot membership (20261122000000): signed in is not enough', () => {
  for (const [status, text] of [
    ['none', "Your account hasn't been approved for the Splitpost pilot yet."],
    ['revoked', 'Your pilot access has ended.'],
    ['expired', 'Your pilot access has ended.'],
  ] as const) {
    it(`${status}: explains it, loads no profile or member data, and offers a Sign out button`, async () => {
      const { api, access } = fakeApi()
      access.status = status
      const ownProfile = vi.spyOn(api, 'ownProfile')
      const feed = vi.spyOn(api, 'feed')
      const me = vi.spyOn(api, 'me')
      renderApp('/app', api)
      expect(await screen.findByRole('heading', { name: "Your pilot access isn't active" })).toBeTruthy()
      expect(screen.getByTestId('no-pilot-access').getAttribute('data-status')).toBe(status)
      expect(screen.getByText(text)).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy()
      // Revoked and expired read the same: the screen never says why access ended.
      expect(document.body.textContent).not.toMatch(/revoked|expired|removed/i)
      expect(screen.queryByRole('heading', { name: 'Home' })).toBeNull()
      expect(screen.queryByLabelText('Username')).toBeNull()
      expect(ownProfile).not.toHaveBeenCalled()
      expect(feed).not.toHaveBeenCalled()
      expect(me).not.toHaveBeenCalled()
    })
  }

  it('the same for every member page, not just the feed', async () => {
    for (const path of ['/app/discover?face=creators', '/app/new', '/app/clique', '/app/profile', '/app/u/creator_1', '/app/post/p1']) {
      const { api, access } = fakeApi()
      access.status = 'none'
      const { unmount } = renderApp(path, api)
      expect(await screen.findByRole('heading', { name: "Your pilot access isn't active" }), path).toBeTruthy()
      unmount()
    }
  })

  it('onboarding correction: a brand-new member sees the four welcome screens once, then the name step; no tour, and nothing is recorded on the account', async () => {
    window.localStorage.clear()
    const f = fakeApi('me', { profile: { username: null, displayName: null } })
    f.ux.milestones = { welcomeCompletedAt: null, tourCompletedAt: null, tourDismissedAt: null }
    renderApp('/app', f.api)
    expect(await screen.findByTestId('welcome-screens')).toBeTruthy()
    expect(screen.queryByText('Your profile is ready')).toBeNull()
    expect(screen.queryByTestId('app-tour')).toBeNull()
    await walkWelcome()
    expect(await screen.findByText('Your profile is ready')).toBeTruthy()
    expect(screen.getByText('Step 1: Your name')).toBeTruthy()
    expect(screen.queryByTestId('app-tour')).toBeNull()
    expect(screen.queryByTestId('home-tour-entry')).toBeNull()
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30))
    })
    // Seen on this device only: nothing about the welcome is written on the account.
    expect(f.ux.marks).toEqual([])
    expect(f.ux.milestones.welcomeCompletedAt).toBeNull()
    expect(window.localStorage.getItem('splitpost.welcome-screens.me')).toBe('done')
    // Once: not again.
    cleanup()
    renderApp('/app', f.api)
    expect(await screen.findByText('Your profile is ready')).toBeTruthy()
    expect(screen.queryByTestId('welcome-screens')).toBeNull()
  })

  it('the four welcome screens can be replayed in Help (/app/welcome), with Back, Next, Close and the arrow keys; the old five cards are gone', async () => {
    const f = fakeApi()
    renderApp('/app/welcome', f.api)
    const dialog = await screen.findByTestId('welcome-replay')
    expect(dialog.getAttribute('role')).toBe('dialog')
    const region = within(dialog).getByTestId('welcome-screens')
    const title = () => within(region).getByRole('heading', { level: 1 }).textContent
    expect(title()).toBe('You deserve a split.')
    expect(within(region).queryByRole('button', { name: 'Back' })).toBeNull()
    fireEvent.click(within(region).getByRole('button', { name: 'Next' }))
    expect(title()).toBe('Built on connections. Not algorithms.')
    fireEvent.keyDown(region, { key: 'ArrowRight' })
    expect(title()).toBe('We grow together. We split together.')
    fireEvent.click(within(region).getByRole('button', { name: 'Back' }))
    expect(title()).toBe('Built on connections. Not algorithms.')
    expect(screen.queryByText("Your audience shouldn't be a lottery.")).toBeNull()
    fireEvent.click(within(region).getByRole('button', { name: 'Close' }))
    expect(await screen.findByRole('heading', { name: 'Help & getting started' })).toBeTruthy()
    expect(f.ux.marks).toEqual([])
    // A replay never touches first run's record on this device.
    expect(window.localStorage.getItem('splitpost.welcome-screens.me')).toBeNull()
  })

  it('Help, Contact support (SP-PRODUCT-004, design_v2): opens the existing feedback form, promises no reply time; absent without design_v2 or without the form', async () => {
    const f = fakeApi()
    const features = f.api.features.bind(f.api)
    f.api.features = async () => ({ ...(await features())!, designV2: true })
    renderApp('/app/help', f.api)
    const card = await screen.findByTestId('help-contact-support')
    expect(within(card).getByRole('heading', { name: 'Still stuck?' })).toBeTruthy()
    expect(within(card).getByRole('link', { name: 'Contact support' }).getAttribute('href')).toBe('/app/feedback')
    expect(card.textContent).not.toMatch(/hours|reply within|every message|a person reads/i)
    cleanup()
    renderApp('/app/help', fakeApi().api)
    await screen.findByTestId('help-welcome')
    expect(screen.queryByTestId('help-contact-support')).toBeNull()
    cleanup()
    const none = fakeApi('me', { feedback: 'absent' })
    const nf = none.api.features.bind(none.api)
    none.api.features = async () => ({ ...(await nf())!, designV2: true })
    renderApp('/app/help', none.api)
    await screen.findByTestId('help-welcome')
    expect(screen.queryByTestId('help-contact-support')).toBeNull()
  })

  it('the welcome can be replayed from Help & getting started and Your account, without changing the record', async () => {
    const f = fakeApi()
    f.ux.milestones = { welcomeCompletedAt: '2026-11-01T10:00:00Z', tourCompletedAt: null, tourDismissedAt: null }
    // UX-51: Help & getting started is in Settings (it left the profile).
    renderApp('/app/settings', f.api)
    const entry = await screen.findByTestId('settings-help')
    expect(entry.getAttribute('href')).toBe('/app/help')
    expect(screen.queryByRole('link', { name: 'How Splitpost works' })).toBeNull()
    cleanup()
    renderApp('/app/help', f.api)
    expect((await screen.findByTestId('help-welcome')).getAttribute('href')).toBe('/app/welcome')
    expect(screen.getByTestId('help-tour')).toBeTruthy()
    cleanup()
    renderApp('/app/welcome', f.api)
    const w = within(await screen.findByTestId('welcome-screens'))
    expect(w.getByRole('heading', { level: 1 }).textContent).toBe('You deserve a split.')
    for (let i = 0; i < 3; i++) fireEvent.click(w.getByRole('button', { name: 'Next' }))
    fireEvent.click(w.getByRole('button', { name: "Let's get started" }))
    expect(await screen.findByRole('heading', { name: 'Help & getting started' })).toBeTruthy()
    expect(f.ux.marks).toEqual([])
    expect(f.ux.milestones.welcomeCompletedAt).toBe('2026-11-01T10:00:00Z')
    cleanup()
    // Your account has both replays too.
    renderApp('/app/account', f.api)
    const account = within(await screen.findByTestId('account-page'))
    expect(account.getByRole('heading', { name: 'Tour and welcome' })).toBeTruthy()
    expect(account.getByTestId('help-tour')).toBeTruthy()
    expect(account.getByTestId('help-welcome').getAttribute('href')).toBe('/app/welcome')
  })

  it('an active member with no profile yet goes on to choose one, after the welcome screens', async () => {
    const { api } = fakeApi('me', { profile: { username: null, displayName: null } })
    renderApp('/app', api)
    await walkWelcome()
    expect(await screen.findByText('Your profile is ready')).toBeTruthy()
  })

  it('if the membership check itself fails, nothing is shown but an error, and no profile or member data is loaded', async () => {
    for (const code of ['network', 'unknown', 'no_pilot_access'] as const) {
      const { api, failures } = fakeApi()
      failures.accessState = new AppApiError(code)
      const ownProfile = vi.spyOn(api, 'ownProfile')
      const feed = vi.spyOn(api, 'feed')
      const { unmount } = renderApp('/app', api)
      expect(await screen.findByText("We couldn't verify your access right now. Please try again."), code).toBeTruthy()
      expect(screen.queryByRole('heading', { name: 'Home' })).toBeNull()
      expect(ownProfile).not.toHaveBeenCalled()
      expect(feed).not.toHaveBeenCalled()
      unmount()
    }
  })

  it('a database without the gate yet (pre-gate) behaves as before: straight to the feed', async () => {
    const { api, access } = fakeApi()
    ;(access as { preGate?: true }).preGate = true
    renderApp('/app', api)
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeTruthy()
  })

  it('a refused member action says pilot access is not active, in plain words', () => {
    expect(toAppError({ message: 'no_pilot_access', code: 'P0001' }).code).toBe('no_pilot_access')
    expect(messageFor(new AppApiError('no_pilot_access'))).toMatch(/pilot access isn't active/)
  })
})

describe('first visit: choosing a username and display name', () => {
  it('shows the profile is ready, validates the form, then opens Discover', async () => {
    const { api } = fakeApi('me', { profile: { username: null, displayName: null } })
    seenWelcome()
    renderApp('/app', api)
    expect(await screen.findByText('Your profile is ready')).toBeTruthy()
    expect(screen.getByText('mia@example.test')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'ad' } })
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Mia' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/3 to 30/)
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'creator_1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/taken/)
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'mia' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    // SP-ACT-001 R1.10: first run ends on Discover (this member's details are already done, so no interests step).
    expect(await screen.findByRole('heading', { name: 'Discover', level: 1 })).toBeTruthy()
  })

  it('explains when the profile has not been created yet', async () => {
    const { api } = fakeApi('me', { profile: null })
    renderApp('/app', api)
    expect(await screen.findByText(/Your profile isn't ready yet/)).toBeTruthy()
  })
})

describe('first-time setup and profile details (20261123000000)', () => {
  it('onboarding correction: a new member reaches Discover through the welcome screens, their name (prefilled), optional interests (switches off)', async () => {
    // The confirmation link signs the member in and lands on /app (auth-pages tests cover it); here the members area takes over.
    const f = fakeApi('me', { profile: { username: null, displayName: null }, details: 'new' })
    f.setDetails('c1', { identity: 'creator', bio: 'Budget recipes.', followReason: 'A new recipe every week', topics: ['food', 'music'] })
    renderApp('/app', f.api)
    // The four welcome screens, then the name. No tour.
    await walkWelcome()
    expect(await screen.findByText('Step 1: Your name')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Set up your profile' })).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'mia' } })
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Mia' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    // Step 3: interests, optional. Nobody is asked whether they create or consume (BL-005), nor intent, expertise or consents.
    expect(await screen.findByRole('heading', { name: 'What are you into?' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'What brings you to Splitpost?' })).toBeNull()
    expect(screen.queryByRole('radio', { name: /Share my own work/ })).toBeNull()
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
    const bar = screen.getByRole('progressbar', { name: 'Profile setup' })
    expect(bar.getAttribute('aria-valuenow')).toBe('2')
    // The optional photo step is the last of first run (founder directive B3).
    expect(bar.getAttribute('aria-valuemax')).toBe('3')
    expect(screen.getByText(/Step 2 of 3: Your interests/)).toBeTruthy()
    expect(screen.getByText("Choose what you'd like to see more of.")).toBeTruthy()
    expect(await screen.findByText('You can always change these later.')).toBeTruthy()
    const progress = screen.getByTestId('topic-progress')
    expect(progress.textContent).toBe('Nothing chosen yet.')
    for (const t of ['Food & cooking', 'Music']) fireEvent.click(screen.getByRole('button', { name: t }))
    expect(screen.getByRole('button', { name: 'Music' }).getAttribute('aria-pressed')).toBe('true')
    // Fewer than 3: a nudge, never a block.
    expect(progress.textContent).toBe('2 chosen. Pick 1 more for better suggestions.')
    expect((screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    // Step 3 of 3: the optional photo, skipped. Then Discover. Bio and people to follow are not asked on the way.
    await skipPhotoStep()
    expect(await screen.findByRole('heading', { name: 'Discover', level: 1 })).toBeTruthy()
    expect(f.savedDetails).toEqual([{ identity: null, bio: null, followReason: null, topics: ['food', 'music'] }])
    for (const gone of ['Tell people about you', 'People you might like', 'How My Split works']) expect(screen.queryByRole('heading', { name: gone })).toBeNull()
    expect(screen.queryByLabelText('Short bio')).toBeNull()
    expect(screen.queryByTestId('home-tour-entry')).toBeNull()
    expect(screen.queryByTestId('app-tour')).toBeNull()
    expect(screen.queryByTestId('first-run-interests')).toBeNull()
  })

  it('"Skip for now" is shown twice, both as full buttons; while it saves, Continue and the other Skip wait, so a second tap changes nothing', async () => {
    const f = fakeApi('me', { details: 'new' })
    seenWelcome()
    let release!: () => void
    const save = f.api.saveDetails.bind(f.api)
    f.api.saveDetails = async (d) => {
      await new Promise<void>((r) => (release = r))
      return save(d)
    }
    renderApp('/app', f.api)
    expect(await screen.findByRole('heading', { name: 'What are you into?' })).toBeTruthy()
    const skips = screen.getAllByRole('button', { name: 'Skip for now' }) as HTMLButtonElement[]
    expect(skips.map((b) => b.getAttribute('data-testid'))).toEqual(['interests-skip-top', 'interests-skip-bottom'])
    fireEvent.click(skips[0])
    const next = screen.getByRole('button', { name: 'Saving…' }) as HTMLButtonElement
    await waitFor(() => expect(next.disabled).toBe(true))
    expect(skips[1].disabled).toBe(true)
    fireEvent.click(next)
    expect(screen.getByRole('heading', { name: 'What are you into?' })).toBeTruthy()
    release()
    await skipPhotoStep()
    expect(await screen.findByRole('heading', { name: 'Discover', level: 1 })).toBeTruthy()
  })

  it('Skip is one tap: with nothing picked it saves empty details, lands on Discover, and setup is not shown again', async () => {
    const f = fakeApi('me', { details: 'new' })
    seenWelcome()
    const view = renderApp('/app', f.api)
    expect(await screen.findByRole('heading', { name: 'What are you into?' })).toBeTruthy()
    await screen.findByRole('button', { name: 'Tech' })
    fireEvent.click(screen.getByTestId('interests-skip-bottom'))
    await skipPhotoStep()
    expect(await screen.findByRole('heading', { name: 'Discover', level: 1 })).toBeTruthy()
    expect(f.savedDetails).toEqual([{ identity: null, bio: null, followReason: null, topics: [] }])
    view.unmount()
    renderApp('/app', f.api)
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeTruthy()
    expect(screen.queryByRole('progressbar')).toBeNull()
  })

  it('Skip keeps the interests already picked (founder decision): they are saved, setup is finished, and they stay on the profile', async () => {
    const f = fakeApi('me', { details: 'new' })
    seenWelcome()
    const view = renderApp('/app', f.api)
    expect(await screen.findByRole('heading', { name: 'What are you into?' })).toBeTruthy()
    for (const t of ['Tech', 'Music']) fireEvent.click(await screen.findByRole('button', { name: t }))
    fireEvent.click(screen.getByTestId('interests-skip-top'))
    await skipPhotoStep()
    expect(await screen.findByRole('heading', { name: 'Discover', level: 1 })).toBeTruthy()
    expect(f.savedDetails).toEqual([{ identity: null, bio: null, followReason: null, topics: ['tech', 'music'] }])
    view.unmount()
    renderApp('/app', f.api)
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'What are you into?' })).toBeNull()
  })

  it('a member who arrived on another page (a shared link) finishes the interests step there, not on Discover', async () => {
    const f = fakeApi('me', { details: 'new' })
    seenWelcome()
    renderApp('/app/clique', f.api)
    expect(await screen.findByRole('heading', { name: 'What are you into?' })).toBeTruthy()
    fireEvent.click(screen.getByTestId('interests-skip-top'))
    await waitFor(() => expect(screen.queryByTestId('first-run-interests')).toBeNull())
    expect(screen.queryByRole('heading', { name: 'Discover', level: 1 })).toBeNull()
  })

  it('interests are encouraged, not required: Continue works with none or one', async () => {
    const f = fakeApi('me', { details: 'new' })
    seenWelcome()
    renderApp('/app', f.api)
    await screen.findByRole('heading', { name: 'What are you into?' })
    fireEvent.click(await screen.findByRole('button', { name: 'Tech' }))
    expect(screen.getByTestId('topic-progress').textContent).toBe('1 chosen. Pick 2 more for better suggestions.')
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await skipPhotoStep()
    await screen.findByRole('heading', { name: 'Discover', level: 1 })
    expect(f.savedDetails).toEqual([{ identity: null, bio: null, followReason: null, topics: ['tech'] }])
  })

  it('checks the limit before saving, and keeps the member on the step if saving fails', async () => {
    const f = fakeApi('me', { details: 'new' })
    seenWelcome()
    renderApp('/app', f.api)
    await screen.findByRole('heading', { name: 'What are you into?' })
    await screen.findByRole('button', { name: 'Food & cooking' })
    for (const t of ['Food & cooking', 'Money & business', 'Tech']) fireEvent.click(screen.getByRole('button', { name: t }))
    expect(screen.getByTestId('topic-progress').textContent).toBe("3 of 5 chosen. That's enough to find your people.")
    for (const t of ['Music', 'Travel']) fireEvent.click(screen.getByRole('button', { name: t }))
    expect(screen.getByTestId('topic-progress').textContent).toBe('5 of 5 chosen, the most you can pick.')
    // A sixth can't be chosen.
    expect((screen.getByRole('button', { name: 'Books & writing' }) as HTMLButtonElement).disabled).toBe(true)
    f.failures.saveDetails = new AppApiError('rate_limited')
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/going a little fast/)
    expect(screen.getByRole('heading', { name: 'What are you into?' })).toBeTruthy()
    expect(f.savedDetails).toHaveLength(0)
    delete f.failures.saveDetails
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await skipPhotoStep()
    expect(await screen.findByRole('heading', { name: 'Discover', level: 1 })).toBeTruthy()
    expect(f.savedDetails).toEqual([{ identity: null, bio: null, followReason: null, topics: ['food', 'money', 'tech', 'music', 'travel'] }])
  })

  it('bio and follow reason, no longer asked in first run, are in Edit profile, where Getting started points', async () => {
    const f = fakeApi('me', { details: 'new' })
    seenWelcome()
    renderApp('/app', f.api)
    fireEvent.click(await screen.findByTestId('interests-skip-top'))
    await skipPhotoStep()
    await screen.findByRole('heading', { name: 'Discover', level: 1 })
    cleanup()
    renderApp('/app/profile?edit=1', f.api)
    expect(await screen.findByLabelText('Short bio')).toBeTruthy()
    expect(screen.getByLabelText('Why should people follow you?')).toBeTruthy()
  })

  it('on a database without profile details, the member goes straight from the name to Discover and nothing new is shown', async () => {
    const f = fakeApi('me', { profile: { username: null, displayName: null }, details: 'absent' })
    seenWelcome()
    renderApp('/app', f.api)
    fireEvent.change(await screen.findByLabelText('Username'), { target: { value: 'mia' } })
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Mia' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByRole('heading', { name: 'Discover', level: 1 })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'What are you into?' })).toBeNull()
    cleanup()
    renderApp('/app/discover?face=creators', f.api)
    expect(await screen.findByRole('link', { name: 'Creator 1' })).toBeTruthy()
    expect(screen.queryByText('Browse by interest')).toBeNull()
    cleanup()
    renderApp('/app/profile?edit=1', f.api)
    expect(await screen.findByRole('heading', { name: 'Your name' })).toBeTruthy()
    await waitFor(() => expect(screen.queryByText('Loading your details…')).toBeNull())
    expect(screen.queryByRole('heading', { name: 'About you' })).toBeNull()
  })

  it('People shows bios, follow reasons and shared interests, with no topics in the tab; a link from a topic narrows it to that interest', async () => {
    const f = fakeApi()
    f.setDetails('me', { topics: ['food'] })
    f.setDetails('c1', { identity: 'creator', bio: 'Budget recipes.', followReason: 'A new recipe every week', topics: ['food'] })
    f.setDetails('c2', { identity: 'both', topics: ['travel'] })
    renderApp('/app/discover?face=creators', f.api)
    const rows = await screen.findAllByTestId('person-row')
    expect(within(rows[0]).getByRole('link', { name: 'Creator 1' })).toBeTruthy()
    // SP-UX-003 D7: a card. Why they're suggested (a server reason code, here the fallback's: an interest shared),
    // what they say about themselves (why follow first, else the bio), and the whole card opens the profile.
    expect(within(rows[0]).getByTestId('person-reason').textContent).toBe('Shares topics you’re interested in')
    expect(within(rows[0]).getByRole('link', { name: 'Creator 1' }).getAttribute('href')).toBe('/app/u/creator_1')
    expect(within(rows[0]).getByTestId('person-statement').textContent).toBe('A new recipe every week')
    expect(within(rows[0]).queryByText('Budget recipes.')).toBeNull()
    // Personal interests are never shown as what someone posts about; no follower counts.
    expect(within(rows[0]).queryByTestId('person-topics')).toBeNull()
    expect(within(rows[0]).queryByText(/follower/i)).toBeNull()
    expect(within(rows[1]).getByTestId('person-reason').textContent).toBe('Something new to explore')
    expect(within(rows[1]).queryByTestId('person-statement')).toBeNull()
    // The goal question is private personalization: never a public label (unified account).
    expect(within(rows[0]).queryByText(/Creator ·/)).toBeNull()
    // SP-GAM-002 section 10: People is people only. No topic chips or topic results (they are on Topics).
    const panel = within(screen.getByTestId('people'))
    expect(panel.queryByRole('group')).toBeNull()
    for (const label of ['Everyone', 'Food & cooking', 'Money & business', 'Travel', 'Books & writing']) expect(panel.queryByRole('button', { name: label })).toBeNull()
    expect(screen.queryByTestId('people-narrowed')).toBeNull()
    cleanup()
    // From a topic's "People into" link (or Getting started): narrowed, said in one line, with a way back.
    renderApp('/app/discover?face=creators&interest=travel', f.api)
    expect(await screen.findByRole('link', { name: 'Creator 2' })).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Creator 1' })).toBeNull()
    expect(within(screen.getByTestId('people-narrowed')).getByText('People into Travel')).toBeTruthy()
    expect(screen.queryByText(/Creator and fan ·/)).toBeNull()
    fireEvent.click(within(screen.getByTestId('people-narrowed')).getByRole('button', { name: 'Show everyone' }))
    expect(await screen.findByRole('link', { name: 'Creator 1' })).toBeTruthy()
    expect(screen.queryByTestId('people-narrowed')).toBeNull()
    cleanup()
    renderApp('/app/discover?face=creators&interest=books', f.api)
    expect(await screen.findByText('Nobody has chosen Books & writing yet. Try another interest.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Show everyone' }))
    expect(await screen.findByRole('link', { name: 'Creator 1' })).toBeTruthy()
  })

  it("a member's page shows their bio and why to follow; their personal interests are never shown as creator topics (founder directive A)", async () => {
    const f = fakeApi()
    f.setDetails('c1', { identity: 'creator', bio: 'Budget recipes.', followReason: 'A new recipe every week', topics: ['food', 'music'] })
    renderApp('/app/u/creator_1', f.api)
    const about = await screen.findByTestId('member-about')
    expect(within(about).queryByText('Creator')).toBeNull()
    expect(within(about).getByText('Budget recipes.')).toBeTruthy()
    expect(within(about).getByTestId('member-follow-reason').textContent).toBe('Why follow: A new recipe every week')
    // Plain typography, no bordered box per attribute.
    expect(within(about).queryByText('Why follow', { exact: true })).toBeNull()
    // Interests are personalization (Make Splitpost yours), not what this member creates content about.
    expect(screen.queryByRole('list', { name: 'Interests' })).toBeNull()
    expect(screen.queryByTestId('profile-topics')).toBeNull()
    expect(within(screen.getByTestId('profile')).queryByText('Food & cooking')).toBeNull()
    cleanup()
    renderApp('/app/u/creator_2', f.api)
    expect(await screen.findByRole('heading', { name: 'Creator 2' })).toBeTruthy()
    expect(screen.queryByTestId('member-about')).toBeNull()
  })

  it('founder directive A: the posting topics a creator chose are chips (#E5EDE9) on their profile, the first three then "+N more", which reveals and hides the rest', async () => {
    const f = fakeApi()
    f.setDetails('c1', { topics: ['travel'] })
    f.api.memberCreatorTopics = async (id) => (id === 'c1' ? ['food', 'music', 'tech', 'books'] : [])
    renderApp('/app/u/creator_1', f.api)
    const chips = await screen.findByTestId('profile-topics')
    const list = within(chips).getByRole('list', { name: 'Topics Creator 1 creates content about' })
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Food & cooking', 'Music', 'Tech'])
    expect(within(list).getAllByRole('listitem')[0].className).toMatch(/bg-sp-topic-chip/)
    const more = within(chips).getByRole('button', { name: '+1 more topic' })
    expect(more.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(more)
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Food & cooking', 'Music', 'Tech', 'Books & writing'])
    fireEvent.click(within(chips).getByRole('button', { name: 'Show fewer topics' }))
    expect(within(list).getAllByRole('listitem')).toHaveLength(3)
    // Their personal interest (Travel) is never among them.
    expect(within(chips).queryByText('Travel')).toBeNull()
  })

  it('SP-ACT-001 R2.5: a sample creator’s profile carries the badge and the disclosure; nobody else’s does', async () => {
    const f = fakeApi()
    f.api.sampleCreators = async () => [{ id: 'c1', topic: 'int.food' }]
    renderApp('/app/u/creator_1', f.api)
    const identity = await screen.findByTestId('profile-identity')
    const badge = await within(identity).findByTestId('sample-creator-badge')
    expect(badge.textContent).toBe('Sample creator, run by Splitpost: a Splitpost-managed fictional account')
    const note = screen.getByTestId('sample-creator-disclosure')
    expect(within(note).getByRole('link', { name: 'About sample creators' }).getAttribute('href')).toBe('/app/about/sample-creators')
    // Following works as for anyone else.
    expect(within(screen.getByTestId('profile-actions')).getByRole('button', { name: /Follow/ })).toBeTruthy()
    cleanup()
    renderApp('/app/u/creator_2', f.api)
    expect(await screen.findByRole('heading', { name: 'Creator 2' })).toBeTruthy()
    expect(screen.queryByTestId('sample-creator-badge')).toBeNull()
    expect(screen.queryByTestId('sample-creator-disclosure')).toBeNull()
  })

  it('SP-ACT-001 R2.5 before 20270121000000: no badge, no disclosure, and the profile is as before', async () => {
    const f = fakeApi()
    f.api.sampleCreators = async () => null
    renderApp('/app/u/creator_1', f.api)
    expect(await screen.findByRole('heading', { name: 'Creator 1' })).toBeTruthy()
    await waitFor(() => expect(screen.getByTestId('profile-actions').textContent).toMatch(/Follow/))
    expect(screen.queryByTestId('sample-creator-badge')).toBeNull()
    expect(screen.queryByTestId('sample-creator-disclosure')).toBeNull()
  })

  it('Edit profile has the bio and why follow, no interests and no creator or consumer question; an earlier answer is kept as it was (BL-005)', async () => {
    const f = fakeApi()
    f.setDetails('me', { identity: 'fan', bio: 'Old bio', topics: ['tech'] })
    renderApp('/app/profile?edit=1', f.api)
    expect(await screen.findByRole('heading', { name: 'About you' })).toBeTruthy()
    expect(screen.queryByRole('radio', { name: /Find creators I'll love/ })).toBeNull()
    expect(screen.queryByTestId('creator-setup')).toBeNull()
    expect(screen.queryByText('Topics you post about')).toBeNull()
    // Interests are personalization (founder directive A): not in Edit profile.
    expect(within(screen.getByRole('form', { name: 'About you' })).queryByRole('button', { name: 'Music' })).toBeNull()
    expect((screen.getByLabelText('Short bio') as HTMLTextAreaElement).value).toBe('Old bio')
    fireEvent.change(screen.getByLabelText('Why should people follow you?'), { target: { value: 'Honest reviews' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save details' }))
    expect(await screen.findByText('Saved.')).toBeTruthy()
    // The stored interests are saved unchanged with the bio.
    expect(f.savedDetails.at(-1)).toEqual({ identity: 'fan', bio: 'Old bio', followReason: 'Honest reviews', topics: ['tech'] })
  })

  it('BL-002: one optional link in bio, checked, shown as a safe clickable link, and removable', async () => {
    expect(normalizeWebsite('mia.example.com')).toEqual({ url: 'https://mia.example.com' })
    expect(normalizeWebsite('  ')).toEqual({ url: null })
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'ftp://example.com', 'https://user:pw@example.com', 'http://localhost', 'https://exa mple.com', `https://example.com/${'a'.repeat(190)}`])
      expect(normalizeWebsite(bad)).toEqual({ error: 'website_invalid' })
    expect(websiteLabel('https://www.mia.example.com/')).toBe('mia.example.com')
    const f = fakeApi()
    renderApp('/app/profile?edit=1', f.api)
    const field = (await screen.findByLabelText('Website')) as HTMLInputElement
    fireEvent.change(field, { target: { value: 'javascript:alert(1)' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save details' }))
    expect(await screen.findByText(/Use a web address such as https:\/\/example\.com/)).toBeTruthy()
    expect(f.websites.get('me')).toBeUndefined()
    fireEvent.change(field, { target: { value: 'mia.example.com/shop' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save details' }))
    expect(await screen.findByText('Saved.')).toBeTruthy()
    expect(f.websites.get('me')).toBe('https://mia.example.com/shop')
    expect(field.value).toBe('https://mia.example.com/shop')
    // Shown on the profile as a link that opens safely in a new tab.
    cleanup()
    renderApp('/app/profile', f.api)
    const link = (await screen.findByTestId('member-website')) as HTMLAnchorElement
    expect(link.getAttribute('href')).toBe('https://mia.example.com/shop')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toBe('nofollow ugc noopener noreferrer')
    expect(link.textContent).toBe('mia.example.com/shop')
    // And to other members.
    f.websites.set('c1', 'https://creator.example.org')
    cleanup()
    renderApp('/app/u/creator_1', f.api)
    expect((await screen.findByTestId('member-website')).getAttribute('href')).toBe('https://creator.example.org')
    // Removing it: empty clears the link.
    cleanup()
    renderApp('/app/profile?edit=1', f.api)
    const again = (await screen.findByLabelText('Website')) as HTMLInputElement
    await waitFor(() => expect(again.value).toBe('https://mia.example.com/shop'))
    fireEvent.change(again, { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save details' }))
    expect(await screen.findByText('Saved.')).toBeTruthy()
    expect(f.websites.get('me')).toBeUndefined()
  })

  it('an empty feed suggests people who share your interests', async () => {
    const f = fakeApi()
    f.setDetails('me', { topics: ['music'] })
    f.setDetails('c3', { topics: ['music'], followReason: 'Live sets' })
    renderApp('/app', f.api)
    expect(await screen.findByText('Your feed is quiet')).toBeTruthy()
    const people = await screen.findByTestId('suggested-people')
    expect(within(within(people).getAllByRole('listitem')[0]).getByRole('link', { name: 'Creator 3' })).toBeTruthy()
  })
})

describe('reporting and moderation (20261124000000)', () => {
  it("reports a post with a reason and details, after a safety notice; you can't report your own; a second report says so", async () => {
    const f = fakeApi()
    f.seedPost('c1', 'Something unkind')
    f.follows.add(f.key('me', 'c1'))
    const mine = await f.api.createPost('My own post')
    expect(mine).toBeTruthy()
    // Your own post (on its own page: never on your own Home, UX-43): no Report, and its "···" menu has none.
    renderApp(`/app/post/${mine}`, f.api)
    await screen.findByText('My own post')
    const own = screen.getAllByTestId('post').find((p) => p.textContent?.includes('My own post'))!
    expect(within(own).queryByRole('button', { name: /^Report/ })).toBeNull()
    expect(within(own).queryByRole('button', { name: /^More options for this post/ })).toBeNull()
    fireEvent.click(within(own).getByRole('button', { name: 'More options for your post' }))
    expect(within(own).queryByRole('button', { name: /^Report/ })).toBeNull()
    cleanup()
    renderApp('/app', f.api)
    await screen.findByText('Something unkind')
    expect(screen.queryByText('My own post')).toBeNull()
    const theirs = screen.getAllByTestId('post').find((p) => p.textContent?.includes('Something unkind'))!
    // Report is in the post's "···" menu.
    fireEvent.click(within(theirs).getByRole('button', { name: 'More options for this post by Creator 1' }))
    fireEvent.click(within(theirs).getByRole('button', { name: 'Report this post by Creator 1' }))
    const dialog = await screen.findByRole('dialog', { name: 'Report this post' })
    expect(within(dialog).getByRole('note').textContent).toMatch(/Reporting isn't an emergency service\..*not around the clock.*call 911.*988/)
    expect(
      within(dialog)
        .getAllByRole('radio')
        .map((r) => r.closest('label')?.textContent),
    ).toEqual([
      'Spam or scam',
      'Harassment or bullying',
      'Hate or discrimination',
      'Nudity or sexual content',
      'Violence or threats',
      'Self-harm',
      'Impersonation',
      'Something else',
    ])
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send report' }))
    expect((await within(dialog).findByRole('alert')).textContent).toBe('Choose a reason.')
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Harassment or bullying' }))
    fireEvent.change(within(dialog).getByLabelText('Anything else we should know? (optional)'), { target: { value: '  It keeps happening.  ' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send report' }))
    const sent = await within(dialog).findByTestId('report-sent')
    expect(sent.textContent).toMatch(/Thanks for letting us know\. We'll review this\./)
    expect(sent.textContent).toMatch(/isn't told who reported them/)
    expect(sent.textContent).toMatch(/isn't removed just because it was reported/)
    expect(f.reports).toHaveLength(1)
    expect(f.reports[0]).toMatchObject({ targetType: 'post', reason: 'harassment', details: 'It keeps happening.' })
    // Reporting hides nothing.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }))
    expect(screen.getByText('Something unkind')).toBeTruthy()
    // Again: already reported.
    fireEvent.click(within(theirs).getByRole('button', { name: 'Report this post by Creator 1' }))
    const again = await screen.findByRole('dialog', { name: 'Report this post' })
    fireEvent.click(within(again).getByRole('radio', { name: 'Spam or scam' }))
    fireEvent.click(within(again).getByRole('button', { name: 'Send report' }))
    expect((await within(again).findByTestId('report-sent')).textContent).toMatch(/You've already reported this\. We'll review it\./)
    expect(f.reports).toHaveLength(1)
  })

  it('a threat or self-harm report says it is reviewed first, but not around the clock', async () => {
    const f = fakeApi()
    renderApp('/app/u/creator_2', f.api)
    fireEvent.click(await screen.findByRole('button', { name: 'More options for Creator 2' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Report Creator 2' }))
    const dialog = await screen.findByRole('dialog', { name: 'Report Creator 2' })
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Self-harm' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send report' }))
    expect((await within(dialog).findByTestId('report-sent')).textContent).toMatch(
      /reviewed first, but not around the clock\. If someone is in danger now, call 911/,
    )
    expect(f.reports[0]).toMatchObject({ targetType: 'profile', targetId: 'c2', reason: 'self_harm' })
  })

  it('on a database without moderation, nothing new is shown', async () => {
    const f = fakeApi('me', { moderation: 'absent' })
    f.seedPost('c1', 'Hello')
    f.follows.add(f.key('me', 'c1'))
    renderApp('/app', f.api)
    await screen.findByText('Hello')
    expect(screen.queryByRole('button', { name: /^Report/ })).toBeNull()
  })

  it('members who are not moderators see no Moderation link, and the page is not available', async () => {
    const f = fakeApi()
    renderApp('/app/settings', f.api)
    await screen.findByRole('heading', { name: 'Settings' })
    expect(screen.getAllByRole('link', { name: /Your account/ }).length).toBeGreaterThan(0)
    expect(screen.queryByRole('link', { name: /Moderation/ })).toBeNull()
    cleanup()
    renderApp('/app/moderation', f.api)
    expect(await screen.findByText("This page isn't available")).toBeTruthy()
  })

  it('v8.1 (20270131600000): a reported post\'s story is kept with the report and shown to the moderator under its caption', async () => {
    const f = fakeApi('me', { moderator: true })
    const p1 = f.seedPost('c1', 'Into the fire')
    const r = f.seedReport({
      reporter: 'c3',
      targetType: 'post',
      targetId: p1,
      owner: 'c1',
      reason: 'harassment',
      details: null,
      snapshot: { body: 'Into the fire', author_username: 'creator_1', author_display_name: 'Creator 1', story: 'A long story with something rude in paragraph nine.' },
    })
    renderApp(`/app/moderation/${r}`, f.api)
    const story = await screen.findByTestId('mod-report-story')
    expect(story.textContent).toBe('StoryA long story with something rude in paragraph nine.')
    expect(screen.getByText('Into the fire')).toBeTruthy()
    cleanup()
    // A post with no story: no Story section.
    const r2 = f.seedReport({ reporter: 'c3', targetType: 'post', targetId: p1, owner: 'c1', reason: 'spam', details: null, snapshot: { body: 'Into the fire', author_username: 'creator_1', author_display_name: 'Creator 1' } })
    renderApp(`/app/moderation/${r2}`, f.api)
    await screen.findByText('Into the fire')
    expect(screen.queryByTestId('mod-report-story')).toBeNull()
  })

  it('a moderator reviews the queue (safety first), hides a post everywhere, restores it, and dismisses another', async () => {
    const f = fakeApi('me', { moderator: true })
    const p1 = f.seedPost('c1', 'A rude post')
    const p2 = f.seedPost('c2', 'A harmless post')
    f.follows.add(f.key('me', 'c1'))
    f.follows.add(f.key('me', 'c2'))
    const rRude = f.seedReport({
      reporter: 'c3',
      targetType: 'post',
      targetId: p1,
      owner: 'c1',
      reason: 'harassment',
      details: 'Aimed at me.',
      snapshot: { body: 'A rude post', author_username: 'creator_1', author_display_name: 'Creator 1' },
    })
    f.seedReport({
      reporter: 'c4',
      targetType: 'post',
      targetId: p2,
      owner: 'c2',
      reason: 'violence',
      details: null,
      snapshot: { body: 'A harmless post', author_username: 'creator_2', author_display_name: 'Creator 2' },
    })
    renderApp('/app/settings', f.api)
    fireEvent.click(await screen.findByRole('link', { name: 'Moderation' }))
    const list = await screen.findByRole('list', { name: 'Open reports' })
    const items = within(list).getAllByRole('listitem')
    expect(items[0].textContent).toMatch(/Priority: safety.*Violence or threats/)
    expect(items[1].textContent).toMatch(/Harassment or bullying.*@creator_1/)
    // Nothing identifies who reported.
    expect(document.body.textContent).not.toMatch(/creator_3|Creator 3|creator_4|Creator 4/)
    fireEvent.click(within(items[1]).getByRole('link'))
    expect(await screen.findByText('Aimed at me.')).toBeTruthy()
    expect(screen.getByText('Visible to members')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Note for the record (optional)'), { target: { value: 'Targeted.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Hide' }))
    expect(await screen.findByText('Hidden. Members can no longer see it.')).toBeTruthy()
    expect(await screen.findByText('Hidden by a moderator')).toBeTruthy()
    expect(f.modActions.at(-1)).toEqual({ action: 'hide', report: rRude, note: 'Targeted.' })
    cleanup()
    renderApp('/app', f.api)
    await screen.findByText('A harmless post')
    expect(screen.queryByText('A rude post')).toBeNull()
    cleanup()
    renderApp(`/app/moderation/${rRude}`, f.api)
    fireEvent.click(await screen.findByRole('button', { name: 'Restore' }))
    expect(await screen.findByText('Restored. Members can see it again.')).toBeTruthy()
    cleanup()
    renderApp('/app', f.api)
    expect(await screen.findByText('A rude post')).toBeTruthy()
    cleanup()
    renderApp('/app/moderation', f.api)
    const open = await screen.findByRole('list', { name: 'Open reports' })
    fireEvent.click(within(within(open).getAllByRole('listitem')[0]).getByRole('link'))
    fireEvent.click(await screen.findByRole('button', { name: 'Dismiss' }))
    expect(await screen.findByText('Dismissed. Nothing was changed.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Hide' })).toBeTruthy()
    expect(f.modActions.map((a) => a.action)).toEqual(['hide', 'restore', 'dismiss'])
  })
})

describe('accessible names match what is visible (WCAG 2.5.3)', () => {
  it('Like, comments and catch-up are named from their visible text, with no aria-label overriding it', async () => {
    const f = fakeApi()
    f.follows.add(f.key('me', 'c1'))
    f.followedAt.set(f.key('me', 'c1'), 0)
    f.clique.add(f.key('me', 'c1'))
    const id = f.seedPost('c1', 'Named from what you see')
    renderApp('/app', f.api)
    const post = within((await screen.findAllByTestId('post')).find((p) => p.textContent?.includes('Named from what you see'))!)
    const like = post.getByRole('button', { name: 'Like' })
    // UX-07: comments open inline; with none yet the control says "Comment".
    const comments = post.getByRole('button', { name: 'Comment' })
    expect(like.getAttribute('aria-label')).toBeNull()
    // SP-UX-001 r2: icons with counts, as in familiar apps; no visible zero, the name still says "Like" and "Comment".
    expect(like.textContent).toBe('Like')
    expect(comments.getAttribute('aria-label')).toBeNull()
    expect(comments.textContent).toBe('Comment')
    fireEvent.click(like)
    expect(await post.findByRole('button', { name: 'Unlike, 1 like' })).toBeTruthy()
    const row = within(await screen.findByRole('region', { name: 'Your Clique' }))
    const link = await row.findByRole('link', { name: 'Creator 1 has 1 new post' })
    expect(link.getAttribute('aria-label')).toBeNull()
    expect(link.textContent).toContain('Creator 1')
    expect(id).toBeTruthy()
  })
})

describe('Clique confirmation (the suggestion card fix)', () => {
  // SP-ACT-001 R1.10: the "People you might like" step left first run (Home's suggestions are compact rows with one-tap Follow);
  // the confirmation with "Join Clique" is the same RelationshipButtons wherever it shows in full, as on a member's page.
  async function toSuggestions(f: ReturnType<typeof fakeApi>) {
    f.setDetails('c1', { topics: ['food'], followReason: 'Recipes' })
    renderApp('/app/u/creator_1', f.api)
    await screen.findByRole('button', { name: 'Follow Creator 1' })
    return within(document.body)
  }

  it('after adding someone, the card says "Added to your Clique!" and shows "In your Clique", and stays that way; Discover agrees after navigating', async () => {
    const f = fakeApi('me')
    const card = await toSuggestions(f)
    fireEvent.click(card.getByRole('button', { name: 'Follow Creator 1' }))
    const confirmation = within(await card.findByTestId('follow-confirmation'))
    fireEvent.click(confirmation.getByRole('button', { name: 'Join Clique (Creator 1)' }))
    expect((await card.findByTestId('relationship-notice')).textContent).toBe('Added to your Clique!')
    const inClique = card.getByRole('button', { name: 'In your Clique (Creator 1, tap to remove)' })
    expect(inClique.textContent?.trim()).toMatch(/^In your Clique/)
    expect(inClique.querySelector('svg')).toBeTruthy() // the check mark
    // It keeps the right state after the reads settle.
    await new Promise((r) => setTimeout(r, 50))
    expect(card.getByRole('button', { name: 'In your Clique (Creator 1, tap to remove)' })).toBeTruthy()
    expect(card.queryByRole('button', { name: 'Join Clique (Creator 1)' })).toBeNull()
    expect(f.clique.has(f.key('me', 'c1'))).toBe(true)
    // Discover shows the same (server) state.
    cleanup()
    renderApp('/app/discover?face=creators', f.api)
    // Discover's People card (SP-UX-003) shows the follow; the Clique choice is on the profile.
    expect(await screen.findByRole('button', { name: 'Following Creator 1, tap to unfollow' })).toBeTruthy()
  })

  it('a double tap sends one request; a failure shows a clear message and changes nothing', async () => {
    const f = fakeApi('me')
    let calls = 0
    const add = f.api.cliqueAdd.bind(f.api)
    f.api.cliqueAdd = async (id) => {
      calls++
      await new Promise((r) => setTimeout(r, 30))
      return add(id)
    }
    const card = await toSuggestions(f)
    fireEvent.click(card.getByRole('button', { name: 'Follow Creator 1' }))
    const button = await within(await card.findByTestId('follow-confirmation')).findByRole('button', { name: 'Join Clique (Creator 1)' })
    f.failures.cliqueAdd = new AppApiError('rate_limited')
    fireEvent.click(button)
    expect((await card.findByRole('alert')).textContent).toMatch(/going a little fast/)
    expect(card.getByRole('button', { name: 'Join Clique (Creator 1)' })).toBeTruthy()
    expect(f.clique.has(f.key('me', 'c1'))).toBe(false)
    delete f.failures.cliqueAdd
    calls = 0
    const again = card.getByRole('button', { name: 'Join Clique (Creator 1)' })
    fireEvent.click(again)
    fireEvent.click(again)
    expect((await card.findByTestId('relationship-notice')).textContent).toBe('Added to your Clique!')
    expect(calls).toBe(1)
  })

  it('removing from the Clique and unfollowing say so clearly', async () => {
    const f = fakeApi()
    f.follows.add(f.key('me', 'c1'))
    f.clique.add(f.key('me', 'c1'))
    renderApp('/app/u/creator_1', f.api)
    fireEvent.click(await screen.findByRole('button', { name: 'In your Clique (Creator 1, tap to remove)' }))
    // SP-PRODUCT-004: confirmed in view first.
    expect(await screen.findByRole('dialog', { name: 'Remove Creator 1 from your Clique?' })).toBeTruthy()
    fireEvent.click(screen.getByTestId('remove-clique-confirm'))
    expect((await screen.findByTestId('relationship-notice')).textContent).toBe('Removed from your Clique. You still follow Creator 1.')
    fireEvent.click(screen.getByRole('button', { name: 'Following (Creator 1, tap to unfollow)' }))
    expect((await screen.findByTestId('relationship-notice')).textContent).toBe('You unfollowed Creator 1.')
    expect(screen.getByRole('button', { name: 'Follow Creator 1' })).toBeTruthy()
  })
})

describe('profile pictures (20261125000000)', () => {
  it('crop maths: the photo always covers the square, and the saved part is what is shown', () => {
    expect(coverScale(1024, 768, 240)).toBeCloseTo(240 / 768)
    expect(clampOffset(10, 400, 240)).toBe(0) // can't leave a gap on the left
    expect(clampOffset(-500, 400, 240)).toBe(-160) // or on the right
    expect(clampOffset(-80, 400, 240)).toBe(-80)
    const s = coverScale(1000, 500, 240) * 2 // zoomed in 2x
    expect(sourceRect({ x: -100, y: -60, scale: s, view: 240 })).toEqual({ sx: 100 / s, sy: 60 / s, size: 240 / s })
  })

  it('shows pictures wherever members appear, and initials for everyone else', async () => {
    const f = fakeApi()
    f.pictures.set('c1', 'https://pics.test/c1.jpg')
    f.follows.add(f.key('me', 'c1'))
    f.seedPost('c1', 'With a picture')
    f.seedPost('c2', 'Without one')
    f.follows.add(f.key('me', 'c2'))
    const view = renderApp('/app', f.api)
    await screen.findByText('With a picture')
    await waitFor(() => expect(view.container.querySelector('img[src="https://pics.test/c1.jpg"]')).toBeTruthy())
    const other = screen.getAllByTestId('post').find((p) => p.textContent?.includes('Without one'))!
    expect(other.querySelector('img[src^="https://pics.test"]')).toBeNull()
    cleanup()
    const d = renderApp('/app/discover?face=creators', f.api)
    await screen.findByRole('link', { name: 'Creator 1' })
    await waitFor(() => expect(d.container.querySelector('img[src="https://pics.test/c1.jpg"]')).toBeTruthy())
  })

  it('the Profile picture sheet: Choose a photo, Remove profile picture and Cancel (no Take a photo where the device has no camera capture); refuses non-photos and huge files, and removes after confirming', async () => {
    const f = fakeApi()
    f.pictures.set('me', 'https://pics.test/me.jpg')
    renderApp('/app/profile?edit=1', f.api)
    fireEvent.click(await screen.findByRole('button', { name: 'Change profile picture' }))
    expect(await screen.findByRole('dialog', { name: 'Profile picture' })).toBeTruthy()
    const editor = within(await screen.findByTestId('avatar-editor'))
    const options = within(editor.getByRole('group', { name: 'Profile picture options' }))
    expect(options.getAllByRole('button').map((b) => b.textContent)).toEqual(['Choose a photo', 'Remove profile picture', 'Cancel'])
    const input = editor.getByTestId('avatar-file') as HTMLInputElement
    expect(input.type).toBe('file')
    expect(input.getAttribute('accept')).toBe('image/*')
    expect(input.hasAttribute('capture')).toBe(false) // phones offer camera AND gallery from Choose a photo
    expect(editor.queryByTestId('avatar-camera')).toBeNull()
    fireEvent.change(input, { target: { files: [new File(['%PDF'], 'notes.pdf', { type: 'application/pdf' })] } })
    expect((await editor.findByRole('alert')).textContent).toMatch(/Please choose a photo/)
    const huge = new File(['x'], 'huge.jpg', { type: 'image/jpeg' })
    Object.defineProperty(huge, 'size', { value: 16 * 1024 * 1024 })
    fireEvent.change(input, { target: { files: [huge] } })
    expect((await editor.findByRole('alert')).textContent).toMatch(/under 15 MB/)
    expect(f.pictureCalls).toEqual([])
    fireEvent.click(editor.getByRole('button', { name: 'Remove profile picture' }))
    fireEvent.click(editor.getByRole('button', { name: 'Remove' }))
    // Said in the field and in a toast.
    expect((await screen.findAllByText('Profile picture removed. Your initials show instead.')).length).toBeGreaterThan(0)
    expect(f.pictureCalls).toEqual(['remove'])
    expect(f.pictures.has('me')).toBe(false)
  })

  it('the Profile picture sheet offers Take a photo (the camera itself) where the device supports it; no Remove without a picture', async () => {
    const f = fakeApi()
    const matchMedia = window.matchMedia
    window.matchMedia = ((q: string) => ({ matches: q === '(pointer: coarse)', media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
    try {
      renderApp('/app/profile?edit=1', f.api)
      fireEvent.click(await screen.findByRole('button', { name: 'Add profile picture' }))
      const editor = within(await screen.findByTestId('avatar-editor'))
      const options = within(editor.getByRole('group', { name: 'Profile picture options' }))
      expect(options.getAllByRole('button').map((b) => b.textContent)).toEqual(['Choose a photo', 'Take a photo', 'Cancel'])
      expect(editor.getByTestId('avatar-camera').getAttribute('capture')).toBe('user')
    } finally {
      window.matchMedia = matchMedia
    }
  })

  it('founder directive B3: the photo is the last, optional step of first run, with the exact wording; both skips go straight in without a picture', async () => {
    const f = fakeApi('me', { details: 'new' })
    seenWelcome()
    renderApp('/app', f.api)
    await screen.findByRole('heading', { name: 'What are you into?' })
    expect(screen.queryByTestId('first-run-photo')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    const step = within(await screen.findByTestId('first-run-photo'))
    expect(step.getByRole('heading', { level: 1 }).textContent).toBe("Let's put a face to your name.")
    expect(step.getByText('Help people recognize you and make your Splitpost profile feel like you.')).toBeTruthy()
    expect(step.getByText('Make your profile yours.')).toBeTruthy()
    expect(step.getByTestId('photo-add').textContent).toBe('Add profile picture')
    expect(step.getByTestId('photo-later').textContent).toBe("I'll do this later")
    expect(step.getByTestId('photo-skip').textContent).toBe('Skip for now')
    // Last step: 3 of 3 (name, interests, photo), marked optional. Interests were already saved: onboarding is complete without a picture.
    expect(screen.getByText(/Step 3 of 3: Profile picture/)).toBeTruthy()
    expect(f.savedDetails).toHaveLength(1)
    // "Skip for now" (upper right) enters Splitpost without a picture.
    fireEvent.click(step.getByTestId('photo-skip'))
    await screen.findByRole('heading', { name: 'Discover', level: 1 })
    expect(f.pictureCalls).toEqual([])
    // Not shown again.
    cleanup()
    renderApp('/app', f.api)
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeTruthy()
    expect(screen.queryByTestId('first-run-photo')).toBeNull()
    cleanup()
    renderApp('/app/profile?edit=1', f.api)
    const field = within(await screen.findByTestId('profile-picture-field'))
    expect(field.getByText('Profile picture')).toBeTruthy()
    expect(field.getByRole('button', { name: 'Add profile picture' })).toBeTruthy()
  })

  it('founder directive B3: an interrupted member resumes on the photo step; Add profile picture opens the Profile picture sheet, and Cancel keeps them on the step', async () => {
    const f = fakeApi('me', { details: 'new' })
    seenWelcome()
    renderApp('/app', f.api)
    fireEvent.click(await screen.findByTestId('interests-skip-top'))
    await screen.findByTestId('first-run-photo')
    // Interrupted here (a reload): the photo step again, never the interests or welcome.
    cleanup()
    renderApp('/app', f.api)
    const step = within(await screen.findByTestId('first-run-photo'))
    fireEvent.click(step.getByTestId('photo-add'))
    const sheet = within(await screen.findByTestId('avatar-editor'))
    expect(screen.getByRole('dialog', { name: 'Profile picture' })).toBeTruthy()
    fireEvent.click(sheet.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByTestId('avatar-editor')).toBeNull())
    expect(screen.getByTestId('first-run-photo')).toBeTruthy()
    fireEvent.click(screen.getByTestId('photo-later'))
    await screen.findByRole('heading', { name: 'Discover', level: 1 })
    expect(f.pictureCalls).toEqual([])
  })

  it('founder directive B3: an existing member who finished first run is never sent to the photo step', async () => {
    const f = fakeApi()
    renderApp('/app', f.api)
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeTruthy()
    expect(screen.queryByTestId('first-run-photo')).toBeNull()
  })

  it('when picture links fail (function unavailable), the feed, profiles and setup keep working with initials', async () => {
    const f = fakeApi('me', { details: 'new' })
    seenWelcome()
    f.failures.avatarLinks = new AppApiError('not_available')
    f.failures.removeAvatar = new AppApiError('not_available')
    f.pictures.set('me', 'https://pics.test/me.jpg')
    f.follows.add(f.key('me', 'c1'))
    f.seedPost('c1', 'Still readable')
    renderApp('/app', f.api)
    // Setup still works: the interests step, the optional photo step, then Discover.
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }))
    await skipPhotoStep()
    await screen.findByRole('heading', { name: 'Discover', level: 1 })
    cleanup()
    renderApp('/app', f.api)
    expect(await screen.findByText('Still readable')).toBeTruthy()
    expect(document.querySelector('img[src^="https://pics.test"]')).toBeNull()
    cleanup()
    renderApp('/app/profile?edit=1', f.api)
    expect(await screen.findByRole('heading', { name: 'Your name' })).toBeTruthy()
    expect(await screen.findByRole('heading', { name: 'About you' })).toBeTruthy()
  })

  it('saving or removing a picture while the function is unavailable says so plainly', async () => {
    const f = fakeApi()
    f.pictures.set('me', 'https://pics.test/me.jpg')
    f.failures.removeAvatar = new AppApiError('not_available')
    renderApp('/app/profile?edit=1', f.api)
    fireEvent.click(await screen.findByRole('button', { name: 'Change profile picture' }))
    const editor = within(await screen.findByTestId('avatar-editor'))
    fireEvent.click(editor.getByRole('button', { name: 'Remove profile picture' }))
    fireEvent.click(editor.getByRole('button', { name: 'Remove' }))
    expect((await editor.findByRole('alert')).textContent).toMatch(/isn't available yet/)
    expect(f.pictures.has('me')).toBe(true)
  })

  it('moderators clean up unused picture files only after a dry run and the exact phrase', async () => {
    const f = fakeApi('me', { moderator: true })
    f.storage.unused = 2
    f.storage.bytes = 40_000
    renderApp('/app/moderation', f.api)
    const panel = within(await screen.findByTestId('storage-cleanup'))
    fireEvent.click(panel.getByRole('button', { name: 'Check for unused files' }))
    expect(await panel.findByText(/2 unused files \(40 KB\)/)).toBeTruthy()
    const run = panel.getByRole('button', { name: 'Delete 2 files' }) as HTMLButtonElement
    expect(run.disabled).toBe(true)
    fireEvent.change(panel.getByLabelText(/to confirm/), { target: { value: 'delete 2 files' } })
    expect(run.disabled).toBe(true)
    fireEvent.change(panel.getByLabelText(/to confirm/), { target: { value: 'DELETE 2 FILES' } })
    fireEvent.click(run)
    expect(await panel.findByText('Deleted 2 unused files.')).toBeTruthy()
  })

  it('members who are not moderators never see storage cleanup', async () => {
    const f = fakeApi()
    renderApp('/app/moderation', f.api)
    expect(await screen.findByText("This page isn't available")).toBeTruthy()
    expect(screen.queryByTestId('storage-cleanup')).toBeNull()
  })
})

/**
 * SP-UX-003 UX-03: chooses a topic the way a member does: the "Choose a topic"
 * field opens the sheet, and a tile under "All topics" chooses it (and closes the sheet).
 */
async function pickTopic(name: string | RegExp, scope: ReturnType<typeof within> | typeof screen = screen) {
  fireEvent.click(await scope.findByRole('button', { name: /^Choose a topic/ }))
  const sheet = within(await screen.findByRole('dialog', { name: 'Choose a topic' }))
  fireEvent.click(within(sheet.getByRole('region', { name: 'All topics' })).getByRole('button', { name }))
}

describe('feed and posting', () => {
  it('starts quiet, points to Discover, and shows your own post after posting', async () => {
    const { api } = fakeApi('me', { photos: true })
    renderApp('/app', api)
    const quiet = within(await screen.findByTestId('quiet-feed'))
    expect(quiet.getByText('Your feed is quiet')).toBeTruthy()
    // Decision 6 (Dec 1): one line, and the way to find people stays.
    expect(quiet.getByText('Your feed. Your connections.')).toBeTruthy()
    expect(screen.queryByText(/Nobody is added/)).toBeNull()
    expect(quiet.getByRole('link', { name: 'Discover people' }).getAttribute('href')).toBe('/app/discover?face=creators')
    // Home opens on content: posting is in Create (approved design, V1).
    expect(screen.queryByLabelText('Write a post')).toBeNull()
    fireEvent.click(screen.getAllByRole('link', { name: 'Create' })[0])
    fireEvent.change(await screen.findByLabelText('Write a post'), { target: { value: '  My first post  ' } })
    // Visual first: text alone never posts; Publish waits, and says why, until a photo or video is attached.
    expect((screen.getByRole('button', { name: 'Publish' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByTestId('composer-needs-media').textContent).toBe('Add a photo or video to post. The caption is optional.')
    await attachPhoto()
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    expect(await screen.findByText('My first post')).toBeTruthy()
  })

  it('SP-PRODUCT-007 founder decision B1 (Dec 23): with visual_first off (Production today), the composer posts text alone exactly as before the release, and nothing asks for a photo', async () => {
    const { api } = fakeApi('me', { photos: true })
    const features = api.features.bind(api)
    api.features = async () => ({ ...(await features())!, visualFirst: false })
    const created = vi.spyOn(api, 'createPost')
    renderApp('/app', api)
    await screen.findByTestId('quiet-feed')
    fireEvent.click(screen.getAllByRole('link', { name: 'Create' })[0])
    fireEvent.change(await screen.findByLabelText('Write a post'), { target: { value: '  My first post  ' } })
    expect(screen.queryByTestId('composer-needs-media')).toBeNull()
    expect((screen.getByRole('button', { name: 'Publish' }) as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    expect(await screen.findByText('My first post')).toBeTruthy()
    expect(created).toHaveBeenCalledTimes(1)
  })

  it('sends a post once even if the form is submitted twice in the same tick', async () => {
    const { api } = fakeApi('me', { photos: true })
    const sent: string[] = []
    const createPhotoPost = api.createPhotoPost.bind(api)
    api.createPhotoPost = async (body, requestId, uploadId, description) => {
      sent.push(body)
      return createPhotoPost(body, requestId, uploadId, description)
    }
    renderApp('/app/new', api)
    await screen.findByLabelText('Write a post')
    fireEvent.change(screen.getByLabelText('Write a post'), { target: { value: 'Only once, please' } })
    await attachPhoto()
    const form = screen.getByLabelText('Write a post').closest('form')!
    // Both events land before React re-renders, as with a fast double click.
    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    // Publishing returns to Home (UX-46), where your own posts never show (UX-43): View post opens it.
    fireEvent.click(await screen.findByRole('button', { name: 'View post' }))
    expect(await screen.findByTestId('post')).toBeTruthy()
    expect(sent).toEqual(['Only once, please'])
    expect(screen.getAllByTestId('post')).toHaveLength(1)
  })

  it('SP-PRODUCT-004: a new post appears on Home straight after publishing, once, and is still there after a refresh', async () => {
    window.sessionStorage.clear()
    const { api } = fakeApi('me', { photos: true })
    const view = renderApp('/app/new', api)
    await screen.findByLabelText('Write a post')
    fireEvent.change(screen.getByLabelText('Write a post'), { target: { value: 'Fresh from Create' } })
    await attachPhoto()
    fireEvent.submit(screen.getByLabelText('Write a post').closest('form')!)
    // Home opens with the post in it: no manual refresh, no second copy.
    await screen.findByRole('button', { name: 'View post' })
    await waitFor(() => expect(screen.getAllByText('Fresh from Create')).toHaveLength(1))
    expect(screen.getByTestId('toast-region').textContent).toContain(POSTED_TOAST)
    // A refresh (a new members area in the same tab) still shows it once.
    // A browser refresh keeps sessionStorage and runs no React cleanup; unmounting here runs the sign-out cleanup
    // (clearSessionCaches), so keep what the tab would keep and the in-memory lists are gone, as after a refresh.
    const tab = Object.fromEntries(Object.keys(window.sessionStorage).map((k) => [k, window.sessionStorage.getItem(k)!]))
    view.unmount()
    for (const [k, v] of Object.entries(tab)) window.sessionStorage.setItem(k, v)
    clearLoadCache()
    renderApp('/app', api)
    await waitFor(() => expect(screen.getAllByText('Fresh from Create')).toHaveLength(1))
    window.sessionStorage.clear()
  })

  it('SP-PRODUCT-004 (founder decision Dec 14): Camera opens the live camera (rear for a post, front for a take) and never a file picker; Library alone opens existing media', async () => {
    window.sessionStorage.clear()
    const track = { stop: vi.fn() }
    const getUserMedia = vi.fn(async () => ({ getTracks: () => [track] }))
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia, enumerateDevices: async () => [] }, configurable: true })
    HTMLMediaElement.prototype.play = vi.fn(async () => undefined) as unknown as HTMLMediaElement['play']
    const picks = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined)
    try {
      const { api, seedPost } = fakeApi('me', { photos: true, video: true })
      const features = api.features.bind(api)
      api.features = async () => ({ ...(await features())!, composerV2: true, photos: true, videoPosts: true, reactions: true, reactionsAvailable: true, liveCamera: true })
      api.postReactions = async (ids: string[]) => Object.fromEntries(ids.map((i) => [i, { takes: 0, takeAllowed: true, reaction: null }]))
      renderApp('/app/new', api)
      await waitFor(() => expect(screen.getByTestId('post-composer').dataset.variant).toBe('simple'))
      expect(screen.queryByTestId('camera-input')).toBeNull()
      fireEvent.click(await screen.findByRole('button', { name: 'Camera: take a photo or record a video' }))
      // The device permission prompt is asked for inside the tap itself, before anything renders.
      expect(getUserMedia).toHaveBeenCalledTimes(1)
      expect(getUserMedia).toHaveBeenCalledWith({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      const cam = await screen.findByTestId('live-camera')
      expect(cam.dataset.facing).toBe('environment')
      await waitFor(() => expect(screen.getByTestId('live-camera').querySelector('video')?.hidden).toBe(false))
      expect(getUserMedia).toHaveBeenCalledTimes(1)
      expect(picks).not.toHaveBeenCalled()
      // Library is the explicit way to existing media: it closes the camera and opens the picker.
      fireEvent.click(screen.getByRole('button', { name: 'Library: upload a photo or video' }))
      expect(picks).toHaveBeenCalledTimes(1)
      expect(screen.queryByTestId('live-camera')).toBeNull()
      expect(track.stop).toHaveBeenCalled()
      cleanup()
      // Add Your Take: the same camera, front first. A reaction is a video (founder decision, Dec 27): the camera records a
      // video (so it asks for the microphone too) and Library takes videos only.
      const id = seedPost('c1', 'The original thought')
      renderApp(`/app/new?take=${id}`, api)
      await waitFor(() => expect(screen.getByTestId('post-composer').dataset.variant).toBe('simple'))
      expect(screen.queryByRole('button', { name: 'Camera: take a photo or record a video' })).toBeNull()
      const before = getUserMedia.mock.calls.length
      fireEvent.click(await screen.findByRole('button', { name: 'Camera: record a video' }))
      expect(getUserMedia).toHaveBeenCalledTimes(before + 1)
      expect((await screen.findByTestId('live-camera')).dataset.facing).toBe('user')
      await waitFor(() => expect(getUserMedia).toHaveBeenLastCalledWith({ video: { facingMode: { ideal: 'user' } }, audio: true }))
      expect(screen.getByRole('button', { name: 'Library: upload a video' })).toBeTruthy()
      expect(picks).toHaveBeenCalledTimes(1)
    } finally {
      picks.mockRestore()
      Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true })
    }
  })

  it('SP-PRODUCT-004 (composer_v2 on): the simplified composer publishes through the same path, with Camera, Library, @ and Publish in one bar', async () => {
    window.sessionStorage.clear()
    const { api } = fakeApi('me', { photos: true })
    const features = api.features.bind(api)
    api.features = async () => ({ ...(await features())!, composerV2: true, liveCamera: true })
    const created = vi.spyOn(api, 'createPhotoPost')
    renderApp('/app/new', api)
    await waitFor(() => expect(screen.getByTestId('post-composer').dataset.variant).toBe('simple'))
    const text = screen.getByLabelText('Write a post') as HTMLTextAreaElement
    expect(text.getAttribute('placeholder')).toBe('What would you like to share?')
    expect(within(screen.getByTestId('composer-bar')).getByRole('heading', { name: 'Create post' })).toBeTruthy()
    const bar = within(screen.getByTestId('composer-toolbar'))
    // v8.3: the switches are known from the first frame once loaded, so the composer can show before the photo status
    // has answered (Camera and Library join the bar then): the same four, once it has.
    await waitFor(() => expect(bar.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['Camera: take a photo or record a video', 'Library: upload a photo or video', 'Mention someone', 'Topic: add a topic']))
    // Without design_v2 (Porcelain replaces Signature in place), Create keeps this layout: no Photo / Video / Text choices.
    expect(screen.queryByTestId('create-modes')).toBeNull()
    // Post sits at the top right (founder decision, Dec 17).
    const head = within(screen.getByTestId('composer-bar'))
    expect((head.getByRole('button', { name: 'Post' }) as HTMLButtonElement).disabled).toBe(true)
    // The counter stays out of the way until it matters.
    expect(screen.queryByTestId('composer-count')).toBeNull()
    // @ at the cursor, with a space before it when it would join a word.
    fireEvent.change(text, { target: { value: 'Thanks' } })
    text.setSelectionRange(6, 6)
    fireEvent.click(bar.getByRole('button', { name: 'Mention someone' }))
    expect(text.value).toBe('Thanks @')
    fireEvent.change(text, { target: { value: 'Simplified and published' } })
    // Visual first: the caption alone never posts.
    expect((head.getByRole('button', { name: 'Post' }) as HTMLButtonElement).disabled).toBe(true)
    await attachPhoto()
    fireEvent.click(head.getByRole('button', { name: 'Post' }))
    await screen.findByRole('button', { name: 'View post' })
    expect(created).toHaveBeenCalledTimes(1)
    expect(created.mock.calls[0][0]).toBe('Simplified and published')
    await waitFor(() => expect(screen.getAllByText('Simplified and published')).toHaveLength(1))
    window.sessionStorage.clear()
  })

  it('SP-PRODUCT-004 B1 (mentions on): typing @ offers people, connected first, and choosing one writes their handle; off, nothing is asked', async () => {
    const { api } = fakeApi()
    const features = api.features.bind(api)
    api.features = async () => ({ ...(await features())!, composerV2: true, mentions: true })
    const suggest = vi.fn(async (q: string) =>
      [
        { id: 'u-mia', username: 'mia', displayName: 'Mia Chen', connected: true },
        { id: 'u-mike', username: 'mike_r', displayName: 'Mike R', connected: false },
      ].filter((m) => m.username.startsWith(q)),
    )
    api.mentionSuggestions = suggest
    renderApp('/app/new', api)
    await waitFor(() => expect(screen.getByTestId('post-composer').dataset.variant).toBe('simple'))
    const text = () => screen.getByLabelText('Write a post') as HTMLTextAreaElement
    fireEvent.change(text(), { target: { value: 'Lunch with @mi', selectionStart: 14, selectionEnd: 14 } })
    const list = await screen.findByTestId('mention-suggestions')
    expect(suggest).toHaveBeenLastCalledWith('mi')
    expect(within(list).getAllByTestId('mention-suggestion').map((b) => b.textContent)).toEqual(['MCMia Chen@mia', 'MRMike R@mike_r'])
    fireEvent.click(within(list).getAllByTestId('mention-suggestion')[0])
    expect(text().value).toBe('Lunch with @mia ')
    // An email address is not a mention, so nothing is offered for it.
    suggest.mockClear()
    fireEvent.change(text(), { target: { value: 'mail me at x@mi', selectionStart: 15, selectionEnd: 15 } })
    await new Promise((r) => setTimeout(r, 250))
    expect(suggest).not.toHaveBeenCalled()
    expect(screen.queryByTestId('mention-suggestions')).toBeNull()
    cleanup()
    // Off: the composer never asks.
    api.features = async () => ({ ...(await features())!, composerV2: true, mentions: false })
    renderApp('/app/new', api)
    await waitFor(() => expect(screen.getByTestId('post-composer').dataset.variant).toBe('simple'))
    fireEvent.change(text(), { target: { value: 'Hi @mi', selectionStart: 6, selectionEnd: 6 } })
    await new Promise((r) => setTimeout(r, 250))
    expect(suggest).not.toHaveBeenCalled()
    expect(screen.queryByTestId('mention-suggestions')).toBeNull()
  })

  it('SP-PRODUCT-005 B3 (mentions on): editing a published post offers people for @ and saves the chosen handle; off, nothing is asked', async () => {
    const fake = fakeApi()
    const { api } = fake
    const features = api.features.bind(api)
    api.features = async () => ({ ...(await features())!, mentions: true })
    const suggest = vi.fn(async (q: string) => [{ id: 'u-mia', username: 'mia', displayName: 'Mia Chen', connected: true }].filter((m) => m.username.startsWith(q)))
    api.mentionSuggestions = suggest
    const edited = vi.spyOn(api, 'editPost')
    const id = fake.seedPost('me', 'My reaction to the bread')
    renderApp(`/app/post/${id}`, api)
    fireEvent.click(await screen.findByRole('button', { name: 'More options for your post' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Edit post' }))
    const box = () => within(screen.getByTestId('post-editor')).getByLabelText('Edit your post') as HTMLTextAreaElement
    await waitFor(() => expect(box().value).toBe('My reaction to the bread'))
    fireEvent.change(box(), { target: { value: 'My reaction to the bread with @mi', selectionStart: 33, selectionEnd: 33 } })
    const list = await screen.findByTestId('mention-suggestions')
    expect(suggest).toHaveBeenLastCalledWith('mi')
    fireEvent.click(within(list).getAllByTestId('mention-suggestion')[0])
    expect(box().value).toBe('My reaction to the bread with @mia ')
    expect(screen.queryByTestId('mention-suggestions')).toBeNull()
    fireEvent.click(within(screen.getByTestId('post-editor')).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(screen.queryByTestId('post-editor')).toBeNull())
    expect(edited.mock.calls[0]?.[1]).toBe('My reaction to the bread with @mia ')
    cleanup()
    // Off: the editor never asks.
    suggest.mockClear()
    api.features = async () => ({ ...(await features())!, mentions: false })
    renderApp(`/app/post/${id}`, api)
    fireEvent.click(await screen.findByRole('button', { name: 'More options for your post' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Edit post' }))
    await waitFor(() => expect(box()).toBeTruthy())
    fireEvent.change(box(), { target: { value: 'Hi @mi', selectionStart: 6, selectionEnd: 6 } })
    await new Promise((r) => setTimeout(r, 250))
    expect(suggest).not.toHaveBeenCalled()
    expect(screen.queryByTestId('mention-suggestions')).toBeNull()
  })

  it('v8.1 (design_v3, 20270131600000): editing your own post edits its colour skin and story too; without the read, neither is offered', async () => {
    const fake = fakeApi()
    const { api } = fake
    const features = api.features.bind(api)
    api.features = async () => ({ ...(await features())!, designV2: true, designV3: true })
    const id = fake.seedPost('me', 'Into the fire')
    const saved: Record<string, { skin: string | null; story: string | null }> = { [id]: { skin: 'coral', story: 'It was hot.' } }
    api.postExtras = vi.fn(async (ids: string[]) => Object.fromEntries(ids.filter((i) => saved[i]).map((i) => [i, saved[i]])))
    const setExtras = vi.fn(async (postId: string, skin: string | null, story: string | null) => {
      saved[postId] = { skin, story }
    })
    api.setPostExtras = setExtras
    renderApp(`/app/post/${id}`, api)
    await screen.findByTestId('v8-post-story')
    fireEvent.click(await screen.findByRole('button', { name: 'More options for your post' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Edit post' }))
    const extras = within(await screen.findByTestId('post-editor-extras'))
    expect(extras.getByTestId('v8-skin-coral').getAttribute('aria-checked')).toBe('true')
    expect((extras.getByTestId('v8-story-text') as HTMLTextAreaElement).value).toBe('It was hot.')
    fireEvent.click(extras.getByTestId('v8-skin-midnight'))
    fireEvent.change(extras.getByTestId('v8-story-text'), { target: { value: 'It was seven times hotter.\n\n> Not a hair singed.' } })
    fireEvent.click(within(screen.getByTestId('post-editor')).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(screen.queryByTestId('post-editor')).toBeNull())
    expect(setExtras).toHaveBeenCalledWith(id, 'midnight', 'It was seven times hotter.\n\n> Not a hair singed.')
    // The page shows the new story at once.
    await waitFor(() => expect(screen.getByTestId('v8-post-story').textContent).toContain('Not a hair singed.'))
    // Removing the story and going back to Auto saves nulls.
    fireEvent.click(await screen.findByRole('button', { name: 'More options for your post' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Edit post' }))
    const again = within(await screen.findByTestId('post-editor-extras'))
    fireEvent.click(again.getByTestId('v8-skin-auto'))
    fireEvent.change(again.getByTestId('v8-story-text'), { target: { value: '   ' } })
    fireEvent.click(within(screen.getByTestId('post-editor')).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(setExtras).toHaveBeenLastCalledWith(id, null, null))
    cleanup()
    // Without the read (null, before the migration): no skin picker or story field; nothing saved.
    const fake2 = fakeApi()
    const api2 = fake2.api
    const features2 = api2.features.bind(api2)
    api2.features = async () => ({ ...(await features2())!, designV2: true, designV3: true })
    const id2 = fake2.seedPost('me', 'Into the fire')
    api2.postExtras = vi.fn(async () => null)
    api2.setPostExtras = setExtras
    setExtras.mockClear()
    renderApp(`/app/post/${id2}`, api2)
    await waitFor(() => expect(screen.getByTestId('post').getAttribute('data-variant')).toBe('v8-detail'))
    await new Promise((r) => setTimeout(r, 40))
    fireEvent.click(await screen.findByRole('button', { name: 'More options for your post' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Edit post' }))
    await screen.findByTestId('post-editor')
    await new Promise((r) => setTimeout(r, 40))
    expect(screen.queryByTestId('post-editor-extras')).toBeNull()
    expect(screen.queryByTestId('v8-post-story')).toBeNull()
    expect(setExtras).not.toHaveBeenCalled()
  })

  it('SP-PRODUCT-004 3.1 (take_v2 on): the take screen shows the original credited at the top, then "Your reaction" and Share reaction; off, the same Share reaction wording', async () => {
    const { api, seedPost } = fakeApi()
    const id = seedPost('c1', 'The original thought')
    const features = api.features.bind(api)
    api.postReactions = async (ids: string[]) => Object.fromEntries(ids.map((i) => [i, { takes: 0, takeAllowed: true, reaction: null }]))
    api.features = async () => ({ ...(await features())!, reactions: true, reactionsAvailable: true, takeV2: true })
    renderApp(`/app/new?take=${id}`, api)
    const hero = await screen.findByTestId('take-original-hero')
    expect(hero.textContent).toContain('Original by')
    expect(hero.textContent).toContain('The original thought')
    expect(screen.queryByTestId('reaction-original')).toBeNull()
    expect(screen.getByTestId('take-yours-heading').textContent).toBe('Your reaction')
    expect(screen.getByRole('button', { name: 'Share reaction' })).toBeTruthy()
    cleanup()
    api.features = async () => ({ ...(await features())!, reactions: true, reactionsAvailable: true, takeV2: false })
    renderApp(`/app/new?take=${id}`, api)
    expect(await screen.findByTestId('reaction-original')).toBeTruthy()
    expect(screen.queryByTestId('take-original-hero')).toBeNull()
    expect(screen.queryByTestId('take-yours-heading')).toBeNull()
    expect(screen.getByRole('button', { name: 'Share reaction' })).toBeTruthy()
  })

  it('SP-PRODUCT-005B (reaction_identity): the reaction composer carries the reaction mark; the points note only while live_points is on; off, no note', async () => {
    const { api, seedPost } = fakeApi()
    const id = seedPost('c1', 'The original thought')
    const features = api.features.bind(api)
    api.postReactions = async (ids: string[]) => Object.fromEntries(ids.map((i) => [i, { takes: 0, takeAllowed: true, reaction: null }]))
    api.features = async () => ({ ...(await features())!, reactions: true, reactionsAvailable: true, reactionIdentity: true })
    renderApp(`/app/new?take=${id}`, api)
    const block = await screen.findByTestId('take-original')
    // Today (live_points off): the branded mark on the composer, and nothing about points or earning.
    expect(await within(block).findByTestId('splitpost-reaction-icon')).toBeTruthy()
    await new Promise((r) => setTimeout(r, 20))
    expect(within(block).queryByTestId('reaction-points-note')).toBeNull()
    expect(block.textContent ?? '').not.toMatch(/50|points|earn/i)
    cleanup()
    api.features = async () => ({ ...(await features())!, reactions: true, reactionsAvailable: true, reactionIdentity: true, livePoints: true })
    renderApp(`/app/new?take=${id}`, api)
    const live = await within(await screen.findByTestId('take-original')).findByTestId('reaction-points-note')
    expect(live.dataset.engine).toBe('live_points')
    expect(live.textContent).toContain('shared 50/50 between you and')
    cleanup()
    api.features = async () => ({ ...(await features())!, reactions: true, reactionsAvailable: true })
    renderApp(`/app/new?take=${id}`, api)
    await screen.findByTestId('take-original')
    expect(screen.getByRole('button', { name: 'Share reaction' })).toBeTruthy()
    expect(screen.queryByTestId('reaction-points-note')).toBeNull()
  })

  it('SP-PRODUCT-004B (take_v2 off): no chooser; React to this stays the link and ?how= leaves the reaction screen exactly as today', async () => {
    const { api, seedPost, follows, key } = fakeApi('me', { photos: true, video: true })
    follows.add(key('me', 'c1'))
    const id = seedPost('c1', 'The original thought')
    const features = api.features.bind(api)
    api.postReactions = async (ids: string[]) => Object.fromEntries(ids.map((i) => [i, { takes: 0, takeAllowed: true, reaction: null }]))
    // Every other 004 switch on: only take_v2 decides.
    api.features = async () => ({ ...(await features())!, photos: true, videoPosts: true, reactions: true, reactionsAvailable: true, takeV2: false, takeCapture: true, liveCamera: true, takeSequencing: true })
    renderApp('/app', api)
    const react = await screen.findByRole('link', { name: 'React to this' })
    expect(react.getAttribute('href')).toBe(`/app/new?take=${id}`)
    expect(screen.queryByTestId('reaction-chooser')).toBeNull()
    cleanup()
    for (const how of ['record', 'upload', 'write']) {
      renderApp(`/app/new?take=${id}&how=${how}`, api)
      expect(await screen.findByTestId('reaction-original')).toBeTruthy()
      expect(screen.queryByTestId('reaction-flow')).toBeNull()
      expect(screen.queryByTestId('reaction-recorder')).toBeNull()
      expect(screen.getByRole('button', { name: 'Share reaction' })).toBeTruthy()
      cleanup()
    }
  })

  it('SP-PRODUCT-004B (take_v2 on): React to this opens the camera straight away, Record selected; Upload (a video, never words) shares a reaction and says "Reaction shared"', async () => {
    const { api, seedPost, follows, key } = fakeApi('me', { photos: true, video: true })
    follows.add(key('me', 'c1'))
    const id = seedPost('c1', 'The original thought')
    const features = api.features.bind(api)
    api.postReactions = async (ids: string[]) => Object.fromEntries(ids.map((i) => [i, { takes: 0, takeAllowed: true, reaction: null }]))
    const create = vi.fn(async () => 'take-9')
    api.createReaction = create
    api.features = async () => ({ ...(await features())!, photos: true, videoPosts: true, reactions: true, reactionsAvailable: true, takeV2: true, takeCapture: true, liveCamera: true })
    // A camera and a recorder (restored below).
    const track = { stop: vi.fn() }
    const devices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices')
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: vi.fn(async () => ({ getTracks: () => [track, track] })), enumerateDevices: async () => [] }, configurable: true })
    vi.stubGlobal('MediaRecorder', Object.assign(function MediaRecorder() {}, { isTypeSupported: (t: string) => t === 'video/webm' }))
    const picks = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined)
    try {
      renderApp('/app', api)
      const react = await screen.findByRole('button', { name: /^React to this, / })
      expect(react.className).toContain('w-full')
      fireEvent.click(react)
      // One tap: no sheet in between, straight into the record screen.
      expect((await screen.findByTestId('reaction-flow')).dataset.how).toBe('record')
      expect(screen.queryByTestId('reaction-chooser')).toBeNull()
      const modes = await screen.findByTestId('reaction-modes')
      // A reaction is a video (founder decision, Dec 27): Record and Upload only.
      expect(within(modes).getAllByRole('button').map((b) => b.textContent)).toEqual(['Record', 'Upload'])
      expect(within(modes).getByRole('button', { name: 'Record' }).getAttribute('aria-current')).toBe('true')
      fireEvent.click(within(modes).getByRole('button', { name: 'Upload' }))
      expect((await screen.findByTestId('reaction-flow')).dataset.how).toBe('upload')
      expect(screen.queryByLabelText('Your reaction')).toBeNull()
      const input = screen.getByTestId('reaction-upload-input') as HTMLInputElement
      expect(input.accept).toBe('video/*')
      fireEvent.change(input, { target: { files: [new File([new Uint8Array(2000)], 'mine.mp4', { type: 'video/mp4' })] } })
      const share = await screen.findByRole('button', { name: 'Share reaction' }, { timeout: 5000 })
      fireEvent.change(screen.getByLabelText('Caption (optional)'), { target: { value: 'Love the crumb' } })
      fireEvent.click(share)
      await waitFor(() => expect(create).toHaveBeenCalledWith(id, 'Love the crumb', expect.any(String), { uploadId: expect.any(String) }))
      expect(await screen.findByText('Reaction shared')).toBeTruthy()
      expect(screen.getByRole('button', { name: 'View your reaction' })).toBeTruthy()
    } finally {
      picks.mockRestore()
      vi.unstubAllGlobals()
      if (devices) Object.defineProperty(navigator, 'mediaDevices', devices)
      else delete (navigator as { mediaDevices?: unknown }).mediaDevices
    }
  }, 15_000)

  it('a reaction is a video (Dec 27): an old ?how=write link lands on the video choices (Record where it is open, else Upload), never a words box', async () => {
    const { api, seedPost } = fakeApi('me', { photos: true, video: true })
    const id = seedPost('c1', 'The original thought')
    const features = api.features.bind(api)
    api.postReactions = async (ids: string[]) => Object.fromEntries(ids.map((i) => [i, { takes: 0, takeAllowed: true, reaction: null }]))
    const devices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices')
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: vi.fn() }] })), enumerateDevices: async () => [] }, configurable: true })
    vi.stubGlobal('MediaRecorder', Object.assign(function MediaRecorder() {}, { isTypeSupported: (t: string) => t === 'video/webm' }))
    const picks = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined)
    try {
      for (const [camera, landing] of [[true, 'record'], [false, 'upload']] as const) {
        api.features = async () => ({ ...(await features())!, photos: true, videoPosts: true, reactions: true, reactionsAvailable: true, takeV2: true, takeCapture: camera, liveCamera: camera })
        renderApp(`/app/new?take=${id}&how=write`, api)
        expect((await screen.findByTestId('reaction-flow')).dataset.how).toBe(landing)
        expect(screen.queryByTestId('reaction-write')).toBeNull()
        expect(screen.queryByLabelText('Your reaction')).toBeNull()
        cleanup()
      }
      // An old "share this comment as your reaction" link (?comment=) opens the ordinary video reaction to the post.
      api.features = async () => ({ ...(await features())!, photos: true, videoPosts: true, reactions: true, reactionsAvailable: true, conversations: true, takeV2: true })
      renderApp(`/app/new?take=${id}&how=write&comment=c-1`, api)
      expect((await screen.findByTestId('reaction-flow')).dataset.how).toBe('upload')
      expect(screen.queryByText(/comment/i)).toBeNull()
    } finally {
      picks.mockRestore()
      vi.unstubAllGlobals()
      if (devices) Object.defineProperty(navigator, 'mediaDevices', devices)
      else delete (navigator as { mediaDevices?: unknown }).mediaDevices
    }
  })

  it('SP-PRODUCT-004B (take_v2 on, recording switches off): React to this opens on Upload with no Record (or Write) option, and ?how=record falls back to the take_v2 reaction screen', async () => {
    const { api, seedPost, follows, key } = fakeApi('me', { photos: true, video: true })
    follows.add(key('me', 'c1'))
    const id = seedPost('c1', 'The original thought')
    const features = api.features.bind(api)
    api.postReactions = async (ids: string[]) => Object.fromEntries(ids.map((i) => [i, { takes: 0, takeAllowed: true, reaction: null }]))
    for (const off of [{ takeCapture: false, liveCamera: true }, { takeCapture: true, liveCamera: false }]) {
      api.features = async () => ({ ...(await features())!, photos: true, videoPosts: true, reactions: true, reactionsAvailable: true, takeV2: true, ...off })
      renderApp('/app', api)
      fireEvent.click(await screen.findByRole('button', { name: /^React to this, / }))
      expect((await screen.findByTestId('reaction-flow')).dataset.how).toBe('upload')
      // Upload is the only way left (no Write: a reaction is a video), so there is nothing to switch to.
      expect(screen.queryByTestId('reaction-modes')).toBeNull()
      expect(screen.queryByRole('button', { name: 'Record' })).toBeNull()
      expect(screen.queryByRole('button', { name: 'Write' })).toBeNull()
      cleanup()
      renderApp(`/app/new?take=${id}&how=record`, api)
      expect(await screen.findByTestId('take-yours-heading')).toBeTruthy()
      expect(screen.queryByTestId('reaction-flow')).toBeNull()
      expect(screen.queryByTestId('reaction-recorder')).toBeNull()
      cleanup()
    }
  })

  it('SP-PRODUCT-004A: where reactions are available, a post shows a full-width React to this below its action row, and the switch reads Reactions (React to this)', async () => {
    for (const designV2 of [false, true]) {
      // Video posts open: a reaction is a video (founder decision, Dec 27), so React is offered only then.
      const f = fakeApi('me', { video: true })
      f.follows.add(f.key('me', 'c1'))
      const id = f.seedPost('c1', 'The original thought')
      const features = f.api.features.bind(f.api)
      f.api.features = async () => ({ ...(await features())!, reactions: true, reactionsAvailable: true, designV2 })
      f.api.postReactions = async (ids: string[]) => Object.fromEntries(ids.map((i) => [i, { takes: 0, takeAllowed: true, reaction: null }]))
      renderApp('/app', f.api)
      // (With design_v2 on, a text post is redrawn once the switches are read, so the card is found from the action.)
      const react = await screen.findByRole('link', { name: 'React to this' })
      const article = react.closest('[data-testid="post"]') as HTMLElement
      expect(article.getAttribute('data-variant')).toBeNull()
      const card = within(article)
      expect(react.getAttribute('href')).toBe(`/app/new?take=${id}`)
      expect(react.className).toContain('w-full')
      // Its own action, separate from Like, Comment, Repost and Share.
      const row = card.getByTestId('post-actions')
      expect(row.contains(react)).toBe(false)
      expect(within(row).queryByRole('link', { name: 'React to this' })).toBeNull()
      expect(within(row).getByTestId('like-action')).toBeTruthy()
      expect(within(row).getByTestId('repost-action')).toBeTruthy()
      expect(row.compareDocumentPosition(react) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      cleanup()
      clearLoadCache()
    }
    const f = fakeApi('me', { founder: true })
    f.onb.switches.push({ feature: 'reactions', enabled: false, updatedAt: '2026-12-01T00:00:00Z' })
    renderApp('/app/control', f.api)
    const sw = await screen.findByTestId('switches-panel')
    expect(within(sw).getByText('Reactions (React to this): Off')).toBeTruthy()
    expect(within(sw).getByRole('button', { name: 'Turn reactions (react to this) on' })).toBeTruthy()
  })

  it('SP-PRODUCT-004 3.2 (take_capture on): the take screen offers Record video (never Record photo: a reaction is a video); never on a plain post, nor with the switch off', async () => {
    const { api, seedPost } = fakeApi('me', { photos: true, video: true })
    const id = seedPost('c1', 'The original thought')
    const features = api.features.bind(api)
    api.postReactions = async (ids: string[]) => Object.fromEntries(ids.map((i) => [i, { takes: 0, takeAllowed: true, reaction: null }]))
    api.features = async () => ({ ...(await features())!, photos: true, videoPosts: true, reactions: true, reactionsAvailable: true, takeCapture: true, liveCamera: true })
    renderApp(`/app/new?take=${id}`, api)
    expect(await screen.findByTestId('capture-open-video')).toBeTruthy()
    expect(screen.queryByTestId('capture-open-photo')).toBeNull()
    cleanup()
    renderApp('/app/new', api)
    await screen.findByLabelText('Write a post')
    expect(screen.queryByTestId('take-capture')).toBeNull()
    cleanup()
    api.features = async () => ({ ...(await features())!, photos: true, videoPosts: true, reactions: true, reactionsAvailable: true, takeCapture: false })
    renderApp(`/app/new?take=${id}`, api)
    await screen.findByTestId('reaction-original')
    expect(screen.queryByTestId('take-capture')).toBeNull()
  })

  it('SP-PRODUCT-004B camera switches: with live_camera off, and separately with take_capture off, no entry point asks for the camera; Library and Upload stay (no Write: a reaction is a video), React to this opening straight into Upload', async () => {
    window.sessionStorage.clear()
    const track = { stop: vi.fn() }
    const getUserMedia = vi.fn(async () => ({ getTracks: () => [track, track] }))
    const devices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices')
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia, enumerateDevices: async () => [] }, configurable: true })
    vi.stubGlobal('MediaRecorder', Object.assign(function MediaRecorder() {}, { isTypeSupported: (t: string) => t === 'video/webm' }))
    const picks = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined)
    try {
      const { api, seedPost, follows, key } = fakeApi('me', { photos: true, video: true })
      follows.add(key('me', 'c1'))
      const id = seedPost('c1', 'The original thought')
      const features = api.features.bind(api)
      api.postReactions = async (ids: string[]) => Object.fromEntries(ids.map((i) => [i, { takes: 0, takeAllowed: true, reaction: null }]))
      api.createSequencedReaction = vi.fn(async () => 'take-1')
      for (const off of [{ liveCamera: false, takeCapture: true }, { liveCamera: true, takeCapture: false }]) {
        // Every other 004 switch on.
        api.features = async () => ({ ...(await features())!, composerV2: true, photos: true, videoPosts: true, reactions: true, reactionsAvailable: true, takeV2: true, takeSequencing: true, ...off })
        // React to this on a card: straight into Upload (no Record offered, and no Write: nothing else to switch to).
        renderApp('/app', api)
        fireEvent.click(await screen.findByRole('button', { name: /^React to this, / }))
        expect((await screen.findByTestId('reaction-flow')).dataset.how).toBe('upload')
        expect(screen.queryByTestId('reaction-modes')).toBeNull()
        expect(screen.queryByLabelText('Your reaction')).toBeNull()
        cleanup()
        // The repost button is one tap: React to this is never in a menu there (founder decision, Dec 17).
        renderApp('/app', api)
        const repost = () => document.querySelector(`[data-post-id="${id}"] [data-testid="repost-action"]`) as HTMLButtonElement | null
        await waitFor(() => expect(repost()!.disabled).toBe(false))
        expect(repost()!.getAttribute('aria-haspopup')).toBeNull()
        expect(screen.queryByTestId('repost-menu')).toBeNull()
        cleanup()
        // A typed ?how=record: no recorder, the take screen with Library instead.
        renderApp(`/app/new?take=${id}&how=record`, api)
        await screen.findByTestId('take-yours-heading')
        expect(screen.queryByTestId('reaction-recorder')).toBeNull()
        cleanup()
        // The 004A take screen: no take capture; Library (videos only) stays.
        renderApp(`/app/new?take=${id}`, api)
        await screen.findByTestId('take-yours-heading')
        await waitFor(() => expect(screen.getByTestId('post-composer').dataset.variant).toBe('simple'))
        expect(screen.queryByTestId('take-capture')).toBeNull()
        fireEvent.click(await screen.findByRole('button', { name: 'Library: upload a video' }))
        expect(picks).toHaveBeenCalled()
        cleanup()
        picks.mockClear()
        if (off.liveCamera === false) {
          // Create: no Camera at all; Library opens existing media. (With only take_capture off, Create's Camera is
          // live_camera's to decide, so it is not part of this case.)
          renderApp('/app/new', api)
          await waitFor(() => expect(screen.getByTestId('post-composer').dataset.variant).toBe('simple'))
          expect(screen.queryByRole('button', { name: 'Camera: take a photo or record a video' })).toBeNull()
          fireEvent.click(await screen.findByRole('button', { name: 'Library: upload a photo or video' }))
          expect(picks).toHaveBeenCalled()
          cleanup()
          picks.mockClear()
        }
        expect(getUserMedia).not.toHaveBeenCalled()
      }
    } finally {
      picks.mockRestore()
      vi.unstubAllGlobals()
      if (devices) Object.defineProperty(navigator, 'mediaDevices', devices)
      else delete (navigator as { mediaDevices?: unknown }).mediaDevices
    }
  })

  it('SP-PRODUCT-004 (live_camera off or absent): no Camera button and no recording anywhere; Library still opens existing media', async () => {
    window.sessionStorage.clear()
    const picks = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined)
    try {
      const { api, seedPost } = fakeApi('me', { photos: true, video: true })
      const id = seedPost('c1', 'The original thought')
      const features = api.features.bind(api)
      api.postReactions = async (ids: string[]) => Object.fromEntries(ids.map((i) => [i, { takes: 0, takeAllowed: true, reaction: null }]))
      api.createSequencedReaction = vi.fn(async () => 'take-1')
      for (const liveCamera of [false, undefined]) {
        api.features = async () => ({ ...(await features())!, composerV2: true, photos: true, videoPosts: true, reactions: true, reactionsAvailable: true, takeCapture: true, takeV2: true, takeSequencing: true, liveCamera })
        renderApp('/app/new', api)
        await waitFor(() => expect(screen.getByTestId('post-composer').dataset.variant).toBe('simple'))
        expect(screen.queryByRole('button', { name: 'Camera: take a photo or record a video' })).toBeNull()
        fireEvent.click(await screen.findByRole('button', { name: 'Library: upload a photo or video' }))
        expect(picks).toHaveBeenCalled()
        cleanup()
        // The take screen: no recording, even with take_capture on; Library (videos only: a reaction is a video) stays.
        renderApp(`/app/new?take=${id}`, api)
        await screen.findByTestId('take-kind-quick')
        await waitFor(() => expect(screen.getByTestId('post-composer').dataset.variant).toBe('simple'))
        expect(screen.queryByTestId('take-capture')).toBeNull()
        expect(screen.queryByRole('button', { name: 'Camera: take a photo or record a video' })).toBeNull()
        expect(screen.queryByRole('button', { name: 'Camera: record a video' })).toBeNull()
        expect(await screen.findByRole('button', { name: 'Library: upload a video' })).toBeTruthy()
        // A sequenced take: clips from files and lines of text (with a clip), no recording.
        fireEvent.click(screen.getByTestId('take-kind-sequence'))
        await screen.findByTestId('sequence-editor')
        expect(screen.queryByTestId('take-capture')).toBeNull()
        expect(screen.getByTestId('seq-write-before')).toBeTruthy()
        cleanup()
        picks.mockClear()
      }
    } finally {
      picks.mockRestore()
    }
  })

  it('SP-PRODUCT-004 3.3 (take_sequencing on): a sequenced take is built from pieces, edited, previewed and published in one step; off, the take screen is as before', async () => {
    const { api, seedPost } = fakeApi('me', { photos: true, video: true })
    const id = seedPost('c1', 'The original thought')
    const features = api.features.bind(api)
    api.postReactions = async (ids: string[]) => Object.fromEntries(ids.map((i) => [i, { takes: 0, takeAllowed: true, reaction: null }]))
    api.features = async () => ({ ...(await features())!, reactions: true, reactionsAvailable: true, takeV2: true, takeSequencing: true })
    const publish = vi.fn(async () => 'take-1')
    api.createSequencedReaction = publish
    renderApp(`/app/new?take=${id}`, api)
    // A quick take stays the default; the sequence is one tap away.
    expect((await screen.findByTestId('take-kind-quick')).getAttribute('aria-selected')).toBe('true')
    fireEvent.click(screen.getByTestId('take-kind-sequence'))
    expect(await screen.findByTestId('sequence-editor')).toBeTruthy()
    // A text original: pauses and picture in picture need a video.
    expect((screen.getByTestId('seq-mode-interactive') as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByTestId('seq-mode-alongside') as HTMLButtonElement).disabled).toBe(true)
    const write = (placement: string, text: string) => {
      fireEvent.click(screen.getByTestId(`seq-write-${placement}`))
      fireEvent.change(screen.getByTestId('seq-writing-text'), { target: { value: text } })
      fireEvent.click(screen.getByTestId('seq-writing-save'))
    }
    // Before and after.
    fireEvent.click(screen.getByTestId('seq-mode-both'))
    write('before', 'First')
    write('after', 'Last')
    write('before', 'Second intro')
    const texts = () => screen.getAllByTestId('seq-piece-text').map((e) => e.textContent)
    expect(texts()).toEqual(['First', 'Second intro', 'Last'])
    // Move the second intro first, edit the other, then delete the moved one.
    fireEvent.click(within(screen.getAllByTestId('seq-piece')[1]).getByTestId('seq-piece-up'))
    expect(texts()).toEqual(['Second intro', 'First', 'Last'])
    fireEvent.click(within(screen.getAllByTestId('seq-piece')[1]).getByTestId('seq-piece-edit'))
    fireEvent.change(screen.getByTestId('seq-writing-text'), { target: { value: 'First words' } })
    fireEvent.click(screen.getByTestId('seq-writing-save'))
    fireEvent.click(within(screen.getAllByTestId('seq-piece')[0]).getByTestId('seq-piece-delete'))
    expect(texts()).toEqual(['First words', 'Last'])
    // A reaction is a video (founder decision, Dec 27): lines of text alone are never shared; they go with a clip.
    expect(screen.getByTestId('seq-problems').textContent).toContain('Add at least one video clip.')
    expect((screen.getByTestId('seq-preview-open') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByTestId('seq-caption'), { target: { value: 'My sequenced take' } })
    expect((screen.getByTestId('seq-publish') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByTestId('seq-caption'), { target: { value: '' } })
    // A closing clip from the member's files.
    fireEvent.click(screen.getByTestId('seq-file-after'))
    fireEvent.change(screen.getByTestId('seq-file-input'), { target: { files: [new File([new Uint8Array(2000)], 'closing.mp4', { type: 'video/mp4' })] } })
    await waitFor(() => expect(screen.getAllByTestId('seq-piece')).toHaveLength(3), { timeout: 5000 })
    expect(screen.queryByTestId('seq-problems')).toBeNull()
    // The whole take, as viewers will see it.
    fireEvent.click(screen.getByTestId('seq-preview-open'))
    expect(within(screen.getByTestId('seq-preview')).getByTestId('sequence-player').dataset.step).toBe('before')
    // Publish needs words about the take, then sends the pieces in playback order in one call.
    expect((screen.getByTestId('seq-publish') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByTestId('seq-caption'), { target: { value: 'My sequenced take' } })
    fireEvent.click(screen.getByTestId('seq-publish'))
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1))
    const [original, body, requestId, pieces] = publish.mock.calls[0] as unknown as [string, string, string, unknown]
    expect([original, body, typeof requestId]).toEqual([id, 'My sequenced take', 'string'])
    expect(pieces).toEqual([{ placement: 'before', text: 'First words' }, { placement: 'after', text: 'Last' }, { placement: 'after', upload_id: expect.any(String) }])
    cleanup()
    // Off: no choice of kind, the usual composer.
    api.features = async () => ({ ...(await features())!, reactions: true, reactionsAvailable: true, takeV2: true, takeSequencing: false })
    renderApp(`/app/new?take=${id}`, api)
    await screen.findByTestId('take-yours-heading')
    expect(screen.queryByTestId('take-kind')).toBeNull()
    expect(screen.queryByTestId('sequence-editor')).toBeNull()
  }, 20_000)

  it('SP-PRODUCT-005 B3.5 (mentions and sequenced_mentions on): a line of text in a sequenced reaction offers people for @ and publishes the chosen handle; with sequenced_mentions off, the line never asks', async () => {
    const { api, seedPost } = fakeApi('me', { photos: true, video: true })
    const id = seedPost('c1', 'The original thought')
    const features = api.features.bind(api)
    api.postReactions = async (ids: string[]) => Object.fromEntries(ids.map((i) => [i, { takes: 0, takeAllowed: true, reaction: null }]))
    api.features = async () => ({ ...(await features())!, reactions: true, reactionsAvailable: true, takeV2: true, takeSequencing: true, mentions: true, sequencedMentions: true })
    const suggest = vi.fn(async (q: string) => [{ id: 'u-mia', username: 'mia', displayName: 'Mia Chen', connected: true }].filter((m) => m.username.startsWith(q)))
    api.mentionSuggestions = suggest
    const publish = vi.fn(async () => 'take-1')
    api.createSequencedReaction = publish
    renderApp(`/app/new?take=${id}`, api)
    fireEvent.click(await screen.findByTestId('take-kind-sequence'))
    await screen.findByTestId('sequence-editor')
    fireEvent.click(screen.getByTestId('seq-mode-both'))
    fireEvent.click(screen.getByTestId('seq-write-after'))
    const line = () => screen.getByTestId('seq-writing-text') as HTMLTextAreaElement
    fireEvent.change(line(), { target: { value: 'Thanks @mi', selectionStart: 10, selectionEnd: 10 } })
    const list = await screen.findByTestId('mention-suggestions')
    expect(suggest).toHaveBeenLastCalledWith('mi')
    fireEvent.click(within(list).getAllByTestId('mention-suggestion')[0])
    expect(line().value).toBe('Thanks @mia ')
    expect(screen.queryByTestId('mention-suggestions')).toBeNull()
    fireEvent.click(screen.getByTestId('seq-writing-save'))
    // A reaction is a video (Dec 27): the line goes with a clip of the member's own.
    fireEvent.click(screen.getByTestId('seq-file-before'))
    fireEvent.change(screen.getByTestId('seq-file-input'), { target: { files: [new File([new Uint8Array(2000)], 'intro.mp4', { type: 'video/mp4' })] } })
    await waitFor(() => expect(screen.getAllByTestId('seq-piece')).toHaveLength(2), { timeout: 5000 })
    fireEvent.change(screen.getByTestId('seq-caption'), { target: { value: 'My sequenced take' } })
    fireEvent.click(screen.getByTestId('seq-publish'))
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1))
    expect((publish.mock.calls[0] as unknown as [string, string, string, unknown])[3]).toEqual([{ placement: 'before', upload_id: expect.any(String) }, { placement: 'after', text: 'Thanks @mia' }])
    cleanup()
    // sequenced_mentions off (mentions still on): the line never asks.
    suggest.mockClear()
    api.features = async () => ({ ...(await features())!, reactions: true, reactionsAvailable: true, takeV2: true, takeSequencing: true, mentions: true, sequencedMentions: false })
    renderApp(`/app/new?take=${id}`, api)
    fireEvent.click(await screen.findByTestId('take-kind-sequence'))
    await screen.findByTestId('sequence-editor')
    fireEvent.click(screen.getByTestId('seq-mode-both'))
    fireEvent.click(screen.getByTestId('seq-write-after'))
    fireEvent.change(line(), { target: { value: 'Thanks @mi', selectionStart: 10, selectionEnd: 10 } })
    await new Promise((r) => setTimeout(r, 250))
    expect(suggest).not.toHaveBeenCalled()
    expect(screen.queryByTestId('mention-suggestions')).toBeNull()
  }, 20_000)

  it('SP-PRODUCT-004B: with take_v2 and take_sequencing on, a recorded reaction shows the original as the main picture and the reaction in a corner before Play, and plays them in sync; earlier-editor reactions and take_v2 off keep the earlier player', async () => {
    const f = fakeApi()
    f.follows.add(f.key('me', 'c2'))
    const originalId = f.seedPost('c1', 'The original thought')
    const takeId = f.seedPost('c2', 'My take on it')
    const features = f.api.features.bind(f.api)
    const author = { id: 'c1', username: 'c1', displayName: 'Priya', avatarUrl: null }
    f.api.postReactions = async (ids: string[]) =>
      Object.fromEntries(ids.map((i) => [i, i === takeId
        ? { takes: 0, takeAllowed: false, reaction: { state: 'available', originalCreator: author, original: { id: originalId, author, body: 'The original thought', createdAt: new Date().toISOString(), media: { kind: 'video', width: 720, height: 1280, description: null, durationMs: 60000, poster: false } } } }
        : { takes: 0, takeAllowed: false, reaction: null }]))
    let pieces: TakePiece[] = [
      { position: 1, placement: 'alongside', atMs: 0, text: null, clip: true, durationMs: 5000 },
      { position: 2, placement: 'after', atMs: null, text: null, clip: true, durationMs: 3000 },
    ]
    f.api.takeSegments = async (ids: string[]) => (ids.includes(takeId) ? { [takeId]: pieces } : {})
    const links = vi.fn(async () => ({ [`${takeId}:1`]: { src: 'https://x.test/1.mp4', poster: 'https://x.test/1.jpg' }, [`${takeId}:2`]: { src: 'https://x.test/2.mp4', poster: null } }))
    f.api.takeClipLinks = links
    const videoLinks = vi.fn(async (ids: string[]) => Object.fromEntries(ids.map((i) => [i, { src: `https://x.test/${i}.mp4`, poster: `https://x.test/${i}.jpg` }])))
    f.api.videoLinks = videoLinks
    // Preview impressions alone earn nothing: no viewing session, no report, no played view of the original.
    const session = vi.fn(async () => null)
    const report = vi.fn(async () => null)
    f.api.videoSessionStart = session
    f.api.videoSessionReport = report
    const viewed = vi.spyOn(f.api, 'markViewed')
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async () => undefined)
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined)
    f.api.features = async () => ({ ...(await features())!, reactions: true, reactionsAvailable: true, takeSequencing: true, takeV2: true })
    renderApp('/app', f.api)
    const card = await screen.findByTestId('recorded-reaction')
    expect(screen.getByTestId('watch-original').textContent).toBe("Watch Priya's original")
    expect(screen.getByTestId('reaction-attribution')).toBeTruthy()
    expect(screen.queryByTestId('sequenced-take')).toBeNull()
    // Founder decision (Dec 16): both show in the feed before anyone presses Play. The links are signed when the
    // reaction is shown (as an ordinary video post's are), and nothing plays.
    const player = within(card).getByTestId('reaction-player')
    expect(player.dataset.state).toBe('ready')
    expect(player.dataset.primary).toBe('original')
    expect(within(card).getByRole('button', { name: /^Play .+'s reaction to Priya's video$/ })).toBeTruthy()
    await waitFor(() => expect(links).toHaveBeenCalledWith([takeId]))
    await waitFor(() => expect(within(player).getByTestId('reaction-original-video').getAttribute('src')).toBe(`https://x.test/${originalId}.mp4`))
    const orig = within(player).getByTestId('reaction-original-video')
    expect(within(player).getByTestId('reaction-original').dataset.position).toBe('main')
    expect(orig.getAttribute('poster')).toBe(`https://x.test/${originalId}.jpg`)
    expect(orig.getAttribute('preload')).toBe('none')
    expect(orig.className).toContain('object-contain')
    await waitFor(() => expect(within(player).getAllByTestId('reaction-clip').map((v) => v.getAttribute('src'))).toEqual(['https://x.test/1.mp4', 'https://x.test/2.mp4']))
    expect(within(player).getByTestId('reaction-own').dataset.position).toBe('small')
    expect(within(player).getAllByTestId('reaction-clip')[0].getAttribute('poster')).toBe('https://x.test/1.jpg')
    expect(within(player).getByTestId('reaction-original-credit').textContent).toBe('Original · Priya')
    expect(playSpy.mock.contexts.filter((el) => player.contains(el as Node))).toEqual([])
    // Playing it opens no session either (nothing inside a reaction earns), and never marks the original viewed.
    fireEvent.click(within(card).getByRole('button', { name: /^Play .+'s reaction to Priya's video$/ }))
    expect(player.dataset.state).toBe('playing')
    await new Promise((r) => setTimeout(r, 50))
    expect(session).not.toHaveBeenCalled()
    expect(report).not.toHaveBeenCalled()
    expect(viewed.mock.calls.filter(([ids, basis]) => basis === 'played' || ids.includes(originalId))).toEqual([])
    expect(playSpy.mock.contexts.filter((el) => player.contains(el as Node)).length).toBeGreaterThan(0)
    playSpy.mockRestore()
    pauseSpy.mockRestore()
    viewed.mockRestore()
    cleanup()
    clearLoadCache()
    // Question 6: a reaction from the earlier editor (an intro first) keeps the earlier player.
    pieces = [
      { position: 1, placement: 'before', atMs: null, text: null, clip: true, durationMs: 3000 },
      { position: 2, placement: 'alongside', atMs: 2000, text: null, clip: true, durationMs: 3000 },
    ]
    renderApp('/app', f.api)
    expect(await screen.findByTestId('sequenced-take')).toBeTruthy()
    expect(screen.queryByTestId('recorded-reaction')).toBeNull()
    cleanup()
    clearLoadCache()
    // take_v2 off: the earlier player for every sequenced reaction.
    pieces = [{ position: 1, placement: 'alongside', atMs: 0, text: null, clip: true, durationMs: 5000 }]
    f.api.features = async () => ({ ...(await features())!, reactions: true, reactionsAvailable: true, takeSequencing: true, takeV2: false })
    renderApp('/app', f.api)
    expect(await screen.findByTestId('sequenced-take')).toBeTruthy()
    expect(screen.queryByTestId('recorded-reaction')).toBeNull()
  })

  it('SP-PRODUCT-004B: a written reaction shown at a moment of a video plays in the synced player (the original, the words over it at their moment); other text sequences and take_v2 off keep the earlier player', async () => {
    const f = fakeApi()
    f.follows.add(f.key('me', 'c2'))
    const originalId = f.seedPost('c1', 'The original thought')
    const takeId = f.seedPost('c2', 'Look at the dimples here!')
    const features = f.api.features.bind(f.api)
    const author = { id: 'c1', username: 'c1', displayName: 'Priya', avatarUrl: null }
    f.api.postReactions = async (ids: string[]) =>
      Object.fromEntries(ids.map((i) => [i, i === takeId
        ? { takes: 0, takeAllowed: false, reaction: { state: 'available', originalCreator: author, original: { id: originalId, author, body: 'The original thought', createdAt: new Date().toISOString(), media: { kind: 'video', width: 720, height: 1280, description: null, durationMs: 60000, poster: false } } } }
        : { takes: 0, takeAllowed: false, reaction: null }]))
    // As the Write screen stores it: one text piece alongside the original at 0:12 (app_create_sequenced_reaction).
    let pieces: TakePiece[] = [{ position: 1, placement: 'alongside', atMs: 12000, text: 'Look at the dimples here!', clip: false, durationMs: null }]
    f.api.takeSegments = async (ids: string[]) => (ids.includes(takeId) ? { [takeId]: pieces } : {})
    const clipLinks = vi.fn(async () => ({}))
    f.api.takeClipLinks = clipLinks
    const videoLinks = vi.fn(async (ids: string[]) => Object.fromEntries(ids.map((i) => [i, { src: `https://x.test/${i}.mp4`, poster: null }])))
    f.api.videoLinks = videoLinks
    f.api.features = async () => ({ ...(await features())!, reactions: true, reactionsAvailable: true, takeSequencing: true, takeV2: true })
    renderApp('/app', f.api)
    const card = await screen.findByTestId('written-reaction')
    expect(screen.getByTestId('watch-original').textContent).toBe("Watch Priya's original")
    expect(screen.queryByTestId('sequenced-take')).toBeNull()
    expect(screen.queryByTestId('recorded-reaction')).toBeNull()
    // The original is the picture from the start (its link signed when shown, as an ordinary video post's is); there
    // are no clips to sign, and nothing plays until Play.
    const player = within(card).getByTestId('written-reaction-player')
    expect(player.dataset.state).toBe('ready')
    await waitFor(() => expect(videoLinks.mock.calls.flat(2)).toContain(originalId))
    await waitFor(() => expect(within(player).getByTestId('written-reaction-original').getAttribute('src')).toBe(`https://x.test/${originalId}.mp4`))
    fireEvent.click(within(card).getByRole('button', { name: /^Play .+'s reaction to Priya's video$/ }))
    expect(player.dataset.state).toBe('playing')
    expect(player.dataset.atMs).toBe('12000')
    expect(within(player).getByTestId('written-reaction-frame').className).toContain('ring-sp-secondary')
    expect(clipLinks).not.toHaveBeenCalled()
    // In sync: the words show when the original itself reaches 0:12.
    const video = within(player).getByTestId('written-reaction-original') as HTMLVideoElement
    let t = 0
    Object.defineProperty(video, 'currentTime', { get: () => t, set: (v: number) => (t = v), configurable: true })
    expect(within(player).queryByTestId('written-reaction-words')).toBeNull()
    t = 12.4
    fireEvent.timeUpdate(video)
    expect(within(player).getByTestId('written-reaction-words').textContent).toContain('Look at the dimples here!')
    cleanup()
    clearLoadCache()
    // Several text pieces (the earlier editor) keep the earlier player.
    pieces = [
      { position: 1, placement: 'alongside', atMs: 12000, text: 'One', clip: false, durationMs: null },
      { position: 2, placement: 'after', atMs: null, text: 'Two', clip: false, durationMs: null },
    ]
    renderApp('/app', f.api)
    expect(await screen.findByTestId('sequenced-take')).toBeTruthy()
    expect(screen.queryByTestId('written-reaction')).toBeNull()
    cleanup()
    clearLoadCache()
    // take_v2 off: the earlier player.
    pieces = [{ position: 1, placement: 'alongside', atMs: 12000, text: 'Look at the dimples here!', clip: false, durationMs: null }]
    f.api.features = async () => ({ ...(await features())!, reactions: true, reactionsAvailable: true, takeSequencing: true, takeV2: false })
    renderApp('/app', f.api)
    expect(await screen.findByTestId('sequenced-take')).toBeTruthy()
    expect(screen.queryByTestId('written-reaction')).toBeNull()
  })

  it('SP-PRODUCT-004 3.3 (take_sequencing on): a sequenced take in the feed offers Play reaction, signs its clips only when played, and plays as one sequence; off, it is an ordinary take', async () => {
    const f = fakeApi()
    f.follows.add(f.key('me', 'c2'))
    const originalId = f.seedPost('c1', 'The original thought')
    const takeId = f.seedPost('c2', 'My take on it')
    const features = f.api.features.bind(f.api)
    const author = { id: 'c1', username: 'c1', displayName: 'Priya', avatarUrl: null }
    f.api.postReactions = async (ids: string[]) =>
      Object.fromEntries(ids.map((i) => [i, i === takeId
        ? { takes: 0, takeAllowed: false, reaction: { state: 'available', originalCreator: author, original: { id: originalId, author, body: 'The original thought', createdAt: new Date().toISOString(), media: null } } }
        : { takes: 0, takeAllowed: false, reaction: null }]))
    f.api.takeSegments = async (ids: string[]) => (ids.includes(takeId) ? { [takeId]: [
      { position: 1, placement: 'before', atMs: null, text: null, clip: true, durationMs: 3000 },
      { position: 2, placement: 'after', atMs: null, text: 'That is my take.', clip: false, durationMs: null },
    ] } : {})
    const links = vi.fn(async () => ({ [`${takeId}:1`]: { src: 'https://x.test/clip.mp4', poster: null } }))
    f.api.takeClipLinks = links
    f.api.features = async () => ({ ...(await features())!, reactions: true, reactionsAvailable: true, takeSequencing: true })
    renderApp('/app', f.api)
    const card = await screen.findByTestId('sequenced-take')
    expect(card.textContent).toContain('2 parts')
    expect(links).not.toHaveBeenCalled()
    fireEvent.click(within(card).getByTestId('sequenced-take-play'))
    await waitFor(() => expect(links).toHaveBeenCalledWith([takeId]))
    const player = await screen.findByTestId('sequence-player')
    expect(player.dataset.step).toBe('before')
    expect(within(player).getByTestId('sequence-piece-clip').getAttribute('src')).toBe('https://x.test/clip.mp4')
    cleanup()
    clearLoadCache()
    f.api.features = async () => ({ ...(await features())!, reactions: true, reactionsAvailable: true, takeSequencing: false })
    renderApp('/app', f.api)
    await screen.findByTestId('reaction-original')
    expect(screen.queryByTestId('sequenced-take')).toBeNull()
  })

  it('SP-PRODUCT-005 B3.5 (mentions and sequenced_mentions on): @handles in a sequenced reaction\'s lines link to the member as it plays; an email address stays text; off, the line is plain text', async () => {
    const f = fakeApi()
    f.follows.add(f.key('me', 'c2'))
    const originalId = f.seedPost('c1', 'The original thought')
    const takeId = f.seedPost('c2', 'My take on it')
    const features = f.api.features.bind(f.api)
    const author = { id: 'c1', username: 'c1', displayName: 'Priya', avatarUrl: null }
    f.api.postReactions = async (ids: string[]) =>
      Object.fromEntries(ids.map((i) => [i, i === takeId
        ? { takes: 0, takeAllowed: false, reaction: { state: 'available', originalCreator: author, original: { id: originalId, author, body: 'The original thought', createdAt: new Date().toISOString(), media: null } } }
        : { takes: 0, takeAllowed: false, reaction: null }]))
    f.api.takeSegments = async (ids: string[]) => (ids.includes(takeId) ? { [takeId]: [
      { position: 1, placement: 'before', atMs: null, text: 'Hi @Mia_Chen, mail a@b.com', clip: false, durationMs: null },
    ] } : {})
    f.api.features = async () => ({ ...(await features())!, reactions: true, reactionsAvailable: true, takeSequencing: true, mentions: true, sequencedMentions: true })
    renderApp('/app', f.api)
    fireEvent.click(within(await screen.findByTestId('sequenced-take')).getByTestId('sequenced-take-play'))
    const piece = await screen.findByTestId('sequence-piece-text')
    expect(piece.textContent).toBe('Hi @Mia_Chen, mail a@b.com')
    const links = within(piece).getAllByTestId('mention-link')
    expect(links.map((l) => [l.textContent, l.getAttribute('href')])).toEqual([['@Mia_Chen', '/app/u/mia_chen']])
    cleanup()
    clearLoadCache()
    f.api.features = async () => ({ ...(await features())!, reactions: true, reactionsAvailable: true, takeSequencing: true, mentions: true, sequencedMentions: false })
    renderApp('/app', f.api)
    fireEvent.click(within(await screen.findByTestId('sequenced-take')).getByTestId('sequenced-take-play'))
    const plain = await screen.findByTestId('sequence-piece-text')
    expect(plain.textContent).toBe('Hi @Mia_Chen, mail a@b.com')
    expect(within(plain).queryByTestId('mention-link')).toBeNull()
  })

  it('SP-PRODUCT-004 2.7 (creator_styling on): a text post shows its creator\'s background, alignment and chosen emphasis; anything invalid, or the switch off, shows it as before', async () => {
    const f = fakeApi()
    f.follows.add(f.key('me', 'c1'))
    const id = f.seedPost('c1', 'Start over, quietly.')
    const features = f.api.features.bind(f.api)
    let stored: unknown = { v: 1, background: 'midnight', align: 'center', marks: [{ start: 0, end: 5, kind: 'bold' }, { start: 12, end: 19, kind: 'cobalt' }] }
    const asked: string[][] = []
    f.api.postStyles = async (ids: string[]) => {
      asked.push(ids)
      return Object.fromEntries(ids.filter((i) => i === id).map((i) => [i, stored]))
    }
    f.api.features = async () => ({ ...(await features())!, designV2: true, creatorStyling: true })
    renderApp('/app', f.api)
    const card = await screen.findByTestId('post-editorial')
    await waitFor(() => expect(card.dataset.surface).toBe('midnight'))
    expect(card.dataset.align).toBe('center')
    const marked = [...card.querySelectorAll('[data-marks]')].map((e) => [e.textContent, e.getAttribute('data-marks')])
    expect(marked).toEqual([['Start', 'bold'], ['quietly', 'cobalt']])
    expect(within(card).getByTestId('post-caption').textContent).toContain('Start over, quietly.')
    // SP-PRODUCT-007B-C (Porcelain): the creator's emphasis follows the same sizes as every text post (short: display).
    expect(within(card).getByTestId('post-caption').dataset.tier).toBe('short')
    expect(within(card).getByTestId('post-caption').className).toMatch(/\bfont-display\b/)
    expect(within(card).getByTestId('post-caption').contains(card.querySelector('[data-marks="bold"]'))).toBe(true)
    cleanup()
    clearLoadCache()
    // A mark past the end of the text: shown plain, never guessed.
    stored = { v: 1, background: 'seafoam', align: 'left', marks: [{ start: 0, end: 99, kind: 'bold' }] }
    const f2 = fakeApi()
    f2.follows.add(f2.key('me', 'c1'))
    const id2 = f2.seedPost('c1', 'Start over, quietly.')
    f2.api.postStyles = async (ids: string[]) => Object.fromEntries(ids.filter((i) => i === id2).map((i) => [i, stored]))
    const features2 = f2.api.features.bind(f2.api)
    f2.api.features = async () => ({ ...(await features2())!, designV2: true, creatorStyling: true })
    renderApp('/app', f2.api)
    const plain = await screen.findByTestId('post-flat')
    await new Promise((r) => setTimeout(r, 80))
    expect(plain.dataset.surface).toBeUndefined()
    expect(plain.querySelector('[data-marks]')).toBeNull()
    cleanup()
    // Off: nothing is read.
    const f3 = fakeApi()
    f3.follows.add(f3.key('me', 'c1'))
    f3.seedPost('c1', 'Start over, quietly.')
    const read = vi.fn(async () => ({}))
    f3.api.postStyles = read
    const features3 = f3.api.features.bind(f3.api)
    f3.api.features = async () => ({ ...(await features3())!, designV2: true, creatorStyling: false })
    renderApp('/app', f3.api)
    expect((await screen.findByTestId('post-flat')).dataset.surface).toBeUndefined()
    await new Promise((r) => setTimeout(r, 80))
    expect(read).not.toHaveBeenCalled()
    expect(asked.length).toBeGreaterThan(0)
  })

  it('SP-PRODUCT-004 2.7 superseded by SP-PRODUCT-007 (visual first, Dec 23): creator styling was for standalone text posts, so Create offers no Aa even with creator_styling on, and a photo post saves no style', async () => {
    window.sessionStorage.clear()
    const { api } = fakeApi('me', { photos: true })
    const features = api.features.bind(api)
    api.features = async () => ({ ...(await features())!, composerV2: true, designV2: true, creatorStyling: true })
    const saved: [string, unknown][] = []
    api.postStyles = async () => ({})
    api.setPostStyle = async (postId, style) => void saved.push([postId, style])
    const created = vi.spyOn(api, 'createPhotoPost')
    renderApp('/app/new', api)
    await waitFor(() => expect(screen.getByTestId('post-composer').dataset.variant).toBe('simple'))
    fireEvent.change(screen.getByLabelText('Write a post'), { target: { value: 'Start over, quietly.' } })
    expect(screen.queryByTestId('composer-style')).toBeNull()
    expect(screen.queryByTestId('composer-style-panel')).toBeNull()
    await attachPhoto()
    expect(screen.queryByTestId('composer-style')).toBeNull()
    fireEvent.click(within(screen.getByTestId('composer-bar')).getByRole('button', { name: 'Post' }))
    await screen.findByRole('button', { name: 'View post' })
    expect(created).toHaveBeenCalledTimes(1)
    expect(created.mock.calls[0][0]).toBe('Start over, quietly.')
    await new Promise((r) => setTimeout(r, 30))
    expect(saved).toEqual([])
    window.sessionStorage.clear()
  })

  it('SP-PRODUCT-004 B1 (mentions on): comment boxes and the older composer offer people for @ too and write the handle; off, they never ask', async () => {
    const { api, seedPost } = fakeApi()
    const id = seedPost('c1', 'Discuss this')
    const features = api.features.bind(api)
    api.features = async () => ({ ...(await features())!, mentions: true })
    const suggest = vi.fn(async (q: string) =>
      [{ id: 'u-mia', username: 'mia', displayName: 'Mia Chen', connected: true }].filter((m) => m.username.startsWith(q)),
    )
    api.mentionSuggestions = suggest
    renderApp(`/app/post/${id}`, api)
    await screen.findByText('No comments yet.')
    const box = () => screen.getByLabelText('Write a comment') as HTMLTextAreaElement
    fireEvent.change(box(), { target: { value: 'Agree with @mi', selectionStart: 14, selectionEnd: 14 } })
    const list = await screen.findByTestId('mention-suggestions')
    expect(suggest).toHaveBeenLastCalledWith('mi')
    fireEvent.click(within(list).getAllByTestId('mention-suggestion')[0])
    expect(box().value).toBe('Agree with @mia ')
    expect(screen.queryByTestId('mention-suggestions')).toBeNull()
    cleanup()
    // The older composer (composer_v2 off) offers the same people.
    renderApp('/app/new', api)
    const post = (await screen.findByLabelText('Write a post')) as HTMLTextAreaElement
    expect(screen.getByTestId('post-composer').dataset.variant).not.toBe('simple')
    fireEvent.change(post, { target: { value: 'Thanks @m', selectionStart: 9, selectionEnd: 9 } })
    fireEvent.click(within(await screen.findByTestId('mention-suggestions')).getAllByTestId('mention-suggestion')[0])
    expect(post.value).toBe('Thanks @mia ')
    cleanup()
    suggest.mockClear()
    api.features = async () => ({ ...(await features())!, mentions: false })
    renderApp(`/app/post/${id}`, api)
    await screen.findByText('No comments yet.')
    fireEvent.change(box(), { target: { value: 'Hi @mi', selectionStart: 6, selectionEnd: 6 } })
    await new Promise((r) => setTimeout(r, 250))
    expect(suggest).not.toHaveBeenCalled()
    expect(screen.queryByTestId('mention-suggestions')).toBeNull()
  })

  it('SP-PRODUCT-004 (composer_v2 on): Topic in the row opens the same picker in place; near the limit the count shows; off, the composer is as before', async () => {
    const { api } = fakeApi()
    const features = api.features.bind(api)
    api.features = async () => ({ ...(await features())!, composerV2: true })
    renderApp('/app/new', api)
    await waitFor(() => expect(screen.getByTestId('post-composer').dataset.variant).toBe('simple'))
    const topic = await screen.findByTestId('composer-topic')
    expect(topic.getAttribute('aria-label')).toBe('Topic: add a topic')
    expect(topic.getAttribute('aria-pressed')).toBe('false')
    // No chip until a topic is chosen, and no panel until asked for.
    expect(screen.queryByTestId('composer-topic-chip')).toBeNull()
    expect(screen.queryByTestId('composer-topic-panel')).toBeNull()
    fireEvent.click(topic)
    expect(topic.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByTestId('composer-topic-panel')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Write a post'), { target: { value: 'x'.repeat(LIMITS.post + 1) } })
    expect(screen.getByTestId('composer-count').textContent).toBe(`${LIMITS.post + 1}/${LIMITS.post}`)
    expect((within(screen.getByTestId('composer-bar')).getByRole('button', { name: 'Post' }) as HTMLButtonElement).disabled).toBe(true)
    cleanup()
    api.features = features
    renderApp('/app/new', api)
    const form = await screen.findByTestId('post-composer')
    expect(form.dataset.variant).toBeUndefined()
    expect(screen.queryByTestId('composer-toolbar')).toBeNull()
  })

  it('SP-PRODUCT-004 (Create, founder decision Dec 17) and 007F (Porcelain): one row of round tools with short labels, Publish at the top right, the Quick Picks tiles (Library, Photo, Video; no Text) above, and no tips card while composing', async () => {
    window.sessionStorage.clear()
    const { api } = fakeApi('me', { photos: true })
    const features = api.features.bind(api)
    api.features = async () => ({ ...(await features())!, composerV2: true, designV2: true, creatorStyling: true, liveCamera: true })
    api.postStyles = async () => ({})
    api.myCreatorSetup = async () => ({ posts: 0 }) as Awaited<ReturnType<NonNullable<typeof api.myCreatorSetup>>>
    renderApp('/app/new', api)
    await waitFor(() => expect(screen.getByTestId('post-composer').dataset.variant).toBe('simple'))
    // Camera and Library moved up into Create's own choices (SP-PRODUCT-007F); the row keeps the writing tools.
    // Visual first (Dec 23): Style was for standalone text posts, so the row is Mention and Topic (v8.3: Topic joins once
    // the topics have answered; the switches are known from the first frame).
    await waitFor(() => expect(within(screen.getByTestId('composer-actions')).getAllByRole('button').map((b) => b.textContent)).toEqual(['Mention', 'Topic']))
    const actions = within(screen.getByTestId('composer-actions')).getAllByRole('button')
    // Each is named starting with what it shows (WCAG 2.5.3).
    for (const b of actions) expect(b.getAttribute('aria-label')!.toLowerCase().startsWith(b.textContent!.toLowerCase())).toBe(true)
    // Photos only on this fake (no video posts): Library and Photo. Quick Picks (Dec 23) has no Text choice. (v8.3: shown
    // once the photo status has answered; the switches are known from the first frame.)
    await waitFor(() => expect(within(screen.getByTestId('create-modes')).getAllByRole('button').map((b) => b.textContent!.trim())).toEqual(['Library', 'Photo']))
    const modes = within(screen.getByTestId('create-modes')).getAllByRole('button')
    for (const b of modes) expect((b.getAttribute('aria-label') ?? b.textContent!).trim().toLowerCase().startsWith(b.textContent!.trim().toLowerCase())).toBe(true)
    // Publish, at the top right of the bar; nothing to submit in the tool row (no keyboard in jsdom).
    const head = screen.getByTestId('composer-bar')
    expect(within(head).getByRole('heading', { name: 'Create' })).toBeTruthy()
    expect(within(head).getByRole('button', { name: 'Publish' }).getAttribute('type')).toBe('submit')
    expect(head.lastElementChild?.getAttribute('data-testid')).toBe('composer-publish')
    expect(within(screen.getByTestId('composer-toolbar')).queryByRole('button', { name: 'Publish' })).toBeNull()
    // No tips card under the simplified composer.
    await new Promise((r) => setTimeout(r, 30))
    expect(screen.queryByTestId('first-post-guide')).toBeNull()
  })

  it('SP-PRODUCT-004 (Create, founder report Dec 17): while posting, the Splitpost badge shows right under Post, above the author and the photo', async () => {
    window.sessionStorage.clear()
    const { api } = fakeApi('me', { photos: true })
    const features = api.features.bind(api)
    api.features = async () => ({ ...(await features())!, composerV2: true, designV2: true })
    api.postStyles = async () => ({})
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const createPhotoPost = api.createPhotoPost.bind(api)
    api.createPhotoPost = async (...args: Parameters<typeof createPhotoPost>) => {
      await gate
      return createPhotoPost(...args)
    }
    renderApp('/app/new', api)
    await waitFor(() => expect(screen.getByTestId('post-composer').dataset.variant).toBe('simple'))
    fireEvent.change(screen.getByTestId('composer-text'), { target: { value: 'Badge check' } })
    await attachPhoto()
    fireEvent.click(screen.getByTestId('composer-publish'))
    const status = await screen.findByTestId('publishing-status')
    expect(within(status).getByRole('progressbar').closest('[data-badge]') ?? status.querySelector('[data-badge]')).not.toBeNull()
    const identity = screen.getByTestId('post-composer').querySelector('[data-composer-section="identity"]')!
    // In the page's order: the bar with Post, then the status, then the author.
    expect(screen.getByTestId('composer-bar').compareDocumentPosition(status) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(status.compareDocumentPosition(identity) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await act(async () => release())
  })

  // SP-PRODUCT-007F (Porcelain Create, design_v2): a fake camera (a stream, a recorder and a canvas that can make a JPEG).
  // These prove the logic; real iPhone and Android checks are acceptance.
  function porcelainCamera(opts: { refuse?: string } = {}) {
    const track = { stop: vi.fn() }
    const getUserMedia = vi.fn(async () => {
      if (opts.refuse) throw Object.assign(new Error('no'), { name: opts.refuse })
      return { getTracks: () => [track] }
    })
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia, enumerateDevices: async () => [{ kind: 'videoinput' }, { kind: 'videoinput' }] }, configurable: true })
    HTMLMediaElement.prototype.play = vi.fn(async () => undefined) as unknown as HTMLMediaElement['play']
    const ctx = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({ drawImage() {} })) as unknown as HTMLCanvasElement['getContext'])
    const blob = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback) {
      cb(new Blob(['jpeg'], { type: 'image/jpeg' }))
    })
    class Recorder {
      static isTypeSupported = (t: string) => t === 'video/webm;codecs=vp9,opus'
      state = 'inactive'
      ondataavailable: ((e: { data: Blob }) => void) | null = null
      onstop: (() => void) | null = null
      onerror: (() => void) | null = null
      start() {
        this.state = 'recording'
      }
      stop() {
        this.state = 'inactive'
        this.ondataavailable?.({ data: new Blob(['frames'], { type: 'video/webm' }) })
        this.onstop?.()
      }
    }
    vi.stubGlobal('MediaRecorder', Recorder)
    const picks = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined)
    return {
      track,
      getUserMedia,
      picks,
      restore() {
        ctx.mockRestore()
        blob.mockRestore()
        picks.mockRestore()
        vi.unstubAllGlobals()
        Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true })
      },
    }
  }
  const porcelainFeatures = { composerV2: true, designV2: true, liveCamera: true, photos: true, videoPosts: true }
  const chromeHidden = () => screen.getByTestId('member-header').hidden && screen.getByTestId('member-bar').hidden

  it('SP-PRODUCT-007F (Porcelain Create): Photo opens a full-screen camera with the header and navigation hidden, a photo goes straight to its preview, Retake reopens the camera, and Publish uploads and publishes through the same path', async () => {
    window.sessionStorage.clear()
    const cam = porcelainCamera()
    try {
      const f = fakeApi('me', { photos: true, video: true })
      const { api } = f
      const features = api.features.bind(api)
      api.features = async () => ({ ...(await features())!, ...porcelainFeatures })
      const created = vi.spyOn(api, 'createPhotoPost')
      renderApp('/app/new', api)
      await waitFor(() => expect(screen.getByTestId('post-composer').dataset.layout).toBe('create'))
      // Quick Picks (Dec 23): Library, Photo and Video, one tap each, no Text; nothing asks for the camera before a tap.
      await waitFor(() => expect(within(screen.getByTestId('create-modes')).getAllByRole('button').map((b) => b.textContent!.trim())).toEqual(['Library', 'Photo', 'Video']))
      expect(cam.getUserMedia).not.toHaveBeenCalled()
      expect(chromeHidden()).toBe(false)
      const photoTile = screen.getByRole('button', { name: 'Photo: take a photo' })
      photoTile.focus()
      fireEvent.click(photoTile)
      // The permission is asked inside the tap itself (rear camera, no microphone for a photo).
      expect(cam.getUserMedia).toHaveBeenCalledTimes(1)
      expect(cam.getUserMedia).toHaveBeenCalledWith({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      const layer = await screen.findByRole('dialog', { name: 'Camera, photo' })
      expect(layer.dataset.layout).toBe('fullscreen')
      expect(chromeHidden()).toBe(true)
      expect(screen.getByTestId('member-shell').dataset.chrome).toBe('hidden')
      expect(document.activeElement).toBe(layer)
      // Close, the modes, Library, the shutter and flip, all at once.
      await within(layer).findByRole('button', { name: 'Take photo' })
      expect(within(layer).getByRole('button', { name: 'Close camera' })).toBeTruthy()
      expect(within(layer).getByTestId('capture-mode-photo').getAttribute('aria-pressed')).toBe('true')
      expect(within(layer).getByTestId('capture-library').textContent).toContain('Library')
      await within(layer).findByRole('button', { name: 'Switch to the front camera' })
      // Escape closes it: the camera is released, the header and navigation come back, focus returns to Photo.
      fireEvent.keyDown(within(layer).getByRole('button', { name: 'Take photo' }), { key: 'Escape' })
      await waitFor(() => expect(screen.queryByTestId('live-camera')).toBeNull())
      expect(cam.track.stop).toHaveBeenCalled()
      expect(chromeHidden()).toBe(false)
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Photo: take a photo' }))
      // Again, and take the photo: straight to the preview (no Use photo step), still full screen.
      fireEvent.click(screen.getByRole('button', { name: 'Photo: take a photo' }))
      fireEvent.click(await screen.findByRole('button', { name: 'Take photo' }))
      const review = await screen.findByRole('dialog', { name: 'Review' })
      expect(within(review).getByTestId('post-composer').dataset.layout).toBe('review')
      expect(review.parentElement).toBe(document.body)
      expect(screen.queryByTestId('live-camera')).toBeNull()
      expect(screen.queryByTestId('capture-use')).toBeNull()
      expect(within(review).getByTestId('review-photo')).toBeTruthy()
      expect(chromeHidden()).toBe(true)
      expect(cam.picks).not.toHaveBeenCalled()
      // Retake: the photo goes and the camera opens again, in Photo.
      fireEvent.click(within(review).getByRole('button', { name: 'Retake' }))
      expect((await screen.findByTestId('live-camera')).dataset.kind).toBe('photo')
      expect(screen.queryByTestId('photo-attachment')).toBeNull()
      fireEvent.click(await screen.findByRole('button', { name: 'Take photo' }))
      const again = await screen.findByRole('dialog', { name: 'Review' })
      // An optional caption, then a deliberate Publish: the same upload and publish as a chosen photo.
      fireEvent.change(within(again).getByLabelText('Caption'), { target: { value: 'Captured on Create' } })
      expect(within(again).getByLabelText('Caption').getAttribute('placeholder')).toBe('Add a caption (optional)')
      expect(f.photo.calls).toEqual([])
      fireEvent.click(within(again).getByRole('button', { name: 'Publish' }))
      await screen.findByRole('button', { name: 'View post' })
      expect(f.photo.calls.filter((c) => c === 'upload')).toHaveLength(1)
      expect(created).toHaveBeenCalledTimes(1)
      expect(created.mock.calls[0][0]).toBe('Captured on Create')
      // Live: Create closes, and the header and navigation are back.
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Review' })).toBeNull())
      expect(chromeHidden()).toBe(false)
    } finally {
      cam.restore()
      window.sessionStorage.clear()
    }
  })

  it('SP-PRODUCT-007F (Porcelain Create): Video records against the existing limit, Stop goes straight to a playable preview, and the recording runs through the video pipeline before Publish', async () => {
    window.sessionStorage.clear()
    const cam = porcelainCamera()
    try {
      const f = fakeApi('me', { photos: true, video: true })
      const { api } = f
      const features = api.features.bind(api)
      api.features = async () => ({ ...(await features())!, ...porcelainFeatures })
      const created = vi.spyOn(api, 'createVideoPost')
      renderApp('/app/new', api)
      fireEvent.click(await screen.findByRole('button', { name: 'Video: record a video' }))
      expect(cam.getUserMedia).toHaveBeenCalledWith({ video: { facingMode: { ideal: 'environment' } }, audio: true })
      const layer = await screen.findByRole('dialog', { name: 'Camera, video' })
      // The limit is the existing one (no duration choice), shown before and while recording.
      expect((await within(layer).findByTestId('capture-timer')).textContent).toBe(`Up to ${Math.floor(MAX_SECONDS / 60)}:${String(MAX_SECONDS % 60).padStart(2, '0')}`)
      expect(within(layer).queryByRole('radiogroup')).toBeNull()
      fireEvent.click(within(layer).getByRole('button', { name: 'Start recording' }))
      expect(layer.dataset.phase).toBe('recording')
      expect(within(layer).getByTestId('capture-timer').textContent).toMatch(/^0:00 \/ \d+:\d\d$/)
      // Modes, Library and flip are locked while recording.
      expect((within(layer).getByTestId('capture-mode-photo') as HTMLButtonElement).disabled).toBe(true)
      expect(within(layer).queryByTestId('capture-library')).toBeNull()
      fireEvent.click(within(layer).getByRole('button', { name: 'Stop recording' }))
      const review = await screen.findByRole('dialog', { name: 'Review' })
      expect(within(review).getByTestId('review-video').getAttribute('controls')).not.toBeNull()
      await within(review).findByText(/Ready to post/)
      expect(f.video.calls.some((c) => c.startsWith('upload:'))).toBe(true)
      expect(within(review).getByRole('button', { name: 'Retake' })).toBeTruthy()
      fireEvent.click(within(review).getByRole('button', { name: 'Publish' }))
      await screen.findByRole('button', { name: 'View post' })
      expect(created).toHaveBeenCalledTimes(1)
    } finally {
      cam.restore()
      window.sessionStorage.clear()
    }
  })

  it('SP-PRODUCT-007F (Porcelain Create): a refused camera explains the device steps and offers Try again and Choose from library (no text post), and never opens the picker on its own', async () => {
    window.sessionStorage.clear()
    const cam = porcelainCamera({ refuse: 'NotAllowedError' })
    try {
      const { api } = fakeApi('me', { photos: true, video: true })
      const features = api.features.bind(api)
      api.features = async () => ({ ...(await features())!, ...porcelainFeatures })
      renderApp('/app/new', api)
      fireEvent.click(await screen.findByRole('button', { name: 'Photo: take a photo' }))
      const layer = await screen.findByRole('dialog', { name: 'Camera, photo' })
      expect((await within(layer).findByTestId('capture-problem')).dataset.problem).toBe('denied')
      expect(within(layer).getByRole('heading', { name: "We couldn't access your camera." })).toBeTruthy()
      expect(within(layer).getByTestId('capture-problem').textContent).toBe('Check your camera permissions or choose another way to post.')
      expect(within(layer).getByTestId('capture-enable-steps').querySelectorAll('li').length).toBeGreaterThan(1)
      expect(within(layer).getByRole('button', { name: /Try again/ })).toBeTruthy()
      expect(within(layer).queryByRole('button', { name: 'Take photo' })).toBeNull()
      // Nothing opened by itself.
      await new Promise((r) => setTimeout(r, 30))
      expect(cam.picks).not.toHaveBeenCalled()
      // Quick Picks (Dec 23): no text post choice. Close returns to Create, with its header and navigation.
      expect(within(layer).queryByRole('button', { name: /text post/ })).toBeNull()
      fireEvent.click(within(layer).getByRole('button', { name: 'Close camera' }))
      await waitFor(() => expect(screen.queryByTestId('live-camera')).toBeNull())
      expect(chromeHidden()).toBe(false)
      // Choose from library, only when tapped: the camera closes and the device's picker opens.
      fireEvent.click(screen.getByRole('button', { name: 'Photo: take a photo' }))
      const second = await screen.findByRole('dialog', { name: 'Camera, photo' })
      fireEvent.click(await within(second).findByRole('button', { name: /Choose from library/ }))
      expect(cam.picks).toHaveBeenCalledTimes(1)
      expect(screen.queryByTestId('live-camera')).toBeNull()
    } finally {
      cam.restore()
      window.sessionStorage.clear()
    }
  })

  it('SP-PRODUCT-007F (Porcelain Create): Choose from library lands in the same preview with Change; Close (or Escape) removes the photo and keeps the caption; a text post is unchanged; reactions keep their own screen', async () => {
    window.sessionStorage.clear()
    const cam = porcelainCamera()
    try {
      const { api, seedPost } = fakeApi('me', { photos: true, video: true })
      const features = api.features.bind(api)
      api.features = async () => ({ ...(await features())!, ...porcelainFeatures, reactions: true, reactionsAvailable: true })
      api.postReactions = async (ids: string[]) => Object.fromEntries(ids.map((i) => [i, { takes: 0, takeAllowed: true, reaction: null }]))
      const created = vi.spyOn(api, 'createPost')
      renderApp('/app/new', api)
      fireEvent.click(await screen.findByRole('button', { name: 'Library: choose a photo or video' }))
      expect(cam.picks).toHaveBeenCalledTimes(1)
      expect(cam.getUserMedia).not.toHaveBeenCalled()
      fireEvent.change(screen.getByLabelText('Write a post'), { target: { value: 'Kept caption' } })
      fireEvent.change(screen.getByTestId('media-input'), { target: { files: [new File([new Uint8Array(2000)], 'a.jpg', { type: 'image/jpeg' })] } })
      const review = await screen.findByRole('dialog', { name: 'Review' })
      expect(chromeHidden()).toBe(true)
      expect((within(review).getByLabelText('Caption') as HTMLTextAreaElement).value).toBe('Kept caption')
      // A chosen file is changed from the library, not retaken.
      expect(within(review).queryByRole('button', { name: 'Retake' })).toBeNull()
      fireEvent.click(within(review).getByRole('button', { name: 'Change' }))
      expect(cam.picks).toHaveBeenCalledTimes(2)
      expect(cam.getUserMedia).not.toHaveBeenCalled()
      // Tab stays inside the preview.
      const publish = within(review).getByRole('button', { name: 'Publish' })
      publish.focus()
      fireEvent.keyDown(publish, { key: 'Tab' })
      expect(review.contains(document.activeElement)).toBe(true)
      // Escape removes the photo; the caption stays and Create is back, with its header and navigation.
      fireEvent.keyDown(within(review).getByLabelText('Caption'), { key: 'Escape' })
      await waitFor(() => expect(screen.getByTestId('post-composer').dataset.layout).toBe('create'))
      expect(screen.queryByTestId('photo-attachment')).toBeNull()
      expect((screen.getByLabelText('Write a post') as HTMLTextAreaElement).value).toBe('Kept caption')
      expect(chromeHidden()).toBe(false)
      // Visual first (Dec 23): with the photo removed, the caption alone never posts; Publish waits and says why.
      expect((within(screen.getByTestId('composer-bar')).getByRole('button', { name: 'Publish' }) as HTMLButtonElement).disabled).toBe(true)
      expect(screen.getByTestId('composer-needs-media')).toBeTruthy()
      fireEvent.click(within(screen.getByTestId('composer-bar')).getByRole('button', { name: 'Publish' }))
      await new Promise((r) => setTimeout(r, 30))
      expect(created).not.toHaveBeenCalled()
      cleanup()
      // A reaction keeps its own composer: Camera in the tool row, no Photo / Video / Text choices. A reaction is a video
      // (founder decision, Dec 27): the camera records a video, Library takes videos, and a photo chosen anyway is
      // refused with a plain message, never attached.
      const id = seedPost('c1', 'The original thought')
      renderApp(`/app/new?take=${id}`, api)
      await waitFor(() => expect(screen.getByTestId('post-composer').dataset.variant).toBe('simple'))
      expect(screen.queryByTestId('create-modes')).toBeNull()
      expect(await screen.findByRole('button', { name: 'Camera: record a video' })).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Library: upload a video' })).toBeTruthy()
      expect((screen.getByTestId('media-input') as HTMLInputElement).accept).toBe('video/mp4,video/quicktime,video/*')
      expect(screen.getByTestId('composer-needs-media').textContent).toBe('A reaction is a video. Add a video to share it; the caption is optional.')
      fireEvent.change(screen.getByLabelText('Caption for your video reaction'), { target: { value: 'Words alone' } })
      expect((within(screen.getByTestId('composer-bar')).getByRole('button', { name: 'Share reaction' }) as HTMLButtonElement).disabled).toBe(true)
      fireEvent.change(screen.getByTestId('media-input'), { target: { files: [new File([new Uint8Array(2000)], 'a.jpg', { type: 'image/jpeg' })] } })
      expect(await screen.findByText("Reactions are videos. Choose a video; photos can't be a reaction. To share a few words, add a comment.")).toBeTruthy()
      expect(screen.queryByTestId('photo-attachment')).toBeNull()
    } finally {
      cam.restore()
      window.sessionStorage.clear()
    }
  })

  it('SP-PRODUCT-007 Quick Picks (founder amendment, Dec 23, superseding Create, Capture, Publish): the Create tab opens the Create a post sheet with Library, Photo and Video and nothing else happens; Photo asks for the camera inside that tap, then Capture and Publish', async () => {
    window.sessionStorage.clear()
    seenWelcome()
    const cam = porcelainCamera()
    try {
      const f = fakeApi('me', { photos: true, video: true })
      const { api } = f
      const features = api.features.bind(api)
      api.features = async () => ({ ...(await features())!, ...porcelainFeatures })
      const created = vi.spyOn(api, 'createPhotoPost')
      renderApp('/app', api)
      // The switches and the photo status are read first, as on a phone opening the app.
      await waitFor(() => expect(screen.getByTestId('member-header').dataset.design).toBe('signature'))
      await new Promise((r) => setTimeout(r, 50))
      const createTab = within(screen.getByTestId('member-bar')).getByRole('link', { name: 'Create' })
      let taps = 0
      const tap = (el: Element) => {
        taps++
        fireEvent.click(el)
      }
      // 1. Create: the sheet, where the member is. No camera, no permission prompt, no picker, no Text.
      tap(createTab)
      const sheet = await screen.findByRole('dialog', { name: 'Create a post' })
      expect(within(sheet).getAllByRole('button').filter((b) => b.dataset.testid?.startsWith('quick-pick-')).map((b) => b.textContent!.trim())).toEqual(['Library', 'Photo', 'Video'])
      expect(within(sheet).queryByText(/text/i)).toBeNull()
      await new Promise((r) => setTimeout(r, 30))
      expect(cam.getUserMedia).not.toHaveBeenCalled()
      expect(cam.picks).not.toHaveBeenCalled()
      expect(screen.queryByTestId('live-camera')).toBeNull()
      // Escape closes it, focus goes back to the Create tab, and still nothing was asked for.
      fireEvent.keyDown(document, { key: 'Escape' })
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Create a post' })).toBeNull())
      expect(document.activeElement).toBe(createTab)
      expect(cam.getUserMedia).not.toHaveBeenCalled()
      taps = 0
      tap(createTab)
      const again = await screen.findByRole('dialog', { name: 'Create a post' })
      // 2. Photo: the permission is asked inside this tap (rear camera, no microphone for a photo); the camera opens full screen.
      tap(within(again).getByRole('button', { name: 'Photo: take a photo' }))
      expect(cam.getUserMedia).toHaveBeenCalledTimes(1)
      expect(cam.getUserMedia).toHaveBeenCalledWith({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      const layer = await screen.findByRole('dialog', { name: 'Camera, photo' })
      expect(layer.dataset.layout).toBe('fullscreen')
      await waitFor(() => expect(chromeHidden()).toBe(true))
      expect(screen.queryByRole('dialog', { name: 'Create a post' })).toBeNull()
      expect(within(layer).getByTestId('capture-mode-photo').getAttribute('aria-pressed')).toBe('true')
      expect(within(layer).queryByTestId('capture-mode-text')).toBeNull()
      expect(within(layer).getByTestId('capture-library')).toBeTruthy()
      expect(cam.picks).not.toHaveBeenCalled()
      // 3. Capture: straight to the preview.
      tap(await within(layer).findByRole('button', { name: 'Take photo' }))
      const review = await screen.findByRole('dialog', { name: 'Review' })
      expect(within(review).getByTestId('review-photo')).toBeTruthy()
      expect(within(review).getByRole('button', { name: 'Retake' })).toBeTruthy()
      // 4. Publish: the same upload and publish as any photo, with no caption needed.
      tap(within(review).getByRole('button', { name: 'Publish' }))
      await screen.findByRole('button', { name: 'View post' })
      expect(taps).toBe(4)
      expect(f.photo.calls.filter((c) => c === 'upload')).toHaveLength(1)
      expect(created).toHaveBeenCalledTimes(1)
      expect(cam.getUserMedia).toHaveBeenCalledTimes(1)
      await waitFor(() => expect(chromeHidden()).toBe(false))
    } finally {
      cam.restore()
      window.sessionStorage.clear()
    }
  })

  it('SP-PRODUCT-007 founder decision B1 (Dec 23): with visual_first off (Production today), Create offers Text again and a text post publishes as before; with it on, no Text and the caption alone waits', async () => {
    window.sessionStorage.clear()
    seenWelcome()
    const cam = porcelainCamera()
    try {
      for (const visualFirst of [false, true]) {
        const f = fakeApi('me', { photos: true, video: true })
        const { api } = f
        const features = api.features.bind(api)
        api.features = async () => ({ ...(await features())!, ...porcelainFeatures, visualFirst })
        const created = vi.spyOn(api, 'createPost')
        renderApp('/app', api)
        await waitFor(() => expect(screen.getByTestId('member-header').dataset.design).toBe('signature'))
        await new Promise((r) => setTimeout(r, 50))
        fireEvent.click(within(screen.getByTestId('member-bar')).getByRole('link', { name: 'Create' }))
        const sheet = await screen.findByRole('dialog', { name: 'Create a post' })
        const tiles = () => within(sheet).getAllByRole('button').filter((b) => b.dataset.testid?.startsWith('quick-pick-')).map((b) => b.textContent!.trim())
        if (visualFirst) {
          expect(tiles()).toEqual(['Library', 'Photo', 'Video'])
          expect(within(sheet).queryByText(/text/i)).toBeNull()
          cleanup()
          renderApp('/app/new', api)
          // The group is drawn before the switches load: wait for its buttons, not just the group.
          const modes = await screen.findByTestId('create-modes')
          await waitFor(() => expect(within(modes).getAllByRole('button').map((b) => b.textContent!.trim())).toEqual(['Library', 'Photo', 'Video']))
          const text = screen.getByLabelText('Write a post')
          fireEvent.change(text, { target: { value: 'Words alone' } })
          const publish = within(screen.getByTestId('composer-bar')).getByRole('button', { name: 'Publish' }) as HTMLButtonElement
          expect(publish.disabled).toBe(true)
          expect(screen.getByTestId('composer-needs-media').textContent).toBe('Add a photo or video to post. The caption is optional.')
          fireEvent.click(publish)
          await new Promise((r) => setTimeout(r, 30))
          expect(created).not.toHaveBeenCalled()
        } else {
          // Off: Library, Photo, Video and Text; nothing is asked for until a tile is tapped.
          expect(tiles()).toEqual(['Library', 'Photo', 'Video', 'Text'])
          await new Promise((r) => setTimeout(r, 30))
          expect(cam.getUserMedia).not.toHaveBeenCalled()
          expect(cam.picks).not.toHaveBeenCalled()
          // Text opens Create on its text box (no camera, no picker); Create offers Text too, which goes to that box.
          fireEvent.click(within(sheet).getByRole('button', { name: 'Text: write a text post' }))
          const text = await screen.findByLabelText('Write a post')
          expect(screen.queryByRole('dialog', { name: 'Create a post' })).toBeNull()
          expect(screen.queryByTestId('live-camera')).toBeNull()
          expect(cam.getUserMedia).not.toHaveBeenCalled()
          expect(cam.picks).not.toHaveBeenCalled()
          expect(text).toBeTruthy()
          // The group is drawn before the switches load: wait for the Text button itself.
          fireEvent.click(await within(await screen.findByTestId('create-modes')).findByRole('button', { name: 'Text: write a text post' }))
          const box = screen.getByLabelText('Write a post')
          expect(screen.getAllByLabelText('Write a post')).toHaveLength(1)
          expect(document.activeElement).toBe(box)
          // The caption alone publishes, as before the release: no "needs a photo or video" line, Publish enabled.
          fireEvent.change(box, { target: { value: 'Words alone, as before' } })
          expect(screen.queryByTestId('composer-needs-media')).toBeNull()
          const publish = within(screen.getByTestId('composer-bar')).getByRole('button', { name: 'Publish' }) as HTMLButtonElement
          expect(publish.disabled).toBe(false)
          fireEvent.click(publish)
          await waitFor(() => expect(created).toHaveBeenCalledTimes(1))
          expect(created.mock.calls[0][0]).toBe('Words alone, as before')
          expect(f.photo.calls.filter((c) => c === 'upload')).toHaveLength(0)
        }
        cleanup()
      }
    } finally {
      cam.restore()
      window.sessionStorage.clear()
    }
  })

  it('SP-PRODUCT-007 Quick Picks: Library on the sheet opens the device picker only when tapped, and the chosen photo opens straight on its preview; Video opens the camera in video mode', async () => {
    window.sessionStorage.clear()
    seenWelcome()
    const cam = porcelainCamera()
    try {
      const { api } = fakeApi('me', { photos: true, video: true })
      const features = api.features.bind(api)
      api.features = async () => ({ ...(await features())!, ...porcelainFeatures })
      renderApp('/app', api)
      await waitFor(() => expect(screen.getByTestId('member-header').dataset.design).toBe('signature'))
      await new Promise((r) => setTimeout(r, 50))
      const createTab = within(screen.getByTestId('member-bar')).getByRole('link', { name: 'Create' })
      fireEvent.click(createTab)
      const sheet = await screen.findByRole('dialog', { name: 'Create a post' })
      const input = within(sheet).getByTestId('create-sheet-input') as HTMLInputElement
      const clicked = vi.spyOn(input, 'click')
      fireEvent.click(within(sheet).getByRole('button', { name: 'Library: choose a photo or video' }))
      expect(clicked).toHaveBeenCalledTimes(1)
      expect(input.accept).toContain('image/')
      expect(input.accept).toContain('video/')
      expect(cam.getUserMedia).not.toHaveBeenCalled()
      // Cancelling the picker changes nothing: the sheet stays.
      fireEvent.change(input, { target: { files: [] } })
      expect(screen.getByRole('dialog', { name: 'Create a post' })).toBeTruthy()
      fireEvent.change(input, { target: { files: [new File([new Uint8Array(2000)], 'a.jpg', { type: 'image/jpeg' })] } })
      const review = await screen.findByRole('dialog', { name: 'Review' })
      expect(within(review).getByRole('button', { name: 'Change' })).toBeTruthy()
      expect(within(review).queryByRole('button', { name: 'Retake' })).toBeNull()
      expect(cam.getUserMedia).not.toHaveBeenCalled()
      cleanup()
      renderApp('/app', api)
      await waitFor(() => expect(screen.getByTestId('member-header').dataset.design).toBe('signature'))
      await new Promise((r) => setTimeout(r, 50))
      fireEvent.click(within(screen.getByTestId('member-bar')).getByRole('link', { name: 'Create' }))
      fireEvent.click(within(await screen.findByRole('dialog', { name: 'Create a post' })).getByRole('button', { name: 'Video: record a video' }))
      expect(cam.getUserMedia).toHaveBeenCalledWith({ video: { facingMode: { ideal: 'environment' } }, audio: true })
      expect((await screen.findByRole('dialog', { name: 'Camera, video' })).dataset.kind).toBe('video')
    } finally {
      cam.restore()
      window.sessionStorage.clear()
    }
  })

  it('SP-PRODUCT-007F (fallback): a refused camera on the Create tap falls back to Create\u2019s choices with the device steps, Try again and Choose from library (no text post); the picker never opens by itself', async () => {
    window.sessionStorage.clear()
    seenWelcome()
    const cam = porcelainCamera({ refuse: 'NotAllowedError' })
    try {
      const { api } = fakeApi('me', { photos: true, video: true })
      const features = api.features.bind(api)
      api.features = async () => ({ ...(await features())!, ...porcelainFeatures })
      renderApp('/app', api)
      await waitFor(() => expect(screen.getByTestId('member-header').dataset.design).toBe('signature'))
      await new Promise((r) => setTimeout(r, 50))
      await quickPick()
      expect(cam.getUserMedia).toHaveBeenCalledTimes(1)
      const notice = await screen.findByTestId('camera-notice')
      expect(notice.dataset.problem).toBe('denied')
      expect(within(notice).getByRole('heading', { name: "We couldn't access your camera." })).toBeTruthy()
      expect(within(notice).getByTestId('camera-notice-text').textContent).toBe('Check your camera permissions or choose another way to post.')
      expect(within(notice).getByTestId('capture-enable-steps').querySelectorAll('li').length).toBeGreaterThan(1)
      // Back on Create's choices, with the header and navigation: no full-screen layer left behind.
      await waitFor(() => expect(screen.queryByTestId('live-camera')).toBeNull())
      expect(chromeHidden()).toBe(false)
      expect(screen.getByTestId('create-modes')).toBeTruthy()
      await new Promise((r) => setTimeout(r, 30))
      expect(cam.picks).not.toHaveBeenCalled()
      // Quick Picks (Dec 23): no text post choice in the fallback.
      expect(within(notice).queryByRole('button', { name: /text post/ })).toBeNull()
      cleanup()
      // Again: Choose from library opens the device picker only when tapped.
      renderApp('/app', api)
      await waitFor(() => expect(screen.getByTestId('member-header').dataset.design).toBe('signature'))
      await new Promise((r) => setTimeout(r, 50))
      await quickPick()
      const n2 = await screen.findByTestId('camera-notice')
      expect(cam.picks).not.toHaveBeenCalled()
      fireEvent.click(within(n2).getByRole('button', { name: /Choose from library/ }))
      expect(cam.picks).toHaveBeenCalledTimes(1)
      // Try again is the member's own tap: the camera opens full screen and explains the refusal there.
      const before = cam.getUserMedia.mock.calls.length
      fireEvent.click(within(n2).getByRole('button', { name: /Try again/ }))
      expect(cam.getUserMedia.mock.calls.length).toBe(before + 1)
      const layer = await screen.findByRole('dialog', { name: 'Camera, photo' })
      expect((await within(layer).findByTestId('capture-problem')).dataset.problem).toBe('denied')
      expect(within(layer).getByTestId('capture-problem-library')).toBeTruthy()
    } finally {
      cam.restore()
      window.sessionStorage.clear()
    }
  })

  it('SP-PRODUCT-007F (fallback): no camera on the device, or a browser without camera support, lands on Create\u2019s choices with Choose from library first (no Try again, no text post)', async () => {
    window.sessionStorage.clear()
    seenWelcome()
    const cam = porcelainCamera({ refuse: 'NotFoundError' })
    try {
      const { api } = fakeApi('me', { photos: true, video: true })
      const features = api.features.bind(api)
      api.features = async () => ({ ...(await features())!, ...porcelainFeatures })
      renderApp('/app', api)
      await waitFor(() => expect(screen.getByTestId('member-header').dataset.design).toBe('signature'))
      await new Promise((r) => setTimeout(r, 50))
      await quickPick()
      const notice = await screen.findByTestId('camera-notice')
      expect(notice.dataset.problem).toBe('no_camera')
      expect(within(notice).queryByRole('button', { name: /Try again/ })).toBeNull()
      expect(within(notice).getByRole('button', { name: /Choose from library/ }).className).toContain('bg-brand-600')
      expect(within(notice).queryByRole('button', { name: /text post/ })).toBeNull()
      await waitFor(() => expect(screen.queryByTestId('live-camera')).toBeNull())
      expect(cam.picks).not.toHaveBeenCalled()
      cleanup()
      // No camera support at all: nothing is asked for, and Create says so on its choices.
      Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true })
      renderApp('/app', api)
      await waitFor(() => expect(screen.getByTestId('member-header').dataset.design).toBe('signature'))
      await new Promise((r) => setTimeout(r, 50))
      await quickPick()
      expect((await screen.findByTestId('camera-notice')).dataset.problem).toBe('no_camera')
      expect(screen.queryByTestId('live-camera')).toBeNull()
      expect(screen.getByTestId('create-modes')).toBeTruthy()
      expect(cam.getUserMedia).toHaveBeenCalledTimes(1)
    } finally {
      cam.restore()
      window.sessionStorage.clear()
    }
  })

  it('SP-PRODUCT-007F (regression, sp004b step 7 at 320): Close after Retake, from the Create tap, brings back Create\u2019s choices with the header and navigation', async () => {
    window.sessionStorage.clear()
    seenWelcome()
    const cam = porcelainCamera()
    try {
      const { api } = fakeApi('me', { photos: true, video: true })
      const features = api.features.bind(api)
      api.features = async () => ({ ...(await features())!, ...porcelainFeatures })
      renderApp('/app', api)
      await waitFor(() => expect(screen.getByTestId('member-header').dataset.design).toBe('signature'))
      await new Promise((r) => setTimeout(r, 50))
      await quickPick()
      const layer = await screen.findByRole('dialog', { name: 'Camera, photo' })
      await within(layer).findByRole('button', { name: 'Take photo' })
      fireEvent.click(within(layer).getByTestId('capture-mode-video'))
      fireEvent.click(await within(screen.getByRole('dialog', { name: 'Camera, video' })).findByRole('button', { name: 'Start recording' }))
      fireEvent.click(within(screen.getByRole('dialog', { name: 'Camera, video' })).getByRole('button', { name: 'Stop recording' }))
      const review = await screen.findByRole('dialog', { name: 'Review' })
      fireEvent.focus(within(review).getByLabelText('Caption'))
      fireEvent.click(within(review).getByRole('button', { name: 'Retake' }))
      const again = await screen.findByRole('dialog', { name: 'Camera, video' })
      await within(again).findByRole('button', { name: 'Start recording' })
      // What the page shows as soon as the tap on Close has been handled, as a browser test reads it straight after its
      // click: React renders a tap's update in a microtask, so this is read in the microtask queued after it (no timer,
      // no later task). Outside act(), so React schedules its work as it does in a browser.
      const seen: { camera: number; header: boolean; bar: boolean }[] = []
      const read = () =>
        seen.push({ camera: document.querySelectorAll('[data-testid="live-camera"]').length, header: !screen.getByTestId('member-header').hidden, bar: !screen.getByTestId('member-bar').hidden })
      const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
      const actEnv = env.IS_REACT_ACT_ENVIRONMENT
      env.IS_REACT_ACT_ENVIRONMENT = false
      const later = () => queueMicrotask(read)
      document.addEventListener('click', later)
      try {
        within(again).getByRole('button', { name: 'Close camera' }).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
        await Promise.resolve()
        await Promise.resolve()
      } finally {
        document.removeEventListener('click', later)
        env.IS_REACT_ACT_ENVIRONMENT = actEnv
      }
      // The camera goes and the header and navigation come back in the same moment, not a moment later.
      expect(seen).toEqual([{ camera: 0, header: true, bar: true }])
      await waitFor(() => expect(screen.queryByTestId('live-camera')).toBeNull())
      expect(screen.queryByRole('dialog', { name: 'Review' })).toBeNull()
      expect(screen.getByTestId('create-modes').closest('[inert]')).toBeNull()
      expect(chromeHidden()).toBe(false)
    } finally {
      cam.restore()
      window.sessionStorage.clear()
    }
  })

  it('SP-PRODUCT-007F (regression, sp004b step 7): no camera on the Create tap falls back with the header and navigation and no Try again; only a browser that also reports the camera permission as blocked is told how to allow it', async () => {
    window.sessionStorage.clear()
    seenWelcome()
    const cam = porcelainCamera({ refuse: 'NotFoundError' })
    // The permission as the browser reports it: allowed on a computer with no camera; blocked in a browser context that
    // was never given it (headless Chromium in CI reports that as denied, which is what the first run of step 7 had).
    let state = 'granted'
    const query = vi.fn(async () => ({ state }))
    Object.defineProperty(navigator, 'permissions', { value: { query }, configurable: true })
    try {
      const { api } = fakeApi('me', { photos: true, video: true })
      const features = api.features.bind(api)
      api.features = async () => ({ ...(await features())!, ...porcelainFeatures })
      const tapCreate = async () => {
        renderApp('/app', api)
        await waitFor(() => expect(screen.getByTestId('member-header').dataset.design).toBe('signature'))
        await new Promise((r) => setTimeout(r, 50))
        await quickPick()
        return screen.findByTestId('camera-notice')
      }
      const notice = await tapCreate()
      expect(screen.queryByTestId('live-camera')).toBeNull()
      expect(screen.getByTestId('member-header').hidden).toBe(false)
      expect(screen.getByTestId('member-bar').hidden).toBe(false)
      expect(screen.getByTestId('create-modes')).toBeTruthy()
      expect(notice.dataset.problem).toBe('no_camera')
      expect(within(notice).queryByRole('button', { name: /Try again/ })).toBeNull()
      expect(within(notice).getByRole('button', { name: /Choose from library/ }).className).toContain('bg-brand-600')
      expect(within(notice).queryByRole('button', { name: /text post/ })).toBeNull()
      cleanup()
      // The same report with the permission blocked: the established rule (SP-PRODUCT-004, #318) treats it as a refusal,
      // with the steps to allow the camera and Try again; the fallback is otherwise the same.
      state = 'denied'
      const refused = await tapCreate()
      expect(refused.dataset.problem).toBe('denied')
      expect(within(refused).getByTestId('capture-enable-steps')).toBeTruthy()
      expect(within(refused).getByRole('button', { name: /Try again/ })).toBeTruthy()
      expect(screen.queryByTestId('live-camera')).toBeNull()
      expect(screen.getByTestId('member-bar').hidden).toBe(false)
    } finally {
      Object.defineProperty(navigator, 'permissions', { value: undefined, configurable: true })
      cam.restore()
      window.sessionStorage.clear()
    }
  })

  it('SP-PRODUCT-007F (rollback): with composer_v2, live_camera or design_v2 off, the Create tab is a plain link to today\u2019s composer: no camera asked for, no full-screen camera, no Porcelain choices', async () => {
    window.sessionStorage.clear()
    seenWelcome()
    const cam = porcelainCamera()
    try {
      for (const off of [{ composerV2: false }, { liveCamera: false }, { designV2: false }]) {
        const { api } = fakeApi('me', { photos: true, video: true })
        const features = api.features.bind(api)
        api.features = async () => ({ ...(await features())!, ...porcelainFeatures, ...off })
        renderApp('/app', api)
        await new Promise((r) => setTimeout(r, 50))
        fireEvent.click(within(await screen.findByTestId('member-bar')).getByRole('link', { name: 'Create' }))
        await screen.findByTestId('post-composer')
        await new Promise((r) => setTimeout(r, 80))
        const form = screen.getByTestId('post-composer')
        const label = JSON.stringify(off)
        expect(cam.getUserMedia, label).not.toHaveBeenCalled()
        expect(screen.queryByTestId('live-camera'), label).toBeNull()
        expect(screen.queryByTestId('create-modes'), label).toBeNull()
        expect(screen.queryByTestId('camera-notice'), label).toBeNull()
        expect(chromeHidden(), label).toBe(false)
        if (off.composerV2 === false) {
          // The classic composer.
          expect(form.dataset.variant, label).toBeUndefined()
          expect(screen.queryByTestId('composer-toolbar'), label).toBeNull()
        } else {
          // Today's simplified composer, Post at the top right; Camera only while live_camera is on, Library always.
          expect(form.dataset.variant, label).toBe('simple')
          expect(form.dataset.layout, label).toBeUndefined()
          expect(within(screen.getByTestId('composer-bar')).getByRole('button', { name: 'Post' }), label).toBeTruthy()
          const tools = within(screen.getByTestId('composer-actions')).getAllByRole('button').map((b) => b.textContent)
          expect(tools.includes('Camera'), label).toBe(off.liveCamera !== false)
          expect(tools.includes('Library'), label).toBe(true)
        }
        cleanup()
      }
    } finally {
      cam.restore()
      window.sessionStorage.clear()
    }
  })

  it('a retry after a lost answer reuses the request id, so the post is stored once', async () => {
    const { api } = fakeApi('me', { photos: true })
    const ids: string[] = []
    const createPhotoPost = api.createPhotoPost.bind(api)
    let loseNext = true
    api.createPhotoPost = async (body, requestId, uploadId, description) => {
      ids.push(requestId ?? 'none')
      const id = await createPhotoPost(body, requestId, uploadId, description)
      // The first time, the server stores the post but the answer never arrives.
      if (loseNext) {
        loseNext = false
        throw new AppApiError('network')
      }
      return id
    }
    renderApp('/app/new', api)
    await screen.findByLabelText('Write a post')
    fireEvent.change(screen.getByLabelText('Write a post'), { target: { value: 'Sent on a bad connection' } })
    await attachPhoto()
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    expect(await screen.findByText("We couldn't reach Splitpost. Check your connection and try again.")).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    await waitFor(() => expect(ids).toHaveLength(2))
    expect(ids[0]).toMatch(/^[0-9a-f-]{36}$/)
    expect(ids[1]).toBe(ids[0])
    fireEvent.click(await screen.findByRole('button', { name: 'View post' }))
    expect(await screen.findByTestId('post')).toBeTruthy()
    expect(screen.getAllByTestId('post')).toHaveLength(1)
  })

  it('uses a new request id once the text changes after an error, and after each success', async () => {
    const { api } = fakeApi('me', { photos: true })
    const ids: string[] = []
    const createPhotoPost = api.createPhotoPost.bind(api)
    let failNext = true
    api.createPhotoPost = async (body, requestId, uploadId, description) => {
      ids.push(requestId ?? 'none')
      if (failNext) {
        failNext = false
        throw new AppApiError('network')
      }
      return createPhotoPost(body, requestId, uploadId, description)
    }
    renderApp('/app/new', api)
    await screen.findByLabelText('Write a post')
    fireEvent.change(screen.getByLabelText('Write a post'), { target: { value: 'First draft' } })
    await attachPhoto()
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    await screen.findByText("We couldn't reach Splitpost. Check your connection and try again.")
    fireEvent.change(screen.getByLabelText('Write a post'), { target: { value: 'Second draft' } })
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    await screen.findByText('Second draft')
    // Publishing returns to Home (UX-46); the next one starts again from Create.
    fireEvent.click(screen.getAllByRole('link', { name: 'Create' })[0])
    fireEvent.change(await screen.findByLabelText('Write a post'), { target: { value: 'Another post' } })
    await attachPhoto('b.jpg')
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    await screen.findByText('Another post')
    expect(ids).toHaveLength(3)
    expect(new Set(ids).size).toBe(3)
  })

  it('shows posts from people you follow, newest first, and lets you delete only your own', async () => {
    const { api, seedPost, follows, key } = fakeApi()
    seedPost('c1', 'Older post from Creator 1')
    seedPost('c2', 'Not followed, never shown')
    follows.add(key('me', 'c1'))
    seedPost('c1', 'Newer post from Creator 1')
    const mine = await api.createPost('My newest post')
    renderApp('/app', api)
    await screen.findByText('Older post from Creator 1')
    const articles = await screen.findAllByTestId('post')
    // Your own post is on your Profile and its own page, never on your own Home (UX-43).
    expect(articles.map((a) => within(a).getByText(/ post/i).textContent)).toEqual(['Newer post from Creator 1', 'Older post from Creator 1'])
    expect(screen.queryByText('Not followed, never shown')).toBeNull()
    expect(within(articles[0]).queryByRole('button', { name: 'More options for your post' })).toBeNull()
    expect(within(articles[1]).queryByRole('button', { name: 'More options for your post' })).toBeNull()
    cleanup()
    renderApp(`/app/post/${mine}`, api)
    const own = await screen.findByTestId('post')
    expect(own.textContent).toContain('My newest post')
    fireEvent.click(within(own).getByRole('button', { name: 'More options for your post' }))
    fireEvent.click(within(own).getByRole('button', { name: 'Delete post' }))
    // SP-PRODUCT-004: the confirmation is a sheet (in view), not a panel below the post; Cancel keeps the post.
    const sheet = await screen.findByRole('dialog', { name: 'Delete post?' })
    expect(sheet.textContent).toContain('This action cannot be undone.')
    fireEvent.click(within(sheet).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Delete post?' })).toBeNull())
    expect(screen.getByText('My newest post')).toBeTruthy()
    fireEvent.click(within(own).getByRole('button', { name: 'More options for your post' }))
    fireEvent.click(within(own).getByRole('button', { name: 'Delete post' }))
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Delete post?' })).getByRole('button', { name: 'Delete post' }))
    await waitFor(() => expect(screen.queryByText('My newest post')).toBeNull())
    expect(await screen.findByText('Post deleted')).toBeTruthy()
  })

  it('likes update straight away, and roll back with a plain message if the server refuses', async () => {
    const { api, seedPost, follows, key, failures } = fakeApi()
    seedPost('c1', 'A post to like')
    follows.add(key('me', 'c1'))
    renderApp('/app', api)
    // The button is disabled while a request is in flight: wait for it to be ready before each click.
    const ready = async (name: string) => {
      const btn = (await screen.findByRole('button', { name })) as HTMLButtonElement
      await waitFor(() => expect(btn.disabled).toBe(false))
      return btn
    }
    fireEvent.click(await ready('Like'))
    fireEvent.click(await ready('Unlike, 1 like'))
    await ready('Like')
    failures.like = new AppApiError('not_found')
    fireEvent.click(await ready('Like'))
    expect((await screen.findByRole('alert')).textContent).toMatch(/no longer available/)
    expect(await ready('Like')).toBeTruthy()
  })
})

describe('Following and My Clique', () => {
  // The fan follows c1..cN, with c1..cM in their Clique.
  function setup(followed: number, inner: number, creators = 30) {
    const fake = fakeApi('me', { creators })
    for (let i = 1; i <= followed; i++) fake.follows.add(fake.key('me', `c${i}`))
    for (let i = 1; i <= inner; i++) fake.clique.add(fake.key('me', `c${i}`))
    return fake
  }
  const innerOf = (fake: ReturnType<typeof fakeApi>) => [...fake.clique].filter((k) => k.startsWith('me>')).sort()
  const following = () => within(screen.getByRole('region', { name: 'Following' }))
  const myClique = () => within(screen.getByRole('region', { name: 'My Clique' }))
  const loaded = async () => within(await screen.findByRole('region', { name: 'Following' }))

  it('following never adds someone to the Clique; adding is a separate choice, shown everywhere', async () => {
    const { api, seedPost, follows, clique, key } = fakeApi()
    seedPost('c1', 'Hello from Creator 1')
    renderApp('/app/discover?face=creators', api)
    const row = within((await screen.findAllByTestId('person-row')).find((r) => r.textContent?.includes('Creator 1'))!)
    fireEvent.click(row.getByRole('button', { name: 'Follow Creator 1' }))
    // Following from a Discover card (SP-UX-003): followed, and nobody was added to the Clique.
    expect(await row.findByRole('button', { name: 'Following Creator 1, tap to unfollow' })).toBeTruthy()
    expect(follows.has(key('me', 'c1'))).toBe(true)
    expect(clique.has(key('me', 'c1'))).toBe(false)
    // The separate Clique choice is on their profile.
    cleanup()
    renderApp('/app/u/creator_1', api)
    fireEvent.click(await screen.findByRole('button', { name: 'Join Clique (Creator 1)' }))
    expect(await screen.findByRole('button', { name: 'In your Clique (Creator 1, tap to remove)' })).toBeTruthy()
    expect(clique.has(key('me', 'c1'))).toBe(true)
    expect(screen.getByRole('button', { name: 'Following (Creator 1, tap to unfollow)' })).toBeTruthy()
  })

  it('follows are unlimited: Following lists all 30 followed creators, each with its status', async () => {
    const { api } = setup(30, 2)
    renderApp('/app/clique', api)
    expect(await screen.findByText('30 creators')).toBeTruthy()
    expect(following().getAllByRole('listitem')).toHaveLength(30)
    expect(following().getAllByText('Clique')).toHaveLength(2)
    expect(following().getAllByRole('button', { name: /^Join Clique \(Creator \d+\)$/ })).toHaveLength(28)
    expect(following().getAllByRole('button', { name: /^Unfollow Creator/ })).toHaveLength(30)
    expect(screen.getByText('2 in your Clique')).toBeTruthy()
  })

  it('adds and removes Clique creators; removing never unfollows', async () => {
    const fake = setup(3, 1)
    renderApp('/app/clique', fake.api)
    fireEvent.click(await (await loaded()).findByRole('button', { name: 'Join Clique (Creator 2)' }))
    expect(await screen.findByText('2 in your Clique')).toBeTruthy()
    expect((await screen.findByTestId('clique-status')).textContent).toMatch(/Creator 2 was added/)
    fireEvent.click(myClique().getByRole('button', { name: 'Remove from Clique (Creator 1, you keep following them)' }))
    fireEvent.click(await screen.findByTestId('remove-clique-confirm'))
    expect(await screen.findByText('1 in your Clique')).toBeTruthy()
    expect(fake.follows.has(fake.key('me', 'c1'))).toBe(true)
    expect(following().getByRole('button', { name: 'Unfollow Creator 1' })).toBeTruthy()
    expect((await screen.findByTestId('clique-status')).textContent).toMatch(/You still follow them/)
  })

  it('unfollowing removes the creator from Following and My Clique', async () => {
    const fake = setup(2, 1)
    renderApp('/app/clique', fake.api)
    fireEvent.click(await (await loaded()).findByRole('button', { name: 'Unfollow Creator 1 (also removes them from your Clique)' }))
    expect(await screen.findByText('0 in your Clique')).toBeTruthy()
    expect(screen.queryByText('Creator 1')).toBeNull()
    expect(innerOf(fake)).toEqual([])
  })

  it('the Clique has no limit (20261201000000): a 26th creator joins like any other', async () => {
    const fake = setup(27, 25)
    renderApp('/app/clique', fake.api)
    expect(await screen.findByText('25 in your Clique')).toBeTruthy()
    fireEvent.click(following().getByRole('button', { name: 'Join Clique (Creator 26)' }))
    expect(await screen.findByText('26 in your Clique')).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(innerOf(fake)).toContain('me>c26')
  })

  // SP-PRODUCT-004 (20270128700000): the Clique holds 25 again; the fake refuses like social.clique_members_guard.
  function limited(fake: ReturnType<typeof fakeApi>, limit = 25) {
    const add = fake.api.cliqueAdd.bind(fake.api)
    fake.api.cliqueLimit = async () => limit
    fake.api.cliqueAdd = async (id) => {
      if (!fake.clique.has(fake.key('me', id)) && innerOf(fake).length >= limit) throw new AppApiError('clique_full')
      return add(id)
    }
    return fake
  }

  it('shows capacity, and a full Clique offers a replacement that keeps the follow (SP-PRODUCT-004)', async () => {
    const fake = limited(setup(27, 25))
    renderApp('/app/clique', fake.api)
    expect((await screen.findByTestId('clique-capacity')).textContent).toBe('25 of 25 in your Clique')
    expect(screen.getByTestId('clique-earning-note').textContent).toMatch(/Following has no limit/)
    expect(screen.getByTestId('clique-earning-note').textContent).toMatch(/earning Connection Points are separate/)
    expect(screen.getByTestId('clique-full-note')).toBeTruthy()
    fireEvent.click(following().getByRole('button', { name: /^Join Clique \(Creator 26; your Clique is full/ }))
    const sheet = within(await screen.findByTestId('clique-replace'))
    expect(sheet.getAllByTestId('clique-replace-option')).toHaveLength(25)
    expect((sheet.getByTestId('clique-replace-next') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(sheet.getByRole('radio', { name: /Creator 3$/ }))
    fireEvent.click(sheet.getByTestId('clique-replace-next'))
    // The confirmation, with the earning disclosure in view before anything changes.
    const confirm = within(await screen.findByTestId('clique-replace'))
    expect(confirm.getByRole('heading', { name: 'Replace this creator?' })).toBeTruthy()
    expect(confirm.getByTestId('clique-replace-disclosure').textContent).toBe(
      "You'll continue following Creator 3, but they'll leave your Clique. Creator 26 may not be eligible for Connection Points right away.",
    )
    expect(innerOf(fake)).toContain('me>c3')
    expect(confirm.getByRole('button', { name: 'Cancel' })).toBeTruthy()
    fireEvent.click(confirm.getByRole('button', { name: 'Confirm replacement' }))
    await waitFor(() => expect(screen.queryByTestId('clique-replace')).toBeNull())
    expect((await screen.findByTestId('clique-status')).textContent).toMatch(/Creator 26 replaced Creator 3 in your Clique. You still follow Creator 3/)
    expect(screen.getByTestId('clique-capacity').textContent).toBe('25 of 25 in your Clique')
    expect(innerOf(fake)).toContain('me>c26')
    expect(innerOf(fake)).not.toContain('me>c3')
    expect(fake.follows.has(fake.key('me', 'c3'))).toBe(true)
  })

  it('below the limit, joining adds directly and the capacity counts up', async () => {
    const fake = limited(setup(14, 12))
    renderApp('/app/clique', fake.api)
    expect((await screen.findByTestId('clique-capacity')).textContent).toBe('12 of 25 in your Clique')
    expect(screen.queryByTestId('clique-full-note')).toBeNull()
    fireEvent.click(following().getByRole('button', { name: 'Join Clique (Creator 13)' }))
    await waitFor(() => expect(screen.getByTestId('clique-capacity').textContent).toBe('13 of 25 in your Clique'))
    expect(screen.queryByTestId('clique-replace')).toBeNull()
  })

  it('a server refusal (full from another device) opens the replacement instead of an error', async () => {
    const fake = limited(setup(4, 2), 3)
    const add = fake.api.cliqueAdd.bind(fake.api)
    renderApp('/app/clique', fake.api)
    expect((await screen.findByTestId('clique-capacity')).textContent).toBe('2 of 3 in your Clique')
    fake.clique.add(fake.key('me', 'c4')) // added elsewhere; this page still shows 2
    fake.api.cliqueAdd = add
    fireEvent.click(following().getByRole('button', { name: 'Join Clique (Creator 3)' }))
    expect(await screen.findByTestId('clique-replace')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('members over the limit from before it keep everyone and are told how adding works', async () => {
    const fake = limited(setup(30, 28))
    renderApp('/app/clique', fake.api)
    expect((await screen.findByTestId('clique-capacity')).textContent).toBe('28 of 25 in your Clique')
    expect(screen.getByTestId('clique-over-limit').textContent).toMatch(/You have 28 from before the limit and you keep them all/)
    expect(myClique().getAllByRole('listitem')).toHaveLength(28)
    expect(innerOf(fake)).toHaveLength(28)
  })

  it('the earning note uses the engine\'s own figures while Clique earning is on', async () => {
    const fake = limited(setup(3, 1))
    fake.api.earningRules = async () =>
      ({ rewardsPaused: false, cliqueLoyalty: true, loyalty: { maxEarningCreators: 25, replacementCooldownHours: 336 } }) as unknown as EarningRules
    renderApp('/app/clique', fake.api)
    const note = await screen.findByTestId('clique-earning-note')
    await waitFor(() => expect(note.textContent).toMatch(/Up to 25 Clique creators earn at a time/))
    expect(note.textContent).toMatch(/cools down for 14 days/)
  })

  it('the replacement confirmation states the engine\'s cooldown, cancel changes nothing, and a server date is shown after', async () => {
    const fake = limited(setup(27, 25))
    fake.api.earningRules = async () =>
      ({ rewardsPaused: false, cliqueLoyalty: true, loyalty: { maxEarningCreators: 25, replacementCooldownHours: 336 } }) as unknown as EarningRules
    fake.api.loyaltySummary = async () =>
      ({ creators: [{ creator: 'c26', earning: false, nextSlotAt: '2026-12-29T12:00:00Z' }] }) as unknown as LoyaltySummary
    renderApp('/app/clique', fake.api)
    await screen.findByTestId('clique-capacity')
    const open = async () => {
      fireEvent.click(following().getByRole('button', { name: /^Join Clique \(Creator 26; your Clique is full/ }))
      const sheet = within(await screen.findByTestId('clique-replace'))
      fireEvent.click(sheet.getByRole('radio', { name: /Creator 4$/ }))
      fireEvent.click(sheet.getByTestId('clique-replace-next'))
      return within(await screen.findByTestId('clique-replace'))
    }
    let confirm = await open()
    await waitFor(() =>
      expect(confirm.getByTestId('clique-replace-disclosure').textContent).toBe(
        "You'll continue following Creator 4, but they'll leave your Clique. Creator 26 may take up to 14 days to become eligible for Connection Points.",
      ),
    )
    fireEvent.click(confirm.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByTestId('clique-replace')).toBeNull())
    expect(innerOf(fake)).toContain('me>c4')
    expect(innerOf(fake)).not.toContain('me>c26')
    confirm = await open()
    fireEvent.click(confirm.getByRole('button', { name: 'Confirm replacement' }))
    await waitFor(() => expect(screen.queryByTestId('clique-replace')).toBeNull())
    expect((await screen.findByTestId('clique-status')).textContent).toMatch(/Creator 26 can start earning Connection Points when your next Clique slot opens on 29 December/)
  })

  it('above the earning limit from before, the confirmation says the new creator may wait longer', () => {
    const rules = { rewardsPaused: false, cliqueLoyalty: true, loyalty: { maxEarningCreators: 25, replacementCooldownHours: 336 } } as unknown as EarningRules
    expect(replaceDisclosure('A', 'B', rules, 28)).toBe(
      "You'll continue following A, but they'll leave your Clique. B may take up to 14 days to become eligible for Connection Points. Only your earliest 25 Clique creators earn at a time, so B may wait longer while your Clique has more than 25.",
    )
    expect(replaceDisclosure('A', 'B', { ...rules, cliqueLoyalty: false } as EarningRules, 25)).toBe(
      "You'll continue following A, but they'll leave your Clique. B may not be eligible for Connection Points right away.",
    )
  })

  it('on a profile, Join Clique when full opens the replacement; the follow stays', async () => {
    const fake = limited(setup(27, 25))
    renderApp('/app/u/creator_26', fake.api)
    fireEvent.click(await screen.findByRole('button', { name: 'Join Clique (Creator 26)' }))
    const sheet = within(await screen.findByTestId('clique-replace'))
    fireEvent.click(await sheet.findByRole('radio', { name: /Creator 1$/ }))
    fireEvent.click(sheet.getByTestId('clique-replace-next'))
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm replacement' }))
    expect(await screen.findByRole('button', { name: 'In your Clique (Creator 26, tap to remove)' })).toBeTruthy()
    expect(innerOf(fake)).toContain('me>c26')
    expect(innerOf(fake)).not.toContain('me>c1')
    expect(fake.follows.has(fake.key('me', 'c1'))).toBe(true)
  })

  it('muting hides a creator from Home only; the follow stays, and unmuting brings them back', async () => {
    const fake = setup(2, 0)
    fake.seedPost('c1', 'A post from Creator 1')
    fake.seedPost('c2', 'A post from Creator 2')
    renderApp('/app/clique', fake.api)
    fireEvent.click(await (await loaded()).findByRole('button', { name: 'Mute Creator 1 on your Home (you keep following them)' }))
    expect((await screen.findByTestId('clique-status')).textContent).toMatch(/Creator 1 is muted/)
    expect(await following().findByText('Muted on Home')).toBeTruthy()
    expect(fake.follows.has(fake.key('me', 'c1'))).toBe(true)
    expect((await fake.api.feed()).map((p) => p.body)).toEqual(['A post from Creator 2'])
    fireEvent.click(following().getByRole('button', { name: 'Unmute Creator 1' }))
    await waitFor(() => expect(following().queryByText('Muted on Home')).toBeNull())
    expect((await fake.api.feed()).map((p) => p.body).sort()).toEqual(['A post from Creator 1', 'A post from Creator 2'])
  })

  it('existing memberships show as they are', async () => {
    const fake = setup(11, 10, 11)
    renderApp('/app/clique', fake.api)
    expect(await screen.findByText('10 in your Clique')).toBeTruthy()
    expect(myClique().getAllByRole('listitem')).toHaveLength(10)
    expect(screen.getByText('11 creators')).toBeTruthy()
  })

  it('unfollowing elsewhere removes Clique membership too', async () => {
    const { api, follows, clique, key } = fakeApi()
    follows.add(key('me', 'c1'))
    clique.add(key('me', 'c1'))
    renderApp('/app/u/creator_1', api)
    fireEvent.click(await screen.findByRole('button', { name: 'Following (Creator 1, tap to unfollow)' }))
    expect(await screen.findByRole('button', { name: 'Follow Creator 1' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Clique/ })).toBeNull()
  })

  it('the Clique page shows My Clique first, then Following', async () => {
    const { api } = setup(3, 1)
    renderApp('/app/clique', api)
    await loaded()
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(headings).toEqual(['My Clique', 'Following'])
  })
})

describe('Discover, follow, add to Clique, read their posts', () => {
  it('Discover cards open the profile; Follow follows without opening it and never adds to the Clique', async () => {
    const { api, seedPost, clique, follows, key } = fakeApi()
    seedPost('c1', 'First post from Creator 1')
    renderApp('/app/discover?face=creators', api)
    const row = within((await screen.findByRole('link', { name: 'Creator 1' })).closest('li')!)
    // The name's link covers the whole card (SP-UX-003).
    expect(row.getByRole('link', { name: 'Creator 1' }).getAttribute('href')).toBe('/app/u/creator_1')
    expect(row.getByTestId('person-reason').textContent).toBe('Something new to explore')
    expect(row.getByTestId('member-cover')).toBeTruthy()
    fireEvent.click(row.getByRole('button', { name: 'Follow Creator 1' }))
    expect(await row.findByRole('button', { name: 'Following Creator 1, tap to unfollow' })).toBeTruthy()
    expect(follows.has(key('me', 'c1'))).toBe(true)
    expect(clique.has(key('me', 'c1'))).toBe(false)
    expect(screen.queryByRole('heading', { name: 'Creator 1', level: 1 })).toBeNull()
    expect(screen.getByTestId('people-grid')).toBeTruthy()
    // Tapping again unfollows, in place.
    fireEvent.click(row.getByRole('button', { name: 'Following Creator 1, tap to unfollow' }))
    expect(await row.findByRole('button', { name: 'Follow Creator 1' })).toBeTruthy()
    expect(follows.has(key('me', 'c1'))).toBe(false)
  })

  it('a Discover row opens the profile, where the posts are', async () => {
    const { api, seedPost } = fakeApi()
    seedPost('c2', 'Something worth reading')
    renderApp('/app/discover?face=creators', api)
    fireEvent.click(await screen.findByRole('link', { name: 'Creator 2' }))
    expect(await screen.findByRole('heading', { name: 'Creator 2', level: 1 })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Posts' }).id).toBe('posts')
    expect(await screen.findByText('Something worth reading')).toBeTruthy()
  })

  it('without posts, the card has no topics, and the profile says what happens when they post', async () => {
    const { api } = fakeApi()
    renderApp('/app/discover?face=creators', api)
    const row = within((await screen.findByRole('link', { name: 'Creator 3' })).closest('li')!)
    expect(row.queryByTestId('person-topics')).toBeNull()
    fireEvent.click(row.getByRole('button', { name: 'Follow Creator 3' }))
    await row.findByRole('button', { name: 'Following Creator 3, tap to unfollow' })
    cleanup()
    renderApp('/app/u/creator_3', api)
    expect((await screen.findByText(/hasn't posted yet/)).textContent).toBe("Creator 3 hasn't posted yet. When they do, it will appear on your Home feed.")
    cleanup()
    renderApp('/app/u/creator_4', api)
    expect((await screen.findByText(/hasn't posted yet/)).textContent).toBe("Creator 4 hasn't posted yet. Follow them to see their posts on Home when they do.")
  })

  it('following from a profile offers the same next steps, with "See their posts" jumping to the posts below', async () => {
    const { api, seedPost } = fakeApi()
    seedPost('c5', 'Hello from five')
    renderApp('/app/u/creator_5', api)
    fireEvent.click(await screen.findByRole('button', { name: 'Follow Creator 5' }))
    const confirmation = within(await screen.findByTestId('follow-confirmation'))
    expect(confirmation.getByRole('link', { name: 'See their posts' }).getAttribute('href')).toBe('#posts')
    expect(confirmation.getByRole('button', { name: 'Join Clique (Creator 5)' })).toBeTruthy()
  })

  it('a follow from a profile records where it started (profile), and from Discover (discover)', async () => {
    const fake = fakeApi('me', { creators: 3 })
    renderApp('/app/u/creator_1', fake.api)
    fireEvent.click(await screen.findByRole('button', { name: 'Follow Creator 1' }))
    await screen.findByRole('button', { name: 'Following (Creator 1, tap to unfollow)' })
    expect(fake.followSources.get(fake.key('me', 'c1'))).toBe('profile')
    cleanup()
    renderApp('/app/discover?face=creators', fake.api)
    fireEvent.click(await screen.findByRole('button', { name: 'Follow Creator 2' }))
    await screen.findByRole('button', { name: 'Following Creator 2, tap to unfollow' })
    expect(fake.followSources.get(fake.key('me', 'c2'))).toBe('discover')
  })

  it('a profile shows Followers and Following; its menu has no paid Support option (SP-PRODUCT-007), with membership_interest on or off', async () => {
    for (const membershipInterest of [false, true]) {
      const fake = fakeApi('me', { creators: 2 })
      fake.follows.add(fake.key('me', 'c1'))
      const reads: string[] = []
      const api = new Proxy(fake.api, {
        get: (t, k: string) => {
          if (k === 'features') return async () => ({ ...(await t.features()), membershipInterest })
          const f = t[k as keyof typeof t] as unknown
          if (typeof f !== 'function') return f
          return (...a: unknown[]) => {
            reads.push(k)
            return (f as (...x: unknown[]) => unknown).apply(t, a)
          }
        },
      })
      renderApp('/app/u/creator_1', api)
      const counts = await screen.findByTestId('profile-counts')
      expect(counts.textContent).toBe('Followers1Following0')
      fireEvent.click(screen.getByRole('button', { name: 'More options for Creator 1' }))
      const menu = await screen.findByTestId('profile-more')
      // Report and Block are there; Support (and any amount, plan or payment) is not.
      expect(within(menu).getByRole('button', { name: /Report/ })).toBeTruthy()
      expect(within(menu).getByRole('button', { name: /Block/ })).toBeTruthy()
      expect(within(menu).queryByTestId('support-button')).toBeNull()
      expect(menu.textContent).not.toMatch(/Support|\$\d|a month|membership|pay/i)
      await act(async () => {
        await new Promise((r) => setTimeout(r, 20))
      })
      expect(screen.queryByRole('dialog')).toBeNull()
      // No support intention is read or written from the profile.
      expect(reads.filter((k) => /support/i.test(k))).toEqual([])
      cleanup()
    }
  })

  it('decision 5: support intentions are not on Insights; My Split shows them apart, collapsed, as Potential monthly support', async () => {
    const fake = fakeApi()
    fake.follows.add(fake.key('c1', 'me'))
    fake.supportIntents.set(fake.key('c1', 'me'), 'usd_5')
    fake.supportIntents.set(fake.key('c2', 'me'), 'usd_5')
    fake.supportIntents.set(fake.key('c3', 'me'), 'not_sure')
    renderApp('/app/insights', fake.api)
    await screen.findByTestId('hub-audience')
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30))
    })
    // No monetary intention anywhere on the Insights hub.
    expect(document.body.textContent).not.toMatch(/a month|would support|Non-binding|\$\d/)
    cleanup()
    renderApp('/app/split', fake.api)
    const panel = await screen.findByTestId('split-potential-support')
    expect(panel.tagName).toBe('DETAILS')
    expect((panel as HTMLDetailsElement).open).toBe(false)
    expect(panel.querySelector('summary')!.textContent).toBe('Potential monthly supportNon-binding')
    expect(within(panel).getByTestId('split-potential-support-note').textContent).toBe(
      'Non-binding expressions of interest. Not earnings, a subscription, a commitment or a payment.',
    )
    expect(within(panel).getByTestId('split-potential-support-total').textContent).toBe('People who said they would support you3')
    expect(within(panel).getByTestId('split-potential-support-usd_5').textContent).toBe('$5 a month2')
    expect(within(panel).getByTestId('split-potential-support-not_sure').textContent).toBe('Not sure yet1')
    expect(within(panel).queryByTestId('split-potential-support-usd_3')).toBeNull()
    // Apart from income and earnings: not inside either group, and after both.
    const earned = screen.getByTestId('split-rewards')
    expect(earned.contains(panel)).toBe(false)
    expect(earned.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(screen.getByTestId('split-earned')).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(
      expect.arrayContaining(['Potential monthly supportNon-binding']),
    )
  })

  it('decision 6: Help says how Home and Discover work, once and briefly', async () => {
    const fake = fakeApi()
    renderApp('/app/help', fake.api)
    const card = within(await screen.findByTestId('help-home-discover'))
    expect(card.getByRole('heading', { name: 'How Home and Discover work' })).toBeTruthy()
    expect(card.getByText(/^Posts from the people you choose to follow, newest first/)).toBeTruthy()
    expect(card.getByText(/fair turn for every creator.*popularity, scores and rewards never set the order/)).toBeTruthy()
    expect(document.body.textContent!.match(/fair turn/g)).toHaveLength(1)
    // Member Production (no loyalty): Help says nothing about how points work.
    expect(screen.queryByTestId('help-points')).toBeNull()
  })

  it('UX-07: Insights Audience shows your followers and Clique as figures, without story paragraphs', async () => {
    const fake = fakeApi()
    fake.follows.add(fake.key('c1', 'me'))
    renderApp('/app/insights', fake.api)
    const card = within(await screen.findByTestId('hub-audience'))
    await waitFor(() => expect(card.getByTestId('hub-audience-followers').textContent).toBe('Followers1'))
    expect(card.getByTestId('hub-clique').textContent).toBe('Clique members0')
    // The dense "What happened / What it means / What to do next" blocks are gone.
    expect(screen.queryByText('What happened')).toBeNull()
    expect(screen.queryByText('What it means')).toBeNull()
    expect(screen.queryByText('What to do next')).toBeNull()
    // It is no longer tucked inside Edit profile.
    cleanup()
    renderApp('/app/profile?edit=1', fake.api)
    await screen.findByRole('heading', { name: 'Edit profile' })
    expect(screen.queryByTestId('hub-audience')).toBeNull()
  })

  it('a new member sees no tour card and no checklist on Home above the quiet feed (SP-ACT-001 R1.10); Getting started, ticked off from the server, and the tour are under Help; following quiet people says something else', async () => {
    const fake = fakeApi()
    fake.rewards.points = { recognized: 0, redeemablePending: 0, redeemableApproved: 0, settled: 0, simulatedPointValueCents: 0, simulatedValueCents: 0 }
    renderApp('/app', fake.api)
    expect(await screen.findByTestId('quiet-feed')).toBeTruthy()
    expect(screen.queryByTestId('home-tour-entry')).toBeNull()
    expect(screen.queryByTestId('home-guide')).toBeNull()
    expect(screen.queryByText('New here? Take the tour')).toBeNull()
    cleanup()
    renderApp('/app/help', fake.api)
    expect(await screen.findByTestId('help-tour')).toBeTruthy()
    const guide = within(await screen.findByTestId('help-getting-started'))
    expect(guide.getByRole('heading', { name: 'Getting started' })).toBeTruthy()
    const steps = (await guide.findAllByTestId(/^guide-step-/)).map((li) => li.getAttribute('data-testid'))
    expect(steps).toEqual(['guide-step-follow', 'guide-step-clique', 'guide-step-support', 'guide-step-post', 'guide-step-profile'])
    expect(guide.getByTestId('guide-step-post').textContent).toMatch(/Optional/)
    expect(guide.getByRole('link', { name: 'Your Clique' }).getAttribute('href')).toBe('/app/clique')
    expect(guide.getByText(/Following someone doesn’t add them to your Clique/)).toBeTruthy()
    cleanup()

    fake.follows.add(fake.key('me', 'c1'))
    renderApp('/app', fake.api)
    expect(await screen.findByText('Nothing new yet')).toBeTruthy()
    expect(screen.getByText(/You follow 1 person, and they haven't posted yet/)).toBeTruthy()
    expect(screen.queryByText('Your feed is quiet')).toBeNull()
    cleanup()
    renderApp('/app/help', fake.api)
    expect((await screen.findByTestId('guide-step-follow')).getAttribute('data-done')).toBe('false')
  })

  it('Home (All) is one feed: unseen Clique posts first, then everyone followed newest first, each once, with no tabs or section labels (the filter is one choice, not tabs)', async () => {
    const { api, seedPost, follows, clique, key } = fakeApi()
    follows.add(key('me', 'c1'))
    follows.add(key('me', 'c2'))
    clique.add(key('me', 'c2'))
    seedPost('c2', 'Older, from my Clique')
    seedPost('c1', 'Newer, from someone I follow')
    renderApp('/app', api)
    await screen.findByText('Newer, from someone I follow')
    expect(screen.queryAllByRole('tab')).toHaveLength(0)
    const bodies = () => screen.getAllByTestId('post').map((p) => p.textContent ?? '')
    await waitFor(() => expect(bodies()).toHaveLength(2))
    expect(bodies()[0]).toMatch(/Older, from my Clique/)
    expect(bodies()[1]).toMatch(/Newer, from someone I follow/)
    // The Clique is prioritized without being named in the feed.
    expect(screen.queryByRole('heading', { name: /New from your Clique|Everything else/ })).toBeNull()
    expect(screen.queryByText(/Clique first|Everything else, newest first/)).toBeNull()
  })

  it('a search with no matches offers to show everyone again', async () => {
    const { api } = fakeApi()
    renderApp('/app/discover?face=creators', api)
    await screen.findByRole('link', { name: 'Creator 1' })
    fireEvent.change(screen.getByLabelText('Search people, posts and topics'), { target: { value: 'zzz' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    expect(await screen.findByText('Nothing matches "zzz". Try a different name, username or word.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Show everyone' }))
    expect(await screen.findByRole('link', { name: 'Creator 1' })).toBeTruthy()
    expect((screen.getByLabelText('Search people, posts and topics') as HTMLInputElement).value).toBe('')
  })
})

describe('Unseen-first Home', () => {
  // c1 and c2 in the Clique, c3 and c4 followed only, c5 not followed.
  function unseenSetup() {
    const fake = fakeApi('me', { creators: 6 })
    for (const c of ['c1', 'c2', 'c3', 'c4']) fake.follows.add(fake.key('me', c))
    fake.clique.add(fake.key('me', 'c1'))
    fake.clique.add(fake.key('me', 'c2'))
    return fake
  }
  const T = Date.parse('2026-11-18T09:00:00Z')

  it('the Clique row shows every Clique member, those with new posts first; others followed are not in it; the last tile edits the Clique', async () => {
    const fake = unseenSetup()
    for (let i = 0; i < 12; i++) fake.seedPost('c3', `c3 post ${i}`, T + i * 1000) // followed, not in the Clique
    fake.seedPost('c2', 'c2 post', T - 30_000) // Clique, unseen
    fake.seedPost('c5', 'not followed', T + 99_000)
    renderApp('/app', fake.api)
    const row = within(await screen.findByRole('region', { name: 'Your Clique' }))
    await row.findByRole('link', { name: 'Creator 2 has 1 new post' })
    const links = row.getAllByRole('link')
    // Named from what is visible (WCAG 2.5.3): no aria-label overriding the text.
    expect(links.map((l) => l.getAttribute('aria-label'))).toEqual([null, null, null])
    expect(links.map((l) => l.textContent)).toEqual([expect.stringMatching(/Creator 2/), expect.stringMatching(/Creator 1/), 'Edit Clique'])
    expect(row.getByRole('link', { name: 'Creator 1 has nothing new' })).toBe(links[1])
    expect(links.map((l) => l.getAttribute('data-unseen'))).toEqual(['true', 'false', null])
    expect(row.getAllByTestId('unseen-badge').map((b) => b.textContent)).toEqual(['1'])
    expect(links[0].getAttribute('href')).toBe('/app/catch-up/creator_2')
    expect(links[2].getAttribute('href')).toBe('/app/clique')
    expect(row.queryByText(/Creator 3/)).toBeNull()
    // The feed starts with the unseen Clique post, then everything else newest first, each once.
    const all = screen.getAllByTestId('post').map((p) => p.textContent ?? '')
    expect(all[0]).toMatch(/c2 post/)
    expect(all[1]).toMatch(/c3 post 11/)
    expect(all.filter((t) => /c2 post/.test(t))).toHaveLength(1)
  })

  it('with an empty Clique the row offers to add people, and posts from before a follow are not new', async () => {
    const fake = fakeApi('me', { creators: 3 })
    fake.seedPost('c1', 'Before the follow')
    await fake.api.follow('c1') // follows now: the earlier post is not unseen
    renderApp('/app', fake.api)
    await screen.findByText('Before the follow')
    const row = within(await screen.findByRole('region', { name: 'Your Clique' }))
    expect(row.getAllByRole('link').map((l) => l.textContent)).toEqual(['Add to Clique'])
  })

  it('catch-up shows the newest 20 unseen posts oldest first, then earlier ones on request, without repeats', async () => {
    const fake = unseenSetup()
    for (let i = 1; i <= 25; i++) fake.seedPost('c4', `Unseen ${String(i).padStart(2, '0')}`, T + i * 1000)
    renderApp('/app/catch-up/creator_4', fake.api)
    expect(await screen.findByRole('heading', { name: 'Catching up with Creator 4' })).toBeTruthy()
    await screen.findByText('Unseen 25')
    let bodies = screen.getAllByTestId('post').map((p) => p.textContent?.match(/Unseen \d{2}/)?.[0])
    expect(bodies).toEqual([...Array(20)].map((_, i) => `Unseen ${String(i + 6).padStart(2, '0')}`))
    // Earlier unseen posts remain, so the earlier posts aren't shown yet.
    expect(screen.queryByRole('heading', { name: 'Earlier from Creator 4' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show earlier unseen posts' }))
    await screen.findByText('Unseen 01')
    bodies = screen.getAllByTestId('post').map((p) => p.textContent?.match(/Unseen \d{2}/)?.[0])
    expect(bodies).toEqual([...Array(25)].map((_, i) => `Unseen ${String(i + 1).padStart(2, '0')}`))
    expect(screen.queryByRole('button', { name: 'Show earlier unseen posts' })).toBeNull()
    // Then the member's earlier posts, without repeating the unseen ones (all 25 were unseen here).
    expect(await screen.findByRole('heading', { name: 'Earlier from Creator 4' })).toBeTruthy()
    expect(screen.getByText('No earlier posts.')).toBeTruthy()
  })

  it('with nothing new, catch-up says so and shows earlier posts; it asks you to follow if you do not', async () => {
    const fake = unseenSetup()
    fake.seedPost('c5', 'From someone I do not follow')
    fake.seedPost('c1', 'An earlier post', T - 3_600_000)
    for (const id of fake.posts.filter((p) => p.author === 'c1').map((p) => p.id)) fake.views.add(fake.key('me', id))
    renderApp('/app/catch-up/creator_1', fake.api)
    expect(await screen.findByText('Nothing new from Creator 1. Here are their earlier posts.')).toBeTruthy()
    expect(await screen.findByRole('heading', { name: 'Earlier from Creator 1' })).toBeTruthy()
    expect(await screen.findByText('An earlier post')).toBeTruthy()
    cleanup()
    renderApp('/app/catch-up/creator_5', fake.api)
    expect(await screen.findByText('Follow Creator 5 to catch up on their new posts.')).toBeTruthy()
  })

  // design_v3: the screen a Clique member's picture opens, as a story (one new post at a time); the same reads, order and rules.
  const v3 = (fake: ReturnType<typeof unseenSetup>) => {
    const features = fake.api.features.bind(fake.api)
    fake.api.features = async () => ({ ...(await features())!, designV2: true, designV3: true })
    return fake
  }
  const storyCaption = () => within(screen.getByTestId('v8-catch-up-new')).getAllByTestId('post-caption').map((c) => c.textContent)
  it('Clique story: a member’s new posts one at a time, oldest first, with a line for each, Next and Close; then their card with Follow and Clique, and their earlier posts', async () => {
    const fake = v3(unseenSetup())
    for (let i = 1; i <= 3; i++) fake.seedPost('c1', `Unseen ${i}`, T + i * 1000)
    renderApp('/app/catch-up/creator_1', fake.api)
    const page = await screen.findByTestId('v8-catch-up')
    expect(page.hasAttribute('data-v8-push')).toBe(true)
    // The heading names the screen for a screen reader.
    expect(await screen.findByRole('heading', { level: 1, name: 'Catching up with Creator 1' })).toBeTruthy()
    await screen.findByTestId('v8-catch-up-lines')
    const count = () => screen.getByTestId('v8-catch-up-count').textContent
    expect(count()).toBe('1 of 3 new posts')
    expect(screen.getByTestId('v8-catch-up-count').getAttribute('aria-live')).toBe('polite')
    expect(screen.getByRole('link', { name: "Creator 1's profile" }).getAttribute('href')).toBe('/app/u/creator_1')
    expect(screen.getByRole('button', { name: 'Close' }).dataset.testid).toBe('nav-back')
    // One post at a time, as the app's own card, with its Like, Comment and React.
    await waitFor(() => expect(within(screen.getByTestId('v8-catch-up-new')).getByTestId('post').dataset.variant).toBe('v8'))
    expect(storyCaption()).toEqual(['Unseen 1'])
    expect(within(screen.getByTestId('v8-catch-up-new')).getByTestId('like-action')).toBeTruthy()
    expect(within(screen.getByTestId('v8-catch-up-new')).getByTestId('comment-toggle')).toBeTruthy()
    // Next, a line, the arrow keys and a swipe all move between them.
    fireEvent.click(screen.getByRole('button', { name: 'Next post' }))
    expect(storyCaption()).toEqual(['Unseen 2'])
    expect(count()).toBe('2 of 3 new posts')
    expect(screen.getByRole('button', { name: 'New post 2 of 3' }).getAttribute('aria-current')).toBe('step')
    fireEvent.click(screen.getByRole('button', { name: 'New post 1 of 3' }))
    expect(storyCaption()).toEqual(['Unseen 1'])
    fireEvent.keyDown(page, { key: 'ArrowRight' })
    expect(storyCaption()).toEqual(['Unseen 2'])
    fireEvent.keyDown(page, { key: 'ArrowLeft' })
    expect(storyCaption()).toEqual(['Unseen 1'])
    for (const want of ['Unseen 2', 'Unseen 3']) {
      fireEvent.touchStart(page, { touches: [{ clientX: 300, clientY: 200 }] })
      fireEvent.touchEnd(page, { changedTouches: [{ clientX: 180, clientY: 206 }] })
      expect(storyCaption()).toEqual([want])
    }
    // After the last: who they are, how you are connected, Follow and Clique as on their profile, and their earlier posts.
    fireEvent.click(screen.getByRole('button', { name: 'See Creator’s earlier posts' }))
    const header = screen.getByTestId('v8-catch-up-header')
    expect(header.textContent).toContain('@creator_1')
    expect(within(header).getByTestId('v8-catch-up-relationship').textContent).toMatch(/^In your Clique/)
    expect(count()).toBe('All caught up')
    expect(within(header).getByRole('button', { name: /Following/ })).toBeTruthy()
    expect(within(header).getByRole('button', { name: /In Clique/ })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'See profile' }).getAttribute('href')).toBe('/app/u/creator_1')
    // The three new ones are not repeated among the earlier posts.
    expect(await screen.findByRole('heading', { name: 'Earlier from Creator 1' })).toBeTruthy()
    expect(screen.getByText('No earlier posts.')).toBeTruthy()
    fireEvent.click(screen.getByTestId('v8-catch-up-again'))
    expect(storyCaption()).toEqual(['Unseen 1'])
  })

  it('Clique story: more than 20 new posts says 20+, and Show earlier unseen posts reads the 20 before, without repeats', async () => {
    const fake = v3(unseenSetup())
    for (let i = 1; i <= 25; i++) fake.seedPost('c4', `Unseen ${String(i).padStart(2, '0')}`, T + i * 1000)
    renderApp('/app/catch-up/creator_4', fake.api)
    // The newest 20, starting from the oldest of them.
    await screen.findByText('Unseen 06')
    await waitFor(() => expect(within(screen.getByTestId('v8-catch-up-new')).getByTestId('post').dataset.variant).toBe('v8'))
    const count = () => screen.getByTestId('v8-catch-up-count').textContent
    expect(count()).toBe('1 of 20+ new posts')
    expect(within(screen.getByTestId('v8-catch-up-lines')).getAllByRole('button')).toHaveLength(20)
    expect(screen.queryByRole('heading', { name: 'Earlier from Creator 4' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show earlier unseen posts' }))
    await screen.findByText('Unseen 01')
    expect(count()).toBe('1 of 25 new posts')
    expect(screen.queryByRole('button', { name: 'Show earlier unseen posts' })).toBeNull()
    // Every one once, in order, to the last.
    const seen: Array<string | null> = []
    for (let i = 0; i < 25; i++) {
      seen.push(...storyCaption())
      fireEvent.click(screen.getByTestId('v8-catch-up-next'))
    }
    expect(seen).toEqual([...Array(25)].map((_, i) => `Unseen ${String(i + 1).padStart(2, '0')}`))
    expect(await screen.findByRole('heading', { name: 'Earlier from Creator 4' })).toBeTruthy()
    expect(screen.getByTestId('v8-catch-up-relationship').textContent).toBe('Following')
  })

  it('Clique story: past the last of the newest 20 with older ones unseen, it never says all caught up and offers them', async () => {
    const fake = v3(unseenSetup())
    for (let i = 1; i <= 25; i++) fake.seedPost('c4', `Unseen ${String(i).padStart(2, '0')}`, T + i * 1000)
    renderApp('/app/catch-up/creator_4', fake.api)
    await screen.findByText('Unseen 06')
    for (let i = 0; i < 19; i++) fireEvent.click(screen.getByTestId('v8-catch-up-next'))
    expect(screen.getByTestId('v8-catch-up-next').textContent).toBe('Finish')
    fireEvent.click(screen.getByTestId('v8-catch-up-next'))
    expect(screen.queryByText('All caught up')).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Earlier from Creator 4' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show earlier unseen posts' }))
    await screen.findByText('Unseen 01')
    expect(screen.getByTestId('v8-catch-up-count').textContent).toBe('1 of 25 new posts')
  })

  it('Clique story: nothing new says so and shows earlier posts; someone not followed is asked to be followed first', async () => {
    const fake = v3(unseenSetup())
    fake.seedPost('c5', 'From someone I do not follow')
    fake.seedPost('c1', 'An earlier post', T - 3_600_000)
    for (const id of fake.posts.filter((p) => p.author === 'c1').map((p) => p.id)) fake.views.add(fake.key('me', id))
    renderApp('/app/catch-up/creator_1', fake.api)
    expect(await screen.findByText('Nothing new from Creator 1. Here are their earlier posts.')).toBeTruthy()
    expect(screen.getByTestId('v8-catch-up-count').textContent).toBe('All caught up')
    const earlier = await screen.findByTestId('v8-catch-up-earlier')
    expect(await within(earlier).findByText('An earlier post')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Back to Home' }).getAttribute('href')).toBe('/app')
    cleanup()
    renderApp('/app/catch-up/creator_5', fake.api)
    const empty = await screen.findByTestId('v8-catch-up-empty')
    expect(empty.textContent).toContain('Follow Creator 5 to catch up on their new posts.')
    expect(within(empty).getByText('Not following yet')).toBeTruthy()
    expect(screen.getByTestId('v8-catch-up-relationship').textContent).toBe('Not following yet')
  })

  it('Clique story: the relationship line and the count, on their own', () => {
    expect(relationshipLine({ isMe: false, inMyClique: true, followedByMe: true }, 'In your Clique since March')).toBe('In your Clique · since March')
    expect(relationshipLine({ isMe: false, inMyClique: true, followedByMe: true }, 'Added this week')).toBe('In your Clique · Added this week')
    expect(relationshipLine({ isMe: false, inMyClique: true, followedByMe: true }, null)).toBe('In your Clique')
    expect(relationshipLine({ isMe: false, inMyClique: false, followedByMe: true }, null)).toBe('Following')
    expect(relationshipLine({ isMe: false, inMyClique: false, followedByMe: false }, null)).toBe('Not following yet')
    expect(relationshipLine({ isMe: true, inMyClique: false, followedByMe: false }, null)).toBe('You')
    expect(newPostsLabel(0, false)).toBe('All caught up')
    expect(newPostsLabel(1, false)).toBe('1 new post')
    expect(newPostsLabel(3, false)).toBe('3 new posts')
    expect(newPostsLabel(20, true)).toBe('20+ new posts')
  })

  it('design_v3 off: catch-up is today’s page (no v8 screen)', async () => {
    const fake = unseenSetup()
    fake.seedPost('c1', 'Unseen 1', T + 1000)
    renderApp('/app/catch-up/creator_1', fake.api)
    expect(await screen.findByRole('heading', { name: 'Catching up with Creator 1' })).toBeTruthy()
    expect(screen.queryByTestId('v8-catch-up')).toBeNull()
  })

  describe('marking posts viewed', () => {
    type Observed = { el: Element; cb: IntersectionObserverCallback }
    let observed: Observed[] = []
    const original = globalThis.IntersectionObserver
    function installObserver() {
      observed = []
      class FakeObserver {
        constructor(private cb: IntersectionObserverCallback) {}
        observe(el: Element) {
          observed.push({ el, cb: this.cb })
        }
        unobserve(el: Element) {
          observed = observed.filter((o) => o.el !== el)
        }
        disconnect() {}
        takeRecords() {
          return []
        }
      }
      globalThis.IntersectionObserver = FakeObserver as unknown as typeof IntersectionObserver
    }
    function show(ratio: number) {
      for (const o of observed)
        o.cb([{ target: o.el, isIntersecting: ratio > 0, intersectionRatio: ratio } as IntersectionObserverEntry], {} as IntersectionObserver)
    }
    let visibility: DocumentVisibilityState = 'visible'
    function setVisibility(v: DocumentVisibilityState) {
      visibility = v
      document.dispatchEvent(new Event('visibilitychange'))
    }
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
    afterEach(() => {
      globalThis.IntersectionObserver = original
      visibility = 'visible'
      vi.useRealTimers()
    })

    it('time in a background tab or with the phone locked never counts; on return the full 2 seconds start again', async () => {
      installObserver()
      const fake = unseenSetup()
      fake.seedPost('c3', 'Read me', T + 1000)
      renderApp('/app', fake.api)
      await screen.findByText('Read me')
      await screen.findByRole('region', { name: 'Your Clique' })
      expect(observed).toHaveLength(1)
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      act(() => show(0.8))
      await act(async () => vi.advanceTimersByTime(1500))
      act(() => setVisibility('hidden')) // tab switched or phone locked after 1.5 s
      await act(async () => vi.advanceTimersByTime(60_000))
      expect(fake.marks).toHaveLength(0)
      // Visibility changes while hidden are noted but start nothing.
      act(() => show(0.9))
      await act(async () => vi.advanceTimersByTime(60_000))
      expect(fake.marks).toHaveLength(0)
      act(() => setVisibility('visible')) // back, and the post is still on screen
      await act(async () => vi.advanceTimersByTime(1999 + 5000))
      expect(fake.marks).toHaveLength(0) // the 1.5 s before hiding didn't carry over
      await act(async () => vi.advanceTimersByTime(1))
      await act(async () => vi.advanceTimersByTime(5000))
      expect(fake.marks).toHaveLength(1)
      expect(fake.marks[0].ids).toEqual(['p001'])
    })

    it('a post scrolled away while hidden does not count when the page comes back', async () => {
      installObserver()
      const fake = unseenSetup()
      fake.seedPost('c3', 'Gone while hidden', T + 1000)
      renderApp('/app', fake.api)
      await screen.findByText('Gone while hidden')
      await screen.findByRole('region', { name: 'Your Clique' })
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      act(() => show(0.8))
      act(() => setVisibility('hidden'))
      act(() => show(0.2))
      act(() => setVisibility('visible'))
      await act(async () => vi.advanceTimersByTime(30_000))
      expect(fake.marks).toHaveLength(0)
    })

    it('posts at least half on screen for 2 seconds are recorded in one batch; own posts never; the Clique row refreshes', async () => {
      installObserver()
      const fake = unseenSetup()
      fake.seedPost('c1', 'One', T + 1000)
      fake.seedPost('c1', 'Two', T + 2000)
      fake.seedPost('me', 'My own post', T + 3000)
      renderApp('/app', fake.api)
      const row = within(await screen.findByRole('region', { name: 'Your Clique' }))
      expect((await row.findByRole('link', { name: 'Creator 1 has 2 new posts' })).getAttribute('data-unseen')).toBe('true')
      expect(observed).toHaveLength(2) // own post is not watched
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      act(() => show(0.4))
      await act(async () => vi.advanceTimersByTime(10_000))
      expect(fake.marks).toHaveLength(0) // under half: never counts
      act(() => show(0.6))
      await act(async () => vi.advanceTimersByTime(1999))
      act(() => show(0.3)) // scrolled away just before 2 s: resets
      await act(async () => vi.advanceTimersByTime(10_000))
      expect(fake.marks).toHaveLength(0)
      act(() => show(0.6))
      await act(async () => vi.advanceTimersByTime(2000 + 5000)) // 2 continuous seconds, then the 5 s batch wait
      expect(fake.marks).toHaveLength(1) // one request for both
      expect(fake.marks[0].basis).toBe('visible')
      expect([...fake.marks[0].ids].sort()).toEqual(['p001', 'p002'])
      await act(async () => vi.advanceTimersByTime(2500)) // the row refreshes shortly after
      vi.useRealTimers()
      await waitFor(() => expect(row.getByRole('link', { name: 'Creator 1 has nothing new' }).getAttribute('data-unseen')).toBe('false'))
      expect(fake.views.size).toBe(2)
    })
  })
})

// Members see two relationships only: Following and My Clique. "Inner Clique"
// was the earlier name and must never reach member-facing copy again.
describe('member-facing copy never says "Inner Clique"', () => {
  const OLD = /inner\s*clique/i
  // Visible text plus everything assistive technology reads.
  function shownCopy() {
    const attrs = [...document.querySelectorAll('[aria-label], [title], [placeholder], [alt]')].flatMap((el) =>
      ['aria-label', 'title', 'placeholder', 'alt'].map((n) => el.getAttribute(n) ?? ''),
    )
    return [document.body.textContent ?? '', ...attrs].join('\n')
  }

  it('on every member page, including the full-Clique dialog, status messages and errors', async () => {
    const fake = fakeApi('me', { creators: 30 })
    for (let i = 1; i <= 27; i++) fake.follows.add(fake.key('me', `c${i}`))
    for (let i = 1; i <= 25; i++) fake.clique.add(fake.key('me', `c${i}`))
    fake.seedPost('c1', 'A post from someone in my Clique')
    for (const path of ['/app', '/app/discover?face=creators', '/app/profile', '/app/u/creator_1', '/app/u/creator_26']) {
      renderApp(path, fake.api)
      await waitFor(() => expect(document.body.textContent).not.toMatch(/Loading|Checking/))
      expect(shownCopy()).not.toMatch(OLD)
      cleanup()
    }
    // The badge on a Clique creator's post reads "Clique".
    renderApp('/app', fake.api)
    expect(within(await screen.findByTestId('post')).getByText('Clique')).toBeTruthy()
    cleanup()

    // The Clique page, joining with no limit, mute, and the profile menu.
    renderApp('/app/clique', fake.api)
    const followingList = within(await screen.findByRole('region', { name: 'Following' }))
    expect(shownCopy()).not.toMatch(OLD)
    fireEvent.click(followingList.getByRole('button', { name: 'Join Clique (Creator 26)' }))
    expect((await screen.findByTestId('clique-status')).textContent).toBe('Creator 26 was added to your Clique.')
    fireEvent.click(followingList.getByRole('button', { name: 'Mute Creator 27 on your Home (you keep following them)' }))
    expect((await screen.findByTestId('clique-status')).textContent).toMatch(/Creator 27 is muted/)
    expect(shownCopy()).not.toMatch(OLD)
    cleanup()
    renderApp('/app/u/creator_1', fake.api)
    fireEvent.click(await screen.findByRole('button', { name: 'More options for Creator 1' }))
    await screen.findByTestId('profile-more')
    expect(shownCopy()).not.toMatch(OLD)
  })

  it('in every error message', () => {
    for (const code of ['cannot_add_self', 'not_following', 'clique_full', 'not_in_clique', 'already_in_clique', 'rate_limited', 'not_found', 'unknown']) {
      const text = messageFor(new AppApiError(code))
      expect(text, code).not.toMatch(OLD)
    }
    expect(messageFor(new AppApiError('not_following'))).toBe('Follow this creator first. Your Clique only includes people you follow.')
  })

  it('anywhere in the member app source (tests excepted)', () => {
    const dir = join(process.cwd(), 'src/app')
    const files = readdirSync(dir).filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\./.test(f))
    expect(files.length).toBeGreaterThan(3)
    for (const f of files) expect(readFileSync(join(dir, f), 'utf8'), f).not.toMatch(OLD)
  })
})

describe('posts, comments and profiles', () => {
  it('a post page lists comments, adds yours, and lets you delete only your own', async () => {
    const { api, seedPost } = fakeApi()
    const id = seedPost('c1', 'Discuss this')
    renderApp(`/app/post/${id}`, api)
    expect(await screen.findByText('No comments yet.')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Write a comment'), { target: { value: 'Great point, thank you.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Comment' }))
    expect(await screen.findByText('Great point, thank you.')).toBeTruthy()
    expect(await screen.findByText((_, el) => el?.tagName === 'SPAN' && el.textContent === '1 comment' && el.querySelector('svg') !== null)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Delete comment' }))
    fireEvent.click(await screen.findByTestId('delete-comment-confirm'))
    await waitFor(() => expect(screen.queryByText('Great point, thank you.')).toBeNull())
  })

  it('a comment retried after a lost answer is stored once', async () => {
    const { api, seedPost } = fakeApi()
    const id = seedPost('c1', 'Discuss this')
    const ids: string[] = []
    const addComment = api.addComment.bind(api)
    let loseNext = true
    api.addComment = async (postId, body, requestId) => {
      ids.push(requestId ?? 'none')
      const cid = await addComment(postId, body, requestId)
      if (loseNext) {
        loseNext = false
        throw new AppApiError('network')
      }
      return cid
    }
    renderApp(`/app/post/${id}`, api)
    await screen.findByText('No comments yet.')
    fireEvent.change(screen.getByLabelText('Write a comment'), { target: { value: 'Worth saying once.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Comment' }))
    await screen.findByText("We couldn't reach Splitpost. Check your connection and try again.")
    fireEvent.click(screen.getByRole('button', { name: 'Comment' }))
    await waitFor(() => expect(ids).toHaveLength(2))
    expect(ids[1]).toBe(ids[0])
    expect(await screen.findByText((_, el) => el?.tagName === 'SPAN' && el.textContent === '1 comment' && el.querySelector('svg') !== null)).toBeTruthy()
  })

  it('a missing post or member says so plainly', async () => {
    const { api } = fakeApi()
    renderApp('/app/post/nope', api)
    expect(await screen.findByText("This post isn't available")).toBeTruthy()
    cleanup()
    renderApp('/app/u/nobody_here', api)
    expect(await screen.findByText("This member isn't available")).toBeTruthy()
  })

  it('member pages show public counts; your own page offers editing instead of follow buttons', async () => {
    const { api, seedPost } = fakeApi()
    seedPost('c2', 'Creator 2 writes')
    renderApp('/app/u/creator_2', api)
    expect(await screen.findByRole('heading', { name: 'Creator 2' })).toBeTruthy()
    expect(within(screen.getByTestId('profile-identity')).getByText('@creator_2')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Follow Creator 2' })).toBeTruthy()
    cleanup()
    renderApp('/app/u/mia', api)
    expect(await screen.findByRole('link', { name: 'Edit profile' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Follow/ })).toBeNull()
  })

  it('profile edits are saved', async () => {
    const { api } = fakeApi()
    renderApp('/app/profile?edit=1', api)
    const name = await screen.findByLabelText('Display name')
    fireEvent.change(name, { target: { value: 'Mia Chen' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Saved.')).toBeTruthy()
    expect((await api.ownProfile())?.displayName).toBe('Mia Chen')
  })
})

describe('adult confirmation and My Split (foundation v2)', () => {
  it('a member without an 18+ confirmation sees only the confirmation, which needs the box ticked', async () => {
    const { api, access } = fakeApi()
    access.status = 'attestation_required'
    renderApp('/app', api)
    expect(await screen.findByRole('heading', { name: 'One quick check' })).toBeTruthy()
    expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByText('Please confirm that you are at least 18 years old and have reached the age of majority where you live.')).toBeTruthy()
    expect(access.status).toBe('attestation_required')
    fireEvent.click(screen.getByLabelText('I confirm that I am at least 18 years old and have reached the age of majority where I live.'))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeTruthy()
    expect(access.status).toBe('active')
  })

  it('My Split is one scrolling page with no tabs; the simulated disclosure is always shown', async () => {
    const { api } = fakeApi()
    renderApp('/app/split', api)
    expect(await screen.findByRole('heading', { name: 'My Split' })).toBeTruthy()
    expect(screen.queryAllByRole('tab')).toHaveLength(0)
    expect((await screen.findByTestId('split-disclosure')).textContent).toMatch(/simulated.*no cash value.*nothing is paid out/i)
    expect(screen.getByRole('heading', { name: 'Connection Points' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Recent activity', level: 2 })).toBeTruthy()
    // No balances or amounts are shown before Connection Points exist.
    expect(screen.getByTestId('split-basic').textContent).not.toMatch(/\$\d|\d+ points/)
  })

  it("My Activity shows the member's personal referral link", async () => {
    const { api } = fakeApi()
    renderApp('/app/split?face=activity', api)
    expect((await screen.findByTestId('referral-link')).textContent).toBe(`${window.location.origin}/register/0123456789abcdef`)
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeTruthy()
  })
})

describe('the members area', () => {
  it('has the main navigation and a way to reach the account page', async () => {
    const { api } = fakeApi()
    renderApp('/app', api)
    await screen.findByRole('heading', { name: 'Home' })
    const nav = screen.getAllByRole('navigation', { name: 'Main' })[0]
    // Five destinations (SP-SCOPE-001): Clique management moved into Home.
    for (const label of ['Home', 'Discover', 'Create', 'My Split', 'Profile']) expect(within(nav).getByTitle(label)).toBeTruthy()
    expect(within(nav).queryByTitle('Clique')).toBeNull()
    // UX-01: no account link in the sidebar or header; it is in Settings (the gear in the header, and from Profile).
    expect(screen.queryByRole('link', { name: 'Your account' })).toBeNull()
    fireEvent.click(within(screen.getByTestId('member-header')).getByRole('link', { name: 'Settings' }))
    await screen.findByRole('heading', { name: 'Settings' })
    expect(screen.getByRole('link', { name: 'Your account' }).getAttribute('href')).toBe('/app/account')
    cleanup()
    // UX-51: from Profile too, through the header's gear (no second Settings row on the profile).
    renderApp('/app/profile', api)
    await screen.findByTestId('profile-header')
    expect(screen.queryByTestId('settings-entry')).toBeNull()
    expect(screen.getByTestId('header-settings').getAttribute('href')).toBe('/app/settings')
  })

  it('shows "Your account" inside the members area, with its navigation and no marketing header or footer (SP-UX-001 UX-16)', async () => {
    const { api } = fakeApi()
    render(
      <AuthProvider client={fakeAuthClient()}>
        <MemoryRouter initialEntries={['/app/account']}>
          <Routes>
            <Route path="/app/*" element={<MemberRoutes api={api} />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>,
    )
    expect(await screen.findByRole('heading', { level: 1, name: 'Your account' })).toBeTruthy()
    expect(screen.getByTestId('member-shell')).toBeTruthy()
    expect(screen.getByTestId('member-header')).toBeTruthy()
    const navs = screen.getAllByRole('navigation', { name: 'Main' })
    expect(navs.length).toBe(2)
    for (const nav of navs) for (const name of ['Home', 'Discover', 'My Split', 'Profile']) expect(within(nav).getByRole('link', { name })).toBeTruthy()
    expect(within(screen.getByTestId('account-page')).getByRole('button', { name: 'Sign out' })).toBeTruthy()
    expect(document.body.textContent).toContain('mia@example.test')
    // Not the public site's layout.
    expect(screen.queryByTestId('member-host-header')).toBeNull()
    expect(screen.queryByTestId('member-host-footer')).toBeNull()
    expect(document.body.textContent).not.toMatch(/waitlist/i)
  })

  it('the shell, as the approved preview: the cobalt band with Create, the floating bar (#EEF2FB capsule), the seafoam rail and the context rail (SP-UX-001 A2)', async () => {
    const { api } = fakeApi()
    renderApp('/app/discover', api)
    await screen.findByRole('heading', { level: 1 })
    // SP-PRODUCT-004A: the band is the semantic header surface (cobalt #2447A6 in light, deep navy in dark).
    expect(screen.getByTestId('member-header').className).toContain('bg-surface-header')
    // The skip link comes first, then the header band.
    const shell = screen.getByTestId('member-shell')
    expect(shell.firstElementChild!.textContent).toBe('Skip to content')
    expect(shell.firstElementChild!.getAttribute('href')).toBe('#main')
    // The header (SP-UX-001 r2): the logo and wordmark, then Insights and Settings on the right; no Create (it is in the
    // navigation), no feedback, no bell. Each utility is a named 40px target.
    const header = screen.getByTestId('member-header')
    expect(within(header).getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual(['/app', '/app/insights', '/app/settings'])
    for (const name of ['Insights', 'Settings']) {
      const tool = within(header).getByRole('link', { name })
      expect(tool.className).toMatch(/\bsize-10\b/)
      expect(tool.getAttribute('title')).toBe(name)
    }
    expect(screen.queryByTestId('header-create')).toBeNull()
    const [rail, bar] = screen.getAllByRole('navigation', { name: 'Main' })
    // SP-PRODUCT-004A: the bar's active capsule is drawn with the semantic nav tokens (#EEF2FB and cobalt in light).
    const tint = { [rail.className]: 'bg-sp-secondary-tint', [bar.className]: 'bg-nav-active-bg' }
    for (const nav of [rail, bar]) {
      const current = within(nav).getByRole('link', { current: 'page' })
      expect(current.getAttribute('href')).toBe('/app/discover')
      expect(current.classList.contains(tint[nav.className])).toBe(true)
      expect(current.classList.contains('text-nav-active-fg')).toBe(true)
      for (const other of within(nav).getAllByRole('link').filter((l) => l !== current)) expect(other.classList.contains(tint[nav.className])).toBe(false)
      // Exactly the five destinations, as plain items (Create is not a filled pill).
      const links = within(nav).getAllByRole('link')
      expect(links.map((l) => l.getAttribute('href'))).toEqual(['/app', '/app/discover', '/app/new', '/app/split', '/app/profile'])
      expect(links.map((l) => l.textContent)).toEqual(['Home', 'Discover', 'Create', 'My Split', 'Profile'])
      for (const l of links) expect(l.className).not.toMatch(/bg-brand-600/)
    }
    // Every destination in the bar is a 48px target; the bar floats, radius 22, with the nav shadow.
    for (const l of within(bar).getAllByRole('link')) expect(l.className).toMatch(/\bmin-h-12\b/)
    expect(bar.className).toContain('rounded-[22px]')
    expect(bar.className).toContain('shadow-nav')
    // From 900px: the full-bleed grid (232px rail, content, 300px context rail) and the 600px column.
    expect(rail.className).toContain('desk:grid')
    expect(rail.parentElement!.className).toContain('desk:grid-cols-[232px_minmax(0,1fr)_300px]')
    expect(screen.getByTestId('member-column').className).toContain('max-w-[600px]')
    expect(screen.getByRole('complementary', { name: 'Context' })).toBeTruthy()
    expect(screen.getByTestId('context-rail-slot')).toBeTruthy()
    // SP-PRODUCT-004 backlog: both rails stick right below the header, which is 4rem plus the top safe area (an iPad
    // with the app on its home screen), so neither slides under it.
    expect(screen.getByTestId('member-header').className).toContain('pt-[env(safe-area-inset-top)]')
    for (const r of [rail, screen.getByRole('complementary', { name: 'Context' })]) {
      expect(r.className).toContain('desk:top-[calc(4rem_+_env(safe-area-inset-top))]')
      expect(r.className).toContain('desk:h-[calc(100dvh_-_4rem_-_env(safe-area-inset-top))]')
      expect(r.className).not.toMatch(/desk:top-16\b/)
    }
  })

  it('names every phone tab by its purpose; Profile (the person icon, SP-UX-001 A2) is named "Profile" (WCAG 2.5.3, SP-UAT-001)', async () => {
    const { api } = fakeApi()
    renderApp('/app', api)
    await screen.findByRole('heading', { name: 'Home' })
    const navs = screen.getAllByRole('navigation', { name: 'Main' })
    const phone = navs[navs.length - 1]
    // The picture (or initials) is decorative: the visible word is the name, so speech and sight match.
    const profile = within(phone).getByRole('link', { name: 'Profile' })
    expect(profile.getAttribute('href')).toBe('/app/profile')
    expect(profile.getAttribute('aria-label')).toBeNull()
    expect(profile.querySelector('[aria-hidden="true"]')).toBeTruthy()
    // Create is a plain item: its visible word is its name.
    expect(within(phone).getByRole('link', { name: 'Create' }).getAttribute('href')).toBe('/app/new')
    for (const name of ['Home', 'Discover', 'My Split']) expect(within(phone).getByRole('link', { name })).toBeTruthy()
  })

  it('never mentions Connection Points, rewards or money in Release 1', async () => {
    const { api, seedPost, follows, key } = fakeApi()
    seedPost('c1', 'Hello')
    follows.add(key('me', 'c1'))
    for (const path of ['/app', '/app/discover?face=creators', '/app/clique', '/app/profile']) {
      renderApp(path, api)
      await waitFor(() => expect(screen.queryByRole('status')).toBeNull())
      expect(document.body.textContent).not.toMatch(/Connection Points|\bCP\b|reward|cash|\$/i)
      cleanup()
    }
  })
})

describe('feedback (Build 5.2c)', () => {
  const sendLinks = () => screen.getAllByRole('link', { name: /^Send feedback/ })

  it('names the part of the app from a fixed list, never the address, a post or a person', () => {
    expect(featureFor('/app')).toBe('home')
    expect(featureFor('/app/')).toBe('home')
    expect(featureFor('/app/discover')).toBe('discover')
    expect(featureFor('/app/profile')).toBe('profile')
    expect(featureFor('/app/u/someone')).toBe('profile')
    expect(featureFor('/app/clique')).toBe('clique')
    expect(featureFor('/app/post/1234-abcd')).toBe('post')
    expect(featureFor('/app/new')).toBe('create')
    expect(featureFor('/app/catch-up/someone')).toBe('catch_up')
    expect(featureFor('/app/moderation/abc')).toBe('other')
    expect(featureFor('/app/account')).toBe('other')
    expect(featureFor('/app/feedback')).toBeNull()
    expect(featureFor('/app/feedback/inbox/x')).toBeNull()
  })

  it('Send feedback is in Help & getting started (not the header or rail: founder decision, Dec 1), and the form says where it came from', async () => {
    const f = fakeApi()
    renderApp('/app/help', f.api)
    await waitFor(() => expect(sendLinks()).toHaveLength(1))
    expect(within(screen.getByTestId('member-header')).queryByRole('link', { name: /Send feedback/ })).toBeNull()
    fireEvent.click(sendLinks()[0])
    expect(await screen.findByRole('heading', { name: 'Help us improve Splitpost' })).toBeTruthy()
    expect(screen.getByText('Your feedback helps us build a better experience for creators and fans.')).toBeTruthy()
    expect((await screen.findByText(/^Sent from:/)).textContent?.replace(/\s+/g, ' ')).toBe(
      'Sent from: Another page. We record which part of Splitpost you were using, along with your name and pilot role, to help us understand your feedback.',
    )
    // No promise of a personal reply (not part of this build).
    expect(document.body.textContent).not.toMatch(/follow up|get back to you|reply to you|respond to you/i)
    for (const label of ['Report a problem', 'Suggest an improvement', 'Share something I like'])
      expect(screen.getByRole('radio', { name: label })).toBeTruthy()
    // The founder's inbox link is only for the founder.
    expect(screen.queryByRole('link', { name: 'Open the feedback inbox' })).toBeNull()
    // SP-UX-002 v1.3 reversal R1 (AC-3.4-3): with ux13_layout on, the header has the feedback entry, Help Shape Splitpost.
    cleanup()
    const on = fakeApi()
    on.onb.features = { ...on.onb.features, ux13Layout: true }
    renderApp('/app/help', on.api)
    const header = await screen.findByTestId('member-header')
    const entry = await within(header).findByRole('link', { name: 'Help Shape Splitpost' })
    expect(entry.getAttribute('href')).toBe('/app/feedback')
  })

  it('validates before sending, sends once, and shows the approved confirmation', async () => {
    const f = fakeApi()
    renderApp('/app/help', f.api)
    await waitFor(() => expect(sendLinks()).toHaveLength(1))
    fireEvent.click(sendLinks()[0])
    await screen.findByRole('heading', { name: 'Help us improve Splitpost' })
    const submit = screen.getByRole('button', { name: 'Submit feedback' })
    fireEvent.click(submit)
    expect((await screen.findByRole('alert')).textContent).toBe('Choose what kind of feedback this is.')
    fireEvent.click(screen.getByRole('radio', { name: 'Report a problem' }))
    const box = screen.getByRole('textbox', { name: 'Tell us more' }) as HTMLTextAreaElement
    expect(box.placeholder).toMatch(/What happened, and what did you expect/)
    fireEvent.change(box, { target: { value: '  too short ' } })
    fireEvent.click(submit)
    expect((await screen.findByRole('alert')).textContent).toBe('Please write at least 10 characters.')
    expect(f.feedbackCalls).toHaveLength(0)
    fireEvent.change(box, { target: { value: 'x'.repeat(1001) } })
    fireEvent.click(submit)
    expect((await screen.findByRole('alert')).textContent).toMatch(/1,000 characters/)
    fireEvent.click(screen.getByRole('radio', { name: 'Share something I like' }))
    expect(box.placeholder).toMatch(/working well/)
    fireEvent.change(box, { target: { value: '  Catch up makes it easy to see what I missed.  ' } })
    fireEvent.click(submit)
    fireEvent.click(submit)
    expect(await screen.findByText('Thanks for sharing! Your feedback has been received.')).toBeTruthy()
    expect(f.feedbackCalls).toHaveLength(1)
    expect(f.feedbackCalls[0]).toMatchObject({ category: 'praise', feature: 'other', body: 'Catch up makes it easy to see what I missed.' })
    expect(f.feedback).toHaveLength(1)
  })

  it('a retry after a failed send reuses the same request id (stored once); the next message gets a new one', async () => {
    const f = fakeApi()
    f.failures.sendFeedback = new AppApiError('network')
    renderApp('/app/help', f.api)
    await waitFor(() => expect(sendLinks()).toHaveLength(1))
    fireEvent.click(sendLinks()[0])
    await screen.findByRole('heading', { name: 'Help us improve Splitpost' })
    fireEvent.click(screen.getByRole('radio', { name: 'Suggest an improvement' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Tell us more' }), { target: { value: 'Let me reorder the people in my Clique.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit feedback' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/couldn't reach Splitpost/)
    delete f.failures.sendFeedback
    fireEvent.click(screen.getByRole('button', { name: 'Submit feedback' }))
    await screen.findByText('Thanks for sharing! Your feedback has been received.')
    expect(f.feedbackCalls.map((c) => c.feature)).toEqual(['other', 'other'])
    expect(f.feedbackCalls[1].requestId).toBe(f.feedbackCalls[0].requestId)
    fireEvent.click(screen.getByRole('button', { name: 'Send more feedback' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Report a problem' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Tell us more' }), { target: { value: 'A different message entirely.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit feedback' }))
    await screen.findByText('Thanks for sharing! Your feedback has been received.')
    expect(f.feedbackCalls[2].requestId).not.toBe(f.feedbackCalls[0].requestId)
    expect(f.feedback).toHaveLength(2)
  })

  it("the server's limits are explained plainly (rate limit)", async () => {
    const f = fakeApi()
    f.failures.sendFeedback = new AppApiError('rate_limited')
    renderApp('/app/help', f.api)
    await waitFor(() => expect(sendLinks()).toHaveLength(1))
    fireEvent.click(sendLinks()[0])
    await screen.findByRole('heading', { name: 'Help us improve Splitpost' })
    fireEvent.click(screen.getByRole('radio', { name: 'Report a problem' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Tell us more' }), { target: { value: 'Something broke on Home today.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit feedback' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/going a little fast/)
  })

  it('opened directly (no link), the form records "other"; the inbox is closed to members', async () => {
    const f = fakeApi()
    renderApp('/app/feedback', f.api)
    await screen.findByRole('heading', { name: 'Help us improve Splitpost' })
    expect((await screen.findByText(/^Sent from:/)).textContent).toMatch(/^Sent from: Another page\./)
    cleanup()
    renderApp('/app/feedback/inbox', f.api)
    expect(await screen.findByRole('heading', { name: "This page isn't available" })).toBeTruthy()
    cleanup()
    renderApp('/app/feedback/inbox/fb1', f.api)
    expect(await screen.findByRole('heading', { name: "This page isn't available" })).toBeTruthy()
  })

  it("on a database without feedback, there is no entry point and the page says it isn't available", async () => {
    const f = fakeApi('me', { feedback: 'absent' })
    renderApp('/app', f.api)
    await screen.findByRole('heading', { name: 'Home' })
    await act(async () => {})
    expect(screen.queryByRole('link', { name: /Send feedback/ })).toBeNull()
    cleanup()
    renderApp('/app/feedback', f.api)
    expect(await screen.findByText("This isn't available yet. Please try again later.")).toBeTruthy()
  })

  it('the founder reviews the inbox: newest first, filters, status changes and private notes', async () => {
    const f = fakeApi('me', { founder: true })
    await f.api.sendFeedback({ category: 'problem', feature: 'home', body: 'The feed did not refresh after posting.' }, 'r1')
    await f.api.sendFeedback({ category: 'praise', feature: 'discover', body: 'I love browsing by interest here.' }, 'r2')
    renderApp('/app/feedback', f.api)
    fireEvent.click(await screen.findByRole('link', { name: 'Open the feedback inbox' }))
    const list = await screen.findByRole('list', { name: 'Feedback, newest first' })
    const items = within(list).getAllByRole('listitem')
    expect(items[0].textContent).toMatch(/I love browsing/)
    expect(items[1].textContent).toMatch(/did not refresh/)
    expect(items[1].textContent).toMatch(/Mia \(@mia\) · Tester · Home/)
    fireEvent.change(screen.getByRole('combobox', { name: 'Category' }), { target: { value: 'problem' } })
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Feedback, newest first' })).getAllByRole('listitem')).toHaveLength(1))
    fireEvent.change(screen.getByRole('combobox', { name: 'Status' }), { target: { value: 'closed' } })
    expect(await screen.findByRole('heading', { name: 'Nothing matches these filters' })).toBeTruthy()
    fireEvent.change(screen.getByRole('combobox', { name: 'Status' }), { target: { value: '' } })
    fireEvent.click(await screen.findByRole('link', { name: /did not refresh/ }))
    await screen.findByRole('heading', { name: 'Problem' })
    expect(screen.getByText('Role when sent').nextSibling?.textContent).toBe('Tester')
    fireEvent.change(screen.getByRole('combobox', { name: 'Status' }), { target: { value: 'planned' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save status' }))
    expect(await screen.findByText('Status changed to Planned.')).toBeTruthy()
    expect(f.feedback.find((x) => x.body.startsWith('The feed'))!.status).toBe('planned')
    fireEvent.click(screen.getByRole('button', { name: 'Add note' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Write a note first.')
    fireEvent.change(screen.getByRole('textbox', { name: 'Add a note' }), { target: { value: 'Reproduced on iPhone.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add note' }))
    expect(await screen.findByText('Reproduced on iPhone.')).toBeTruthy()
    expect(screen.getByText(/Status New to Planned by Mia/)).toBeTruthy()
    expect(screen.getByText(/Note added by Mia/)).toBeTruthy()
  })
})

describe('photo posts (Build 5.3)', () => {
  const choose = (name = 'IMG_0001.HEIC') =>
    fireEvent.change(screen.getByTestId('media-input'), {
      target: { files: [new File(['x'], name, { type: name.endsWith('.txt') ? 'text/plain' : 'image/heic' })] },
    })

  it('sizes photos to at most 1600 px on the longest edge, never upscaling', () => {
    expect(fitWithin(4032, 3024)).toEqual({ width: 1600, height: 1200 })
    expect(fitWithin(3024, 4032)).toEqual({ width: 1200, height: 1600 })
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 })
  })

  it('with photos off, posting is text only, exactly as before', async () => {
    const f = fakeApi()
    renderApp('/app/new', f.api)
    await screen.findByRole('heading', { name: 'New post' })
    await act(async () => {})
    expect(screen.queryByRole('button', { name: 'Add photo' })).toBeNull()
    fireEvent.change(screen.getByRole('textbox', { name: 'Write a post' }), { target: { value: 'Words only' } })
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    expect(await screen.findByText('Words only')).toBeTruthy()
    expect(f.photo.calls).toEqual([])
  })

  it('posts a photo with no caption: one upload, one post, with an accessible fallback name', async () => {
    const f = fakeApi('me', { photos: true })
    renderApp('/app/new', f.api)
    fireEvent.click(await screen.findByRole('button', { name: 'Add photo' }))
    choose()
    expect(await screen.findByRole('img', { name: "The photo you're adding" })).toBeTruthy()
    expect(screen.getByRole('textbox', { name: 'Write a post' }).getAttribute('placeholder')).toBe("What's on your mind?")
    const post = screen.getByRole('button', { name: 'Publish' })
    expect(post.hasAttribute('disabled')).toBe(false)
    fireEvent.click(post)
    fireEvent.click(post)
    // Home after publishing (UX-46) never shows your own post (UX-43): View post opens it.
    fireEvent.click(await screen.findByRole('button', { name: 'View post' }))
    const photo = await screen.findByRole('img', { name: /^Photo by / })
    expect(photo.getAttribute('src')).toMatch(/-feed\.jpg$/)
    expect(f.photo.calls.filter((c) => c === 'upload')).toHaveLength(1)
    expect(f.photo.calls.filter((c) => c.startsWith('publish'))).toHaveLength(1)
    const mine = f.posts.find((p) => p.media)!
    expect(mine.body).toBe('')
    // No description is asked for or sent.
    expect(mine.media?.description).toBeNull()
    // No empty caption paragraph.
    const card = screen.getByTestId('post')
    expect(within(card).queryByText((_, el) => el?.tagName === 'P' && el.textContent === '')).toBeNull()
  })

  it('with a photo: the text field, then the preview, Change photo and Remove photo, then Publish; no other inputs', async () => {
    const f = fakeApi('me', { photos: true })
    renderApp('/app/new', f.api)
    fireEvent.click(await screen.findByRole('button', { name: 'Add photo' }))
    choose()
    const preview = await screen.findByRole('img', { name: "The photo you're adding" })
    const change = screen.getByRole('button', { name: 'Change photo' })
    const remove = screen.getByRole('button', { name: 'Remove photo' })
    const caption = screen.getByRole('textbox', { name: 'Write a post' })
    const post = screen.getByRole('button', { name: 'Publish' })
    const form = caption.closest('form')!
    // One writing field only: no description, alt text or tags.
    expect(within(form).getAllByRole('textbox')).toEqual([caption])
    expect(within(form).queryByLabelText(/description|alt text|tag/i)).toBeNull()
    // Add photo becomes Change photo; it isn't shown twice.
    expect(within(form).queryByRole('button', { name: 'Add photo' })).toBeNull()
    // Reading and keyboard (Tab) order (SP-UX-003 UX-02): text, preview, Change photo, Remove photo, Publish.
    const order = [caption, preview, change, remove, post]
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
    // The pilot keeps no separate copy of media, so the creator is told to keep the original.
    expect(within(form).getByTestId('media-backup-note').textContent).toMatch(/Keep your original\. During the pilot, Splitpost does not keep a separate backup of photos and videos\./)
    // Native buttons (keyboard operable), at least 44 px tall for touch.
    for (const b of [change, remove]) {
      expect(b.tagName).toBe('BUTTON')
      expect(b.getAttribute('type')).toBe('button')
      expect(b.className).toMatch(/\bh-11\b/)
    }
  })

  it('SP-UX-002 v1.3 AC-4.1-2: in the universal composer (ux13_three_topics) the photo comes above the caption', async () => {
    const f = fakeApi('me', { photos: true })
    f.onb.features = { ...f.onb.features, ux13ThreeTopics: true }
    renderApp('/app/new', f.api)
    fireEvent.click(await screen.findByRole('button', { name: 'Add photo' }))
    choose()
    const preview = await screen.findByRole('img', { name: "The photo you're adding" })
    const caption = screen.getByRole('textbox', { name: 'Caption' })
    expect(caption.getAttribute('placeholder')).toBe('Write a caption')
    expect(preview.compareDocumentPosition(caption) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const media = screen.getByTestId('photo-attachment')
    const text = caption.closest('[data-composer-section="text"]')!
    expect(media.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('changing or removing the photo keeps the caption', async () => {
    const f = fakeApi('me', { photos: true })
    renderApp('/app/new', f.api)
    fireEvent.click(await screen.findByRole('button', { name: 'Add photo' }))
    choose()
    await screen.findByRole('img', { name: "The photo you're adding" })
    const caption = screen.getByRole('textbox', { name: 'Write a post' }) as HTMLTextAreaElement
    fireEvent.change(caption, { target: { value: 'Morning at the canal' } })
    fireEvent.click(screen.getByRole('button', { name: 'Change photo' }))
    choose('IMG_0002.HEIC')
    await screen.findByRole('img', { name: "The photo you're adding" })
    expect((screen.getByRole('textbox', { name: 'Write a post' }) as HTMLTextAreaElement).value).toBe('Morning at the canal')
    fireEvent.click(screen.getByRole('button', { name: 'Remove photo' }))
    await waitFor(() => expect(screen.queryByRole('img', { name: "The photo you're adding" })).toBeNull())
    const after = screen.getByRole('textbox', { name: 'Write a post' }) as HTMLTextAreaElement
    expect(after.value).toBe('Morning at the canal')
    // The same field throughout (nothing remounted), back to the text composer.
    expect(after).toBe(caption)
    expect(after.getAttribute('placeholder')).toBe("What's on your mind?")
    expect(screen.getByRole('button', { name: 'Add photo' })).toBeTruthy()
    // It still posts as text only.
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    expect(await screen.findByText('Morning at the canal')).toBeTruthy()
    expect(f.photo.calls.filter((c) => c === 'upload')).toHaveLength(0)
  })

  it('SP-UX-003 UX-02: Create reads identity, text, Add photo / Add video, media, topic, then Publish last', async () => {
    const f = fakeApi('me', { photos: true, video: true })
    renderApp('/app/new', f.api)
    const publish = await screen.findByRole('button', { name: 'Publish' })
    const form = publish.closest('form')!
    await within(form).findByRole('button', { name: 'Add video' })
    await within(form).findByRole('group', { name: 'What is your post about?' })
    const text = within(form).getByRole('textbox', { name: 'Write a post' })
    expect(text.getAttribute('placeholder')).toBe("What's on your mind?")
    const sections = () => [...form.querySelectorAll('[data-composer-section]')].map((el) => el.getAttribute('data-composer-section'))
    expect(sections()).toEqual(['identity', 'text', 'media-actions', 'topic', 'publish'])
    // Publish is the last control in the form, so it is last in Tab order too.
    const controls = [...form.querySelectorAll('button, textarea, input:not([tabindex="-1"]), a[href]')]
    expect(controls[controls.length - 1]).toBe(publish)
    expect(within(form).getByRole('button', { name: 'Add photo' })).toBeTruthy()
    // With a photo: the preview sits between the actions' place and the topic.
    fireEvent.click(within(form).getByRole('button', { name: 'Add photo' }))
    choose()
    await screen.findByRole('img', { name: "The photo you're adding" })
    expect(sections()).toEqual(['identity', 'text', 'media', 'topic', 'publish'])
  })

  it('SP-UX-003 UX-02: with video posting off, only Add photo is offered', async () => {
    const f = fakeApi('me', { photos: true })
    renderApp('/app/new', f.api)
    expect(await screen.findByRole('button', { name: 'Add photo' })).toBeTruthy()
    await act(async () => {})
    expect(screen.queryByRole('button', { name: 'Add video' })).toBeNull()
  })

  it('text typed first survives adding a photo: the same field, the same words', async () => {
    const f = fakeApi('me', { photos: true })
    renderApp('/app/new', f.api)
    const field = (await screen.findByRole('textbox', { name: 'Write a post' })) as HTMLTextAreaElement
    fireEvent.change(field, { target: { value: 'Sunday sourdough, attempt 14' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add photo' }))
    choose()
    await screen.findByRole('img', { name: "The photo you're adding" })
    const after = screen.getByRole('textbox', { name: 'Write a post' }) as HTMLTextAreaElement
    expect(after).toBe(field)
    expect(after.value).toBe('Sunday sourdough, attempt 14')
  })

  it('a saved photo description is the image alt text only, never a visible second caption', async () => {
    const f = fakeApi()
    f.follows.add(f.key('me', 'c1'))
    const id = f.seedPost('c1', 'The caption')
    f.posts.find((p) => p.id === id)!.media = { kind: 'photo', width: 1600, height: 1067, description: 'A red bicycle by a canal' }
    renderApp('/app', f.api)
    expect(await screen.findByRole('img', { name: 'A red bicycle by a canal' })).toBeTruthy()
    const card = screen.getByTestId('post')
    expect(within(card).getByText('The caption')).toBeTruthy()
    expect(within(card).queryByText('A red bicycle by a canal')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Open the photo: A red bicycle by a canal' }))
    const dialog = await screen.findByRole('dialog', { name: 'Photo' })
    expect(within(dialog).getByRole('img', { name: 'A red bicycle by a canal' })).toBeTruthy()
    expect(within(dialog).queryByText('A red bicycle by a canal')).toBeNull()
    expect(dialog.querySelector('figcaption')).toBeNull()
  })

  it('a failed publish is retried with the same upload and request id (posted once)', async () => {
    const f = fakeApi('me', { photos: true })
    f.failures.createPhotoPost = new AppApiError('network')
    renderApp('/app/new', f.api)
    fireEvent.click(await screen.findByRole('button', { name: 'Add photo' }))
    choose()
    await screen.findByRole('img', { name: "The photo you're adding" })
    fireEvent.change(screen.getByRole('textbox', { name: 'Write a post' }), { target: { value: 'Sunset' } })
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/couldn't reach Splitpost/)
    delete f.failures.createPhotoPost
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    expect(await screen.findByText('Sunset')).toBeTruthy()
    const publishes = f.photo.calls.filter((c) => c.startsWith('publish'))
    expect(f.photo.calls.filter((c) => c === 'upload')).toHaveLength(1)
    expect(publishes).toHaveLength(2)
    expect(publishes[0]).toBe(publishes[1])
    expect(f.posts.filter((p) => p.media)).toHaveLength(1)
  })

  it('a failed upload says so plainly, and a retry uploads again', async () => {
    const f = fakeApi('me', { photos: true })
    f.failures.uploadPhoto = new AppApiError('photo_upload_failed')
    renderApp('/app/new', f.api)
    fireEvent.click(await screen.findByRole('button', { name: 'Add photo' }))
    choose()
    await screen.findByRole('img', { name: "The photo you're adding" })
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    expect((await screen.findByRole('alert')).textContent).toBe("We couldn't upload your photo right now. Please try again.")
    delete f.failures.uploadPhoto
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    await waitFor(() => expect(f.posts.filter((p) => p.media)).toHaveLength(1))
    expect(f.photo.calls.filter((c) => c === 'upload')).toHaveLength(2)
  })

  it('a file that is not a photo is refused before anything is sent', async () => {
    const f = fakeApi('me', { photos: true })
    renderApp('/app/new', f.api)
    fireEvent.click(await screen.findByRole('button', { name: 'Add photo' }))
    choose('notes.txt')
    expect((await screen.findByRole('alert')).textContent).toMatch(/isn't a photo or a video Splitpost can use/)
    expect(f.photo.calls).toEqual([])
  })

  it('shows a photo in the feed, opens the full photo, and recovers from a failed link', async () => {
    const f = fakeApi()
    f.follows.add(f.key('me', 'c1'))
    const id = f.seedPost('c1', '')
    f.posts.find((p) => p.id === id)!.media = { kind: 'photo', width: 900, height: 1600, description: null }
    let fail = 1
    const links = f.photo.links
    f.photo.links = (x) => (fail-- > 0 ? null : links(x))
    renderApp('/app', f.api)
    expect(await screen.findByText("This photo couldn't load.")).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    const img = await screen.findByRole('img', { name: 'Photo by Creator 1' })
    // SP-UX-003 UX-04: a 9:16 photo fills the card width in a 4:5 box, cropped from the centre in the feed only
    // (marked with the expand hint); the original opens whole on tap.
    const box = screen.getByTestId('post-photo') as HTMLElement
    expect(box.style.aspectRatio).toBe(String(4 / 5))
    expect(box.style.width).toBe('')
    expect(box.className).toContain('w-full')
    expect(box.className).not.toContain('mx-auto')
    expect(box.dataset.cropped).toBe('true')
    expect(within(box).getByTestId('photo-expand-hint')).toBeTruthy()
    expect(img.className).toContain('object-cover')
    expect(img.className).not.toContain('object-contain')
    // An expired link: one fresh fetch.
    const before = f.photo.linkCalls.length
    fireEvent.error(img)
    await waitFor(() => expect(f.photo.linkCalls.length).toBe(before + 1))
    fireEvent.click(await screen.findByRole('button', { name: 'Open the photo: Photo by Creator 1' }))
    const dialog = await screen.findByRole('dialog', { name: 'Photo' })
    expect(within(dialog).getByRole('img', { name: 'Photo by Creator 1' }).getAttribute('src')).toBe(`https://pics.test/${id}.jpg`)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('deleting your photo post asks the server to clean up its files', async () => {
    const f = fakeApi('me', { photos: true })
    const id = f.seedPost('me', 'My photo')
    f.posts.find((p) => p.id === id)!.media = { kind: 'photo', width: 1600, height: 1067, description: null }
    renderApp(`/app/post/${id}`, f.api)
    await screen.findByText('My photo')
    fireEvent.click(screen.getByRole('button', { name: 'More options for your post' }))
    fireEvent.click(screen.getByRole('button', { name: /Delete/ }))
    const confirm = await screen.findAllByRole('button', { name: /Delete/ })
    fireEvent.click(confirm[confirm.length - 1])
    await waitFor(() => expect(f.photo.calls).toContain('cleanup'))
  })

  it('moderators see photo storage; only the founder can run the processing check', async () => {
    const f = fakeApi('me', { moderator: true, photos: true })
    renderApp('/app/moderation', f.api)
    expect(await screen.findByRole('heading', { name: 'Photo storage' })).toBeTruthy()
    expect(screen.getByText(/failed to delete at least 3 times/)).toBeTruthy()
    expect(screen.getByText(/hasn't run in the last 2 hours/)).toBeTruthy()
    expect(screen.getByText(/held for reports open more than 30 days/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Run processing check' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Run cleanup now' }))
    expect(await screen.findByText('2 deleted.')).toBeTruthy()
    cleanup()
    const g = fakeApi('me', { moderator: true, founder: true })
    renderApp('/app/moderation', g.api)
    fireEvent.click(await screen.findByRole('button', { name: 'Run processing check' }))
    expect(await screen.findByText('All six checks passed.')).toBeTruthy()
    expect(g.photo.checks).toEqual([1, 2, 3, 4, 5, 6])
  })

  it('warns about a missing scheduled cleanup whenever files are waiting, even with photos off', async () => {
    const f = fakeApi('me', { moderator: true, photos: false })
    renderApp('/app/moderation', f.api)
    await screen.findByRole('heading', { name: 'Photo storage' })
    expect(screen.getByText('Off')).toBeTruthy()
    expect(screen.getByText(/hasn't run in the last 2 hours/)).toBeTruthy()
  })
})

describe('content (20261202000000): topics, saves, reposts, editing', () => {
  it('a post can carry a topic from the composer, shown on its card', async () => {
    const fake = fakeApi('me', { photos: true })
    renderApp('/app/new', fake.api)
    fireEvent.change(await screen.findByLabelText('Write a post'), { target: { value: 'My weekly budget, explained' } })
    await attachPhoto()
    await pickTopic('Money & business')
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    // Home after publishing (UX-46) never shows your own post (UX-43): View post opens it.
    fireEvent.click(await screen.findByRole('button', { name: 'View post' }))
    expect(await screen.findByTestId('post-topic')).toBeTruthy()
    expect(screen.getByTestId('post-topic').textContent).toBe('Money & business')
    expect([...fake.postTopics.values()]).toEqual(['money'])
  })

  it('saving keeps a post in the private Saved list; tapping again removes it', async () => {
    const fake = fakeApi()
    fake.follows.add(fake.key('me', 'c1'))
    fake.seedPost('c1', 'Worth keeping')
    renderApp('/app?face=following', fake.api)
    const card = within(await screen.findByTestId('post'))
    fireEvent.click(await card.findByRole('button', { name: 'Save' }))
    expect(await card.findByRole('button', { name: 'Saved (tap to remove)' })).toBeTruthy()
    cleanup()
    renderApp('/app/saved', fake.api)
    expect(await screen.findByText('Worth keeping')).toBeTruthy()
    fireEvent.click(await screen.findByRole('button', { name: 'Saved (tap to remove)' }))
    await waitFor(() => expect(fake.saves.size).toBe(0))
    cleanup()
    renderApp('/app/saved', fake.api)
    expect(await screen.findByText('Nothing saved yet')).toBeTruthy()
  })

  it("reposting someone else's post counts it; your own posts offer no repost", async () => {
    const fake = fakeApi()
    fake.follows.add(fake.key('me', 'c1'))
    fake.seedPost('c1', 'Share this one')
    const mineId = fake.seedPost('me', 'My own post')
    renderApp('/app?face=following', fake.api)
    const others = within((await screen.findAllByTestId('post')).find((p) => p.textContent?.includes('Share this one'))!)
    const calls: string[] = []
    const repost = fake.api.repost.bind(fake.api)
    const unrepost = fake.api.unrepost.bind(fake.api)
    fake.api.repost = async (id) => (calls.push(`repost ${id}`), repost(id))
    fake.api.unrepost = async (id) => (calls.push(`unrepost ${id}`), unrepost(id))
    // SP-UX-001 r2: Repost is its own action again, a toggle on the card.
    const button = async () => {
      const b = (await others.findByTestId('repost-action')) as HTMLButtonElement
      await waitFor(() => expect(b.disabled).toBe(false))
      return b
    }
    let r = await button()
    expect(r.getAttribute('aria-pressed')).toBe('false')
    expect(r.textContent).toBe('Repost')
    fireEvent.click(r)
    expect(await screen.findByText('Added to your Reposts.')).toBeTruthy()
    expect(fake.reposts.has(fake.key('me', 'p001'))).toBe(true)
    r = await button()
    expect(r.getAttribute('aria-pressed')).toBe('true')
    expect(r.getAttribute('data-state')).toBe('reposted')
    expect(r.textContent).toBe('Reposted, 1 repost')
    expect(r.className).toContain('text-brand-600')
    // Undo in the toast takes it back.
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(fake.reposts.has(fake.key('me', 'p001'))).toBe(false))
    expect(await screen.findByText('Repost undone.')).toBeTruthy()
    r = await button()
    expect(r.getAttribute('aria-pressed')).toBe('false')
    // Again, then undo by tapping the action itself: still one repost at most, on the same server path.
    fireEvent.click(r)
    await waitFor(() => expect(fake.reposts.has(fake.key('me', 'p001'))).toBe(true))
    fireEvent.click(await button())
    // SP-PRODUCT-004: removing a repost by the action itself is confirmed in view (Undo in the toast is not).
    fireEvent.click(await screen.findByTestId('remove-repost-confirm'))
    await waitFor(() => expect(fake.reposts.has(fake.key('me', 'p001'))).toBe(false))
    expect(calls).toEqual(['repost p001', 'unrepost p001', 'repost p001', 'unrepost p001'])
    // The Share sheet is for outside Splitpost only now.
    fireEvent.click(others.getByRole('button', { name: 'Share' }))
    const sheet = within(await screen.findByRole('dialog', { name: "Share Creator's post" }))
    expect(sheet.queryByRole('button', { name: /Share with my followers|Undo share/ })).toBeNull()
    expect(sheet.getAllByRole('button', { name: /^(Share outside Splitpost|Copy link)/ })).toHaveLength(2)
    expect(sheet.getByTestId('share-repost-hint').textContent).toMatch(/use Repost/)
    fireEvent.click(sheet.getByRole('button', { name: 'Close' }))
    // Your own post (on its own page; never on your own Home, UX-43): Repost keeps its place but isn't a button
    // (the server refuses reposting your own).
    expect(screen.queryByText('My own post')).toBeNull()
    cleanup()
    renderApp(`/app/post/${mineId}`, fake.api)
    const mine = within((await screen.findAllByTestId('post')).find((p) => p.textContent?.includes('My own post'))!)
    expect(mine.getByTestId('repost-action').tagName).toBe('SPAN')
    expect(mine.queryByRole('button', { name: /^Repost/ })).toBeNull()
    fireEvent.click(mine.getByRole('button', { name: 'Share' }))
    const own = within(await screen.findByRole('dialog', { name: 'Share your post' }))
    expect(own.queryByRole('button', { name: /Share with my followers/ })).toBeNull()
    expect(own.queryByTestId('share-repost-hint')).toBeNull()
    expect(own.getByRole('button', { name: /^Copy link/ })).toBeTruthy()
  })

  it('every card, text, photo or resurfaced, and the post page carry the same actions in the same order: Like, Comment, Repost, Share, Save, then the eye (yours only)', async () => {
    const fake = fakeApi()
    fake.follows.add(fake.key('me', 'c1'))
    fake.seedPost('c1', 'Someone else’s post')
    const mineId = fake.seedPost('me', 'My own post')
    fake.api.postInsights = async () => ({ suppressed: false, threshold: 5, uniqueViewers: 7, engagedViewers: 1, passiveViewers: 6, engagementRate: 0.14, followerViewers: 7, nonFollowerViewers: 0, cliqueViewers: 0, generalViewers: 7 })
    renderApp('/app', fake.api)
    const order = (card: HTMLElement) =>
      [...within(card).getByTestId('post-actions').children].filter((el) => el.getAttribute('data-testid')).map((el) => el.getAttribute('data-testid'))
    const find = async (text: string) => (await screen.findAllByTestId('post')).find((p) => p.textContent?.includes(text))!
    // UX-41: Save sits in save-action, with its points float beside the button.
    await waitFor(async () => expect(order(await find('Someone else’s post'))).toEqual(['like-action', 'comment-toggle', 'repost-action', 'share-action', 'save-action']))
    // Your own cards are on your Profile (never on your own Home, UX-43).
    cleanup()
    renderApp('/app/profile', fake.api)
    await waitFor(async () => expect(order(await find('My own post'))).toEqual(['like-action', 'comment-toggle', 'repost-action', 'share-action', 'save-action', 'post-views']))
    cleanup()
    renderApp(`/app/post/${mineId}`, fake.api)
    await waitFor(async () => expect(order(await find('My own post'))).toEqual(['like-action', 'comment-count', 'repost-action', 'share-action', 'save-action', 'post-views']))
  })

  it('the author edits their post: the text and topic change, "Edited" shows, and the earlier version is kept', async () => {
    const fake = fakeApi()
    const id = fake.seedPost('me', 'First draft')
    renderApp(`/app/post/${id}`, fake.api)
    fireEvent.click(await screen.findByRole('button', { name: 'More options for your post' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Edit post' }))
    const editor = within(screen.getByTestId('post-editor'))
    fireEvent.change(editor.getByLabelText('Edit your post'), { target: { value: 'Final version' } })
    await pickTopic('Tech', editor)
    expect(editor.getByText(/People will see that this post was edited/)).toBeTruthy()
    fireEvent.click(editor.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Final version')).toBeTruthy()
    expect(await screen.findByTestId('post-edited')).toBeTruthy()
    expect(screen.getByTestId('post-topic').textContent).toBe('Tech')
    expect(fake.edits.get(id)?.[0]).toMatchObject({ previousBody: 'First draft', previousTopic: null })
  })

  it('a reposted post on Home says who reposted it', async () => {
    const fake = fakeApi()
    const post = toPost({
      id: 'p9',
      author_id: 'c2',
      author_username: 'creator_2',
      author_display_name: 'Creator 2',
      body: 'Reached you through a repost',
      created_at: '2026-11-17T12:00:00Z',
      like_count: 0,
      comment_count: 0,
      liked_by_me: false,
      author_in_my_clique: false,
      is_mine: false,
      activity_at: '2026-11-17T13:00:00Z',
      reposted_by_id: 'c1',
      reposted_by_username: 'creator_1',
      reposted_by_display_name: 'Creator 1',
    })
    expect(post.repostedBy).toEqual({ id: 'c1', username: 'creator_1', displayName: 'Creator 1' })
    expect(post.activityAt).toBe('2026-11-17T13:00:00Z')
    fake.api.feed = async () => [post]
    renderApp('/app?face=following', fake.api)
    expect((await screen.findByTestId('reposted-by')).textContent).toBe('Creator 1 reposted')
  })
})

describe('post-to-profile navigation (UX-004-03)', () => {
  const row = (over: Partial<Parameters<typeof toPost>[0]> = {}) =>
    toPost({
      id: 'p9',
      author_id: 'c2',
      author_username: 'creator_2',
      author_display_name: 'Creator 2',
      body: 'Reached you through a repost',
      created_at: '2026-11-17T12:00:00Z',
      like_count: 0,
      comment_count: 0,
      liked_by_me: false,
      author_in_my_clique: false,
      is_mine: false,
      activity_at: '2026-11-17T13:00:00Z',
      reposted_by_id: 'c1',
      reposted_by_username: 'creator_1',
      reposted_by_display_name: 'Creator 1',
      ...over,
    })
  // No link or button inside another link or button.
  const noNesting = (el: HTMLElement) => expect(el.querySelectorAll('a a, a button, button a, button button')).toHaveLength(0)
  // What each link is called: its text without anything hidden from assistive technology (the initials).
  const spoken = (a: Element) => {
    const c = a.cloneNode(true) as Element
    c.querySelectorAll('[aria-hidden="true"]').forEach((h) => h.remove())
    return c.textContent?.trim()
  }
  const links = (el: HTMLElement, href: string) => [...el.querySelectorAll(`a[href="${href}"]`)].map(spoken)

  it('SP-PRODUCT-007 (Clique performance): the Home feed renders while the Clique strip is still loading, and the strip fills in after', async () => {
    const fake = fakeApi()
    fake.follows.add(fake.key('me', 'c1'))
    fake.seedPost('c1', 'The feed does not wait for the Clique')
    let release: (rows: Awaited<ReturnType<AppApi['unseenCreators']>>) => void = () => undefined
    const unseenCreators = vi.fn(() => new Promise<Awaited<ReturnType<AppApi['unseenCreators']>>>((r) => (release = r)))
    const api = { ...fake.api, unseenCreators } as unknown as AppApi
    renderApp('/app', api)
    // The post shows although the Clique strip's read has not answered.
    expect(await screen.findByText('The feed does not wait for the Clique')).toBeTruthy()
    expect(unseenCreators).toHaveBeenCalled()
    await act(async () => {
      release([])
      await new Promise((r) => setTimeout(r, 0))
    })
    expect(screen.getByText('The feed does not wait for the Clique')).toBeTruthy()
  })

  it('on Home, a post’s picture, name and username each link to the author’s profile', async () => {
    const fake = fakeApi()
    fake.follows.add(fake.key('me', 'c1'))
    fake.seedPost('c1', 'Hello from Creator 1')
    renderApp('/app', fake.api)
    const post = (await screen.findByText('Hello from Creator 1')).closest('article') as HTMLElement
    const card = within(post)
    expect(card.getByRole('link', { name: "Creator 1's profile" }).getAttribute('href')).toBe('/app/u/creator_1')
    expect(card.getByRole('link', { name: 'Creator 1' }).getAttribute('href')).toBe('/app/u/creator_1')
    expect(card.getByRole('link', { name: '@creator_1' }).getAttribute('href')).toBe('/app/u/creator_1')
    // Each is a real link, reachable with the keyboard.
    for (const l of [card.getByRole('link', { name: "Creator 1's profile" }), card.getByRole('link', { name: '@creator_1' })]) expect(l.getAttribute('tabindex')).toBeNull()
    // WCAG 2.5.3: the picture link is named by its own (visually hidden) text, never an aria-label
    // that would differ from the initials on screen; the initials are hidden from assistive technology.
    const avatar = card.getByRole('link', { name: "Creator 1's profile" })
    expect(avatar.hasAttribute('aria-label')).toBe(false)
    for (const shown of avatar.querySelectorAll('[data-avatar="initials"], img')) expect(shown.getAttribute('aria-hidden')).toBe('true')
    noNesting(post)
  })

  it('a repost shows the original author and the reposter apart, each linking to their own profile', async () => {
    const fake = fakeApi()
    fake.api.feed = async () => [row()]
    renderApp('/app', fake.api)
    const post = (await screen.findByText('Reached you through a repost')).closest('article') as HTMLElement
    const by = within(within(post).getByTestId('reposted-by'))
    expect(by.getByText(/reposted/)).toBeTruthy()
    expect(by.getByRole('link', { name: 'Creator 1' }).getAttribute('href')).toBe('/app/u/creator_1')
    // The original author stays in the header, with their own links.
    expect(links(post, '/app/u/creator_2')).toEqual(["Creator 2's profile", 'Creator 2', '@creator_2'])
    expect(links(post, '/app/u/creator_1')).toEqual(['Creator 1'])
    expect(post.getAttribute('aria-label')).toBe('Post by Creator 2')
    noNesting(post)
  })

  it('a member the server does not name is never linked or revealed (a hidden reposter, an author without a username)', async () => {
    const fake = fakeApi()
    const hiddenReposter = row({ reposted_by_username: null, reposted_by_display_name: null })
    expect(hiddenReposter.repostedBy).toBeUndefined()
    const noUsername = { ...row({ id: 'p10', body: 'From an account without a username', reposted_by_id: null }), author: { id: 'gone', username: '', displayName: 'Former member' } }
    const badReposter = { ...row({ id: 'p11', body: 'Reposted by someone unnamed' }), repostedBy: { id: 'x', username: '', displayName: 'Hidden' } }
    fake.api.feed = async () => [hiddenReposter, noUsername, badReposter]
    renderApp('/app', fake.api)
    const hidden = (await screen.findByText('Reached you through a repost')).closest('article') as HTMLElement
    expect(within(hidden).queryByTestId('reposted-by')).toBeNull()
    expect(hidden.textContent).not.toMatch(/null/)
    const anon = (await screen.findByText('From an account without a username')).closest('article') as HTMLElement
    expect(anon.querySelectorAll('a[href^="/app/u/"]')).toHaveLength(0)
    expect(within(anon).getByText('Former member').tagName).toBe('SPAN')
    expect(anon.textContent).not.toMatch(/@/)
    const unnamed = within((await screen.findByText('Reposted by someone unnamed')).closest('article') as HTMLElement)
    expect(unnamed.getByTestId('reposted-by').textContent?.trim()).toBe('Reposted')
    expect(unnamed.queryByText('Hidden')).toBeNull()
  })

  it('on a post and its comments, every author’s picture, name and username link to their profile', async () => {
    const fake = fakeApi()
    const id = fake.seedPost('c1', 'Worth discussing')
    fake.commentStore.push({ id: 'cm1', post: id, author: 'c2', body: 'Good point', at: 1, deleted: false })
    renderApp(`/app/post/${id}`, fake.api)
    const comment = (await screen.findByText('Good point')).closest('[data-testid="comment"]') as HTMLElement
    expect(links(comment, '/app/u/creator_2')).toEqual(["Creator 2's profile", 'Creator 2', '@creator_2'])
    noNesting(comment)
    const post = screen.getByText('Worth discussing').closest('article') as HTMLElement
    expect(links(post, '/app/u/creator_1')).toEqual(["Creator 1's profile", 'Creator 1', '@creator_1'])
  })

  it('in Discover results, posts link the picture, name and username; a People card is one link to the profile', async () => {
    const fake = fakeApi()
    fake.postTopics.set(fake.seedPost('c3', 'A tip worth sharing'), 'money')
    renderApp('/app/discover', fake.api)
    const post = (await screen.findByText('A tip worth sharing')).closest('article') as HTMLElement
    expect(links(post, '/app/u/creator_3')).toEqual(["Creator 3's profile", 'Creator 3', '@creator_3'])
    fireEvent.click(screen.getByRole('tab', { name: 'People' }))
    const person = (await screen.findAllByTestId('person-row'))[0]
    const href = within(person).getByTestId('person-link').getAttribute('href')!
    expect(href).toMatch(/^\/app\/u\//)
    // The name's link covers the card; Follow sits above it.
    expect(links(person, href)).toHaveLength(1)
    expect(within(person).getAllByRole('link')).toHaveLength(1)
    noNesting(person)
  })
})

describe('discovery (20261203000000): value and intent based, search, share', () => {
  it("Discover opens on For you: posts in your interests from people you don't follow, each with its reason, two per creator", async () => {
    const fake = fakeApi()
    fake.setDetails('me', { topics: ['money'] })
    for (const [author, body, topic] of [
      ['c1', 'Budget one', 'money'],
      ['c1', 'Budget two', 'money'],
      ['c1', 'Budget three', 'money'],
      ['c2', 'A recipe', 'food'],
      ['c3', 'Followed already', 'money'],
    ] as const)
      fake.postTopics.set(fake.seedPost(author, body), topic)
    fake.follows.add(fake.key('me', 'c3'))
    renderApp('/app/discover', fake.api)
    // One layout (Nov 28): compact tabs under the search box, For you open first.
    expect(screen.queryByRole('navigation', { name: 'Ways into Discover' })).toBeNull()
    const tabs = within(await screen.findByRole('tablist', { name: 'Discover views' }))
    expect(tabs.getAllByRole('tab').map((t) => t.textContent)).toEqual(['For you', 'People', 'Topics'])
    expect(tabs.getByRole('tab', { name: 'For you' }).getAttribute('aria-selected')).toBe('true')
    await screen.findByText('Budget three')
    const bodies = screen.getAllByTestId('post').map((p) => p.textContent ?? '')
    expect(bodies).toHaveLength(2)
    expect(bodies.some((b) => b.includes('Budget one'))).toBe(false)
    expect(screen.getAllByTestId('discover-reason').map((r) => r.textContent?.trim())).toEqual([
      "Because you're interested in Money & business",
      "Because you're interested in Money & business",
    ])
    // UX-004-02: For you is posts only. Topics and people have their own tabs.
    // SP-UX-003: one line about Discover, shown once (For you only).
    expect(screen.getByTestId('discover-purpose').textContent).toBe('Discover what matters to you.')
    expect(screen.getAllByText('Discover what matters to you.')).toHaveLength(1)
    // Posts as Home shows them: no tiles, no creators rail.
    expect(screen.queryByTestId('discover-grid')).toBeNull()
    expect(screen.queryByTestId('for-you-creators')).toBeNull()
    expect(screen.queryByRole('group')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Food & cooking' })).toBeNull()
    expect(screen.queryAllByTestId('person-row')).toHaveLength(0)
    expect(screen.queryByText('A recipe')).toBeNull()
    expect(screen.queryByTestId('for-you-no-interests')).toBeNull()
  })

  it('For you without interests: recent posts from across Splitpost, saying why, with a prompt to choose interests', async () => {
    const fake = fakeApi()
    fake.postTopics.set(fake.seedPost('c1', 'A budget tip'), 'money')
    fake.postTopics.set(fake.seedPost('c2', 'A recipe'), 'food')
    renderApp('/app/discover', fake.api)
    await screen.findByText('A recipe')
    expect(screen.getAllByTestId('post')).toHaveLength(2)
    expect(screen.getAllByTestId('discover-reason').map((r) => r.textContent?.trim())).toEqual([
      'New in Food & cooking. Choose interests to tailor this',
      'New in Money & business. Choose interests to tailor this',
    ])
    const prompt = within(await screen.findByTestId('for-you-no-interests'))
    expect(prompt.getByText(/You haven’t chosen any interests yet/)).toBeTruthy()
    expect(prompt.getByRole('link', { name: 'Choose your interests' }).getAttribute('href')).toBe('/app/profile?edit=1')
  })

  it('For you has loading, empty, error (with Try again) and not-available states', async () => {
    const fake = fakeApi()
    fake.setDetails('me', { topics: ['money'] })
    // The gate exists before the page asks: "loading" can be on screen before
    // For you's effect has called discoverPosts (React runs it after the
    // commit), so releasing a promise captured inside the call raced the effect
    // under load and could leave the call pending for good.
    let release: () => void = () => undefined
    const gate = new Promise<void>((r) => (release = r))
    const real = fake.api.discoverPosts
    fake.api.discoverPosts = async (t) => {
      await gate
      return real(t)
    }
    renderApp('/app/discover', fake.api)
    expect((await screen.findByTestId('discover-loading')).textContent).toBe('Finding posts for you…')
    await act(async () => release())
    // Empty: says why, and leads to Topics or interests.
    expect(await screen.findByRole('heading', { name: 'Nothing new for you yet' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Browse topics' }))
    expect(screen.getByRole('tab', { name: 'Topics' }).getAttribute('aria-selected')).toBe('true')
    cleanup()
    // An error, then a retry that works.
    let fail = true
    fake.api.discoverPosts = async (t) => {
      if (fail) throw new AppApiError('network')
      return real(t)
    }
    fake.postTopics.set(fake.seedPost('c1', 'Budget basics'), 'money')
    renderApp('/app/discover', fake.api)
    const error = within(await screen.findByTestId('discover-error'))
    fail = false
    fireEvent.click(error.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Budget basics')).toBeTruthy()
    expect(screen.queryByTestId('discover-error')).toBeNull()
    cleanup()
    fake.api.discoverPosts = async () => null
    renderApp('/app/discover', fake.api)
    expect(await screen.findByText("Suggested posts aren't available yet. Try People or Topics.")).toBeTruthy()
  })

  it('People: a grid of cards to follow, not yet followed first, each with cover, picture, name, statement, reason, a link to the profile and Follow', async () => {
    const fake = fakeApi()
    fake.follows.add(fake.key('me', 'c1'))
    fake.setDetails('c2', { bio: 'Cooks on a budget.' })
    renderApp('/app/discover?face=creators', fake.api)
    const rows = await screen.findAllByTestId('person-row')
    expect(screen.getByRole('heading', { name: 'Find people worth following.' })).toBeTruthy()
    expect(screen.getByTestId('discover-purpose').textContent).toBe('Connect with people who enrich your life.')
    expect(screen.getByPlaceholderText('Find people.')).toBeTruthy()
    expect(screen.queryByText('Discover what matters to you.')).toBeNull()
    // Someone already followed comes after everyone not followed yet.
    const names = rows.map((r) => within(r).getByTestId('person-link').textContent)
    expect(names.indexOf('Creator 1')).toBe(names.length - 1)
    const row = within(rows.find((r) => r.textContent?.includes('Cooks on a budget.'))!)
    expect(row.getByRole('link', { name: 'Creator 2' }).getAttribute('href')).toBe('/app/u/creator_2')
    expect(row.getByTestId('member-cover')).toBeTruthy()
    expect(row.getByTestId('person-statement').textContent).toBe('Cooks on a budget.')
    expect(row.getByTestId('person-statement').className).toMatch(/line-clamp-4/)
    expect(row.getByRole('button', { name: 'Follow Creator 2' })).toBeTruthy()
    // No follower counts and no View Profile button.
    expect(screen.queryByText(/followers?/i)).toBeNull()
    expect(screen.queryByRole('link', { name: /view profile/i })).toBeNull()
    // People shows people only: no posts, no topic content.
    expect(screen.queryAllByTestId('post')).toHaveLength(0)
    // Following keeps the row where it is.
    fireEvent.click(row.getByRole('button', { name: 'Follow Creator 2' }))
    await row.findByRole('button', { name: 'Following Creator 2, tap to unfollow' })
    const after = screen.getAllByTestId('person-row').map((r) => within(r).getByTestId('person-link').textContent)
    expect(after).toEqual(names)
  })

  it('People has loading, error (with Try again) and empty states', async () => {
    const fake = fakeApi()
    const real = fake.api.discover
    // Held while loading, then it fails.
    let release: () => void = () => undefined
    fake.api.discover = () => new Promise((_, reject) => (release = () => reject(new AppApiError('network'))))
    renderApp('/app/discover?face=creators', fake.api)
    expect((await screen.findByTestId('discover-loading')).textContent).toBe('Finding people…')
    await act(async () => release())
    const error = within(await screen.findByTestId('discover-error'))
    // Try again works.
    fake.api.discover = real
    fireEvent.click(error.getByRole('button', { name: 'Try again' }))
    expect(await screen.findAllByTestId('person-row')).not.toHaveLength(0)
    cleanup()
    fake.api.discover = async () => []
    renderApp('/app/discover?face=creators', fake.api)
    expect(await screen.findByRole('heading', { name: 'Nobody found' })).toBeTruthy()
  })

  it('Topics: choosing a topic shows its posts with the reason, counts the choice, and links to its people; nothing from For you or People', async () => {
    const fake = fakeApi()
    fake.setDetails('me', { topics: ['money'] })
    fake.postTopics.set(fake.seedPost('c1', 'A budget tip'), 'money')
    fake.postTopics.set(fake.seedPost('c2', 'A recipe'), 'food')
    renderApp('/app/discover?face=content', fake.api)
    // SP-UX-003: a grid of topics, each with its icon, under the Topics heading.
    const grid = within(await screen.findByRole('list', { name: 'Topics' }))
    expect(screen.getByRole('heading', { name: 'Explore what matters to you.' })).toBeTruthy()
    expect(screen.getByTestId('discover-purpose').textContent).toBe('Find inspiration, knowledge and new possibilities.')
    expect(screen.getByPlaceholderText('Find a topic.')).toBeTruthy()
    expect(screen.queryAllByTestId('post')).toHaveLength(0)
    expect(grid.getAllByTestId('topic-card').every((c) => c.querySelector('svg'))).toBe(true)
    fireEvent.click(grid.getByRole('button', { name: 'Food & cooking' }))
    expect(await screen.findByText('A recipe')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Latest in Food & cooking' })).toBeTruthy()
    expect(screen.queryByText('A budget tip')).toBeNull()
    expect(screen.getAllByTestId('discover-reason').map((r) => r.textContent?.trim())).toEqual(['In Food & cooking, the topic you chose'])
    expect(screen.queryAllByTestId('person-row')).toHaveLength(0)
    expect(screen.getByRole('link', { name: 'People into Food & cooking' }).getAttribute('href')).toBe('/app/discover?face=creators&interest=food')
    await waitFor(() => expect(fake.searchNotes).toEqual([{ surface: 'focus', hadResults: true, topic: 'food' }]))
    cleanup()
    // The topic is kept in the URL; an empty topic says so and points to Home.
    renderApp('/app/discover?face=content&topic=travel', fake.api)
    expect(await screen.findByRole('heading', { name: 'Nothing new in Travel' })).toBeTruthy()
    expect(screen.getByText(/Posts from people you follow are on Home/)).toBeTruthy()
    // All topics goes back to the grid.
    fireEvent.click(screen.getByRole('button', { name: 'All topics' }))
    expect(await screen.findByRole('list', { name: 'Topics' })).toBeTruthy()
  })

  it('Topics has loading, error (with Try again) and not-available states', async () => {
    const fake = fakeApi()
    const real = fake.api.topics
    let fail = true
    fake.api.topics = async () => {
      if (fail) throw new AppApiError('network')
      return real()
    }
    renderApp('/app/discover?face=content', fake.api)
    const error = within(await screen.findByTestId('discover-error'))
    fail = false
    fireEvent.click(error.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('list', { name: 'Topics' })).toBeTruthy()
    cleanup()
    fake.api.topics = async () => null
    renderApp('/app/discover?face=content', fake.api)
    expect(await screen.findByText("Topics aren't available yet.")).toBeTruthy()
  })

  it('a search shows the open tab only: posts on For you, people on People, matching topics on Topics; switching tabs keeps it', async () => {
    const fake = fakeApi('me', { creators: 4 })
    fake.postTopics.set(fake.seedPost('c2', 'Weekend travel on a budget'), 'travel')
    fake.postTopics.set(fake.seedPost('c3', 'Lisbon in three days'), 'travel')
    fake.postTopics.set(fake.seedPost('c4', 'A travel mug review'), 'tech')
    renderApp('/app/discover', fake.api)
    fireEvent.change(await screen.findByLabelText('Search people, posts and topics'), { target: { value: 'travel' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    const tabs = within(screen.getByRole('tablist', { name: 'Discover views' }))
    // For you: posts only, by their words or their topic.
    const posts = within(await screen.findByRole('region', { name: 'Posts' }))
    await posts.findByText('Lisbon in three days')
    expect(posts.getByText('Weekend travel on a budget')).toBeTruthy()
    expect(posts.getByText('A travel mug review')).toBeTruthy()
    expect(tabs.getByRole('tab', { name: 'For you' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.queryByRole('region', { name: 'Topics' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'People' })).toBeNull()
    expect(screen.queryAllByTestId('person-row')).toHaveLength(0)
    // People: people only. No topics and no posts.
    fireEvent.click(tabs.getByRole('tab', { name: 'People' }))
    expect(tabs.getByRole('tab', { name: 'People' }).getAttribute('aria-selected')).toBe('true')
    expect(await screen.findByText('Nothing matches "travel". Try a different name, username or word.')).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Topics' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Travel' })).toBeNull()
    expect(screen.queryAllByTestId('post')).toHaveLength(0)
    expect((screen.getByLabelText('Search people, posts and topics') as HTMLInputElement).value).toBe('travel')
    // Topics: the words filter the topic grid (SP-UX-003).
    fireEvent.click(tabs.getByRole('tab', { name: 'Topics' }))
    const topics = within(await screen.findByRole('list', { name: 'Topics' }))
    expect(topics.getAllByRole('button').map((b) => b.textContent)).toEqual(['Travel'])
    expect(screen.queryAllByTestId('post')).toHaveLength(0)
    expect(screen.queryAllByTestId('person-row')).toHaveLength(0)
    // Choosing the topic opens it, with its posts only (not the Tech post that mentions travel), and the search ends.
    fireEvent.click(topics.getByRole('button', { name: 'Travel' }))
    expect(await screen.findByRole('heading', { name: 'Latest in Travel' })).toBeTruthy()
    expect((screen.getByLabelText('Search people, posts and topics') as HTMLInputElement).value).toBe('')
    await screen.findByText('Lisbon in three days')
    expect(screen.getByText('Weekend travel on a budget')).toBeTruthy()
    expect(screen.queryByText('A travel mug review')).toBeNull()
    // Clearing a search returns to the same tab.
    fireEvent.change(screen.getByLabelText('Search people, posts and topics'), { target: { value: 'Creator 2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    fireEvent.click(tabs.getByRole('tab', { name: 'People' }))
    expect(await within(await screen.findByRole('region', { name: 'People' })).findByRole('link', { name: 'Creator 2' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    expect((await screen.findByRole('tab', { name: 'People' })).getAttribute('aria-selected')).toBe('true')
    expect(await screen.findByTestId('people')).toBeTruthy()
  })

  it("searching a topic's words finds its eligible posts, whatever words they use (cook, food and cooking, cooking tips, travelling)", async () => {
    const fake = fakeApi('me', { creators: 3 })
    fake.postTopics.set(fake.seedPost('c1', 'Sunday roast, step by step'), 'food')
    fake.postTopics.set(fake.seedPost('c2', 'Ten days in Japan'), 'travel')
    fake.seedPost('c3', 'No topic here, about nothing')
    renderApp('/app/discover', fake.api)
    const box = await screen.findByLabelText('Search people, posts and topics')
    for (const [words, found, missing] of [
      ['cook', 'Sunday roast, step by step', 'Ten days in Japan'],
      ['food and cooking', 'Sunday roast, step by step', 'Ten days in Japan'],
      ['Food & cooking', 'Sunday roast, step by step', 'Ten days in Japan'],
      ['cooking tips', 'Sunday roast, step by step', 'Ten days in Japan'],
      ['travelling', 'Ten days in Japan', 'Sunday roast, step by step'],
    ] as const) {
      fireEvent.change(box, { target: { value: words } })
      fireEvent.click(screen.getByRole('button', { name: 'Search' }))
      const posts = within(await screen.findByRole('region', { name: 'Posts' }))
      expect(await posts.findByText(found)).toBeTruthy()
      expect(posts.queryByText(missing)).toBeNull()
      expect(posts.queryByText('No topic here, about nothing')).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    }
    // Nothing matches: For you says so and offers People; Topics offers posts.
    fireEvent.change(box, { target: { value: 'zzz' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    expect(await screen.findByText('No posts match "zzz". Try another word, or search People.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Search people' }))
    expect(await screen.findByText('Nothing matches "zzz". Try a different name, username or word.')).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: 'Topics' }))
    expect(await screen.findByText('No topic matches "zzz". Try another word.')).toBeTruthy()
  })

  it('switching Discover tabs keeps the header, search and tabs in place, changes only the results, and keeps the tab in the URL', async () => {
    const fake = fakeApi()
    renderApp('/app/discover', fake.api)
    const tabs = within(await screen.findByRole('tablist', { name: 'Discover views' }))
    const search = screen.getByLabelText('Search people, posts and topics')
    fireEvent.click(tabs.getByRole('tab', { name: 'People' }))
    expect(tabs.getByRole('tab', { name: 'People' }).getAttribute('aria-selected')).toBe('true')
    expect(await screen.findAllByTestId('person-row')).not.toHaveLength(0)
    expect(screen.getByLabelText('Search people, posts and topics')).toBe(search)
    expect(screen.getByRole('heading', { name: 'Discover' })).toBeTruthy()
    // Arrow keys move between tabs.
    fireEvent.keyDown(tabs.getByRole('tab', { name: 'People' }), { key: 'ArrowRight' })
    expect(tabs.getByRole('tab', { name: 'Topics' }).getAttribute('aria-selected')).toBe('true')
    expect(await screen.findByRole('list', { name: 'Topics' })).toBeTruthy()
    expect(screen.getByLabelText('Search people, posts and topics')).toBe(search)
  })

  it('Share copies the post link where there is no share sheet, and records the share', async () => {
    const fake = fakeApi()
    const id = fake.seedPost('c1', 'Pass this on')
    const writeText = vi.fn(async () => undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    renderApp(`/app/post/${id}`, fake.api)
    fireEvent.click(await screen.findByRole('button', { name: 'Share' }))
    // No device share sheet here: "Share outside Splitpost" copies the link instead.
    fireEvent.click(await screen.findByRole('button', { name: /^Share outside Splitpost/ }))
    expect(await screen.findByText('Link copied')).toBeTruthy()
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/p/${id}?r=0123456789abcdef`))
    await waitFor(() => expect(fake.shares).toEqual([{ id, channel: 'copy_link' }]))
  })
})

describe('progressive Discovery (SP-UX-001 UX-11): tiers, reasons and creators to discover', () => {
  const tiered = async (fake: ReturnType<typeof fakeApi>, rows: Array<[string, string, string, 1 | 2, string]>) => {
    const out: TieredPost[] = []
    for (const [author, body, topic, tier, reason] of rows) {
      const id = fake.seedPost(author, body)
      fake.postTopics.set(id, topic)
      out.push({ ...(await fake.api.post(id))!, tier, reason })
    }
    return out
  }

  it('SP-UX-002 M6: with discover_affinity on, the grid keeps the server’s order (exploration at 7, 14, …) with no tier divider; off, the tiers as before', async () => {
    const fake = fakeApi()
    fake.setDetails('me', { topics: ['money'] })
    const rows: [string, string, string, 1 | 2, string][] = []
    for (let i = 1; i <= 15; i++) {
      const exploring = i === 7 || i === 14
      rows.push([`c${(i % 5) + 2}`, exploring ? `Exploration ${i}` : `Interest ${i}`, exploring ? 'food' : 'money', exploring ? 2 : 1, exploring ? 'New on Splitpost, outside your interests: Food & cooking' : 'Because you’re interested in Money & business'])
    }
    fake.ux.feed = await tiered(fake, rows)
    const order = () => screen.getAllByTestId('discover-post').map((item) => (item.textContent?.match(/(Exploration|Interest) \d+/) ?? [''])[0])
    const settings = { available: true, personalised: true, learningResetAt: null, learnedTopics: [] }
    fake.api.discoverSettings = async () => settings
    renderApp('/app/discover', fake.api)
    await screen.findByText('Interest 1')
    expect(order()).toEqual(rows.map((r) => r[1]))
    expect(order()[6]).toBe('Exploration 7')
    expect(order()[13]).toBe('Exploration 14')
    expect(screen.getAllByTestId('discover-posts')).toHaveLength(1)
    expect(screen.queryByTestId('for-you-outside')).toBeNull()
    cleanup()
    // Switched off (available false): tier 1 first, then tier 2 under its divider, as before.
    fake.api.discoverSettings = async () => ({ ...settings, available: false })
    renderApp('/app/discover', fake.api)
    await screen.findByText('Interest 1')
    const outside = within(await screen.findByTestId('for-you-outside'))
    expect(outside.getAllByTestId('discover-post')).toHaveLength(2)
    expect(order()).toEqual([...rows.filter((r) => r[3] === 1), ...rows.filter((r) => r[3] === 2)].map((r) => r[1]))
  })

  it('shows tier 1, then tier 2 under the labelled divider, the server’s reason with every post, as post cards and nothing else', async () => {
    const fake = fakeApi()
    fake.setDetails('me', { topics: ['money'] })
    fake.setDetails('c5', { topics: ['money'] })
    fake.follows.add(fake.key('me', 'c1'))
    fake.ux.feed = await tiered(fake, [
      ['c2', 'Budget basics', 'money', 1, 'Because you’re interested in Money & business'],
      ['c3', 'A quick dal', 'food', 2, 'New on Splitpost, outside your interests: Food & cooking'],
      ['c4', 'Trail notes', 'travel', 2, 'New on Splitpost, outside your interests: Travel'],
    ])
    const legacy = vi.spyOn(fake.api, 'discoverPosts')
    renderApp('/app/discover', fake.api)
    await screen.findByText('Budget basics')
    // SP-UX-003: For you shows the post cards Home uses, each under the server's reason.
    expect(screen.getAllByTestId('discover-post').map((t) => t.dataset.reason)).toEqual([
      'Because you’re interested in Money & business',
      'New on Splitpost, outside your interests: Food & cooking',
      'New on Splitpost, outside your interests: Travel',
    ])
    expect(screen.getAllByTestId('discover-post').every((item) => within(item).queryByTestId('post'))).toBe(true)
    expect(screen.queryByTestId('discover-tile')).toBeNull()
    // Tier 2 sits under its labelled divider, after tier 1.
    const outside = within(screen.getByTestId('for-you-outside'))
    expect(outside.getByRole('heading', { name: 'New on Splitpost, outside your interests' })).toBeTruthy()
    expect(outside.getAllByTestId('discover-post').map((p) => (p.textContent?.includes('A quick dal') ? 'dal' : p.textContent?.includes('Trail notes') ? 'trail' : '?'))).toEqual(['dal', 'trail'])
    expect(outside.queryByText('Budget basics')).toBeNull()
    // Fewer than 6 posts: still no creators rail (SP-UX-003; people are on People).
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30))
    })
    expect(screen.queryByTestId('for-you-creators')).toBeNull()
    expect(screen.queryAllByTestId('person-row')).toHaveLength(0)
    // The progressive feed replaces the old one; nothing reads popularity.
    expect(legacy).not.toHaveBeenCalled()
  })

  it('a member with only tier 2 sees it under the label, and no people section', async () => {
    const fake = fakeApi()
    fake.setDetails('me', { topics: ['money'] })
    fake.ux.feed = await tiered(
      fake,
      ['c2', 'c3', 'c4', 'c5', 'c6', 'c7'].map((c, i) => [c, `Post ${i + 1}`, 'food', 2, 'New on Splitpost, outside your interests: Food & cooking'] as [string, string, string, 2, string]),
    )
    fake.ux.reason = 'outside_interests_only'
    renderApp('/app/discover', fake.api)
    await screen.findByText('Post 1')
    expect(screen.getByRole('heading', { name: 'New on Splitpost, outside your interests' })).toBeTruthy()
    expect(screen.getAllByTestId('discover-post')).toHaveLength(6)
    expect(screen.queryByTestId('for-you-empty')).toBeNull()
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30))
    })
    expect(screen.queryByTestId('for-you-creators')).toBeNull()
  })

  it.each([
    ['follows_everyone', 'You follow everyone on Splitpost so far. Their posts are in Home.'],
    ['no_recent_posts', 'Nobody you don’t follow has posted in the last 30 days.'],
    // Only a database before D7 (20270118100000) answers no_topics; the words stay for it.
    ['no_topics', 'New posts haven’t been given a topic yet.'],
  ] as const)('an empty For you gives the server’s reason: %s', async (reason, text) => {
    const fake = fakeApi()
    fake.ux.feed = []
    fake.ux.reason = reason
    if (reason === 'follows_everyone') for (let i = 1; i <= 11; i++) fake.follows.add(fake.key('me', `c${i}`))
    renderApp('/app/discover', fake.api)
    const empty = await screen.findByTestId('for-you-empty')
    expect(empty.getAttribute('data-reason')).toBe(reason)
    expect(within(empty).getByText(text)).toBeTruthy()
    if (reason === 'follows_everyone') expect(within(empty).getByRole('link', { name: 'Go to Home' }).getAttribute('href')).toBe('/app')
    // No creators rail under an empty For you either (SP-UX-003).
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30))
    })
    expect(screen.queryByTestId('for-you-creators')).toBeNull()
  })

  it('falls back to today’s For you when the progressive functions are not there yet', async () => {
    const fake = fakeApi()
    fake.postTopics.set(fake.seedPost('c1', 'A budget tip'), 'money')
    renderApp('/app/discover', fake.api)
    expect(await screen.findByText('A budget tip')).toBeTruthy()
    expect(fake.ux.feedCalls).toBeGreaterThan(0)
    expect(screen.queryByTestId('for-you-outside')).toBeNull()
    expect(screen.queryByTestId('for-you-creators')).toBeNull()
  })

  it('the composer says once, quietly, why a topic helps (SP-UX-003: no second prompt)', async () => {
    const fake = fakeApi()
    renderApp('/app/new', fake.api)
    const picker = await screen.findByRole('group', { name: 'What is your post about?' })
    expect(within(picker).getAllByText('Help the right people discover your post.')).toHaveLength(1)
    expect(screen.queryByTestId('topic-prompt')).toBeNull()
    await pickTopic('Food & cooking')
    expect(screen.queryByTestId('topic-prompt')).toBeNull()
  })
})

describe('creator post labels (Wave 2, 20270117000000)', () => {
  const options = (): PostLabelOptions => ({
    subjects: [
      { id: 'int.food', label: 'Food & cooking', legacySlug: 'food', sensitivity: 'standard' },
      { id: 'int.money', label: 'Money & business', legacySlug: 'money', sensitivity: 'standard' },
      { id: 'int.tech', label: 'Tech', legacySlug: 'tech', sensitivity: 'standard' },
      { id: 'int.music', label: 'Music', legacySlug: 'music', sensitivity: 'standard' },
      { id: 'int.travel', label: 'Travel', legacySlug: 'travel', sensitivity: 'standard' },
      { id: 'int.books', label: 'Books & writing', legacySlug: 'books', sensitivity: 'standard' },
      { id: 'int.career', label: 'Career', legacySlug: null, sensitivity: 'standard' },
      { id: 'int.relationships', label: 'Relationships', legacySlug: null, sensitivity: 'elevated' },
    ],
    topics: [
      { id: 'top.interviews', label: 'Interviews', subject: 'int.career', sensitivity: 'standard' },
      { id: 'top.leadership', label: 'Leadership', subject: 'int.career', sensitivity: 'standard' },
      { id: 'top.career_growth', label: 'Career growth', subject: 'int.career', sensitivity: 'standard' },
    ],
    purposes: [
      { id: 'pur.teach', label: 'Teaches something', description: null },
      { id: 'pur.story', label: 'Tells a story', description: null },
    ],
    suggested: { subjects: ['int.career'], topics: ['top.leadership'], purposes: ['pur.story'] },
  })
  const sheet = async () => within(await screen.findByRole('dialog', { name: 'Choose a topic' }))
  const openSheet = async () => {
    fireEvent.click(await screen.findByRole('button', { name: /^Choose a topic/ }))
    return sheet()
  }
  const tiles = (s: ReturnType<typeof within>, region: string) =>
    within(s.getByRole('region', { name: region })).getAllByRole('button').map((b) => b.textContent)

  it('the topic section uses Topic wording: the heading, the field, the helper line and What are you sharing?', async () => {
    const fake = fakeApi()
    fake.labels.options = options()
    renderApp('/app/new', fake.api)
    const picker = within(await screen.findByRole('group', { name: 'What is your post about?' }))
    expect(picker.getByText('Choose a topic', { selector: 'p' })).toBeTruthy()
    expect(picker.getByText('Help the right people discover your post.')).toBeTruthy()
    expect(picker.getByRole('group', { name: 'What are you sharing?' })).toBeTruthy()
    // Tags appear once a topic with specific topics under it is chosen.
    expect(picker.queryByRole('group', { name: /Add tags/ })).toBeNull()
    const text = document.body.textContent ?? ''
    for (const old of ['Subject', 'More subjects', 'Add detail', 'This post mainly']) expect(text).not.toContain(old)
  })

  it('the sheet: Your topics first (never preselected), then every topic with its icon; search filters them', async () => {
    const fake = fakeApi()
    fake.labels.options = options()
    renderApp('/app/new', fake.api)
    await screen.findByRole('group', { name: 'What is your post about?' })
    const s = await openSheet()
    await waitFor(() => expect(tiles(s, 'Your topics')).toEqual(['Career']))
    expect(tiles(s, 'All topics')).toEqual(['Food & cooking', 'Money & business', 'Tech', 'Music', 'Travel', 'Books & writing', 'Career', 'Relationships'])
    expect(s.queryAllByRole('button', { pressed: true })).toEqual([])
    expect(within(s.getByRole('region', { name: 'All topics' })).getAllByRole('button')[0].querySelector('svg')).toBeTruthy()
    fireEvent.change(s.getByRole('searchbox', { name: 'Search topics' }), { target: { value: 'boo' } })
    expect(tiles(s, 'All topics')).toEqual(['Books & writing'])
    // While searching, only the matches show.
    expect(s.queryByRole('region', { name: 'Your topics' })).toBeNull()
    fireEvent.change(s.getByRole('searchbox', { name: 'Search topics' }), { target: { value: 'TRAV' } })
    expect(tiles(s, 'All topics')).toEqual(['Travel'])
    fireEvent.change(s.getByRole('searchbox', { name: 'Search topics' }), { target: { value: 'zzz' } })
    expect(s.getByText(/No topics match/)).toBeTruthy()
    // Done closes it and nothing was chosen.
    fireEvent.click(s.getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('dialog', { name: 'Choose a topic' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Choose a topic' })).toBeTruthy()
  })

  it('SP-UX-002 v1.3 journey 7: on Create (ux13_three_topics) three topics from two categories are saved with the post', async () => {
    const fake = fakeApi('me', { photos: true })
    fake.onb.features = { ...fake.onb.features, ux13ThreeTopics: true }
    fake.labels.options = {
      ...options(),
      topics: [
        { id: 'top.recipes', label: 'Home cooking & recipes', subject: 'int.food', sensitivity: 'standard' },
        { id: 'top.ai', label: 'AI', subject: 'int.tech', sensitivity: 'standard' },
        { id: 'top.gadgets', label: 'Gadgets', subject: 'int.tech', sensitivity: 'standard' },
      ],
    }
    const saved: PostLabels[] = []
    const base = fake.api.setPostLabels!
    fake.api.setPostLabels = async (id, l, max) => {
      saved.push(l)
      return l.topics.length > 2 ? l : base(id, l, max)
    }
    renderApp('/app/new', fake.api)
    fireEvent.change(await screen.findByLabelText('Post text'), { target: { value: 'Three topics, two categories' } })
    const add = async (q: string, label: RegExp) => {
      if (!screen.queryByTestId('topic-options')) fireEvent.click(await screen.findByRole('button', { name: '+ Add topic' }))
      fireEvent.change(screen.getByPlaceholderText(/Find a topic/), { target: { value: q } })
      fireEvent.click(within(screen.getByTestId('topic-options')).getByRole('button', { name: label }))
    }
    await add('AI', /^AI/)
    await add('Home', /^Home cooking/)
    await add('Gad', /^Gadgets/)
    expect(within(screen.getByTestId('post-topics')).getByText('3 of 3')).toBeTruthy()
    await attachPhoto()
    fireEvent.click(within(screen.getByTestId('composer-bar')).getByRole('button', { name: 'Publish' }))
    await waitFor(() => expect(saved.length).toBe(1))
    expect(saved[0]).toEqual({ subject: 'int.tech', topics: ['top.ai', 'top.recipes', 'top.gadgets'], purpose: null })
    expect([...fake.postTopics.values()]).toEqual(['tech'])
  })

  it('a topic on its own (one without a legacy topic) is enough; tags up to two and a purpose are optional', async () => {
    const fake = fakeApi('me', { photos: true })
    fake.labels.options = options()
    renderApp('/app/new', fake.api)
    fireEvent.change(await screen.findByLabelText('Write a post'), { target: { value: 'What I learned in my first year as a manager' } })
    await pickTopic('Career')
    // Choosing returns to the composer, with the topic in the field.
    expect(screen.queryByRole('dialog', { name: 'Choose a topic' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Choose a topic, Career chosen' })).toBeTruthy()
    const tags = within(screen.getByRole('group', { name: 'Add tags (optional)' }))
    fireEvent.click(tags.getByRole('button', { name: 'Add a tag' }))
    const offered = within(screen.getByTestId('tag-options'))
    // Specific topics under Career only (the creator's own first): no free text.
    expect(offered.getAllByRole('button').map((b) => b.textContent)).toEqual(['Leadership', 'Interviews', 'Career growth'])
    expect(tags.queryByRole('textbox')).toBeNull()
    fireEvent.click(offered.getByRole('button', { name: 'Leadership' }))
    fireEvent.click(within(screen.getByTestId('tag-options')).getByRole('button', { name: 'Interviews' }))
    // Two is the limit: no more are offered.
    expect(screen.queryByTestId('tag-options')).toBeNull()
    expect(tags.queryByRole('button', { name: 'Add a tag' })).toBeNull()
    expect(tags.getAllByTestId('tag-chip').map((c) => c.textContent)).toEqual(['Leadership', 'Interviews'])
    const purpose = within(screen.getByRole('group', { name: 'What are you sharing?' }))
    expect(purpose.getAllByRole('button').map((b) => b.textContent)).toEqual(['Tells a story', 'Teaches something'])
    fireEvent.click(purpose.getByRole('button', { name: 'Teaches something' }))
    expect(purpose.getByRole('button', { name: 'Teaches something' }).getAttribute('aria-pressed')).toBe('true')
    await attachPhoto()
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    await waitFor(() => expect(fake.labels.calls.length).toBe(1))
    expect(fake.labels.calls[0].labels).toEqual({ subject: 'int.career', topics: ['top.leadership', 'top.interviews'], purpose: 'pur.teach' })
    // No legacy topic for Career: posts.topic is left alone.
    expect(fake.postTopics.size).toBe(0)
  })

  it('tags are removable chips, and choosing another topic drops tags that are not under it', async () => {
    const fake = fakeApi('me', { photos: true })
    fake.labels.options = options()
    renderApp('/app/new', fake.api)
    fireEvent.change(await screen.findByLabelText('Write a post'), { target: { value: 'Interview day' } })
    await pickTopic('Career')
    const tags = within(screen.getByRole('group', { name: 'Add tags (optional)' }))
    fireEvent.click(tags.getByRole('button', { name: 'Add a tag' }))
    fireEvent.click(within(screen.getByTestId('tag-options')).getByRole('button', { name: 'Interviews' }))
    fireEvent.click(within(screen.getByTestId('tag-options')).getByRole('button', { name: 'Career growth' }))
    fireEvent.click(tags.getByRole('button', { name: 'Remove tag Interviews' }))
    expect(tags.getAllByTestId('tag-chip').map((c) => c.textContent)).toEqual(['Career growth'])
    // Removed tags are offered again.
    fireEvent.click(tags.getByRole('button', { name: 'Add a tag' }))
    expect(within(screen.getByTestId('tag-options')).getByRole('button', { name: 'Interviews' })).toBeTruthy()
    fireEvent.click(within(screen.getByRole('group', { name: 'What are you sharing?' })).getByRole('button', { name: 'Tells a story' }))
    await pickTopic('Food & cooking')
    // Food has no specific topics here: the tags go, the purpose stays.
    expect(screen.queryByRole('group', { name: 'Add tags (optional)' })).toBeNull()
    await attachPhoto()
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    await waitFor(() => expect(fake.labels.calls.length).toBe(1))
    expect([...fake.postTopics.values()]).toEqual(['food'])
    expect(fake.labels.calls[0].labels).toEqual({ subject: 'int.food', topics: [], purpose: 'pur.story' })
  })

  it('a topic with a legacy topic sets the topic first, then the label', async () => {
    const fake = fakeApi('me', { photos: true })
    fake.labels.options = options()
    renderApp('/app/new', fake.api)
    fireEvent.change(await screen.findByLabelText('Write a post'), { target: { value: 'Sunday soup' } })
    await pickTopic('Food & cooking')
    await attachPhoto()
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    await waitFor(() => expect(fake.labels.calls.length).toBe(1))
    expect([...fake.postTopics.values()]).toEqual(['food'])
    expect(fake.labels.calls[0].labels).toEqual({ subject: 'int.food', topics: [], purpose: null })
  })

  it("before the migration the sheet offers the legacy topics, with the creator's own first, and posts without labels", async () => {
    const fake = fakeApi('me', { photos: true })
    fake.onb.setup = { postingTopics: ['travel'], posts: 0, followers: 0, joinedThroughMyLink: 0 }
    renderApp('/app/new', fake.api)
    const picker = within(await screen.findByRole('group', { name: 'What is your post about?' }))
    // No tags or purpose without the labels.
    expect(picker.queryByRole('group', { name: 'What are you sharing?' })).toBeNull()
    const s = await openSheet()
    await waitFor(() => expect(tiles(s, 'Your topics')).toEqual(['Travel']))
    expect(tiles(s, 'All topics')[0]).toBe('Food & cooking')
    expect(s.queryByRole('button', { pressed: true })).toBeNull()
    fireEvent.click(s.getByRole('button', { name: 'Done' }))
    fireEvent.change(screen.getByLabelText('Write a post'), { target: { value: 'Off to Lisbon' } })
    fireEvent.click(await screen.findByRole('button', { name: 'Choose a topic' }))
    fireEvent.click(within((await sheet()).getByRole('region', { name: 'Your topics' })).getByRole('button', { name: 'Travel' }))
    expect(screen.getByRole('button', { name: 'Choose a topic, Travel chosen' })).toBeTruthy()
    await attachPhoto()
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    await waitFor(() => expect([...fake.postTopics.values()]).toEqual(['travel']))
    expect(fake.labels.calls).toEqual([])
  })

  it("the editor starts from the post's own labels and sends only a change", async () => {
    const fake = fakeApi()
    fake.labels.options = options()
    const id = fake.seedPost('me', 'Interview tips')
    fake.labels.byPost.set(id, { subject: 'int.career', topics: ['top.interviews'], purpose: null })
    renderApp(`/app/post/${id}`, fake.api)
    fireEvent.click(await screen.findByRole('button', { name: 'More options for your post' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Edit post' }))
    const editor = within(screen.getByTestId('post-editor'))
    await waitFor(() => expect(editor.getByRole('button', { name: 'Choose a topic, Career chosen' })).toBeTruthy())
    await waitFor(() => expect(editor.getAllByTestId('tag-chip').map((c) => c.textContent)).toEqual(['Interviews']))
    fireEvent.click(editor.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(screen.queryByTestId('post-editor')).toBeNull())
    expect(fake.labels.calls).toEqual([])
    fireEvent.click(await screen.findByRole('button', { name: 'More options for your post' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Edit post' }))
    const again = within(screen.getByTestId('post-editor'))
    await waitFor(() => expect(again.getByRole('button', { name: 'Choose a topic, Career chosen' })).toBeTruthy())
    // Tapping the chosen topic in the sheet clears it.
    fireEvent.click(again.getByRole('button', { name: 'Choose a topic, Career chosen' }))
    const s = await sheet()
    const all = within(s.getByRole('region', { name: 'All topics' }))
    expect(all.getByRole('button', { name: 'Career' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(all.getByRole('button', { name: 'Career' }))
    fireEvent.click(s.getByRole('button', { name: 'Done' }))
    fireEvent.click(again.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(fake.labels.calls.length).toBe(1))
    expect(fake.labels.calls[0]).toEqual({ id, labels: { subject: null, topics: [], purpose: null } })
  })
})

describe('previews and search measurement (20261204000000)', () => {
  it('a search is counted once (with results, matched topic) and opening a result is counted; nothing else is sent', async () => {
    const fake = fakeApi()
    fake.postTopics.set(fake.seedPost('c2', 'Weekend travel on a budget'), 'travel')
    renderApp('/app/discover', fake.api)
    fireEvent.change(await screen.findByLabelText('Search people, posts and topics'), { target: { value: 'travel' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    await screen.findByRole('region', { name: 'Posts' })
    await waitFor(() => expect(fake.searchNotes).toEqual([{ surface: 'search', hadResults: true, topic: 'travel' }]))
    fireEvent.click(within(screen.getByRole('region', { name: 'Posts' })).getAllByRole('link')[0])
    await waitFor(() => expect(fake.searchNotes[1]).toEqual({ surface: 'search', selected: true, topic: 'travel' }))
    expect(JSON.stringify(fake.searchNotes)).not.toMatch(/Weekend|me\b/)
  })

  it('a follow from search results records "search" as its source', async () => {
    const fake = fakeApi()
    renderApp('/app/discover?face=creators', fake.api)
    fireEvent.change(await screen.findByLabelText('Search people, posts and topics'), { target: { value: 'Creator 4' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    fireEvent.click(await within(await screen.findByRole('region', { name: 'People' })).findByRole('button', { name: 'Follow Creator 4' }))
    await waitFor(() => expect(fake.followSources.get(fake.key('me', 'c4'))).toBe('search'))
  })

  it("a shared link is the public preview with the sharer's referral link", async () => {
    const fake = fakeApi()
    const id = fake.seedPost('c1', 'Pass this on')
    const writeText = vi.fn(async () => undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    renderApp(`/app/post/${id}`, fake.api)
    fireEvent.click(await screen.findByRole('button', { name: 'Share' }))
    fireEvent.click(await screen.findByRole('button', { name: /^Copy link/ }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/p/${id}?r=0123456789abcdef`))
  })

  it('BL-006: public previews are on by default, explained in Settings, and switched off at once (and on again)', async () => {
    const fake = fakeApi()
    renderApp('/app/settings/privacy', fake.api)
    const setting = within(await screen.findByTestId('public-previews-setting'))
    const box = setting.getByRole('checkbox', { name: 'Allow public previews of my posts' }) as HTMLInputElement
    expect(box.checked).toBe(true)
    expect(setting.getByText(/Public previews are on unless you switch them off/)).toBeTruthy()
    expect(setting.getByText(/They never see photos or videos, comments, likes or anything about other members/)).toBeTruthy()
    expect(setting.getByText(/deleted, hidden by moderation or under review are never shown/)).toBeTruthy()
    expect(setting.getByText(/only when the pilot opens to the public/)).toBeTruthy()
    expect(setting.getByText('On: shared links to your posts show a public preview.')).toBeTruthy()
    fireEvent.click(box)
    await waitFor(() => expect(fake.previews.allowed).toBe(false))
    expect(await setting.findByText('Off: only members can open links to your posts.')).toBeTruthy()
    fireEvent.click(box)
    await waitFor(() => expect(fake.previews.allowed).toBe(true))
  })

  it('sharing your own post with previews switched off says only members can open the link, and where to switch them on; with the default, no warning', async () => {
    const fake = fakeApi()
    const id = fake.seedPost('me', 'My own thoughts')
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn(async () => undefined) }, configurable: true })
    renderApp(`/app/post/${id}`, fake.api)
    fireEvent.click(await screen.findByRole('button', { name: 'Share' }))
    fireEvent.click(await screen.findByRole('button', { name: /^Copy link/ }))
    expect(await screen.findByText('Link copied')).toBeTruthy()
    expect(screen.queryByTestId('share-notice')).toBeNull()
    cleanup()
    fake.previews.allowed = false
    renderApp(`/app/post/${id}`, fake.api)
    // Said in the sheet, before sharing.
    fireEvent.click(await screen.findByRole('button', { name: 'Share' }))
    const notice = await screen.findByTestId('share-notice')
    expect(notice.textContent).toMatch(/You switched public previews off, so only members can open this link/)
    expect(within(notice).getByRole('link', { name: 'Privacy, sharing and ads' }).getAttribute('href')).toBe('/app/settings/privacy')
  })

  it('after joining from a preview, Home offers to see the creator they came for (never an automatic follow)', async () => {
    const fake = fakeApi()
    window.localStorage.setItem('splitpost.join_for', JSON.stringify({ username: 'creator_2', displayName: 'Creator 2', at: Date.now() }))
    renderApp('/app', fake.api)
    const prompt = within(await screen.findByTestId('joined-for'))
    expect(prompt.getByRole('link', { name: 'See Creator 2' }).getAttribute('href')).toBe('/app/u/creator_2')
    expect(fake.follows.size).toBe(0)
    fireEvent.click(prompt.getByRole('button', { name: 'Not now' }))
    expect(window.localStorage.getItem('splitpost.join_for')).toBeNull()
  })
})

describe('progression (SP-PRG-001): goals, statuses and simulated earnings', () => {
  const steps = (xs: Array<[string, number, number | null]>) => xs.map(([metric, value, target]) => ({ metric, value, target }))
  const money = (accumulatedCents: number, lockedCents: number, eligibleCents = 0, settledCents = 0, pausedCents = 0) => ({
    accumulatedCents,
    lockedCents,
    eligibleCents,
    settledCents,
    pausedCents,
  })
  const journey = (status: QualificationStatus, s: ReturnType<typeof steps>, qualifiedAt: string | null = null) => ({
    status,
    qualifiedAt,
    goalsSince: '2026-11-26T10:00:00Z',
    steps: s,
  })

  it('with the switch off, My Split shows no goals, and still explains how it works', async () => {
    const fake = fakeApi()
    renderApp('/app/split', fake.api)
    expect(await screen.findByRole('heading', { name: 'How My Split works' })).toBeTruthy()
    expect(screen.queryByTestId('split-progression')).toBeNull()
    const page = screen.getByTestId('split-basic')
    for (const id of ['splitpost-journey', 'journey-goal', 'goal-entitlement', 'split-achievements', 'split-hero', 'goal-action']) expect(within(page).queryAllByTestId(id)).toHaveLength(0)
    expect(within(page).queryByRole('heading', { name: 'Your Splitpost Journey' })).toBeNull()
    // The explanation is never empty (it used to render only while the goals were on).
    expect(within(screen.getByTestId('split-explain')).getByTestId('explain-qualification').textContent).toMatch(/two independent qualifications/)
    // SP-GAM-002: no goal-based next actions on My Split any more (Ways to Earn replaces them).
    expect(screen.queryByTestId('split-next-actions')).toBeNull()
    // The order holds (SP-UX-001 UX-12): qualifying, My Activity, the detailed points, Referrals, then How My Split works.
    const order = [screen.getByTestId('split-qualify'), screen.getByRole('heading', { name: 'Recent activity', level: 2 }), screen.getByTestId('split-points-section'), screen.getByTestId('split-referrals-section'), screen.getByTestId('split-explain')]
    for (let i = 1; i < order.length; i++) expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('Home holds no tour card and no getting started (its only progress is the Score chip); the checklist is under Help', async () => {
    window.localStorage.clear()
    const fake = fakeApi()
    fake.progression.my = {
      enabled: true,
      goodStanding: true,
      creator: journey('in_progress', steps([['original_posts', 0, 20]])),
      consumer: journey('in_progress', steps([['clique_creators', 10, 10], ['meaningful_engagements', 21, 30]])),
      notices: [],
      earnings: { creator: money(0, 0), consumer: money(0, 0) },
    }
    renderApp('/app', fake.api)
    // SP-ACT-001 R1.10: Home holds neither a tour card nor the checklist.
    await screen.findByTestId('home-onboarding')
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30))
    })
    expect(screen.queryByTestId('home-tour-entry')).toBeNull()
    expect(screen.queryByTestId('home-guide')).toBeNull()
    // UX-09: Home keeps exactly one progress element (the Score chip); the goals are in My Split.
    expect(screen.getByTestId('home-onboarding').querySelector('[role="progressbar"]')).toBeNull()
    expect(screen.queryByTestId('guide-journey-consumer')).toBeNull()
    cleanup()
    renderApp('/app/help', fake.api)
    const guide = within(await screen.findByTestId('help-getting-started'))
    expect(guide.getByRole('heading', { name: 'Getting started' })).toBeTruthy()
    // Each step's link is a full 44px target (WCAG 2.5.8), not a 20px line of text. The section shows a loading line
    // before the steps arrive, so wait for the list itself rather than racing it.
    for (const link of within(await guide.findByTestId('getting-started-steps')).getAllByRole('link')) expect(link.className).toMatch(/\binline-flex\b.*\bmin-h-11\b/)
    expect(guide.queryByTestId('guide-journey-consumer')).toBeNull()
    expect(guide.queryByTestId('guide-journey-creator')).toBeNull()
  })

  it('once getting started is done it leaves Home, and the guide stays under Profile, Help & getting started', async () => {
    window.localStorage.clear()
    const fake = fakeApi()
    fake.rewards.points = { recognized: 10, redeemablePending: 0, redeemableApproved: 0, settled: 0, simulatedPointValueCents: 0, simulatedValueCents: 0 }
    fake.setDetails('me', { bio: 'Hello', topics: [] })
    for (const c of ['c1', 'c2', 'c3']) fake.follows.add(fake.key('me', c))
    fake.clique.add(fake.key('me', 'c1'))
    fake.progression.my = {
      enabled: true,
      goodStanding: true,
      creator: journey('in_progress', steps([['original_posts', 0, 20]])),
      consumer: journey('under_review', steps([['clique_creators', 10, 10]])),
      notices: [],
      earnings: { creator: money(0, 0), consumer: money(860, 860) },
    }
    renderApp('/app', fake.api)
    // No post needed: the checklist is complete without publishing, so it leaves Home (goals or not).
    await screen.findAllByTestId('post').catch(() => undefined)
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30))
    })
    expect(screen.queryByTestId('home-guide')).toBeNull()
    cleanup()
    renderApp('/app/help', fake.api)
    const help = within(await screen.findByTestId('help-getting-started'))
    expect(await help.findByText('All done. Well done.')).toBeTruthy()
    expect(help.getByTestId('guide-step-post').getAttribute('data-done')).toBe('false')
    // With the switch off and nothing left to do, Home shows no guidance at all.
    cleanup()
    fake.progression.my = { enabled: false }
    renderApp('/app', fake.api)
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30))
    })
    expect(screen.queryByTestId('home-guide')).toBeNull()
  })

  it('My Split is one page, in order: the total, locked and unlocked, Connection Points, eligibility, then activity and How My Split works, with no goal lists', async () => {
    const fake = fakeApi()
    fake.rewards.points = { recognized: 970, redeemablePending: 0, redeemableApproved: 270, settled: 0, simulatedPointValueCents: 0, simulatedValueCents: 315 }
    fake.progression.my = {
      enabled: true,
      goodStanding: true,
      creator: journey('in_progress', steps([['original_posts', 0, 20]])),
      consumer: journey('in_progress', steps([['clique_creators', 10, 10], ['meaningful_engagements', 12, 30]])),
      notices: [],
      earnings: { creator: money(0, 0), consumer: money(1240, 1240) },
    }
    renderApp('/app/split', fake.api)
    // SP-UX-001 UX-12: points first (no dollar figure in the hero), then eligibility, then the simulated rewards.
    const hero = await screen.findByTestId('split-points-hero')
    expect(hero.textContent).toMatch(/970/)
    expect(hero.textContent).not.toMatch(/\$/)
    const rewards = screen.getByTestId('split-rewards')
    // Creator and supporter kept apart; each group carries its own label (Actual, Simulated).
    expect(within(rewards).getByRole('heading', { level: 2 }).textContent).toBe("What you've earned")
    // SP-UX-001 r2: Actual (nothing paid in the pilot) kept apart from the simulated amounts.
    // Decision 5 (Dec 1): the three named distinctions; the former groups are their sub-rows.
    expect(within(rewards).getByTestId('split-income-actual').querySelector('h3')!.textContent).toBe('Actual incomeActual')
    expect(within(rewards).getByTestId('split-earned-actual').textContent).toBe('Paid to youNothing paid. Nothing is paid out during the pilot.')
    expect(within(rewards).getByTestId('split-income-simulated').querySelector('h3')!.textContent).toBe('Simulated earningsSimulated')
    expect(within(rewards).getByTestId('split-earned-simulated').querySelector('h4')!.textContent).toBe('Accumulated so far')
    expect(within(rewards).getByTestId('split-rewards-consumer').textContent).toBe('Supporter, locked$12.40Supporter, unlocked$0.00Supporter, on hold$0.00')
    expect(within(rewards).getByTestId('split-rewards-creator').textContent).toBe('Creator, locked$0.00Creator, unlocked$0.00Creator, on hold$0.00')
    expect(within(rewards).getByTestId('split-rewards-estimate').textContent).toBe('Reward-eligible points, estimated$3.15')
    const page = screen.getByTestId('split-progression')
    const order = ['split-points-hero', 'split-eligibility-panel', 'split-rewards', 'split-activity-section', 'split-points', 'split-eligibility', 'split-referrals-section', 'split-explain', 'split-disclosure'].map((id) =>
      within(page).getByTestId(id),
    )
    for (let i = 1; i < order.length; i++) expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // SP-GAM-002: the task-based goal lists are gone from My Split.
    for (const id of ['splitpost-journey', 'journey-goal', 'split-next-actions', 'split-achievements']) expect(within(page).queryAllByTestId(id)).toHaveLength(0)
    expect(within(page).queryByRole('heading', { name: 'Your Splitpost Journey' })).toBeNull()
    expect(within(page).getByRole('heading', { name: 'How My Split works' })).toBeTruthy()
    expect(within(page).getByRole('heading', { name: 'Recent activity', level: 2 })).toBeTruthy()
    expect(screen.getByTestId('split-points').textContent).toMatch(/Recognized970Counts your contribution\. Not reward-eligible\.Reward-eligible270/)
    // Each entitlement's status, locked and unlocked amounts, apart.
    expect(screen.getByTestId('entitlement-consumer-status').textContent).toBe('In progress')
    expect(screen.getByTestId('earnings-consumer').textContent).toMatch(/Simulated.*Accumulated\$12\.40Locked\$12\.40Unlocked\$0\.00Settled\$0\.00/)
    expect(screen.getByTestId('earnings-consumer').textContent).toMatch(/Estimated for your reward-eligible points this month: \$3\.15/)
    expect(screen.getByTestId('earnings-creator')).toBeTruthy()
    expect(screen.getByTestId('split-eligibility').textContent).toMatch(
      /Your legitimate allocated rewards remain attributed to you until you qualify, subject to applicable integrity and adjustment rules\. All pilot amounts are simulated\./,
    )
    expect(screen.getByTestId('review-rule').textContent).toMatch(/Nothing unlocks automatically/)
    // No identity blocks, and no combined percentage across all goals (nor any split percentage: legal review safeguard).
    expect(page.textContent).not.toMatch(/Supporter Journey|Creator Journey|Supporter goals|Creator goals|As a supporter|As a creator/)
    expect(page.textContent).not.toMatch(/\d+\s*%/)
    expect(within(page).queryByText(/goals met overall|of all goals/i)).toBeNull()
  })

  it('Your Splitpost Journey groups every goal once under Connect, Create, Contribute and Earn, each tagged with the earnings it counts toward', async () => {
    const fake = fakeApi()
    const all = {
      creator: [['original_posts', 20, 20], ['posting_weeks', 1, 3], ['genuine_followers', 40, 100], ['clique_connections', 2, 5], ['returning_supporters', 0, 5]],
      consumer: [['clique_creators', 3, 10], ['meaningful_engagements', 13, 30], ['engaged_creators', 3, 3], ['supporting_weeks', 1, 4], ['external_shares', 1, 5], ['qualified_referrals', 0, 5]],
    } as const
    fake.progression.my = {
      enabled: true,
      goodStanding: true,
      creator: journey('in_progress', steps(all.creator.map((x) => [...x]))),
      consumer: journey('in_progress', steps(all.consumer.map((x) => [...x]))),
      notices: [],
      earnings: { creator: money(0, 0), consumer: money(0, 0) },
    }
    // Not on My Split since SP-GAM-002; the components are kept, so they are checked directly.
    renderJourney(fake.progression.my)
    const journeyEl = await screen.findByTestId('splitpost-journey')
    const metricsIn = (k: string) => within(screen.getByTestId(`journey-${k}`)).queryAllByTestId('journey-goal').map((g) => `${g.getAttribute('data-audience')}:${g.getAttribute('data-metric')}`)
    expect(metricsIn('connect')).toEqual(['consumer:clique_creators', 'creator:genuine_followers', 'creator:clique_connections', 'creator:returning_supporters'])
    expect(metricsIn('create')).toEqual(['creator:original_posts', 'creator:posting_weeks'])
    expect(metricsIn('contribute')).toEqual(['consumer:meaningful_engagements', 'consumer:engaged_creators', 'consumer:supporting_weeks', 'consumer:external_shares', 'consumer:qualified_referrals'])
    expect(metricsIn('earn')).toEqual([])
    const every = within(journeyEl).getAllByTestId('journey-goal')
    expect(every).toHaveLength(11)
    expect(new Set(every.map((g) => g.getAttribute('data-metric'))).size).toBe(11)
    for (const k of ['connect', 'create', 'contribute', 'earn']) expect(within(screen.getByTestId(`journey-${k}`)).getByRole('heading', { level: 3 })).toBeTruthy()
    expect(screen.getByTestId('journey-connect').textContent).toMatch(/^Connect, Build meaningful relationships/)
    expect(screen.getByTestId('journey-create').textContent).toMatch(/^Create, Share something valuable/)
    expect(screen.getByTestId('journey-contribute').textContent).toMatch(/^Contribute, Help others grow/)
    expect(screen.getByTestId('journey-earn').textContent).toMatch(/^Earn, Benefit from the value you help create/)
    // Each goal: description, progress against target, a bar, status and the next action, tagged with its entitlement.
    const clique = every.find((g) => g.getAttribute('data-metric') === 'clique_creators')!
    const c = within(clique)
    expect(c.getByRole('heading', { name: 'Add creators to your Clique' })).toBeTruthy()
    expect(clique.textContent).toMatch(/Creators you keep in your Clique now\. Following someone doesn’t add them/)
    expect(c.getByTestId('goal-progress').textContent).toBe('3 of 10 creators')
    expect(c.getByTestId('goal-status').textContent).toBe('In progress')
    expect(c.getByText('7 more to go')).toBeTruthy()
    expect(c.getByRole('link', { name: 'Choose your Clique' }).getAttribute('href')).toBe('/app/clique')
    expect(c.getByTestId('goal-entitlement').textContent).toBe('Counts toward Supporter earnings')
    expect(clique.querySelector('[style*="width: 30%"]')).toBeTruthy()
    const followers = within(every.find((g) => g.getAttribute('data-metric') === 'genuine_followers')!)
    expect(followers.getByRole('heading', { name: 'Build genuine followers' })).toBeTruthy()
    expect(followers.getByTestId('goal-entitlement').textContent).toBe('Counts toward Creator earnings')
    expect(within(screen.getByTestId('journey-connect')).getByRole('heading', { name: 'Be added to other members’ Cliques' })).toBeTruthy()
    expect(within(screen.getByTestId('journey-connect')).getByRole('heading', { name: 'Build returning active supporters (last 28 days)' })).toBeTruthy()
    expect(within(screen.getByTestId('journey-create')).getByRole('heading', { name: 'Publish eligible original posts' })).toBeTruthy()
    expect(within(screen.getByTestId('journey-create')).getByRole('heading', { name: 'Publish consistently across the required weeks (last 28 days)' })).toBeTruthy()
    // A completed goal stays visible as an achievement, in its category and in the achievements list, with no further action.
    const posts = every.find((g) => g.getAttribute('data-metric') === 'original_posts')!
    expect(posts.getAttribute('data-state')).toBe('achieved')
    expect(within(posts).getByTestId('goal-status').textContent).toBe('Achieved')
    expect(within(posts).queryByRole('link')).toBeNull()
    const achievements = within(screen.getByTestId('split-achievements')).getAllByTestId('achievement').map((a) => a.textContent)
    expect(achievements).toEqual([
      'Support different creators: 3 of 3Counts toward Supporter earnings',
      'Publish eligible original posts: 20 of 20Counts toward Creator earnings',
    ])
    // Recommended next actions: the closest to done first, across both, with the existing links.
    const next = within(screen.getByTestId('split-next-actions')).getAllByTestId('next-action')
    expect(next).toHaveLength(3)
    expect(next[0].textContent).toMatch(/Comment, save or repost thoughtfullyCounts toward Supporter earnings13 of 30\. 17 more times to go\./)
    expect(within(next[0]).getByRole('link', { name: 'Find a post to support' }).getAttribute('href')).toBe('/app/discover')
    // Long action labels wrap instead of pushing the page sideways on a 320px phone.
    for (const link of within(screen.getByTestId('split-next-actions')).getAllByTestId('next-action-link')) expect(link.className).toMatch(/whitespace-normal!.*max-w-full|max-w-full.*whitespace-normal!/)
  })

  it('Earn shows each entitlement on its own: its goals, status and amounts, never one combined figure', async () => {
    const fake = fakeApi()
    fake.progression.my = {
      enabled: true,
      goodStanding: true,
      creator: journey('in_progress', steps([['original_posts', 2, 20], ['genuine_followers', 4, 100]])),
      consumer: journey('in_progress', steps([['clique_creators', 10, 10], ['meaningful_engagements', 12, 30], ['external_shares', 1, 5]])),
      notices: [],
      earnings: { creator: money(0, 0), consumer: money(1240, 1240) },
    }
    renderJourney(fake.progression.my)
    const earn = within(await screen.findByTestId('journey-earn'))
    expect(earn.getByTestId('earn-independence').textContent).toBe(
      'Supporter earnings and creator earnings are independent. Supporter earnings need only the supporter goals, and creator earnings need only the creator goals. Both apply to every member automatically: you never choose one, and you can work toward either, both or neither.',
    )
    expect(earn.getByTestId('entitlement-consumer-status').textContent).toBe('In progress')
    expect(earn.getByTestId('entitlement-consumer-count').textContent).toBe('1 of 3 of its goals met')
    expect(earn.getByTestId('entitlement-consumer-needs').textContent).toBe(
      'Needs only its own goals, in Connect and Contribute: add creators to your clique; comment, save or repost thoughtfully; share posts outside splitpost.',
    )
    expect(earn.getByTestId('entitlement-consumer-line').textContent).toBe('Next: comment, save or repost thoughtfully.')
    expect(earn.getByTestId('entitlement-creator-status').textContent).toBe('In progress')
    expect(earn.getByTestId('entitlement-creator-count').textContent).toBe('0 of 2 of its goals met')
    expect(earn.getByTestId('entitlement-creator-needs').textContent).toMatch(/^Needs only its own goals, in Create and Connect: publish eligible original posts; build genuine followers\.$/)
    expect(earn.getByTestId('review-rule').textContent).toBe(
      'Goals can be met in any order. Meeting all the required goals starts an eligibility review. Nothing unlocks automatically: locked amounts unlock only if the review is approved.',
    )
    expect(earn.getByTestId('earn-allocation').textContent).toMatch(/Creator earnings are your simulated share of the advertising shown with your own posts/)
    expect(earn.getByTestId('earn-allocation').textContent).toMatch(/in the pilot, only qualified referrals are reward eligible/)
    expect(within(earn.getByTestId('entitlement-consumer')).getByText(/Goals in force since November 26, 2026/)).toBeTruthy()
    // Every goal row names the earnings it counts toward, and nothing adds the two entitlements' goals together.
    const tags = screen.getAllByTestId('journey-goal').map((g) => within(g).getByTestId('goal-entitlement').textContent)
    expect(tags.filter((t) => t === 'Counts toward Supporter earnings')).toHaveLength(3)
    expect(tags.filter((t) => t === 'Counts toward Creator earnings')).toHaveLength(2)
    expect(screen.getByTestId('split-progression').textContent).not.toMatch(/1 of 5 goals|of 5 goals met|\d+\s*%/)
  })

  it('a new member with nothing yet sees $0.00 and a plain empty state, never a promise', async () => {
    const fake = fakeApi()
    fake.progression.my = {
      enabled: true,
      goodStanding: true,
      creator: journey('in_progress', steps([['original_posts', 0, 20]])),
      consumer: journey('in_progress', steps([['clique_creators', 0, 10]])),
      notices: [],
      earnings: { creator: money(0, 0), consumer: money(0, 0) },
    }
    renderApp('/app/split', fake.api)
    const rewards = await screen.findByTestId('split-rewards')
    expect(within(rewards).getByTestId('split-rewards-consumer').textContent).toMatch(/Supporter, locked\$0\.00/)
    expect(within(rewards).getByTestId('split-rewards-note').textContent).toMatch(/^Nothing yet\. Your split grows as you post and as you support the creators you value/)
    expect(rewards.textContent).not.toMatch(/guarantee|will earn/i)
    expect(screen.getByTestId('split-sources-empty').textContent).toMatch(/No points yet/)
    expect(screen.getByTestId('points-history-empty').textContent).toMatch(/Nothing here yet/)
    expect(screen.queryByTestId('splitpost-journey')).toBeNull()
    cleanup()
    renderJourney(fake.progression.my)
    expect(within(await screen.findByTestId('journey-connect')).getByRole('link', { name: 'Choose your Clique' }).getAttribute('href')).toBe('/app/clique')
    expect(within(screen.getByTestId('split-achievements')).getByText('Each goal you meet is listed here, and stays.')).toBeTruthy()
  })

  it('How My Split works always explains the rules, whether or not the goals are on, with no percentages', async () => {
    for (const on of [false, true]) {
      const fake = fakeApi()
      if (on)
        fake.progression.my = {
          enabled: true,
          goodStanding: true,
          creator: journey('in_progress', steps([['original_posts', 0, 20]])),
          consumer: journey('in_progress', steps([['clique_creators', 0, 10]])),
          notices: [],
          earnings: { creator: money(0, 0), consumer: money(0, 0) },
        }
      renderApp('/app/split', fake.api)
      const explain = await screen.findByTestId('split-explain')
      expect(within(explain).getByRole('heading', { name: 'How My Split works' })).toBeTruthy()
      const topics = ['recognized', 'points', 'eligible', 'qualification', 'locked', 'unlock', 'simulated'].map((k) => within(explain).getByTestId(`explain-${k}`))
      expect(topics.map((t) => t.querySelector('summary')?.textContent)).toEqual([
        'How your contributions are recognized',
        'What Connection Points are',
        'Which contributions are eligible for rewards allocation',
        'How qualification works',
        'Why earnings may be locked',
        'How locked earnings unlock',
        'Why pilot earnings are simulated',
      ])
      // Every topic has content: it never opens onto nothing.
      for (const t of topics) expect((t.textContent ?? '').length).toBeGreaterThan(80)
      expect(topics[0].textContent).toMatch(/Likes, follows, adding someone to your Clique, viewing ads and activity on your own posts earn no points/)
      expect(topics[1].textContent).toMatch(/Reward-eligible points come only from qualified referrals in the pilot, after a review\. They are used only to calculate a simulated estimate, and nothing can be redeemed/)
      expect(topics[2].textContent).toMatch(/simulated fan rewards pool is shared across approved reward-eligible points/)
      expect(topics[3].textContent).toMatch(/supporter earnings need only the supporter goals, and creator earnings need only the creator goals/)
      expect(topics[3].textContent).toMatch(/Nothing unlocks automatically: locked amounts unlock only if the review is approved/)
      expect(topics[4].textContent).toMatch(/Locked doesn’t mean lost/)
      expect(topics[5].textContent).toMatch(/Nothing unlocks automatically\. Once the eligibility review for those earnings is approved/)
      expect(topics[6].textContent).toMatch(/nothing is collected, held or paid out, and points have no cash value/)
      expect(within(explain).getByTestId('split-terms').textContent).toMatch(/Locked is the label on accumulated simulated earnings until all the goals for those earnings are met and the eligibility review is approved/)
      expect(explain.textContent).not.toMatch(/\d+\s*%/)
      // Opening a topic works.
      fireEvent.click(topics[0].querySelector('summary')!)
      expect((topics[0] as HTMLDetailsElement).open).toBe(true)
      cleanup()
    }
  })

  it('old links to My Goals and My Activity land on the same page', async () => {
    const fake = fakeApi()
    fake.progression.my = {
      enabled: true,
      goodStanding: true,
      creator: journey('in_progress', steps([['original_posts', 0, 20]])),
      consumer: journey('in_progress', steps([['clique_creators', 0, 10]])),
      notices: [],
      earnings: { creator: money(0, 0), consumer: money(0, 0) },
    }
    for (const path of ['/app/split?face=goals', '/app/split?face=activity']) {
      renderApp(path, fake.api)
      expect(await screen.findByTestId('split-earned')).toBeTruthy()
      expect(screen.getByRole('heading', { name: 'Recent activity', level: 2 })).toBeTruthy()
      expect(screen.queryByTestId('splitpost-journey')).toBeNull()
      expect(screen.queryAllByRole('tab')).toHaveLength(0)
      cleanup()
    }
  })

  it('recognition speaks only for a contribution the server recorded, and names the goal it moved', async () => {
    const entry = (over: Partial<PointsEntry>): PointsEntry => ({ id: 9, action: 'save', points: 2, redeemable: false, status: 'recognized', createdAt: new Date().toISOString(), creator: null, postId: 'p1', ...over })
    const progress = {
      enabled: true as const,
      goodStanding: true,
      creator: journey('in_progress', steps([['original_posts', 0, 20]])),
      consumer: journey('in_progress', steps([['meaningful_engagements', 22, 30]])),
      notices: [],
      earnings: { creator: money(0, 0), consumer: money(0, 0) },
    }
    expect(recognitionText(entry({}), progress)).toMatchObject({ title: 'Save recognized', detail: 'It counts toward your supporter goals: 22 of 30.' })
    expect(recognitionText(entry({}), { enabled: false })).toMatchObject({ detail: 'It counts toward your Connection Points.' })
    expect(recognitionText(entry({ status: 'reversal', points: -2 }), progress)).toBeNull()
    expect(recognitionText(entry({ action: 'unknown_action' }), progress)).toBeNull()
    expect(recognitionText(entry({ action: 'qualified_referral', status: 'pending_review' }), progress)).toMatchObject({ title: 'Referral recorded', detail: 'It counts once a quick review is done.' })
    // In the app: a save the server recorded is acknowledged; a save it did not record is not.
    const fake = fakeApi()
    fake.follows.add(fake.key('me', 'c1'))
    fake.seedPost('c1', 'Worth keeping')
    fake.rewards.history = []
    renderApp('/app?face=following', fake.api)
    const card = within(await screen.findByTestId('post'))
    fireEvent.click(await card.findByRole('button', { name: 'Save' }))
    await card.findByRole('button', { name: 'Saved (tap to remove)' })
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByTestId('recognition')).toBeNull()
    fireEvent.click(card.getByRole('button', { name: 'Saved (tap to remove)' }))
    await card.findByRole('button', { name: 'Save' })
    fake.rewards.history = [entry({ id: 10 })]
    fireEvent.click(card.getByRole('button', { name: 'Save' }))
    expect((await screen.findByTestId('recognition')).textContent).toMatch(/Save recognized.*It counts toward your Connection Points/)
  })

  it('a goal met since the member last looked is acknowledged once, wherever they are in the app', async () => {
    const fake = fakeApi()
    const my = (value: number) => ({
      enabled: true as const,
      goodStanding: true,
      creator: journey('in_progress', steps([['original_posts', 0, 20]])),
      consumer: journey('in_progress', steps([['clique_creators', value, 10], ['meaningful_engagements', 12, 30]])),
      notices: [],
      earnings: { creator: money(0, 0), consumer: money(0, 0) },
    })
    window.localStorage.clear()
    fake.progression.my = my(4)
    renderApp('/app/discover', fake.api)
    await screen.findByRole('tablist', { name: 'Discover views' })
    await act(async () => {})
    expect(screen.queryByTestId('recognition')).toBeNull()
    cleanup()
    fake.progression.my = my(10)
    renderApp('/app/discover', fake.api)
    expect((await screen.findByTestId('recognition')).textContent).toMatch(/Goal complete: add creators to your clique.*1 of your 2 supporter goals/)
    cleanup()
    renderApp('/app/discover', fake.api)
    await screen.findByRole('tablist', { name: 'Discover views' })
    await act(async () => {})
    expect(screen.queryByTestId('recognition')).toBeNull()
  })

  it('adding a creator to your Clique says how far the supporter goal has come, from the server', async () => {
    window.localStorage.clear()
    const fake = fakeApi()
    fake.follows.add(fake.key('me', 'c1'))
    const my = (value: number) => ({
      enabled: true as const,
      goodStanding: true,
      creator: journey('in_progress', steps([['original_posts', 0, 20]])),
      consumer: journey('in_progress', steps([['clique_creators', value, 10]])),
      notices: [],
      earnings: { creator: money(0, 0), consumer: money(0, 0) },
    })
    fake.progression.my = my(2)
    const add = fake.api.cliqueAdd.bind(fake.api)
    fake.api.cliqueAdd = async (id) => {
      await add(id)
      fake.progression.my = my(3)
    }
    renderApp('/app/u/creator_1', fake.api)
    fireEvent.click(await screen.findByRole('button', { name: 'Join Clique (Creator 1)' }))
    expect((await screen.findByTestId('recognition')).textContent).toMatch(/Added to your Clique.*add creators to your clique, 3 of 10/)
    // One message, not two.
    expect(screen.queryByTestId('relationship-notice')).toBeNull()
  })

  it('shows Under review, Qualified with optional growth guidance, and a paused amount, per entitlement', async () => {
    const fake = fakeApi()
    fake.progression.my = {
      enabled: true,
      goodStanding: true,
      creator: journey('under_review', steps([['original_posts', 20, 20]]), '2026-11-20T00:00:00Z'),
      consumer: journey('qualified', steps([['external_shares', 5, 5]]), '2026-11-20T00:00:00Z'),
      notices: [{ kind: 'hold', message: 'One advertising entry is being checked.', since: '2026-11-25T00:00:00Z', scope: 'creator_entry', audience: null }],
      earnings: { creator: money(4000, 2000, 0, 0, 2000), consumer: money(500, 0, 500) },
    }
    renderApp('/app/split', fake.api)
    expect((await screen.findByTestId('earnings-creator')).textContent).toMatch(/Paused while under review: \$20\.00/)
    expect(screen.getByTestId('earnings-consumer').textContent).toMatch(/Locked\$0\.00Unlocked\$5\.00/)
    expect(screen.getByTestId('entitlement-creator-status').textContent).toBe('Under review')
    expect(screen.getByTestId('entitlement-creator-line').textContent).toBe(
      'You have met all the required goals, so your eligibility is under review. Locked earnings unlock only after your review is approved.',
    )
    const creator = within(screen.getByTestId('entitlement-creator'))
    expect(creator.getByTestId('progress-notice').textContent).toMatch(/One advertising entry is being checked\. Nothing is taken/)
    expect(screen.getByTestId('entitlement-consumer-status').textContent).toBe('Qualified')
    expect(screen.getByTestId('entitlement-consumer-line').textContent).toBe('Qualified after review. These simulated earnings are unlocked. Nothing is paid during the pilot.')
    // A creator hold is not shown on supporter earnings.
    expect(within(screen.getByTestId('entitlement-consumer')).queryByTestId('progress-notice')).toBeNull()
    // The goal-based parts are kept off My Split (SP-GAM-002); checked on the retained components.
    cleanup()
    renderJourney(fake.progression.my)
    expect((await screen.findByTestId('entitlement-consumer-count')).textContent).toBe('1 of 1 of its goals met')
    expect(screen.getByTestId('growth-consumer').textContent).toMatch(/Qualified on November 20, 2026.*Keep growing \(optional\).*never depends on them/)
    // Achievements keep the met goals and both milestones.
    const achieved = within(screen.getByTestId('split-achievements')).getAllByTestId('achievement').map((a) => a.textContent)
    expect(achieved).toEqual([
      'Qualified for supporter earnings on November 20, 2026Counts toward Supporter earnings',
      'Share posts outside Splitpost: 5 of 5Counts toward Supporter earnings',
      'All goals met for creator earnings: eligibility review startedCounts toward Creator earnings',
      'Publish eligible original posts: 20 of 20Counts toward Creator earnings',
    ])
    // Nothing left to suggest: both are past their goals.
    expect(within(screen.getByTestId('split-next-actions')).getByText(/No goal is waiting on you right now/)).toBeTruthy()
  })

  it('supporter earnings qualify on the supporter goals alone, with no creator goal met and no post', async () => {
    const fake = fakeApi()
    fake.progression.my = {
      enabled: true,
      goodStanding: true,
      creator: journey('in_progress', steps([['original_posts', 0, 20], ['posting_weeks', 0, 3], ['genuine_followers', 0, 100], ['clique_connections', 0, 5], ['returning_supporters', 0, 5]])),
      consumer: journey(
        'qualified',
        steps([['clique_creators', 10, 10], ['meaningful_engagements', 30, 30], ['engaged_creators', 3, 3], ['supporting_weeks', 4, 4], ['external_shares', 5, 5], ['qualified_referrals', 5, 5]]),
        '2026-11-27T00:00:00Z',
      ),
      notices: [],
      earnings: { creator: money(0, 0), consumer: money(900, 0, 900) },
    }
    renderApp('/app/split', fake.api)
    expect((await screen.findByTestId('entitlement-consumer-status')).textContent).toBe('Qualified')
    expect(screen.getByTestId('entitlement-creator-status').textContent).toBe('In progress')
    expect(screen.getByTestId('earnings-consumer').textContent).toMatch(/Locked\$0\.00Unlocked\$9\.00/)
    cleanup()
    renderJourney(fake.progression.my)
    expect((await screen.findByTestId('entitlement-creator-count')).textContent).toBe('0 of 5 of its goals met')
    // Every supporter goal is achieved; every creator goal is still open, and only those are suggested next.
    const goals = screen.getAllByTestId('journey-goal')
    expect(goals.filter((g) => g.getAttribute('data-audience') === 'consumer').every((g) => g.getAttribute('data-state') === 'achieved')).toBe(true)
    expect(goals.filter((g) => g.getAttribute('data-audience') === 'creator').every((g) => g.getAttribute('data-state') === 'in_progress')).toBe(true)
    const next = within(screen.getByTestId('split-next-actions')).getAllByTestId('next-action')
    expect(next.every((n) => /Creator earnings/.test(n.textContent ?? ''))).toBe(true)
  })

  it('a revoked qualification tells the member why and how to appeal, on that entitlement only', async () => {
    const fake = fakeApi()
    fake.progression.my = {
      enabled: true,
      goodStanding: true,
      creator: journey('revoked', steps([['original_posts', 20, 20]]), '2026-11-20T00:00:00Z'),
      consumer: journey('in_progress', steps([['shares', 0, 5]])),
      notices: [{ kind: 'revoked', message: 'Your creator qualification was revoked after a review.', since: '2026-11-25T00:00:00Z', scope: null, audience: 'creator' }],
      earnings: { creator: money(4000, 4000), consumer: money(0, 0) },
    }
    renderApp('/app/split', fake.api)
    expect((await screen.findByTestId('entitlement-creator-status')).textContent).toBe('Qualification revoked')
    expect(within(screen.getByTestId('entitlement-creator')).getByTestId('progress-notice').textContent).toMatch(/revoked after a review\. To appeal, send us a message through Feedback/)
    expect(within(screen.getByTestId('entitlement-consumer')).queryByTestId('progress-notice')).toBeNull()
    // A goal outside the catalogue still shows, in its closest category (on the retained journey component).
    cleanup()
    renderJourney(fake.progression.my)
    expect(within(await screen.findByTestId('journey-contribute')).getAllByTestId('journey-goal').map((g) => g.getAttribute('data-metric'))).toEqual(['shares'])
  })

  it('the founder sets goals, approves a member under review and runs a simulated settlement; the scorecard is labelled', async () => {
    const f = fakeApi('me', { founder: true })
    f.progression.queue = {
      members: [{ memberId: 'cleo', username: 'cleo', audience: 'creator', goalsMetAt: '2026-11-25T00:00:00Z', status: 'under_review' }],
      holds: [],
      decisions: [],
    }
    renderApp('/app/control', f.api)
    const form = within(await screen.findByTestId('goal-form-creator'))
    expect(form.getByText(/Not set\. Until every value is set, nobody on this journey qualifies/)).toBeTruthy()
    fireEvent.change(form.getByLabelText('Publish eligible original posts'), { target: { value: '0' } })
    fireEvent.change(form.getByLabelText('Reason'), { target: { value: 'pilot goals v1' } })
    fireEvent.click(form.getByRole('button', { name: 'Save creator goals' }))
    expect(await form.findByText('Give every goal a whole number of 1 or more.')).toBeTruthy()
    fireEvent.change(form.getByLabelText('Publish eligible original posts'), { target: { value: '20' } })
    fireEvent.click(form.getByRole('button', { name: 'Save creator goals' }))
    expect(await screen.findByText(/In force since .*: pilot goals v1\. 0 met\./)).toBeTruthy()
    expect(f.progression.setCalls).toEqual([{ audience: 'creator', targets: { original_posts: 20 }, reason: 'pilot goals v1' }])
    // Review: approve with a reason.
    const review = within(await screen.findByTestId('progression-review'))
    expect(review.getByTestId('review-row').textContent).toMatch(/@cleo · creator · Under review/)
    fireEvent.change(review.getByLabelText('Decision reason'), { target: { value: 'integrity review passed' } })
    fireEvent.click(review.getByRole('button', { name: 'Approve' }))
    expect(await screen.findByText('Approved @cleo.')).toBeTruthy()
    expect(f.progression.decisions).toEqual([{ memberId: 'cleo', decision: 'approved', reason: 'integrity review passed' }])
    // Settlement.
    const panel = within(screen.getByTestId('goals-panel'))
    fireEvent.change(panel.getAllByLabelText('Reason').at(-1)!, { target: { value: 'November statement' } })
    fireEvent.click(panel.getByRole('button', { name: 'Settle (simulated)' }))
    expect(await panel.findByText(/Settled \(simulated\): 1 creator share\(s\) and 0 supporter allocation\(s\)\. Nothing is paid\./)).toBeTruthy()
    expect(f.progression.settleCalls).toEqual(['November statement'])
    const card = screen.getByTestId('progression-scorecard').textContent
    expect(card).toMatch(/Creators \(4\)Members who published/)
    expect(card).toMatch(/Publish eligible original posts: 1 \(25%\)/)
    expect(card).toMatch(/Qualified referrals: 7; at most 1 supporters can reach the referral goal/)
  })

  it('triages the review queue into routine and flagged, with the reason, the wait and the metrics; activation shows both consumer metrics', async () => {
    const f = fakeApi('me', { founder: true })
    f.progression.queue = {
      members: [
        { memberId: 'dan', username: 'dan', audience: 'consumer', goalsMetAt: '2026-11-22T00:00:00Z', status: 'under_review', routine: false, concerns: ['open report'], pendingReason: 'Flagged: open report', waitingHours: 80 },
        { memberId: 'cleo', username: 'cleo', audience: 'creator', goalsMetAt: '2026-11-25T00:00:00Z', status: 'under_review', routine: true, concerns: [], pendingReason: 'Every routine check passed; waiting for your decision', waitingHours: 5 },
      ],
      holds: [],
      decisions: [],
      metrics: { routine_waiting: 1, flagged_waiting: 1, oldest_waiting_hours: 80, decisions_7d: 0, median_turnaround_hours: null, revoked: 0 },
    }
    renderApp('/app/control', f.api)
    const review = within(await screen.findByTestId('progression-review'))
    const rows = review.getAllByTestId('review-row')
    expect(within(rows[0]).getByTestId('review-triage').textContent).toBe('Flagged')
    expect(rows[0].textContent).toMatch(/Flagged: open report · waiting 3 days/)
    expect(within(rows[1]).getByTestId('review-triage').textContent).toBe('Routine')
    expect(rows[1].textContent).toMatch(/waiting 5 h/)
    expect(review.getByTestId('review-metrics').textContent).toMatch(/Waiting: 1 routine, 1 flagged \(oldest 80 h\)\. Decisions in 7 days: 0\. Median time to approval: not yet measured/)
    // Approval stays manual: both rows still need a decision.
    expect(review.getAllByRole('button', { name: 'Approve' }).length).toBe(2)
    const act = (await screen.findByTestId('activation-panel')).textContent
    expect(act).toMatch(/effective 2026-11-26.*until 2026-12-26/)
    expect(act).toMatch(/Creators: 2 of 10 \(20%\)/)
    expect(act).toMatch(/Consumers \(previous metric\): 4 of 8 \(50%\)/)
    expect(act).toMatch(/Advertisers: 1 of 2 \(50%\)/)
  })
})

describe('the interactive tour (SP-UX-001 UX-21): real screens, a sandbox, remembered per account', () => {
  const dialog = () => screen.getByRole('dialog', { name: /./ })
  const card = () => within(screen.getByTestId('app-tour'))
  const stop = () => screen.getByTestId('app-tour').getAttribute('data-stop')
  const next = () => fireEvent.click(card().getByTestId('tour-next'))
  const PROGRESS: ConnectionProgress = {
    score: 40, today: 4, level: 1, levelName: 'Member', nextLevel: 2, nextName: 'Connector', nextThreshold: 100, remaining: 60, progressPct: 40,
    qualificationTarget: 2500, cliqueMultiplier: 5, cliqueMinAgeHours: 24, levels: [], thisMonth: 40, dailyLimit: 200, meetsQualificationTarget: false, unifiedEconomy: true,
    unsettled: 40, settled: 0, onHold: 0, qualified: false, qualificationState: 'not_eligible', eligibilityPaused: false,
    settledLockedCents: 0, settledUnlockedCents: 0, onHoldCents: 0,
  }
  const SCHEDULE: PointsScheduleItem[] = [
    { action: 'save', label: 'Save a post', general: 2, clique: 10, dailyLimit: 5 },
    { action: 'meaningful_comment', label: 'Meaningful comment', general: 3, clique: 15, dailyLimit: 5 },
    { action: 'repost', label: 'Repost', general: 5, clique: 25, dailyLimit: 3 },
    { action: 'external_share', label: 'Verified external share', general: 5, clique: 25, dailyLimit: 3 },
  ]
  /** Every call that reaches the data layer, in order. */
  function recording(api: AppApi) {
    const calls: string[] = []
    const wrapped = new Proxy(api, {
      get(t, prop, r) {
        const v = Reflect.get(t, prop, r)
        if (typeof v !== 'function' || typeof prop !== 'string') return v
        return (...args: unknown[]) => {
          calls.push(prop)
          return (v as (...a: unknown[]) => unknown).apply(t, args)
        }
      },
    })
    return { api: wrapped, calls }
  }
  const settle = () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 30))
    })
  /** The AppApi method names, from the interface itself. */
  const apiMethods = () => {
    const src = readFileSync(join(process.cwd(), 'src/app/api.ts'), 'utf8')
    const body = src.slice(src.indexOf('export interface AppApi'), src.indexOf('\n}\n', src.indexOf('export interface AppApi')))
    return Array.from(body.matchAll(/^ {2}([a-zA-Z]+)\(/gm)).map((m) => m[1])
  }
  /**
   * Moves the tour, then lets the overlay finish looking for the stop's anchor on a fake clock.
   *
   * The overlay looks for the anchor every 100 ms and gives up after 15 tries (tour.tsx), so a stop whose anchor is
   * not on the screen waits 1.5 s of wall time before it shows centred, and longer on a loaded machine. That real
   * wait pushed these tests past their time limit when the suite ran alongside other work. Here only setTimeout is
   * faked: `act` lets the screen behind the tour settle (the fake data layer answers through promises, not timers),
   * then the clock moves 100 ms at a time until the overlay has found the anchor or given up. The assertions that
   * follow are unchanged.
   */
  async function searchOnFakeClock(action: () => void) {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      action()
      await act(async () => undefined)
      for (let i = 0; i < 30 && screen.getByTestId('app-tour').getAttribute('data-anchor') === 'searching'; i++) {
        await act(async () => {
          vi.advanceTimersByTime(100)
        })
      }
    } finally {
      vi.useRealTimers()
    }
  }
  /** SP-ACT-001 R1.10: Home no longer offers the tour; it starts from Help (or Settings), and its first stop takes the member to Home. */
  async function startFromHelp(api: AppApi) {
    renderApp('/app/help', api)
    fireEvent.click(await screen.findByTestId('help-tour'))
    await waitFor(() => expect(stop()).toBe('home'))
    await screen.findByRole('heading', { name: 'Home', level: 1 })
  }

  it('design_v2 (welcome tour concept): progress segments, a lighter card, Exit tour in the footer; Back only after the first stop; the same stops and words', async () => {
    window.localStorage.clear()
    const fake = fakeApi()
    fake.ux.milestones = { welcomeCompletedAt: '2026-11-30T10:00:00Z', tourCompletedAt: null, tourDismissedAt: null }
    fake.gam.progress = PROGRESS
    fake.gam.schedule = SCHEDULE
    const features = fake.api.features.bind(fake.api)
    fake.api.features = async () => ({ ...(await features())!, designV2: true })
    await startFromHelp(fake.api)
    const d = screen.getByTestId('app-tour')
    expect(d.className).not.toMatch(/border-brand-600/)
    const segments = within(d).getByTestId('tour-segments').children
    expect(segments).toHaveLength(6)
    expect([...segments].map((x) => x.className.includes('bg-brand-600'))).toEqual([true, false, false, false, false, false])
    expect(within(d).getByTestId('tour-count').textContent).toBe('Tour · 1 of 6')
    expect(within(d).queryByTestId('tour-back')).toBeNull()
    const exit = within(d).getByTestId('tour-exit')
    expect(exit.textContent).toBe('Exit tour')
    // Exit sits in the footer, first, then Next.
    expect(exit.compareDocumentPosition(within(d).getByTestId('tour-next')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(d).getByTestId('tour-message').compareDocumentPosition(exit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(within(d).getByTestId('tour-next'))
    await waitFor(() => expect(stop()).toBe('discover'))
    const d2 = screen.getByTestId('app-tour')
    expect([...within(d2).getByTestId('tour-segments').children].filter((x) => x.className.includes('bg-brand-600'))).toHaveLength(2)
    expect(within(d2).getByTestId('tour-back').textContent).toBe('Back')
    expect(d2.textContent).not.toMatch(/Skip/)
  })

  it('is not offered on Home (SP-ACT-001 R1.10); Take the tour in Help opens a labelled dialog that spotlights the real Home navigation and walks the six stops across the real screens with the same controls on each; Finish is recorded once', async () => {
    window.localStorage.clear()
    const fake = fakeApi()
    fake.ux.milestones = { welcomeCompletedAt: '2026-11-30T10:00:00Z', tourCompletedAt: null, tourDismissedAt: null }
    fake.gam.progress = PROGRESS
    fake.gam.schedule = SCHEDULE
    renderApp('/app', fake.api)
    expect(await screen.findByRole('heading', { name: 'Home', level: 1 })).toBeTruthy()
    await settle()
    expect(screen.queryByTestId('home-tour-entry')).toBeNull()
    expect(screen.queryByTestId('app-tour')).toBeNull()
    cleanup()
    await startFromHelp(fake.api)
    // A modal step dialog, labelled by the stop's title and described by its text; the page stays behind it.
    const d = dialog()
    expect(d.getAttribute('aria-modal')).toBe('true')
    expect(d.getAttribute('aria-labelledby')).toBe('tour-title')
    expect(screen.getByRole('dialog', { name: 'Home' })).toBe(d)
    expect(d.getAttribute('aria-describedby')).toBe('tour-message')
    expect(card().getByTestId('tour-count').textContent).toBe('Tour · 1 of 6')
    expect(document.activeElement).toBe(card().getByRole('heading', { level: 2 }))
    // The spotlight is on the real navigation item, not a picture of it.
    expect(d.getAttribute('data-anchor')).toBe('home')
    expect(screen.getByTestId('tour-spotlight').getAttribute('data-anchor')).toBe('home')
    expect(screen.getByRole('heading', { name: 'Home', level: 1 })).toBeTruthy()
    const seen: string[] = []
    const screens: Record<string, string> = {}
    for (let i = 0; i < 6; i++) {
      await waitFor(() => expect(screen.getByTestId('app-tour').getAttribute('data-anchor')).not.toBe('searching'), { timeout: 3000 })
      seen.push(stop() ?? '')
      screens[stop()!] = (document.querySelector('#main h1')?.textContent ?? '').trim()
      // The same controls on every stop: Back (hidden on the first), Next (Finish on the last), and Exit tour apart.
      expect((card().getByTestId('tour-back') as HTMLButtonElement).disabled).toBe(i === 0)
      expect(card().getByTestId('tour-back').textContent).toBe('Back')
      expect(card().getByTestId('tour-next').textContent).toBe(i === 5 ? 'Finish' : 'Next')
      expect(card().getByTestId('tour-exit').textContent).toBe('Exit tour')
      expect(card().getByTestId('tour-count').textContent).toBe(`Tour · ${i + 1} of 6`)
      expect(screen.getByTestId('app-tour').textContent).not.toMatch(/Skip/)
      // A new member has no Clique row, so the Connect stop gives up looking for it (see searchOnFakeClock).
      if (i < 5) await searchOnFakeClock(next)
    }
    expect(seen).toEqual(['home', 'discover', 'connect', 'engage', 'points', 'split'])
    // It moved between the real screens.
    expect(screens.discover).toBe('Discover')
    expect(screens.points).toBe('Home')
    expect(screens.split).toBe('My Split')
    expect(card().getByTestId('tour-next').textContent).toBe('Finish')
    next()
    expect(screen.queryByTestId('app-tour')).toBeNull()
    await waitFor(() => expect(fake.ux.marks).toEqual(['tour_completed']))
    // Another device (no browser record): the account's record holds; nothing is offered.
    cleanup()
    window.localStorage.clear()
    renderApp('/app', fake.api)
    expect(await screen.findByRole('heading', { name: 'Home', level: 1 })).toBeTruthy()
    await settle()
    expect(screen.queryByTestId('home-tour-entry')).toBeNull()
    expect(screen.queryByTestId('app-tour')).toBeNull()
  })

  it('anchors fall back sensibly: the Clique row, else centred with no "isn’t showing" note; the Score chip, else My Split', async () => {
    window.localStorage.clear()
    const fake = fakeApi()
    await startFromHelp(fake.api)
    next()
    await searchOnFakeClock(next)
    await waitFor(() => expect(stop()).toBe('connect'))
    // A new member follows nobody yet, so there is no Clique row: the stop reads on its own, centred.
    await waitFor(() => expect(screen.getByTestId('app-tour').getAttribute('data-anchor')).toBe('missing'), { timeout: 3000 })
    expect(card().queryByTestId('tour-missing')).toBeNull()
    expect(screen.getByTestId('tour-message').textContent).toMatch(/^Follow creators you enjoy\./)
    next()
    next()
    await waitFor(() => expect(stop()).toBe('points'))
    // Without a Connection Score on this database, the points stop points at My Split.
    await waitFor(() => expect(screen.getByTestId('app-tour').getAttribute('data-anchor')).toBe('split'))
  })

  it('practice on the example post never reaches the server: a whole run with a like, a comment and a repost makes no write but the tour’s own progress', async () => {
    window.localStorage.clear()
    const fake = fakeApi()
    fake.ux.milestones = { welcomeCompletedAt: '2026-11-30T10:00:00Z', tourCompletedAt: null, tourDismissedAt: null }
    fake.ux.tourProgress = { tourVersion: null, tourStep: null, tourStepAt: null, tourCompletedAt: null, tourDismissedAt: null }
    fake.gam.progress = PROGRESS
    fake.gam.schedule = SCHEDULE
    // Something to engage with behind the tour, so a slip would show.
    await fake.api.follow('c1')
    const rec = recording(fake.api)
    renderApp('/app/help', rec.api)
    const launch = await screen.findByTestId('help-tour')
    await settle()
    const before = rec.calls.length
    fireEvent.click(launch)
    for (let i = 0; i < 6; i++) {
      await waitFor(() => expect(screen.getByTestId('app-tour').getAttribute('data-anchor')).not.toBe('searching'))
      const s = stop()
      if (s === 'engage') {
        const practice = within(screen.getByTestId('tour-practice'))
        expect(within(screen.getByTestId('tour-example-post')).getByText('Example')).toBeTruthy()
        // Optional: Next reads Next before and after practice.
        expect(card().getByTestId('tour-next').textContent).toBe('Next')
        expect(practice.queryByTestId('tour-share')).toBeNull()
        fireEvent.click(practice.getByTestId('tour-like'))
        expect(practice.getByTestId('tour-like').getAttribute('aria-pressed')).toBe('true')
        fireEvent.click(practice.getByTestId('tour-comment'))
        fireEvent.change(practice.getByLabelText('Practice comment (not posted)'), { target: { value: 'Lovely light' } })
        fireEvent.click(practice.getByTestId('tour-comment-send'))
        expect(practice.getByTestId('tour-example-comment').textContent).toContain('Lovely light')
        expect(practice.getByTestId('tour-practice-feedback').textContent).toMatch(/wasn’t posted/)
        fireEvent.click(practice.getByTestId('tour-repost'))
        expect(practice.getByTestId('tour-repost').getAttribute('aria-pressed')).toBe('true')
        expect(practice.getByTestId('tour-practice-feedback').textContent).toMatch(/Nothing went to your followers/)
        expect(card().getByTestId('tour-next').textContent).toBe('Next')
      }
      next()
    }
    await waitFor(() => expect(fake.ux.marks).toEqual(['tour_completed']))
    const during = rec.calls.slice(before)
    const writes = during.filter((m) => !/^(my|me$|feed|discover|post$|posts?[A-Z]|comments|member|topics|suggested|relationships|following|homePriority|homeFeed|unseenCreators|catchUp|savedPosts|connectionProgress|pointsSchedule|latestAward|boostOverview|features|officialFeed|officialAccount|sampleCreators|moderationAccess|feedbackAccess|photoStatus|videoStatus|mediaStatus|accessState|ownProfile|audience|supportIntent|publicPreviewsAllowed|creatorInsights|adCategories|memberShares|postInsights|coverStatus|coverLinks|avatarLinks|photoLinks|videoLinks|search|memberConnection|memberDetails|memberWebsite|memberPosts|memberCreatorTopics|myContributionInsights)/.test(m))
    expect(writes.every((m) => m === 'markMilestone' || m === 'markTourStep')).toBe(true)
    for (const m of ['like', 'unlike', 'addComment', 'repost', 'unrepost', 'shareLink', 'recordShare', 'save', 'follow', 'cliqueAdd', 'createPost', 'markViewed', 'videoSessionStart', 'adFor', 'adEvent', 'noteOpen'])
      expect(during).not.toContain(m)
    expect(during).toContain('markTourStep')
    // Nothing changed on the "server": no repost, no save, no comment, no share, no new follow.
    expect(fake.reposts.size).toBe(0)
    expect(fake.saves.size).toBe(0)
    expect(fake.shares.length).toBe(0)
    expect(fake.gam.shareLinkCalls.length).toBe(0)
  })

  it('the sandbox covers every write of the data layer while the tour is open, and nothing when it is closed', async () => {
    const methods = apiMethods()
    expect(methods.length).toBeGreaterThan(150)
    const writeLike = /^(set|record|mark|upload|remove|create|delete|add|save|unsave|send|submit|withdraw|accept|attest|like|unlike|repost|unrepost|follow|unfollow|clique[A-Z]|mute|unmute|block|unblock|share|open|video[A-Z]|note|ad[A-Z]|report|appeal|dismiss|request|begin|verify|edit|run|mod[A-Z]|founder[A-Z])/
    const allowed = new Set(['markMilestone', 'markTourStep'])
    // Reads that share a write's prefix.
    const reads = new Set(['following', 'followList', 'savedPosts', 'moderationAccess', 'videoStatus', 'videoLinks', 'videoTestLink', 'modQueue', 'modReport', 'modStoragePreview', 'modMemberRecord', 'modAppeals', 'adCategories', 'founderVideoStatus', 'founderReferralQueue', 'founderRewardsOverview', 'founderCampaignReport', 'founderOverview', 'founderProgram', 'founderAdDemand', 'founderRegistration', 'founderInvitationLinks', 'founderWaitlist', 'founderOfficial', 'founderOfficialAudienceCount', 'founderSwitches', 'founderGoals', 'founderProgressionQueue', 'founderProgressionReport', 'founderActivation', 'founderMemberRequests', 'founderAds', 'founderAdsLifecycle', 'adCreativeUrl'])
    const missing = methods.filter((m) => writeLike.test(m) && !allowed.has(m) && !reads.has(m) && !isSandboxed(m))
    expect(missing).toEqual([])
    expect(isSandboxed('markMilestone')).toBe(false)
    expect(isSandboxed('markTourStep')).toBe(false)
    expect(isSandboxed('feed')).toBe(false)
    // The writes that covers and Post Insights added (20261231500000) are sandboxed by name, not only by pattern;
    // their reads pass through so the screens behind the tour stay real.
    for (const w of ['uploadCover', 'setCoverFocus', 'removeCover', 'modRemoveCover']) expect(TOUR_SANDBOXED.has(w) || isSandboxed(w)).toBe(true)
    for (const w of ['uploadCover', 'setCoverFocus', 'removeCover']) expect(TOUR_SANDBOXED.has(w)).toBe(true)
    for (const r of ['coverStatus', 'coverLinks', 'boostOverview', 'postInsightsDetail', 'myTopPosts', 'myTourProgress']) expect(isSandboxed(r)).toBe(false)
    {
      const calls: string[] = []
      const spy = fakeApi()
      spy.api.uploadCover = async () => void calls.push('uploadCover')
      spy.api.setCoverFocus = async () => (calls.push('setCoverFocus'), null)
      spy.api.removeCover = async () => (calls.push('removeCover'), null)
      const sandboxed = sandboxApi(spy.api, () => true)
      await sandboxed.uploadCover(new Blob(['x'], { type: 'image/jpeg' }))
      await sandboxed.setCoverFocus(0.4, 0.6)
      await sandboxed.removeCover()
      expect(calls).toEqual([])
    }
    const fake = fakeApi()
    let open = true
    const api = sandboxApi(fake.api, () => open)
    await fake.api.follow('c1')
    const id = await fake.api.createPost('A real post', crypto.randomUUID())
    const followed = (await fake.api.me()).followingCount
    expect(await api.like(id)).toBeUndefined()
    expect(await api.markViewed([id], 'visible')).toBe(0)
    await api.follow('c2')
    await api.cliqueAdd('c1')
    await api.repost(id)
    expect(await api.shareLink(id, 'copy_link')).toBeNull()
    expect((await fake.api.me()).followingCount).toBe(followed)
    expect(fake.reposts.size).toBe(0)
    expect(fake.views.size).toBe(0)
    // Reads pass through while it is open.
    expect((await api.me()).followingCount).toBe(followed)
    // Closed: everything reaches the data layer again.
    open = false
    await api.follow('c2')
    expect((await fake.api.me()).followingCount).toBe(followed + 1)
  })

  it('resumes where it was left: on another device from the account (app_my_tour_progress), and on this device without it', async () => {
    window.localStorage.clear()
    const fake = fakeApi()
    fake.ux.milestones = { welcomeCompletedAt: '2026-11-30T10:00:00Z', tourCompletedAt: null, tourDismissedAt: null }
    fake.ux.tourProgress = { tourVersion: null, tourStep: null, tourStepAt: null, tourCompletedAt: null, tourDismissedAt: null }
    await startFromHelp(fake.api)
    next()
    next()
    next()
    await waitFor(() => expect(stop()).toBe('engage'))
    await waitFor(() => expect(fake.ux.tourProgress?.tourStep).toBe('engage'))
    expect(fake.ux.tourProgress?.tourVersion).toBe(TOUR_VERSION)
    // Leave mid-way (no Skip): sign in on another device.
    cleanup()
    window.localStorage.clear()
    renderApp('/app', fake.api)
    const entry = await screen.findByTestId('home-tour-entry')
    await waitFor(() => expect(entry.getAttribute('data-state')).toBe('resume'))
    expect(within(entry).getByRole('heading', { name: 'Resume the tour' })).toBeTruthy()
    expect(entry.textContent).toContain('Pick up at stop 4 of 6.')
    fireEvent.click(within(entry).getByRole('button', { name: 'Resume' }))
    expect(stop()).toBe('engage')
    expect(card().getByTestId('tour-count').textContent).toBe('Tour · 4 of 6')
    expect(fake.ux.marks).toEqual([])
    cleanup()
    // Without the migration: this device remembers.
    window.localStorage.clear()
    const g = fakeApi()
    await startFromHelp(g.api)
    next()
    next()
    await waitFor(() => expect(stop()).toBe('connect'))
    cleanup()
    renderApp('/app', g.api)
    const again = await screen.findByTestId('home-tour-entry')
    expect(again.getAttribute('data-state')).toBe('resume')
    fireEvent.click(within(again).getByRole('button', { name: 'Resume' }))
    expect(stop()).toBe('connect')
  })

  it('Exit tour and Escape record one dismissal; nothing is shown on Home after; replays from Help and Settings never reset the record, and a later Done is recorded', async () => {
    window.localStorage.clear()
    const fake = fakeApi()
    fake.ux.milestones = { welcomeCompletedAt: '2026-11-30T10:00:00Z', tourCompletedAt: null, tourDismissedAt: null }
    await startFromHelp(fake.api)
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(screen.queryByTestId('app-tour')).toBeNull()
    expect(screen.queryByTestId('home-tour-entry')).toBeNull()
    await waitFor(() => expect(fake.ux.marks).toEqual(['tour_dismissed']))
    const dismissedAt = fake.ux.milestones.tourDismissedAt
    cleanup()
    window.localStorage.clear()
    renderApp('/app', fake.api)
    expect(await screen.findByRole('heading', { name: 'Home', level: 1 })).toBeTruthy()
    await settle()
    expect(screen.queryByTestId('home-tour-entry')).toBeNull()
    cleanup()
    // Settings: the header's gear has the replay.
    renderApp('/app/settings', fake.api)
    fireEvent.click(await screen.findByTestId('settings-tour'))
    expect(await screen.findByTestId('app-tour')).toBeTruthy()
    fireEvent.click(card().getByRole('button', { name: 'Exit tour' }))
    expect(screen.queryByTestId('app-tour')).toBeNull()
    await settle()
    // Dismissed once: the replay's Exit records nothing more.
    expect(fake.ux.marks).toEqual(['tour_dismissed'])
    expect(fake.ux.milestones.tourDismissedAt).toBe(dismissedAt)
    cleanup()
    // Help: replay to the end; completion is recorded (once), the dismissal stays.
    renderApp('/app/help', fake.api)
    fireEvent.click(await screen.findByTestId('help-tour'))
    await screen.findByTestId('app-tour')
    while (card().getByTestId('tour-next').textContent !== 'Finish') next()
    next()
    await waitFor(() => expect(fake.ux.marks).toEqual(['tour_dismissed', 'tour_completed']))
    expect(fake.ux.milestones.tourDismissedAt).toBe(dismissedAt)
    cleanup()
    // A replay after completion starts at the first stop and records nothing.
    renderApp('/app/help', fake.api)
    fireEvent.click(await screen.findByTestId('help-tour'))
    expect(stop()).toBe('home')
    while (card().getByTestId('tour-next').textContent !== 'Finish') next()
    next()
    await settle()
    expect(fake.ux.marks).toEqual(['tour_dismissed', 'tour_completed'])
  })

  it('members who completed or dismissed the earlier tour are not offered this one (account or this device)', async () => {
    for (const milestones of [
      { welcomeCompletedAt: null, tourCompletedAt: '2026-11-20T10:00:00Z', tourDismissedAt: null },
      { welcomeCompletedAt: null, tourCompletedAt: null, tourDismissedAt: '2026-11-20T10:00:00Z' },
    ]) {
      window.localStorage.clear()
      const fake = fakeApi()
      fake.ux.milestones = milestones
      renderApp('/app', fake.api)
      expect(await screen.findByRole('heading', { name: 'Home', level: 1 })).toBeTruthy()
      await settle()
      expect(screen.queryByTestId('home-tour-entry')).toBeNull()
      cleanup()
    }
    // The inline tour's browser record (before the account had one) counts too.
    window.localStorage.clear()
    window.localStorage.setItem('splitpost.tour.me', 'seen')
    renderApp('/app', fakeApi().api)
    expect(await screen.findByRole('heading', { name: 'Home', level: 1 })).toBeTruthy()
    await settle()
    expect(screen.queryByTestId('home-tour-entry')).toBeNull()
  })

  it('works by keyboard: focus stays in the dialog, arrows and buttons move, the stop is announced, Escape leaves and focus returns to the page', async () => {
    window.localStorage.clear()
    const fake = fakeApi()
    await startFromHelp(fake.api)
    const heading = () => card().getByRole('heading', { level: 2 })
    expect(document.activeElement).toBe(heading())
    expect(screen.getByTestId('tour-live').textContent).toBe('Tour, stop 1 of 6: Home')
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' })
    expect(stop()).toBe('discover')
    expect(document.activeElement).toBe(heading())
    expect(screen.getByTestId('tour-live').textContent).toBe('Tour, stop 2 of 6: Discover')
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' })
    expect(stop()).toBe('home')
    // Back is not offered on the first stop.
    expect((card().getByTestId('tour-back') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(card().getByRole('button', { name: 'Next' }))
    fireEvent.click(card().getByRole('button', { name: 'Back' }))
    expect(stop()).toBe('home')
    // Tab wraps inside the dialog.
    const next = card().getByTestId('tour-next')
    next.focus()
    fireEvent.keyDown(next, { key: 'Tab' })
    expect(screen.getByTestId('app-tour').contains(document.activeElement)).toBe(true)
    expect(document.activeElement).toBe(card().getByTestId('tour-exit'))
    fireEvent.keyDown(document.activeElement!, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(next)
    // Typing in the practice comment doesn't move the tour.
    for (let i = 0; i < 3; i++) fireEvent.click(card().getByTestId('tour-next'))
    expect(stop()).toBe('engage')
    fireEvent.click(card().getByTestId('tour-comment'))
    const input = card().getByLabelText('Practice comment (not posted)')
    fireEvent.keyDown(input, { key: 'ArrowRight' })
    expect(stop()).toBe('engage')
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.queryByTestId('app-tour')).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById('main')))
  })

  it('a missing anchor never blocks the tour: the stop shows centred, and Next goes on', async () => {
    window.localStorage.clear()
    const saved = TOUR_STEPS[0].anchors
    TOUR_STEPS[0].anchors = ['nowhere-on-this-screen']
    try {
      const fake = fakeApi()
      // startFromHelp, with the first stop's search on a fake clock: its anchor is nowhere, so the overlay gives up.
      renderApp('/app/help', fake.api)
      const launch = await screen.findByTestId('help-tour')
      await searchOnFakeClock(() => fireEvent.click(launch))
      await waitFor(() => expect(stop()).toBe('home'))
      await screen.findByRole('heading', { name: 'Home', level: 1 })
      await waitFor(() => expect(screen.getByTestId('tour-overlay').getAttribute('data-mode')).toBe('missing'), { timeout: 3000 })
      expect(screen.queryByTestId('tour-spotlight')).toBeNull()
      expect(card().getByTestId('tour-missing')).toBeTruthy()
      expect(card().getByRole('heading', { level: 2 }).textContent).toBe('Home')
      next()
      expect(stop()).toBe('discover')
    } finally {
      TOUR_STEPS[0].anchors = saved
    }
    expect(findAnchor(['nowhere'])).toBeNull()
  })

  it('with reduced motion the spotlight and dialog don’t animate', async () => {
    window.localStorage.clear()
    const original = window.matchMedia
    window.matchMedia = ((q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia
    try {
      await startFromHelp(fakeApi().api)
      const spot = await screen.findByTestId('tour-spotlight')
      expect(spot.className).not.toMatch(/transition|animate/)
      expect(screen.getByTestId('app-tour').className).not.toMatch(/animate/)
    } finally {
      window.matchMedia = original
    }
  })

  // The twelve stops of interactive-1 and where each resumes in the six of this version. Each saved stop, from the
  // account and from this device, is its own case: run as one test, the 24 full app starts took about 2 s on an idle
  // machine and ran past the time limit when the suite shared the CPU with other work.
  const LEGACY_TO_NOW: Record<string, string> = {
    home: 'home', clique: 'connect', discover: 'discover', create: 'connect', engage: 'engage', repost: 'engage', share: 'engage',
    points: 'points', boost: 'points', split: 'split', insights: 'split', settings: 'split',
  }
  const LEGACY_CASES = Object.entries(LEGACY_TO_NOW).flatMap(([old, now]) => (['account', 'device'] as const).map((where) => [old, now, where] as const))

  it('the twelve-stop tour (interactive-1) maps onto the six stops of this version', () => {
    expect(LEGACY_STEPS['interactive-1']).toEqual(LEGACY_TO_NOW)
    expect(TOUR_VERSION).toBe('interactive-2')
  })

  it.each(LEGACY_CASES)('resumes members saved part way through the twelve-stop tour (interactive-1) at the matching stop of six: %s resumes at %s, from the %s', async (old, now, where) => {
    const order = TOUR_STEPS.map((s) => s.key)
    window.localStorage.clear()
    const fake = fakeApi()
    fake.ux.milestones = { welcomeCompletedAt: '2026-11-30T10:00:00Z', tourCompletedAt: null, tourDismissedAt: null }
    if (where === 'account') fake.ux.tourProgress = { tourVersion: 'interactive-1', tourStep: old, tourStepAt: '2026-11-30T10:00:00Z', tourCompletedAt: null, tourDismissedAt: null }
    else window.localStorage.setItem('splitpost.tour-step.me', JSON.stringify({ version: 'interactive-1', step: old }))
    renderApp('/app', fake.api)
    const at = order.indexOf(now)
    if (at === 0) {
      // Saved at the first stop: nothing to resume (no card on Home); the tour starts from the beginning from Help.
      await screen.findByRole('heading', { name: 'Home', level: 1 })
      await settle()
      expect(screen.queryByTestId('home-tour-entry')).toBeNull()
      cleanup()
      await startFromHelp(fake.api)
    } else {
      const entry = await screen.findByTestId('home-tour-entry')
      await waitFor(() => expect(entry.getAttribute('data-state')).toBe('resume'))
      expect(entry.textContent).toContain(`Pick up at stop ${at + 1} of 6.`)
      fireEvent.click(within(entry).getByRole('button', { name: 'Resume' }))
    }
    expect(stop()).toBe(now)
    // The next save is in this version, on the account and on this device.
    expect(JSON.parse(window.localStorage.getItem('splitpost.tour-step.me') ?? 'null')).toEqual({ version: TOUR_VERSION, step: now })
    if (where === 'account') {
      await waitFor(() => expect(fake.ux.tourProgress?.tourVersion).toBe(TOUR_VERSION))
      expect(fake.ux.tourProgress?.tourStep).toBe(now)
    }
  })

  it('an unknown version or step is ignored: nothing to resume on Home, and the tour starts from the start', async () => {
    window.localStorage.clear()
    const fake = fakeApi()
    fake.ux.tourProgress = { tourVersion: 'interactive-0', tourStep: 'share', tourStepAt: null, tourCompletedAt: null, tourDismissedAt: null }
    window.localStorage.setItem('splitpost.tour-step.me', JSON.stringify({ version: 'interactive-1', step: 'nowhere' }))
    renderApp('/app', fake.api)
    await screen.findByRole('heading', { name: 'Home', level: 1 })
    await settle()
    expect(screen.queryByTestId('home-tour-entry')).toBeNull()
    cleanup()
    await startFromHelp(fake.api)
    expect(card().getByTestId('tour-count').textContent).toBe('Tour · 1 of 6')
  })
})

describe('Boost your score (SP-UX-001 UX-22): every figure from the server', () => {
  const OVERVIEW = (over: Partial<BoostOverview> = {}): BoostOverview => ({
    ruleVersion: 'gam2-v1',
    rewardsPaused: false,
    timeZone: 'America/Toronto',
    actions: [
      { action: 'like', label: 'Like', earns: false, general: 0, clique: null, dailyLimit: null, usedToday: null, leftToday: null },
      { action: 'save', label: 'Save a post', earns: true, general: 2, clique: 10, dailyLimit: 5, usedToday: 1, leftToday: 4 },
      { action: 'meaningful_comment', label: 'Meaningful comment', earns: true, general: 3, clique: 15, dailyLimit: 5, usedToday: 5, leftToday: 0 },
      { action: 'video_completion', label: 'Video completion', earns: true, general: 3, clique: 15, dailyLimit: 5, usedToday: 0, leftToday: 5 },
      { action: 'repost', label: 'Repost', earns: true, general: 5, clique: 25, dailyLimit: 3, usedToday: 0, leftToday: 3 },
      { action: 'original_post', label: 'Original post', earns: false, general: 0, clique: null, dailyLimit: null, usedToday: null, leftToday: null },
      { action: 'qualified_referral', label: 'Qualified referral', earns: true, general: 20, clique: null, dailyLimit: 2, usedToday: 0, leftToday: 2 },
    ],
    dailyIssuance: { limit: 200, usedToday: 12, leftToday: 188 },
    creatorDailyLimit: 100,
    clique: { multiplier: 5, minAgeHours: 24, ready: 0, waiting: 1 },
    video: { minSeconds: 10, requiredShare: 0.9 },
    shareRequiresVerification: true,
    duplicateWindowDays: 7,
    commentMinChars: 20,
    progress: {
      score: 1225, qualifyingScore: 1200, qualificationTarget: 2500, meetsQualificationTarget: false, level: 3, levelName: 'Contributor',
      nextLevel: 4, nextName: 'Influencer', nextThreshold: 2500, remaining: 1275, progressPct: 49, today: 12, thisMonth: 240,
    },
    levels: [],
    recent: [{ action: 'save', points: 10, clique: true, status: 'recognized', createdAt: '2026-11-30T10:00:00Z', creator: { username: 'creator_1', displayName: 'Creator 1' }, postId: 'p1' }],
    ...over,
  })
  const page = () => screen.getByTestId('boost-body')
  // The shared progress in the one-currency economy, agreeing with OVERVIEW (L5: only then is the qualify bar shown).
  const UNIFIED: ConnectionProgress = {
    score: 1225, today: 12, level: 3, levelName: 'Contributor', nextLevel: 4, nextName: 'Influencer', nextThreshold: 2500, remaining: 1275, progressPct: 49,
    qualificationTarget: 2500, cliqueMultiplier: 5, cliqueMinAgeHours: 24, levels: [], thisMonth: 240, dailyLimit: 200, meetsQualificationTarget: false, unifiedEconomy: true,
    unsettled: 240, settled: 985, onHold: 25, qualified: false, qualificationState: 'not_eligible', eligibilityPaused: false,
    settledLockedCents: 0, settledUnlockedCents: 0, onHoldCents: 0,
  }

  it('answers the five questions from app_boost_overview: score, level, progress to the target, ways to earn with what is left today, and what to do next', async () => {
    const f = fakeApi()
    f.ux.boost = OVERVIEW()
    f.gam.progress = UNIFIED
    await f.api.follow('c1')
    renderApp('/app/boost', f.api)
    expect(await screen.findByRole('heading', { level: 1, name: 'Boost your score' })).toBeTruthy()
    await screen.findByTestId('boost-body')
    expect(page().getAttribute('data-source')).toBe('overview')
    expect(screen.getByTestId('boost-score').textContent).toBe('1,225')
    expect(screen.getByTestId('boost-level').textContent).toContain('Contributor')
    expect(screen.getByTestId('boost-qualify-line').textContent).toBe('1,200 of 2,500 to qualify · 1,300 to go, then a review.')
    expect(screen.getByTestId('boost-on-review').textContent).toContain('25 points under review')
    expect(screen.getByRole('progressbar', { name: 'Progress to qualifying' }).getAttribute('aria-valuetext')).toBe('1,200 of 2,500')
    expect(screen.getByTestId('boost-today').textContent).toContain('+12')
    expect(screen.getByTestId('boost-today').textContent).toContain('188 of 200 left')
    expect(screen.getByTestId('boost-month').textContent).toContain('+240')
    // Earning activities, the server's figures, with today's capacity.
    const rows = screen.getAllByTestId('boost-earn-row')
    expect(rows.map((r) => r.getAttribute('data-action'))).toEqual(['save', 'meaningful_comment', 'video_completion', 'repost', 'qualified_referral'])
    expect(within(rows[0]).getByTestId('boost-points').textContent).toBe('+2')
    expect(rows[0].textContent).toContain('+10 in your Clique')
    expect(within(rows[0]).getByTestId('boost-left').textContent).toContain('4 of 5 left today')
    expect(within(rows[1]).getByTestId('boost-left').textContent).toContain('done for today')
    expect(screen.getByTestId('boost-clique').textContent).toBe('Your Clique: 5× points after 24 hours. 1 creator starts counting soon.')
    expect(screen.getByTestId('boost-limits').textContent).toBe('Up to 200 points a day, 100 from one creator. Only what Splitpost records counts.')
    // Familiar actions that earn nothing, kept apart: Like shows as 0 (Rules 1.1).
    const zero = within(screen.getByTestId('boost-zero'))
    expect(zero.getByRole('heading', { name: 'Doesn’t earn points' })).toBeTruthy()
    const like = screen.getAllByTestId('boost-zero-row').find((r) => r.getAttribute('data-action') === 'like')!
    expect(like.textContent).toContain('Like')
    expect(like.textContent).toMatch(/0$/)
    expect(screen.getByTestId('boost-earn').textContent).not.toMatch(/\bLike\b/)
    // Recent contributions as recorded.
    expect(screen.getByTestId('boost-recent-row').textContent).toContain('Saved a post')
    expect(screen.getByTestId('boost-recent-row').textContent).toContain('Creator 1 · Clique · Counted')
    // Next steps, from the member's own data: comments are done for today, so no comment prompt.
    const steps = screen.getAllByTestId('boost-next-step').map((s) => s.getAttribute('data-step'))
    expect(steps).toEqual(['clique', 'repost', 'create'])
    expect(steps).not.toContain('comment')
    // The rule and the Rewards Rules, behind an expandable.
    expect(screen.getByTestId('boost-why').textContent).toMatch(/2,500 points, counting only points that aren’t under review, while in good standing and after an integrity review/)
    expect(screen.getByTestId('boost-rules-link').getAttribute('href')).toBe('/rewards-rules')
    // No guarantee, no income, no dollar figure, and the comment length rule is never stated.
    const text = page().textContent ?? ''
    expect(text).not.toMatch(/guarantee|you will earn|income|payout|\$\s?\d|20 characters/i)
  })

  it('after the legacy handover (20270116000000) shows no legacy way to earn, limit or Clique multiplier; referrals stay', async () => {
    const f = fakeApi()
    f.ux.boost = OVERVIEW()
    f.onb.features = { ...f.onb.features, legacyContentRetired: true }
    await f.api.follow('c1')
    renderApp('/app/boost', f.api)
    await screen.findByTestId('boost-body')
    await waitFor(() => expect(screen.queryByTestId('boost-earn-loyalty')).toBeTruthy())
    // L4 and D3 (SP-UX-003 UX-06): the four steps replace the legacy schedule, with the Rewards Rules link.
    const how = within(screen.getByTestId('boost-earn-loyalty'))
    expect(how.getAllByTestId('how-points-step').map((s) => s.getAttribute('data-step'))).toEqual(['clique', 'posts', 'consistent', 'invite'])
    expect(how.getByTestId('points-lead').textContent).toBe('Stay connected. Earn points.')
    expect(how.getByTestId('points-rules-link').getAttribute('href')).toBe('/rewards-rules')
    expect(how.getAllByTestId('how-points-value').map((v) => v.textContent)).toEqual(['+4points', 'Bonus', '+10points'])
    expect(within(screen.getByTestId('boost-earn')).getByRole('heading', { level: 2 }).textContent).toBe('How points work')
    expect(screen.queryByRole('heading', { name: 'Ways to earn' })).toBeNull()
    expect(screen.getAllByTestId('boost-earn-row').map((r) => r.getAttribute('data-action'))).toEqual(['qualified_referral'])
    expect(screen.queryByTestId('boost-left')).toBeNull()
    expect(screen.queryByTestId('boost-clique')).toBeNull()
    expect(screen.queryByTestId('boost-zero')).toBeNull()
    expect(screen.queryByTestId('boost-limit')).toBeNull()
    expect(screen.getByTestId('boost-limits').textContent).toBe('Only what Splitpost records counts.')
    expect(screen.getByTestId('boost-today').textContent).not.toMatch(/left/)
    expect(page().textContent).not.toMatch(/a day|daily limits|limit reached|per-creator|done for today|left today|×/i)
    expect(screen.getByTestId('boost-score').textContent).toBe('1,225')
  })

  it('L5: the qualify bar and its sentences show only in the one-currency economy, as toQualification', async () => {
    const settle = () =>
      act(async () => {
        await new Promise((r) => setTimeout(r, 40))
      })
    // Off (the goal-based economy): a target in the overview alone never shows the bar or its sentences.
    const f = fakeApi()
    f.ux.boost = OVERVIEW()
    f.gam.progress = { ...UNIFIED, unifiedEconomy: false }
    renderApp('/app/boost', f.api)
    await screen.findByTestId('boost-body')
    await settle()
    expect(screen.queryByTestId('boost-qualify')).toBeNull()
    expect(screen.queryByTestId('boost-why-target')).toBeNull()
    expect(screen.queryByTestId('boost-qualifying-target')).toBeNull()
    expect(page().textContent).not.toMatch(/2,500|to qualify/)
    // The rest of the fold stays (the Rewards Rules link).
    expect(screen.getByTestId('boost-qualifying').textContent).toContain('Rewards Rules')
    cleanup()
    // No shared progress at all (before app_connection_progress): unknown counts as off.
    const g = fakeApi()
    g.ux.boost = OVERVIEW()
    renderApp('/app/boost', g.api)
    await screen.findByTestId('boost-body')
    await settle()
    expect(screen.queryByTestId('boost-qualify')).toBeNull()
    cleanup()
    // On: the bar and both sentences.
    const h = fakeApi()
    h.ux.boost = OVERVIEW()
    h.gam.progress = UNIFIED
    renderApp('/app/boost', h.api)
    expect((await screen.findByTestId('boost-qualify-line')).textContent).toContain('of 2,500 to qualify')
    expect(screen.getByTestId('boost-why-target').textContent).toContain('2,500 points')
    expect(screen.getByTestId('boost-qualifying-target').textContent).toContain('2,500 points')
  })

  it('opens each activity in a sheet with its conditions from the server', async () => {
    const f = fakeApi()
    f.ux.boost = OVERVIEW({ video: { minSeconds: 15, requiredShare: 0.8 }, duplicateWindowDays: 3 })
    renderApp('/app/boost', f.api)
    await screen.findByTestId('boost-body')
    fireEvent.click(screen.getAllByTestId('boost-earn-row').find((r) => r.getAttribute('data-action') === 'video_completion')!)
    const sheet = within(await screen.findByTestId('boost-detail'))
    const conditions = sheet.getByTestId('boost-detail-conditions').textContent
    expect(conditions).toContain('at least 80% of it plays on Splitpost')
    expect(conditions).toContain('Videos under 15 seconds')
    expect(conditions).toContain('In your Clique: +15, once the creator has been in your Clique for 24 hours.')
    // Rules v1.1 s.2: each post earns once per activity; the server's duplicate window is about repeated comment text only.
    expect(conditions).toContain('Counts once per post: undoing it and doing it again doesn’t count again.')
    expect(conditions).not.toContain('within 3 days')
    expect(conditions).not.toContain('comment text')
    expect(conditions).toContain('At most 100 points a day from any one creator.')
    expect(sheet.getByTestId('boost-detail-left').textContent).toBe('5 of 5 left today.')
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByTestId('boost-detail')).toBeNull())
    fireEvent.click(screen.getAllByTestId('boost-earn-row').find((r) => r.getAttribute('data-action') === 'meaningful_comment')!)
    const comment = within(await screen.findByTestId('boost-detail')).getByTestId('boost-detail-conditions').textContent
    expect(comment).toContain('The same comment text counts once in 3 days.')
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByTestId('boost-detail')).toBeNull())
  })

  it('at the daily limit or with rewards paused it suggests nothing to do for points', async () => {
    const f = fakeApi()
    f.ux.boost = OVERVIEW({ dailyIssuance: { limit: 200, usedToday: 200, leftToday: 0 } })
    renderApp('/app/boost', f.api)
    expect((await screen.findByTestId('boost-limit')).textContent).toBe('Daily limit reached. Points restart tomorrow.')
    expect(screen.queryAllByTestId('boost-next-step')).toHaveLength(0)
    cleanup()
    const g = fakeApi()
    g.ux.boost = OVERVIEW({ rewardsPaused: true })
    renderApp('/app/boost', g.api)
    expect(await screen.findByTestId('boost-paused')).toBeTruthy()
    expect(screen.queryAllByTestId('boost-next-step')).toHaveLength(0)
  })

  it('shows no daily or per-action limit the server reports as none (SP-UX-002 M5: aggregate caps observed), and the per-creator limit only while reported', async () => {
    // app_boost_overview returns daily_issuance null (mapped to a 0 limit) and null per-action counts for post actions.
    const observed = (creator: number | null) =>
      OVERVIEW({
        actions: OVERVIEW().actions.map((a) => (a.action === 'qualified_referral' ? a : { ...a, dailyLimit: null, usedToday: null, leftToday: null })),
        dailyIssuance: { limit: 0, usedToday: 0, leftToday: 0 },
        creatorDailyLimit: creator,
      })
    const f = fakeApi()
    f.ux.boost = observed(100)
    renderApp('/app/boost', f.api)
    await screen.findByTestId('boost-body')
    expect(screen.getByTestId('boost-today').textContent).toContain('+12')
    expect(screen.getByTestId('boost-today').textContent).not.toMatch(/left|of 200/)
    expect(screen.queryByTestId('boost-limit')).toBeNull()
    const rows = screen.getAllByTestId('boost-earn-row')
    expect(rows.filter((r) => within(r).queryByTestId('boost-left')).map((r) => r.getAttribute('data-action'))).toEqual(['qualified_referral'])
    expect(screen.getByTestId('boost-limits').textContent).toBe('Up to 100 points a day from one creator. Only what Splitpost records counts.')
    expect(page().textContent).not.toMatch(/200 points a day|of [35] left|done for today|Daily limit/)
    cleanup()
    const g = fakeApi()
    g.ux.boost = observed(null)
    renderApp('/app/boost', g.api)
    await screen.findByTestId('boost-body')
    expect(screen.getByTestId('boost-limits').textContent).toBe('Only what Splitpost records counts.')
  })

  it('suggests catching up with the Clique only when there is unseen Clique content', async () => {
    const f = fakeApi()
    f.ux.boost = OVERVIEW()
    await f.api.follow('c1')
    await f.api.cliqueAdd('c1')
    const api = { ...f.api, unseenCreators: async () => [{ id: 'c1', username: 'creator_1', displayName: 'Creator 1', avatarPath: null, inMyClique: true, unseenCount: 2, latestUnseenAt: '2026-11-30T10:00:00Z' }] } as unknown as AppApi
    renderApp('/app/boost', api)
    await screen.findByTestId('boost-body')
    await waitFor(() => expect(screen.getAllByTestId('boost-next-step')[0].getAttribute('data-step')).toBe('catch-up'))
    expect(screen.getAllByTestId('boost-next-step')[0].getAttribute('href')).toBe('/app/catch-up/creator_1')
  })

  it('falls back to the schedule and the score where app_boost_overview isn’t deployed: no limits it can’t know, Like still shown as earning nothing', async () => {
    const f = fakeApi()
    f.gam.progress = {
      score: 300, today: 4, level: 2, levelName: 'Connector', nextLevel: 3, nextName: 'Contributor', nextThreshold: 500, remaining: 200, progressPct: 40,
      qualificationTarget: 3000, cliqueMultiplier: 4, cliqueMinAgeHours: 12, levels: [], thisMonth: 50, dailyLimit: 150, meetsQualificationTarget: false, unifiedEconomy: true,
      unsettled: 300, settled: 0, onHold: 0, qualified: false, qualificationState: 'not_eligible', eligibilityPaused: false,
      settledLockedCents: 0, settledUnlockedCents: 0, onHoldCents: 0,
    }
    f.gam.schedule = [
      { action: 'save', label: 'Save a post', general: 4, clique: 16, dailyLimit: 5 },
      { action: 'repost', label: 'Repost', general: 6, clique: 24, dailyLimit: 3 },
    ]
    renderApp('/app/boost', f.api)
    await screen.findByTestId('boost-body')
    expect(page().getAttribute('data-source')).toBe('fallback')
    expect(screen.getByTestId('boost-score').textContent).toBe('300')
    expect(screen.getByTestId('boost-qualify-line').textContent).toBe('300 of 3,000 to qualify · 2,700 to go, then a review.')
    expect(screen.getAllByTestId('boost-points').map((p) => p.textContent)).toEqual(['+4', '+6'])
    expect(screen.queryAllByTestId('boost-left')).toHaveLength(0)
    expect(screen.getByTestId('boost-today').textContent).not.toMatch(/left/)
    expect(screen.getByTestId('boost-clique').textContent).toBe('Your Clique: 4× points after 12 hours.')
    expect(screen.getByTestId('boost-limits').textContent).toBe('Up to 150 points a day. Only what Splitpost records counts.')
    expect(screen.getAllByTestId('boost-zero-row').map((r) => r.getAttribute('data-action'))).toEqual(['like'])
    expect(page().textContent).not.toMatch(/\b200\b|2,500|×5/)
  })

  it('shows no number at all when the reads fail', async () => {
    const f = fakeApi()
    f.ux.boostFails = true
    renderApp('/app/boost', f.api)
    expect((await screen.findByTestId('boost-unavailable')).textContent).toMatch(/couldn’t load your points/)
    expect(screen.getByTestId('boost-page').parentElement!.textContent).not.toMatch(/\d/)
    cleanup()
    // Not deployed and no Connection Score either.
    renderApp('/app/boost', fakeApi().api)
    expect(await screen.findByTestId('boost-unavailable')).toBeTruthy()
  })
})

describe('progression governance (SP-PRG-001): holds and corrections in Control Center', () => {
  it('places a targeted hold only after a review step, with the member message, and keeps the reason internal', async () => {
    const f = fakeApi('me', { founder: true })
    renderApp('/app/control', f.api)
    const form = within(await screen.findByTestId('governance-form'))
    fireEvent.change(form.getByLabelText('Member username'), { target: { value: '@creator_2' } })
    fireEvent.change(form.getByLabelText('Revenue entry number'), { target: { value: '41' } })
    fireEvent.change(form.getByLabelText('Reason (internal)'), { target: { value: 'refund dispute' } })
    fireEvent.click(form.getByRole('button', { name: 'Review' }))
    expect(await form.findByText('Write the message the member will see.')).toBeTruthy()
    fireEvent.change(form.getByLabelText('Message the member will see'), { target: { value: 'One advertising entry is being checked.' } })
    fireEvent.change(form.getByLabelText('Evidence reference'), { target: { value: 'case-17' } })
    fireEvent.click(form.getByRole('button', { name: 'Review' }))
    const confirm = within(await form.findByTestId('governance-confirm'))
    expect(confirm.getByText(/Hold one revenue entry 41 for @creator_2\. The member will see: “One advertising entry is being checked\.” Nothing is taken/)).toBeTruthy()
    expect(f.progression.actions).toEqual([])
    fireEvent.click(confirm.getByRole('button', { name: 'Confirm and record' }))
    expect(await screen.findByText('Hold recorded.')).toBeTruthy()
    expect(f.progression.actions).toEqual([
      {
        action: 'hold',
        memberId: 'c2',
        scope: 'creator_entry',
        revenueEntryId: 41,
        settlementId: undefined,
        reason: 'refund dispute',
        evidenceRef: 'case-17',
        justification: undefined,
        memberMessage: 'One advertising entry is being checked.',
      },
    ])
  })

  it('an account-wide hold needs a justification; a refund is recorded as a negative compensating correction; cancel records nothing', async () => {
    const f = fakeApi('me', { founder: true })
    renderApp('/app/control', f.api)
    const form = within(await screen.findByTestId('governance-form'))
    fireEvent.change(form.getByLabelText('Action'), { target: { value: 'hold_account' } })
    fireEvent.change(form.getByLabelText('Member username'), { target: { value: 'creator_3' } })
    fireEvent.change(form.getByLabelText('Reason (internal)'), { target: { value: 'coordinated activity' } })
    fireEvent.change(form.getByLabelText('Message the member will see'), { target: { value: 'Your account is being reviewed.' } })
    fireEvent.change(form.getByLabelText('Why the risk cannot be isolated (justification)'), { target: { value: 'short' } })
    fireEvent.click(form.getByRole('button', { name: 'Review' }))
    expect(await form.findByText(/needs a documented justification/)).toBeTruthy()
    fireEvent.change(form.getByLabelText('Why the risk cannot be isolated (justification)'), { target: { value: 'Activity across all entries is affected' } })
    fireEvent.click(form.getByRole('button', { name: 'Review' }))
    fireEvent.click(within(await form.findByTestId('governance-confirm')).getByRole('button', { name: 'Cancel' }))
    expect(f.progression.actions).toEqual([])
    fireEvent.change(form.getByLabelText('Action'), { target: { value: 'correct_entry' } })
    fireEvent.change(form.getByLabelText('Revenue entry number'), { target: { value: '7' } })
    fireEvent.change(form.getByLabelText('Amount in dollars (simulated)'), { target: { value: '25' } })
    fireEvent.change(form.getByLabelText('Reason (internal)'), { target: { value: 'advertiser refund' } })
    fireEvent.click(form.getByRole('button', { name: 'Review' }))
    const confirm = within(await form.findByTestId('governance-confirm'))
    expect(confirm.getByText(/Correct a revenue entry 7 for @creator_3: Advertiser refund \(reduces\), −\$25\.00 \(simulated\)\. A new compensating record/)).toBeTruthy()
    fireEvent.click(confirm.getByRole('button', { name: 'Confirm and record' }))
    expect(await screen.findByText('Correction recorded.')).toBeTruthy()
    expect(f.progression.actions).toEqual([{ action: 'correct_revenue', entryId: 7, deltaCents: -2500, kind: 'refund', reason: 'advertiser refund', evidenceRef: undefined }])
  })
})

describe('rewards (20261205000000): simulated Connection Points', () => {

  it('My Split shows recognized and redeemable points separately, and their value marked as simulated', async () => {
    const fake = fakeApi()
    fake.rewards.points = {
      recognized: 14,
      redeemablePending: 100,
      redeemableApproved: 100,
      settled: 0,
      simulatedPointValueCents: 20,
      simulatedValueCents: 2000,
    }
    renderApp('/app/split', fake.api)
    const box = within(await screen.findByTestId('split-points'))
    expect(box.getByText('Recognized').nextSibling?.textContent).toBe('14')
    expect(box.getByText(/From qualified referrals\. 100 waiting for review\./)).toBeTruthy()
    expect(box.getByText('$20.00')).toBeTruthy()
    expect(box.getByText('Simulated')).toBeTruthy()
    expect((await screen.findByTestId('split-disclosure')).textContent).toMatch(/simulated.*no cash value.*nothing is paid out/i)
  })

  it('My Split keeps "How My Split works" to come back to after setup, with no percentages', async () => {
    const fake = fakeApi()
    renderApp('/app/split', fake.api)
    expect(await screen.findByRole('heading', { name: 'How My Split works' })).toBeTruthy()
    const intro = screen.getAllByTestId('my-split-intro')[0]
    expect(intro.textContent).toMatch(/Connection Points/)
    expect(intro.textContent).toMatch(/redeemable after a quick review/)
    expect(intro.textContent).toMatch(/Points are not money and nothing is paid/)
    expect(intro.textContent).not.toMatch(/\d+\s*%/)
  })

  it('My Activity lists contributions newest first, with reversals shown, and says which points have no value', async () => {
    const fake = fakeApi()
    fake.rewards.points = { recognized: 3, redeemablePending: 0, redeemableApproved: 0, settled: 0, simulatedPointValueCents: 0, simulatedValueCents: 0 }
    fake.rewards.history = [
      {
        id: 3,
        action: 'meaningful_comment',
        points: -2,
        redeemable: false,
        status: 'reversal',
        createdAt: '2026-11-25T12:00:00Z',
        creator: { username: 'creator_1', displayName: 'Creator 1' },
        postId: 'p1',
      },
      {
        id: 2,
        action: 'repost',
        points: 5,
        redeemable: false,
        status: 'recognized',
        createdAt: '2026-11-25T11:00:00Z',
        creator: { username: 'creator_1', displayName: 'Creator 1' },
        postId: 'p1',
      },
    ]
    renderApp('/app/split#activity', fake.api)
    const list = within(await screen.findByTestId('points-history'))
    expect(list.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringMatching(/^Thoughtful commentReversedCreator 1.*-2$/),
      expect.stringMatching(/^Reposted to your followersCreator 1.*\+5$/),
    ])
    // Not every Connection Point has value: recognition points are said to have none.
    expect(screen.getByTestId('split-points').textContent).toMatch(/Recognized3Counts your contribution\. Not reward-eligible\.Reward-eligible0From qualified referrals\./)
  })

  it('recent activity shows the latest five, and the full history (paged) on request', async () => {
    const fake = fakeApi()
    fake.rewards.history = Array.from({ length: 7 }, (_, i) => ({
      id: 100 - i,
      action: 'save',
      points: 2,
      redeemable: false,
      status: 'recognized',
      createdAt: `2026-11-2${i}T12:00:00Z`,
      creator: { username: 'creator_1', displayName: 'Creator 1' },
      postId: 'p1',
    }))
    renderApp('/app/split', fake.api)
    const list = await screen.findByTestId('points-history')
    expect(within(list).getAllByRole('listitem')).toHaveLength(5)
    fireEvent.click(screen.getByRole('button', { name: 'Show full history' }))
    expect(within(screen.getByTestId('points-history')).getAllByRole('listitem')).toHaveLength(7)
  })

  it('the founder reviews qualified referrals and sees the simulated reconciliation', async () => {
    const fake = fakeApi('me', { founder: true })
    fake.rewards.points = { recognized: 0, redeemablePending: 0, redeemableApproved: 0, settled: 0, simulatedPointValueCents: 0, simulatedValueCents: 0 }
    fake.rewards.queue = [{ awardId: 7, referrer: 'creator_1', referred: 'creator_2', firstFollow: 'creator_3', createdAt: '2026-11-25T12:00:00Z' }]
    fake.rewards.overview = {
      recognized: 10,
      redeemablePending: 100,
      redeemableApproved: 0,
      settled: 0,
      revenueCents: 15001,
      creatorCents: 4000,
      poolCents: 2000,
      splitpostCents: 9001,
      openPoolCents: 2000,
      paused: false,
      ruleVersion: 'd6-v1',
    }
    renderApp('/app/split', fake.api)
    fireEvent.click(await screen.findByRole('link', { name: 'Founder: review referrals and rewards' }))
    const overview = within(await screen.findByTestId('rewards-overview'))
    expect(overview.getByText('$40.00')).toBeTruthy()
    expect(overview.getAllByText('$20.00')).toHaveLength(2) // fan pool and open pool
    fireEvent.click(within(screen.getByTestId('referral-queue')).getByRole('button', { name: 'Approve referral by creator_1' }))
    await waitFor(() => expect(fake.rewards.reviewed).toEqual([{ id: 7, approve: true }]))
    expect(await screen.findByText('Nothing waiting.')).toBeTruthy()
  })

  it('creators see their simulated 40% share, marked simulated', async () => {
    const fake = fakeApi()
    fake.rewards.earnings = [{ month: '2026-10-01', creatorCents: 4000 }]
    // Rewards live in My Split (Insights explains performance).
    renderApp('/app/split', fake.api)
    const money = within(await screen.findByTestId('simulated-earnings'))
    expect(money.getAllByText('Simulated').length).toBeGreaterThan(0)
    expect(money.getByText('October 2026')).toBeTruthy()
    expect(money.getAllByText(/\$40\.00/).length).toBeGreaterThan(0)
    expect(money.getByText(/Nothing is paid during the pilot/)).toBeTruthy()
    expect(screen.getByTestId('split-basic').textContent).not.toMatch(/\d+\s*%/)
  })

  it('the founder records simulated revenue (content ads need the creator) and closes a month', async () => {
    const f = fakeApi('me', { founder: true })
    f.rewards.overview = {
      recognized: 0,
      redeemablePending: 0,
      redeemableApproved: 100,
      settled: 0,
      revenueCents: 0,
      creatorCents: 0,
      poolCents: 0,
      splitpostCents: 0,
      openPoolCents: 0,
      paused: false,
      ruleVersion: 'd6-v1',
    }
    renderApp('/app/split/review', f.api)
    fireEvent.change(await screen.findByLabelText('Creator username'), { target: { value: '@creator_1' } })
    fireEvent.change(screen.getByLabelText('Net amount ($)'), { target: { value: '100' } })
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'Test campaign' } })
    fireEvent.click(screen.getByRole('button', { name: 'Record simulated revenue' }))
    await waitFor(() => expect(f.rewards.revenue[0]).toMatchObject({ kind: 'content_ad', creatorId: 'c1', netCents: 10000, note: 'Test campaign' }))
    expect(f.rewards.revenue[0].month).toMatch(/^\d{4}-\d{2}-01$/)
    fireEvent.click(screen.getByRole('button', { name: 'Close the month (simulated)' }))
    expect(await screen.findByText(/It reconciles to the cent\./)).toBeTruthy()
    expect(f.rewards.closed).toHaveLength(1)
  })
})

// ---------------------------------------------------------------------------
describe('governance (20261206000000): blocking, notices, appeals and the enforcement ladder', () => {
  const notice = (over: Partial<MemberNotice>): MemberNotice => ({
    id: 1,
    kind: 'content_hidden',
    targetType: 'comment',
    targetId: 'x',
    reason: 'harassment',
    excerpt: 'You are all terrible',
    endsAt: null,
    createdAt: new Date().toISOString(),
    read: false,
    appealStatus: null,
    canAppeal: true,
    sameModerator: false,
    ...over,
  })

  it('blocks from a profile after explaining what a block does, then shows the block with Unblock', async () => {
    const f = fakeApi()
    renderApp('/app/u/creator_2', f.api)
    fireEvent.click(await screen.findByRole('button', { name: 'More options for Creator 2' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Block Creator 2' }))
    const dialog = await screen.findByRole('dialog', { name: 'Block Creator 2?' })
    expect(dialog.textContent).toMatch(/won't see each other's profiles, posts or comments/)
    expect(dialog.textContent).toMatch(/Creator 2 isn't told/)
    expect(dialog.textContent).toMatch(/still report them after blocking/)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Block' }))
    const panel = await screen.findByTestId('blocked-profile')
    expect(panel.textContent).toMatch(/You blocked Creator 2/)
    expect(f.governance.blockCalls).toEqual([{ id: 'c2', block: true }])
    fireEvent.click(within(panel).getByRole('button', { name: 'Unblock @creator_2' }))
    expect(await screen.findByRole('heading', { name: 'Creator 2' })).toBeTruthy()
    expect(f.governance.blockCalls[1]).toEqual({ id: 'c2', block: false })
  })

  it('Settings links to your notices', async () => {
    const f = fakeApi()
    renderApp('/app/settings', f.api)
    expect((await screen.findByRole('link', { name: /Notices/ })).getAttribute('href')).toBe('/app/notices')
  })

  it('your profile lists the members you blocked, with Unblock', async () => {
    const f = fakeApi()
    await f.api.block('c3')
    renderApp('/app/settings/privacy', f.api)
    const list = await screen.findByTestId('blocked-members')
    expect(list.textContent).toMatch(/Creator 3.*@creator_3/)
    fireEvent.click(within(list).getByRole('button', { name: 'Unblock' }))
    await waitFor(() => expect(screen.queryByTestId('blocked-members')).toBeNull())
  })

  it('reports a comment by someone else, never your own', async () => {
    const f = fakeApi()
    const post = f.seedPost('c1', 'A post with comments')
    f.commentStore.push({ id: 'cm1', post, author: 'c2', body: 'An unkind comment', at: 1, deleted: false })
    renderApp(`/app/post/${post}`, f.api)
    fireEvent.click(await screen.findByRole('button', { name: 'Report this comment by Creator 2' }))
    const dialog = await screen.findByRole('dialog', { name: 'Report this comment' })
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Harassment or bullying' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send report' }))
    await within(dialog).findByTestId('report-sent')
    expect(f.reports[0]).toMatchObject({ targetType: 'comment', targetId: 'cm1', owner: 'c2', reason: 'harassment' })
  })

  it('Home says when your account is restricted and when there is a new notice', async () => {
    const f = fakeApi()
    f.governance.standing = { standing: 'restricted', endsAt: '2026-12-02T12:00:00Z' }
    f.governance.notices = [notice({ kind: 'restriction', targetType: null, canAppeal: true })]
    renderApp('/app', f.api)
    const banner = await screen.findByTestId('governance-banner')
    await waitFor(() => expect(banner.textContent).toMatch(/new notice/))
    expect(banner.textContent).toMatch(/restricted until .*2026.*can't post, comment or repost/)
    expect(within(banner).getByRole('link', { name: 'See your notices' }).getAttribute('href')).toBe('/app/notices')
  })

  it('notices say what happened and why, never who reported; you can appeal once', async () => {
    const f = fakeApi()
    f.governance.notices = [notice({ id: 7 }), notice({ id: 8, kind: 'appeal_reversed', canAppeal: false, read: true })]
    renderApp('/app/notices', f.api)
    const items = await screen.findAllByTestId('notice')
    expect(items[0].textContent).toMatch(/We hid your comment.*\(harassment or bullying\).*You are all terrible/)
    expect(items[1].textContent).toMatch(/Your appeal was successful/)
    expect(document.body.textContent).toMatch(/never say who reported/)
    fireEvent.click(within(items[0]).getByRole('button', { name: 'Appeal' }))
    fireEvent.change(within(items[0]).getByLabelText('Why should we look again?'), { target: { value: 'It was a quote from a film.' } })
    fireEvent.click(within(items[0]).getByRole('button', { name: 'Send appeal' }))
    await waitFor(() => expect(f.governance.appealed).toEqual([{ noticeId: 7, body: 'It was a quote from a film.' }]))
    expect((await screen.findAllByTestId('notice'))[0].textContent).toMatch(/Appeal sent/)
    expect(within((await screen.findAllByTestId('notice'))[0]).queryByRole('button', { name: 'Appeal' })).toBeNull()
    await waitFor(() => expect(f.governance.notices.every((n) => n.read)).toBe(true))
  })

  it('a moderator sees the account behind a report and takes the next step on the ladder', async () => {
    const f = fakeApi('me', { moderator: true })
    const p1 = f.seedPost('c1', 'Spammy post')
    const r = f.seedReport({
      reporter: 'c3',
      targetType: 'post',
      targetId: p1,
      owner: 'c1',
      reason: 'spam',
      details: null,
      snapshot: { body: 'Spammy post', author_username: 'creator_1', author_display_name: 'Creator 1' },
    })
    f.governance.record = {
      username: 'creator_1',
      displayName: 'Creator 1',
      standing: null,
      hiddenContent: 1,
      enforcements: [
        { id: 3, level: 'warning', reason: 'spam', startsAt: new Date().toISOString(), endsAt: null, liftedAt: null, liftedVia: null, active: false },
      ],
    }
    renderApp(`/app/moderation/${r}`, f.api)
    const record = await screen.findByTestId('member-record')
    expect(record.textContent).toMatch(/Creator 1 \(@creator_1\).*No limits now\. Hidden by moderators so far: 1/)
    expect(screen.getByRole('list', { name: 'Enforcement history' }).textContent).toMatch(/Warning.*Spam or scam/)
    fireEvent.click(screen.getByRole('button', { name: 'Restriction' }))
    expect((screen.getByLabelText('Days (1 to 30)') as HTMLInputElement).value).toBe('7')
    fireEvent.click(screen.getByRole('button', { name: 'Give a restriction' }))
    await waitFor(() => expect(f.governance.enforced).toEqual([{ memberId: 'c1', level: 'restriction', reason: 'spam', reportId: r, days: 7 }]))
    expect(await screen.findByText('Restriction recorded. @creator_1 has been notified.')).toBeTruthy()
  })

  it('SP-PRODUCT-004 (20270128400000): a reported sequenced take shows the moderator every piece, in order; an ordinary report shows none', async () => {
    const f = fakeApi('me', { moderator: true })
    const p1 = f.seedPost('c1', 'My take')
    const snapshot = { body: 'My take', author_username: 'creator_1', author_display_name: 'Creator 1', segments: [{ position: 1 }, { position: 2 }, { position: 3 }] } as unknown as Record<string, string | null>
    const r = f.seedReport({ reporter: 'c3', targetType: 'post', targetId: p1, owner: 'c1', reason: 'spam', details: null, snapshot })
    const plain = f.seedReport({ reporter: 'c3', targetType: 'post', targetId: p1, owner: 'c1', reason: 'spam', details: null, snapshot: { body: 'My take', author_username: 'creator_1', author_display_name: 'Creator 1' } })
    const asked: string[] = []
    f.api.modReportTakePieces = async (id) => {
      asked.push(id)
      return [
        { piece: 1, placement: 'before', atMs: null, durationMs: null, body: 'Hello first', video: null },
        { piece: 2, placement: 'pause', atMs: 3000, durationMs: 4000, body: null, video: { src: 'https://videos.test/clip2.mp4', poster: null } },
        { piece: 3, placement: 'after', atMs: null, durationMs: 2000, body: null, video: null },
      ]
    }
    renderApp(`/app/moderation/${r}`, f.api)
    const list = await screen.findByTestId('report-take-pieces')
    const items = within(list).getAllByTestId('report-take-piece')
    expect(items.map((x) => x.dataset.placement)).toEqual(['before', 'pause', 'after'])
    expect(items[0].textContent).toContain('Hello first')
    expect(items[1].textContent).toMatch(/At a pause at 0:03/)
    expect(within(items[1]).getByLabelText('Piece 2').getAttribute('src')).toBe('https://videos.test/clip2.mp4')
    expect(items[2].textContent).toContain('The clip is no longer kept.')
    expect(asked).toEqual([r])
    cleanup()
    renderApp(`/app/moderation/${plain}`, f.api)
    await screen.findByText('What was reported')
    expect(screen.queryByTestId('report-take-pieces')).toBeNull()
    expect(asked).toEqual([r])
  })

  it('appeals: a moderator is told when they took the original action, and can reverse or keep a decision', async () => {
    const f = fakeApi('me', { moderator: true })
    f.governance.appeals = [
      {
        id: 'a1',
        memberId: 'c1',
        memberUsername: 'creator_1',
        kind: 'content_hidden',
        targetType: 'post',
        targetId: 'p',
        reason: 'spam',
        excerpt: 'Buy now',
        body: 'This was a real recommendation.',
        status: 'open',
        createdAt: new Date().toISOString(),
        decidedAt: null,
        decisionNote: null,
        decidedOriginal: true,
        anotherModeratorAvailable: true,
        sameModerator: false,
      },
    ]
    renderApp('/app/moderation/appeals', f.api)
    const list = await screen.findByRole('list', { name: 'Open appeals' })
    expect(list.textContent).toMatch(/Hidden content.*Spam or scam.*@creator_1.*Buy now.*This was a real recommendation\./)
    expect(list.textContent).toMatch(/Another moderator should decide this one/)
    expect((within(list).getByRole('button', { name: 'Reverse' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('the sole-moderator exception: allowed only without another moderator, needs a reason, and is disclosed', async () => {
    const f = fakeApi('me', { moderator: true })
    f.governance.appeals = [
      {
        id: 'a1',
        memberId: 'c1',
        memberUsername: 'creator_1',
        kind: 'content_hidden',
        targetType: 'post',
        targetId: 'p',
        reason: 'spam',
        excerpt: 'Buy now',
        body: 'This was a real recommendation.',
        status: 'open',
        createdAt: new Date().toISOString(),
        decidedAt: null,
        decisionNote: null,
        decidedOriginal: true,
        anotherModeratorAvailable: false,
        sameModerator: false,
      },
    ]
    renderApp('/app/moderation/appeals', f.api)
    const list = await screen.findByRole('list', { name: 'Open appeals' })
    expect(within(list).getByTestId('sole-moderator').textContent).toMatch(/no other moderator is available.*conflict of interest.*the member is told/)
    fireEvent.click(within(list).getByRole('button', { name: 'Reverse' }))
    expect(await screen.findByText('Write a note first.')).toBeTruthy()
    expect(f.governance.decided).toEqual([])
    fireEvent.change(within(list).getByLabelText('Decision note (optional, never shown to the member)'), { target: { value: 'On review it was fine.' } })
    fireEvent.click(within(list).getByRole('button', { name: 'Reverse' }))
    await waitFor(() => expect(f.governance.decided).toEqual([{ id: 'a1', reverse: true }]))
  })

  it('a notice says when the same moderator reviewed your appeal', async () => {
    const f = fakeApi()
    f.governance.notices = [notice({ id: 9, kind: 'appeal_reversed', canAppeal: false, read: true, sameModerator: true })]
    renderApp('/app/notices', f.api)
    expect((await screen.findByTestId('same-moderator')).textContent).toMatch(/moderator who made the original decision reviewed your appeal/)
  })

  it('a serious violation can be acted on at once, with a required reason', async () => {
    const f = fakeApi('me', { moderator: true })
    const p1 = f.seedPost('c1', 'Threatening post')
    const r = f.seedReport({
      reporter: 'c3',
      targetType: 'post',
      targetId: p1,
      owner: 'c1',
      reason: 'sexual',
      details: null,
      snapshot: { body: 'x', author_username: 'creator_1', author_display_name: 'Creator 1' },
    })
    f.governance.record = { username: 'creator_1', displayName: 'Creator 1', standing: null, hiddenContent: 0, enforcements: [] }
    renderApp(`/app/moderation/${r}`, f.api)
    await screen.findByTestId('member-record')
    fireEvent.click(screen.getByRole('button', { name: 'Suspension' }))
    fireEvent.click(screen.getByRole('checkbox', { name: /Serious violation: act now/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Give a suspension' }))
    expect(await screen.findByText('Write a note first.')).toBeTruthy()
    fireEvent.change(screen.getByLabelText(/Note for the record \(optional, never shown to the member\)/), {
      target: { value: 'Explicit images sent to a minor.' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Give a suspension' }))
    await waitFor(() => expect(f.governance.enforced[0]).toMatchObject({ level: 'suspension', immediate: true, note: 'Explicit images sent to a minor.' }))
  })
})

// ---------------------------------------------------------------------------
describe('advertising (20261208000000): labelled, explainable, controllable', () => {
  const ad = (over: Partial<Ad> = {}): Ad => ({
    impressionId: 'imp1',
    advertiser: 'Budgetly',
    headline: 'Plan your month in minutes',
    body: 'See where your money goes.',
    ctaLabel: 'Try it free',
    landingUrl: 'https://budgetly.example/start',
    match: 'preference',
    matched: 'Software & apps',
    placement: 'content',
    creativeKind: 'text',
    mediaUrl: null,
    mediaAlt: null,
    shownWith: null,
    ...over,
  })

  it("an ad under someone else's post is labelled Sponsored, explains why, opens safely, and can be hidden", async () => {
    const f = fakeApi()
    const post = f.seedPost('c1', 'A post about budgets')
    f.ads.next = ad()
    renderApp(`/app/post/${post}`, f.api)
    const card = await screen.findByTestId('ad')
    expect(card.textContent).toMatch(/Sponsored · Budgetly/)
    expect(f.ads.calls).toEqual([{ surface: 'content', postId: post }])
    fireEvent.click(within(card).getByRole('button', { name: 'Why this ad' }))
    expect(within(card).getByTestId('why-this-ad').textContent).toMatch(/You chose "Software & apps".*never use your content interests, follows, searches/)
    const link = within(card).getByRole('link', { name: /Try it free/ })
    expect(link.getAttribute('rel')).toBe('noopener noreferrer sponsored')
    expect(link.getAttribute('target')).toBe('_blank')
    fireEvent.click(link)
    await waitFor(() => expect(f.ads.events.map((e) => e.kind)).toEqual(['view', 'click']))
    fireEvent.click(within(card).getByRole('button', { name: 'Hide this ad' }))
    await waitFor(() => expect(screen.queryByTestId('ad')).toBeNull())
    expect(f.ads.events.at(-1)).toEqual({ id: 'imp1', kind: 'hidden' })
  })

  it('a finished ad observer can never count a view (the cause of the old intermittent failure)', async () => {
    const original = globalThis.IntersectionObserver
    const callbacks: Array<{ el: Element; cb: IntersectionObserverCallback }> = []
    globalThis.IntersectionObserver = class {
      constructor(private cb: IntersectionObserverCallback) {}
      observe(el: Element) {
        callbacks.push({ el, cb: this.cb })
      }
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return []
      }
    } as unknown as typeof IntersectionObserver
    try {
      const f = fakeApi()
      const post = f.seedPost('c1', 'A post about budgets')
      f.ads.next = ad()
      renderApp(`/app/post/${post}`, f.api)
      const card = await screen.findByTestId('ad')
      await waitFor(() => expect(callbacks.some((c) => c.el === card || c.el.contains(card) || card.contains(c.el))).toBe(true))
      const stale = callbacks.find((c) => c.el === card || c.el.contains(card) || card.contains(c.el))!
      cleanup() // the slot's effect is cleaned up: its observer is finished
      stale.cb([{ target: stale.el, isIntersecting: true, intersectionRatio: 1 } as IntersectionObserverEntry], {} as IntersectionObserver)
      await new Promise((r) => setTimeout(r, 1300))
      expect(f.ads.events.filter((e) => e.kind === 'view')).toEqual([])
    } finally {
      globalThis.IntersectionObserver = original
    }
  })

  it('an ad counts as seen only after a second on screen in a tab the person is looking at', async () => {
    const original = globalThis.IntersectionObserver
    const callbacks: Array<{ el: Element; cb: IntersectionObserverCallback }> = []
    globalThis.IntersectionObserver = class {
      constructor(private cb: IntersectionObserverCallback) {}
      observe(el: Element) {
        callbacks.push({ el, cb: this.cb })
      }
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return []
      }
    } as unknown as typeof IntersectionObserver
    let visibility: DocumentVisibilityState = 'visible'
    const desc = Object.getOwnPropertyDescriptor(document, 'visibilityState')
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
    const setVisibility = (v: DocumentVisibilityState) => {
      visibility = v
      document.dispatchEvent(new Event('visibilitychange'))
    }
    try {
      // If this ever fails, the trace below says whether the test lost track of
      // the slot (synchronization) or the app counted a view it should not have
      // (a defect): observers registered, whether the card was still on the
      // page, and every ad event, with times.
      const t0 = Date.now()
      const trace: string[] = []
      const note = (what: string) => trace.push(`${Date.now() - t0}ms ${what}`)
      const f = fakeApi()
      try {
        const post = f.seedPost('c1', 'A post about budgets')
        f.ads.next = ad()
        renderApp(`/app/post/${post}`, f.api)
        const card = await screen.findByTestId('ad')
        note(`ad shown; observers so far ${callbacks.length}`)
        // The slot's observer is registered in an effect, which may run after the ad first appears.
        // Always the slot's current observer: if its effect runs again, the earlier observer is finished.
        const find = () => [...callbacks].reverse().find((c) => c.el === card || c.el.contains(card) || card.contains(c.el))
        await waitFor(() => expect(find()).toBeTruthy())
        note(`slot observer found; observers ${callbacks.length}; card on page ${card.isConnected}`)
        const show = (ratio: number) => {
          const slot = find()!
          note(`show ${ratio}; observers ${callbacks.length}; card on page ${card.isConnected}; events ${JSON.stringify(f.ads.events)}`)
          slot.cb([{ target: slot.el, isIntersecting: ratio > 0, intersectionRatio: ratio } as IntersectionObserverEntry], {} as IntersectionObserver)
        }
        show(1)
        setVisibility('hidden') // the person switched tabs straight away
        note('tab hidden')
        await new Promise((r) => setTimeout(r, 1300))
        expect(f.ads.events.filter((e) => e.kind === 'view')).toEqual([])
        setVisibility('visible')
        note('tab visible')
        show(0.3) // less than half on screen does not count
        await new Promise((r) => setTimeout(r, 1300))
        expect(f.ads.events.filter((e) => e.kind === 'view')).toEqual([])
        show(0.8)
        await waitFor(() => expect(f.ads.events.filter((e) => e.kind === 'view')).toEqual([{ id: 'imp1', kind: 'view' }]), { timeout: 2500 })
      } catch (e) {
        note(`failed; observers ${callbacks.length}; events ${JSON.stringify(f.ads.events)}`)
        console.error(`ad view test trace:\n${trace.join('\n')}`)
        throw e
      }
    } finally {
      globalThis.IntersectionObserver = original
      if (desc) Object.defineProperty(document, 'visibilityState', desc)
      else delete (document as { visibilityState?: unknown }).visibilityState
    }
  })

  it('the ad feedback buttons are at least 24px tall, so they stay apart when they wrap on a narrow phone (WCAG 2.5.8)', async () => {
    const f = fakeApi()
    const post = f.seedPost('c1', 'A post')
    f.ads.next = ad()
    renderApp(`/app/post/${post}`, f.api)
    const card = await screen.findByTestId('ad')
    for (const name of ['Relevant', 'Not relevant', 'Hide this ad', 'Report ad']) {
      expect(within(card).getByRole('button', { name }).className.split(' ')).toEqual(expect.arrayContaining(['inline-flex', 'min-h-6']))
    }
  })

  it('a content ad says whose post it is shown with, and the advertiser can be hidden from Why this ad', async () => {
    const f = fakeApi()
    const post = f.seedPost('c1', 'A post')
    f.ads.next = ad({ shownWith: 'Creator 1' })
    renderApp(`/app/post/${post}`, f.api)
    const card = await screen.findByTestId('ad')
    expect(card.textContent).toMatch(/Sponsored · shown with Creator 1's post/)
    fireEvent.click(within(card).getByRole('button', { name: 'Why this ad' }))
    fireEvent.click(within(card).getByRole('button', { name: "Don't show ads from Budgetly" }))
    await waitFor(() => expect(screen.queryByTestId('ad')).toBeNull())
    expect(f.ads.events.at(-1)).toEqual({ id: 'imp1', kind: 'hidden_advertiser' })
  })

  it('an image ad shows its picture with the text alternative from Splitpost storage', async () => {
    const f = fakeApi()
    const post = f.seedPost('c1', 'A post')
    f.ads.next = ad({
      creativeKind: 'image',
      mediaUrl: 'https://kpudeppgokpjhvaqrprn.supabase.co/storage/v1/object/public/ad-creatives/a.jpg',
      mediaAlt: 'A phone showing a monthly budget.',
    })
    renderApp(`/app/post/${post}`, f.api)
    const img = within(await screen.findByTestId('ad')).getByRole('img', { name: 'A phone showing a monthly budget.' })
    expect(img.getAttribute('src')).toMatch(/\/storage\/v1\/object\/public\/ad-creatives\/a\.jpg$/)
  })

  it('a contextual or non-personalized ad says so; no ad when nothing matches; never on your own post', async () => {
    const f = fakeApi()
    const post = f.seedPost('c1', 'Money talk')
    f.ads.next = ad({ match: 'context', matched: 'Money & business' })
    renderApp(`/app/post/${post}`, f.api)
    fireEvent.click(within(await screen.findByTestId('ad')).getByRole('button', { name: 'Why this ad' }))
    expect(screen.getByTestId('why-this-ad').textContent).toMatch(/Shown with Money & business posts\. Not based on anything about you\./)
    cleanup()
    const f2 = fakeApi()
    const mine = await f2.api.createPost('My own post')
    f2.ads.next = ad()
    renderApp(`/app/post/${mine}`, f2.api)
    await screen.findByText('My own post')
    expect(screen.queryByTestId('ad')).toBeNull()
    expect(f2.ads.calls).toEqual([])
  })

  it('Home shows one feed ad between sections without removing posts', async () => {
    const f = fakeApi()
    f.seedPost('c1', 'First post')
    f.seedPost('c1', 'Second post')
    f.follows.add(f.key('me', 'c1'))
    f.ads.next = ad({ placement: 'feed', match: 'general', matched: null })
    renderApp('/app', f.api)
    await screen.findByText('First post')
    expect(await screen.findByTestId('ad')).toBeTruthy()
    expect(screen.getByText('Second post')).toBeTruthy()
    expect(screen.getAllByTestId('ad')).toHaveLength(1)
  })

  it('BL-007: Ads and preferences left Edit profile for Settings, with sharing and blocked members; nothing about them changed', async () => {
    const f = fakeApi()
    renderApp('/app/profile?edit=1', f.api)
    expect(await screen.findByRole('heading', { name: 'About you' })).toBeTruthy()
    expect(screen.queryByTestId('ad-preferences')).toBeNull()
    expect(screen.queryByTestId('public-previews-setting')).toBeNull()
    expect(screen.queryByTestId('blocked-members')).toBeNull()
    expect(screen.getByRole('link', { name: 'Privacy, sharing and ads' }).getAttribute('href')).toBe('/app/settings/privacy')
    renderApp('/app/profile', f.api)
    expect((await screen.findAllByRole('link', { name: 'Privacy, sharing and ads' }))[0].getAttribute('href')).toBe('/app/settings/privacy')
    renderApp('/app/settings/privacy', f.api)
    expect(await screen.findByRole('heading', { name: 'Privacy, sharing and ads' })).toBeTruthy()
    expect(await screen.findByTestId('ad-preferences')).toBeTruthy()
    expect(await screen.findByTestId('public-previews-setting')).toBeTruthy()
  })

  it('ad preferences are optional, editable and removable, and explain the separation from content interests', async () => {
    const f = fakeApi()
    f.ads.exclusions = [{ kind: 'campaign', target: 'c9', label: 'Budgetly: Plan your month', createdAt: new Date().toISOString() }]
    renderApp('/app/settings/privacy', f.api)
    const box = await screen.findByTestId('ad-preferences')
    expect(box.textContent).toMatch(/Optional.*content interests, follows\s+and searches are never used for ads.*full access/)
    fireEvent.change(within(box).getByLabelText('Software & apps'), { target: { value: 'chosen' } })
    await waitFor(() => expect(f.ads.prefCalls).toEqual([{ category: 'software_apps', state: 'chosen' }]))
    fireEvent.click(within(box).getByRole('button', { name: 'Show again' }))
    await waitFor(() => expect(within(box).queryByRole('button', { name: 'Show again' })).toBeNull())
    fireEvent.click(within(box).getByRole('button', { name: 'Remove all ad preferences' }))
    await waitFor(() => expect(f.ads.cleared).toBe(1))
  })

  it('the founder onboards and approves an advertiser, activates a campaign and reads an aggregate report', async () => {
    const f = fakeApi('me', { founder: true })
    const base = {
      website: 'https://b.example',
      offering: 'An app',
      problem_solved: 'p',
      desired_outcome: 'o',
      customer_needs: 'n',
      objective: 'traffic' as const,
      conversion_action: 'Sign-up',
      eligibility_notes: null,
      categories: ['software_apps'],
      review_note: null,
    }
    f.ads.admin = {
      advertisers: [{ id: 'a1', name: 'Budgetly', status: 'pending', ...base }],
      campaigns: [
        {
          id: 'k1',
          advertiser_id: 'a1',
          advertiser: 'Budgetly',
          name: 'Spring',
          status: 'draft',
          placement: 'both',
          categories: ['software_apps'],
          context_topics: [],
          allow_general: false,
          starts_on: '2026-11-01',
          ends_on: '2026-12-31',
          daily_cap: 3,
          price_cents: 0,
          headline: 'H',
          body: 'B',
          cta_label: 'Go',
          landing_url: 'https://b.example',
        },
      ],
      categories: [{ slug: 'software_apps', label: 'Software & apps' }],
      topics: [{ slug: 'money', label: 'Money & business' }],
    }
    f.ads.report = {
      eligibleAudience: null,
      served: 3,
      impressions: 2,
      clicks: 1,
      ctr: 0.5,
      reach: null,
      relevant: 1,
      notRelevant: 0,
      hidden: 0,
      reported: 0,
      byMatch: { preference: { impressions: 2, clicks: 1 }, context: { impressions: 0, clicks: 0 }, general: { impressions: 0, clicks: 0 } },
      contentImpressions: 1,
      feedImpressions: 1,
      creativeKind: 'text',
      videoPlays: 0,
      videoCompletions: 0,
      verifiedConversions: 0,
      selfReportedConversions: null,
      advertiserSatisfaction: null,
      simulatedRevenueCents: 0,
    }
    renderApp('/app/ads', f.api)
    // Approving needs the Advertising Policy confirmation (founder decision, Nov 25).
    expect(((await screen.findByRole('button', { name: 'Approve Budgetly' })) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('checkbox', { name: /Meets the Advertising Policy.*Budgetly/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Approve Budgetly' }))
    await waitFor(() => expect(f.ads.reviews).toEqual([{ id: 'a1', approve: true }]))
    fireEvent.click(screen.getByRole('button', { name: 'Publish Spring' }))
    await waitFor(() => expect(f.ads.statuses).toEqual([{ id: 'k1', status: 'active', reason: 'Published from the Control Center' }]))
    fireEvent.click(screen.getByRole('button', { name: 'Report for Spring' }))
    const rep = await screen.findByTestId('campaign-report')
    expect(rep.textContent).toMatch(/Actual observations, aggregate only/)
    expect(rep.textContent).toMatch(/Eligible audience \(chose a matching category\)fewer than 10/)
    expect(rep.textContent).toMatch(/Click-through rate50\.0%/)
    fireEvent.change(screen.getByLabelText('Advertiser name'), { target: { value: 'Shop Co' } })
    fireEvent.change(screen.getByLabelText('What they sell'), { target: { value: 'Kitchen tools' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save advertiser' }))
    await waitFor(() => expect(f.ads.savedAdvertisers[0]).toMatchObject({ name: 'Shop Co', offering: 'Kitchen tools', objective: 'traffic' }))
    expect(screen.getByTestId('ad-demand').textContent).toMatch(/Software & appsfewer than 10/)
  })

  it('a campaign targets several approved categories with accessible checkboxes, and the report splits delivery by category once', async () => {
    const f = fakeApi('me', { founder: true })
    const adv = {
      id: 'a1',
      name: 'Pet & Kid Co',
      status: 'approved' as const,
      website: 'https://p.example',
      offering: 'Beds',
      problem_solved: 'p',
      desired_outcome: 'o',
      customer_needs: 'n',
      objective: 'sales' as const,
      conversion_action: 'Order',
      eligibility_notes: null,
      categories: ['pets', 'kids_family'],
      review_note: null,
    }
    const campaign = {
      id: 'k1',
      advertiser_id: 'a1',
      advertiser: 'Pet & Kid Co',
      name: 'Beds',
      status: 'active' as const,
      placement: 'both' as const,
      categories: ['pets', 'kids_family'],
      context_topics: [],
      allow_general: false,
      starts_on: '2026-11-01',
      ends_on: '2026-12-31',
      daily_cap: 3,
      price_cents: 0,
      headline: 'Beds that last',
      body: 'B',
      cta_label: 'See',
      landing_url: 'https://p.example',
    }
    f.ads.admin = {
      advertisers: [adv],
      campaigns: [campaign],
      categories: [
        { slug: 'kids_family', label: 'Kids & family products' },
        { slug: 'pets', label: 'Pets' },
        { slug: 'travel', label: 'Travel & experiences' },
      ],
      topics: [],
    }
    f.ads.report = {
      eligibleAudience: 15,
      served: 20,
      impressions: 17,
      clicks: 1,
      ctr: 0.0588,
      reach: 15,
      relevant: 0,
      notRelevant: 0,
      hidden: 1,
      reported: 0,
      byMatch: { preference: { impressions: 17, clicks: 1 }, context: { impressions: 0, clicks: 0 }, general: { impressions: 0, clicks: 0 } },
      categories: [
        { slug: 'pets', label: 'Pets' },
        { slug: 'kids_family', label: 'Kids & family products' },
      ],
      byCategory: [
        { slug: 'pets', label: 'Pets', impressions: 1, clicks: 0 },
        { slug: 'kids_family', label: 'Kids & family products', impressions: 16, clicks: 1 },
      ],
      contentImpressions: 9,
      feedImpressions: 8,
      creativeKind: 'text',
      videoPlays: 0,
      videoCompletions: 0,
      verifiedConversions: 4,
      selfReportedConversions: null,
      advertiserSatisfaction: null,
      simulatedRevenueCents: 0,
    }
    renderApp('/app/ads', f.api)
    // The campaign card names its categories.
    expect((await screen.findByText(/Categories: Pets, Kids & family products/)).textContent).toBeTruthy()
    // The form: a labelled group of checkboxes, described, with the count announced.
    const group = screen.getByRole('group', { name: 'Commercial categories (choose one or more)' })
    expect(group.getAttribute('aria-describedby')).toBeTruthy()
    expect(document.getElementById(group.getAttribute('aria-describedby')!)!.textContent).toMatch(/sensitive ones are never offered.*any of these.*counts once.*None chosen\./)
    fireEvent.click(within(group).getByRole('checkbox', { name: 'Pets' }))
    fireEvent.click(within(group).getByRole('checkbox', { name: 'Kids & family products' }))
    expect(within(group).getByText('2 chosen.')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Campaign name'), { target: { value: 'Beds for all' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save campaign (as draft)' }))
    await waitFor(() => expect(f.ads.savedCampaigns[0]).toMatchObject({ name: 'Beds for all', categories: ['pets', 'kids_family'] }))
    // The report: delivery by category adds up to the preference delivery.
    fireEvent.click(screen.getByRole('button', { name: 'Report for Beds' }))
    const rep = await screen.findByTestId('campaign-report')
    expect(rep.textContent).toMatch(/By preference \(impressions, clicks\)17, 1/)
    expect(rep.textContent).toMatch(/Chose Pets \(impressions, clicks\)1, 0/)
    expect(rep.textContent).toMatch(/Chose Kids & family products \(impressions, clicks\)16, 1/)
    expect(rep.textContent).toMatch(/Reach15/)
  })

  it('the founder previews, edits, publishes, pauses, resumes and ends campaigns, with delivery against the limit and a simulated label (UX-47)', async () => {
    const f = fakeApi('me', { founder: true })
    const adv = {
      id: 'a1',
      name: 'Hearth & Grain',
      status: 'approved' as const,
      website: 'https://h.example',
      offering: 'Flour',
      problem_solved: 'p',
      desired_outcome: 'o',
      customer_needs: 'n',
      objective: 'sales' as const,
      conversion_action: 'Order',
      eligibility_notes: null,
      categories: ['food_groceries'],
      review_note: null,
    }
    const base = {
      advertiser_id: 'a1',
      advertiser: 'Hearth & Grain',
      placement: 'both' as const,
      categories: ['food_groceries'],
      context_topics: [],
      allow_general: false,
      starts_on: '2026-11-01',
      ends_on: '2099-12-31',
      daily_cap: 3,
      price_cents: 0,
      body: 'Stone-milled.',
      cta_label: 'Shop now',
      landing_url: 'https://h.example/flour',
    }
    f.ads.admin = {
      advertisers: [adv],
      campaigns: [
        { ...base, id: 'k1', name: 'Spring', status: 'draft', headline: 'Flour for slow bakers', creative_kind: 'image', media_path: 'spring.jpg', media_alt: 'A loaf' },
        { ...base, id: 'k2', name: 'Summer', status: 'active', headline: 'Summer bread', delivery_limit: 10 },
        { ...base, id: 'k3', name: 'Autumn', status: 'paused', headline: 'Autumn bread' },
        { ...base, id: 'k4', name: 'Winter', status: 'completed', headline: 'Winter bread' },
      ],
      categories: [{ slug: 'food_groceries', label: 'Food & groceries' }],
      topics: [],
      creatives: [{ path: 'spring.jpg', type: 'image/jpeg', bytes: 1000 }],
    }
    f.ads.lifecycle = [
      {
        campaign_id: 'k2',
        delivery_limit: 10,
        served: 4,
        events: [
          { from: null, to: 'draft', reason: 'Created as a draft', by: 'Founder', at: '2026-12-01T10:00:00Z' },
          { from: 'draft', to: 'active', reason: 'Pilot launch', by: 'Founder', at: '2026-12-01T11:00:00Z' },
        ],
      },
    ]
    f.ads.report = {
      eligibleAudience: null,
      served: 4,
      impressions: 3,
      clicks: 1,
      ctr: 0.3333,
      reach: null,
      relevant: 0,
      notRelevant: 0,
      hidden: 0,
      reported: 0,
      byMatch: { preference: { impressions: 3, clicks: 1 }, context: { impressions: 0, clicks: 0 }, general: { impressions: 0, clicks: 0 } },
      contentImpressions: 1,
      feedImpressions: 2,
      creativeKind: 'video',
      videoPlays: 2,
      videoCompletions: 1,
      verifiedConversions: 0,
      selfReportedConversions: null,
      advertiserSatisfaction: null,
      simulatedRevenueCents: 12500,
    }
    renderApp('/app/ads', f.api)
    const rows = await screen.findAllByTestId('campaign-row')
    expect(rows.map((r) => within(r).getByTestId('campaign-status').textContent)).toEqual(['Draft', 'Live', 'Paused', 'Ended'])
    // Delivery against the limit, from the lifecycle read.
    expect(within(rows[1]).getByTestId('campaign-delivery').textContent).toMatch(/4 \/ 10 served · 40%/)
    expect(within(rows[1]).getByText(/Draft → Live by Founder\. Pilot launch/)).toBeTruthy()
    // Live is locked: no Edit. Ended: no actions at all.
    expect(screen.queryByRole('button', { name: 'Edit Summer' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Pause Summer' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /(Publish|Resume|Pause|Edit|End) Winter/ })).toBeNull()
    expect(within(rows[3]).getByText(/can't be changed or restarted/)).toBeTruthy()
    // Edit the draft: the preview shows the member card (Sponsored, both placements, the image) and follows the form.
    fireEvent.click(screen.getByRole('button', { name: 'Edit Spring' }))
    const edit = await screen.findByTestId('campaign-edit')
    const preview = within(edit).getByTestId('ad-preview')
    expect(within(preview).getByTestId('ad-preview-feed').textContent).toMatch(/Sponsored · Hearth & Grain.*Flour for slow bakers.*Stone-milled\..*h\.example.*Shop now/)
    expect(within(preview).getByTestId('ad-preview-content').textContent).toMatch(/Sponsored · shown with a creator's post/)
    expect((within(preview).getAllByRole('img', { name: 'A loaf' })[0] as HTMLImageElement).src).toBe('https://media.test/ad-creatives/spring.jpg')
    fireEvent.change(within(edit).getByLabelText('Headline'), { target: { value: 'Bake slower' } })
    expect(within(preview).getByTestId('ad-preview-feed').textContent).toMatch(/Bake slower/)
    fireEvent.change(within(edit).getByLabelText('Placement'), { target: { value: 'feed' } })
    expect(within(preview).queryByTestId('ad-preview-content')).toBeNull()
    fireEvent.change(within(edit).getByLabelText('Delivery limit (ads served in total, optional)'), { target: { value: '500' } })
    fireEvent.click(within(edit).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(f.ads.savedCampaigns[0]).toMatchObject({ id: 'k1', headline: 'Bake slower', placement: 'feed', delivery_limit: 500 }))
    expect(f.ads.events).toEqual([]) // a preview records nothing
    // Resume the paused one.
    fireEvent.click(screen.getByRole('button', { name: 'Resume Autumn' }))
    await waitFor(() => expect(f.ads.statuses).toContainEqual({ id: 'k3', status: 'active', reason: 'Resumed from the Control Center' }))
    // End needs a reason and is final.
    fireEvent.click(screen.getByRole('button', { name: 'End Spring' }))
    const endBtn = screen.getByRole('button', { name: 'End campaign Spring' }) as HTMLButtonElement
    expect(endBtn.disabled).toBe(true)
    fireEvent.change(within(screen.getByRole('group', { name: 'End Spring' })).getByLabelText('Reason (recorded)'), { target: { value: 'Advertiser cancelled' } })
    fireEvent.click(screen.getByRole('button', { name: 'End campaign Spring' }))
    await waitFor(() => expect(f.ads.statuses).toContainEqual({ id: 'k1', status: 'completed', reason: 'Advertiser cancelled' }))
    // The report: reach, CTR, video, delivery against the limit, and money labelled Simulated.
    fireEvent.click(screen.getByRole('button', { name: 'Report for Summer' }))
    const rep = await screen.findByTestId('campaign-report')
    expect(within(rep).getByTestId('campaign-tiles').textContent).toMatch(/3Valid impressions.*fewer than 10Unique reach.*1Outbound clicks.*33\.3%Click-through rate/)
    expect(within(rep).getByTestId('campaign-video').textContent).toMatch(/2 plays \(3 seconds\) · 1 watched to the end · 50% of plays/)
    expect(within(rep).getByTestId('campaign-delivery-report').textContent).toMatch(/4 \/ 10 served · 40%/)
    const sim = within(rep).getByTestId('campaign-simulated')
    expect(sim.textContent).toMatch(/Revenue attribution Simulated/)
    expect(sim.textContent).toMatch(/Revenue recorded \(simulated\)\$125\.00/)
    expect(sim.textContent).toMatch(/no money moves and nothing is paid/)
  })

  it('before 20261231920000 (member Production: no app_founder_ads_lifecycle) the ads page offers no delivery limit it would drop and no "recorded" reason', async () => {
    const f = fakeApi('me', { founder: true })
    const base = {
      advertiser_id: 'a1', advertiser: 'Hearth & Grain', placement: 'both' as const, categories: [], context_topics: [], allow_general: false,
      starts_on: '2026-11-01', ends_on: '2099-12-31', daily_cap: 3, price_cents: 0, body: 'Stone-milled.', cta_label: 'Shop now', landing_url: 'https://h.example/flour', creative_kind: 'text' as const,
    }
    f.ads.admin = {
      advertisers: [{ id: 'a1', name: 'Hearth & Grain', status: 'approved' as const, website: 'https://h.example', offering: 'Flour', problem_solved: 'p', desired_outcome: 'o', customer_needs: 'n', objective: 'sales' as const, conversion_action: 'Order', eligibility_notes: null, categories: [], review_note: null }],
      campaigns: [{ ...base, id: 'k1', name: 'Spring', status: 'draft', headline: 'Flour' }],
      categories: [],
      topics: [],
      creatives: [],
    }
    f.ads.lifecycle = null
    renderApp('/app/ads', f.api)
    await screen.findAllByTestId('campaign-row')
    expect(screen.queryByLabelText('Delivery limit (ads served in total, optional)')).toBeNull()
    expect(screen.queryByTestId('campaign-delivery')).toBeNull()
    // Nor a hint explaining a delivery limit the form has no field for.
    expect(screen.getByTestId('campaign-new').textContent).not.toMatch(/Delivery limit/)
    fireEvent.click(screen.getByRole('button', { name: 'Edit Spring' }))
    const edit = await screen.findByTestId('campaign-edit')
    expect(within(edit).queryByLabelText('Delivery limit (ads served in total, optional)')).toBeNull()
    expect(edit.textContent).not.toMatch(/Delivery limit/)
    fireEvent.change(within(edit).getByLabelText('Headline'), { target: { value: 'Bake slower' } })
    fireEvent.click(within(edit).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(f.ads.savedCampaigns[0]).toMatchObject({ id: 'k1', headline: 'Bake slower' }))
    expect(f.ads.savedCampaigns[0]).not.toHaveProperty('delivery_limit')
    fireEvent.click(screen.getByRole('button', { name: 'End Spring' }))
    const group = screen.getByRole('group', { name: 'End Spring' })
    expect(within(group).queryByLabelText('Reason (recorded)')).toBeNull()
    fireEvent.change(within(group).getByLabelText('Reason'), { target: { value: 'Advertiser cancelled' } })
    fireEvent.click(screen.getByRole('button', { name: 'End campaign Spring' }))
    await waitFor(() => expect(f.ads.statuses).toContainEqual({ id: 'k1', status: 'completed', reason: 'Advertiser cancelled' }))
  })
})

// ---------------------------------------------------------------------------
/** A hub figure's value alone (without its label, definition or line). */
function metricText(el: HTMLElement): string {
  return [...el.querySelectorAll('[data-testid="metric-value"], [data-testid="not-measured"]')].map((n) => n.textContent).join('')
}
function creatorInsightsFixture(over: Partial<CreatorInsights> = {}): CreatorInsights {
  return {
    days: 7,
    attention: {
      followers: 10,
      new_followers: 4,
      new_followers_before: 2,
      sources: { discover: 3, search: 1 },
      reached: 6,
      posts: 2,
      top_posts: [{ id: 'p1', excerpt: 'Budget tips', topic: 'money', views: 6, comments: 2, saves: 1, reposts: 0, shares: 1 }],
    },
    retention: { followers: 10, active_supporters: 3, clique: 2, returning: 4, connections_this_week: 5, connections_last_week: 3 },
    money: {
      actual_income_cents: 0,
      simulated_by_month: [{ month: '2026-10-01', creator_cents: 4000 }],
      ads_with_your_posts: [{ advertiser: 'Budgetly', campaign: 'Spring', impressions: 120, clicks: 6, posts: 2 }],
    },
    ...over,
  }
}
function overviewFixture(): FounderOverview {
  const weeks = Array.from({ length: 8 }, (_, i) => ({
    week_start: `2026-10-${String(5 + i * 7).padStart(2, '0')}T04:00:00Z`,
    connections: 10 + i,
    founder_dependent: 2,
    test: 1,
  }))
  return {
    generated_at: '2026-11-25T18:00:00Z',
    week_start: '2026-11-23T05:00:00Z',
    north_star: { kind: 'actual', definition: 'Unique (consumer, creator) pairs…', weeks },
    members: {
      kind: 'actual',
      active_members: 40,
      test_members: 3,
      registrations_this_week: 5,
      registration_cap: 200,
      registration_paused: false,
      by_referral: 7,
      activation_eligible: 10,
      activated: 6,
      retained: 8,
    },
    discovery: { kind: 'actual', searches_7d: 30, searches_with_results_7d: 25, follows_7d: 12, follows_from_search_7d: 4, follows_from_discover_7d: 5 },
    content: { kind: 'actual', posts_7d: 22, creators_posting_7d: 6, meaningful_comments_7d: 14 },
    rewards: { kind: 'simulated', recognized_points: 300, referrals_waiting: 2, open_pool_cents: 6240, revenue_cents: 31200 },
    advertising: { kind: 'actual', active_campaigns: 1, impressions_7d: 210, clicks_7d: 9, hidden_or_reported_7d: 1, members_with_preferences: 12 },
    governance: { kind: 'actual', open_reports: 0, oldest_open_report_hours: null, open_appeals: 1, blocks_7d: 0, active_limits: 0 },
    operations: { kind: 'actual', external_access_approved: false },
  }
}

describe('intelligence (20261210000000): what happened, what it means, what to do next', () => {
  it('the creator story rules follow the data', () => {
    const i = creatorInsightsFixture()
    const a = attentionStory(i)
    expect(a.happened).toBe('Every post was available to all 10 followers. 6 of them saw at least one.')
    expect(a.means).toMatch(/growing: 4 new followers, up from 2.*Most came from Discover\. 60% of followers saw something/)
    expect(attentionStory(creatorInsightsFixture({ attention: { ...i.attention, posts: 0 } })).next).toMatch(/Post something this week/)
    expect(retentionStory(i).happened).toMatch(/^5 followers connected.*up 2 on last week/)
    const m = moneyStory(i, null)
    expect(m.happened).toMatch(/would earn you \$40\.00 for October 2026/)
    expect(m.means).toMatch(/Spring \(Budgetly\) carried most of it: 120 impressions/)
    expect(
      contributionStory({
        connections_this_week: 2,
        connections_last_week: 1,
        referrals: { joined: 1, waiting_review: 1, approved: 0, not_approved: 0 },
        opportunities: [{ post_id: 'p', creator: 'Kofi', username: 'kofi', excerpt: 'x' }],
      }).next,
    ).toBe("Share Kofi's new post with someone who'd value it.")
  })

  it('Insights is one hub, from the header on every page (Profile included), for every member; three swipeable views with tabs and page indicators', async () => {
    const f = fakeApi()
    f.intel.creator = creatorInsightsFixture()
    renderApp('/app/profile', f.api)
    // UX-51: no Insights row on the profile (and no copy of its figures); the chart in the header opens the hub.
    await screen.findByTestId('profile-header')
    expect(screen.queryByTestId('insights-entry')).toBeNull()
    expect(screen.queryByTestId('insights-card')).toBeNull()
    fireEvent.click(within(screen.getByTestId('member-header')).getByRole('link', { name: 'Insights' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Insights' })).toBeTruthy()
    expect(within(screen.getByTestId('member-header')).getByRole('link', { name: 'Insights' }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByTestId('insights-post-hint').textContent).toMatch(/tap the eye/)
    cleanup()
    // Old links to the faces land on the page.
    renderApp('/app/profile?face=attention', f.api)
    const views = await screen.findByTestId('hub-views')
    // SP-UX-003 UX-07: Overview, Audience and Content, the Post insights pattern (tabs, arrow keys, indicators).
    const tabs = within(views).getAllByRole('tab')
    expect(tabs.map((t) => t.textContent)).toEqual(['Overview', 'Audience', 'Content'])
    expect(tabs[0].getAttribute('aria-selected')).toBe('true')
    expect(screen.getByTestId('hub-track').className).toMatch(/snap-x/)
    const dots = within(screen.getByTestId('hub-dots')).getAllByTestId('hub-dot')
    expect(dots.map((d) => d.getAttribute('data-active'))).toEqual(['true', 'false', 'false'])
    expect(screen.getByTestId('hub-view-audience').getAttribute('aria-hidden')).toBe('true')
    fireEvent.click(tabs[1])
    expect(screen.getByTestId('hub-view-audience').getAttribute('aria-hidden')).toBe('false')
    expect(dots.map((d) => d.getAttribute('data-active'))).toEqual(['false', 'true', 'false'])
    tabs[1].focus()
    fireEvent.keyDown(tabs[1], { key: 'ArrowRight' })
    expect(tabs[2].getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(tabs[2])
    // Audience: followers who saw a post (6 of 10, at or above 5), returning audience below 5 says so, and follow
    // sources below the minimum (Discover 3, Search 1) are never broken down.
    const audience = within(screen.getByTestId('hub-view-audience'))
    await waitFor(() => expect(metricText(audience.getByTestId('hub-followers-reached'))).toBe('6'))
    expect(audience.getByTestId('coverage-vs-reach').textContent).toBe('6 of 10 followers saw a post.')
    expect(metricText(audience.getByTestId('hub-returning'))).toBe('Fewer than 5')
    expect(audience.getByTestId('hub-returning').textContent).toMatch(/Viewed on 2 or more days$/)
    expect(audience.getByTestId('follow-sources').textContent).toMatch(/Shown once at least 5 new followers come from one place/)
    expect(audience.getByTestId('follow-sources').textContent).not.toMatch(/Discover|Search/)
    // Content: the thresholded fallback list, its topic and the change over the period.
    const content = within(screen.getByTestId('hub-view-content'))
    expect(content.getByTestId('top-posts').textContent).toMatch(/Budget tips.*6 reached/)
    expect(content.getByTestId('hub-topics').textContent).toMatch(/Money & business6/)
    expect(content.getByTestId('change-followers').textContent).toBe('New followers+42 the period before')
    expect(content.getByTestId('change-engaged').textContent).toBe('Engaged followers this week5Fewer than 5 last week')
    // No dense story paragraphs, and no "Actual" tag (UX-29 I15: every figure is measured).
    expect(screen.queryByText('What happened')).toBeNull()
    expect(screen.queryByTestId('insight-steps')).toBeNull()
    expect(screen.queryByText('Actual')).toBeNull()
  })

  it('UX-10: Overview says People reached and People engaged from the viewer summary, Fewer than 5 below the threshold, for the chosen period', async () => {
    const f = fakeApi()
    f.intel.creator = creatorInsightsFixture()
    const asked: number[] = []
    f.api.myAudienceSummary = async (days) => {
      asked.push(days ?? 30)
      return { suppressed: false, threshold: 5, uniqueViewers: 12, engagedViewers: 3, passiveViewers: 9, engagementRate: 0.25, followerViewers: 8, nonFollowerViewers: 4, cliqueViewers: 2, generalViewers: 10, days: days ?? 30, posts: 4 }
    }
    renderApp('/app/insights', f.api)
    const o = within(await screen.findByTestId('hub-view-overview'))
    await waitFor(() => expect(metricText(o.getByTestId('hub-reached'))).toBe('12'))
    expect(o.getByTestId('hub-reached').textContent).toMatch(/^People reached.*Last 28 days$/)
    expect(metricText(o.getByTestId('hub-engaged'))).toBe('3')
    expect(o.getByTestId('hub-followers').textContent).toBe('Followers0+4 new · 2 the period before')
    expect(o.getByTestId('hub-reached-split').textContent).toMatch(/Followers8.*Not following4/)
    expect(o.getAllByTestId('metric-info').length).toBeGreaterThan(0)
    expect(asked).toEqual([28])
    fireEvent.click(screen.getByRole('button', { name: 'Last 7 days' }))
    await waitFor(() => expect(asked).toEqual([28, 7]))
    await waitFor(() => expect(o.getByTestId('hub-reached').textContent).toMatch(/12Last 7 days$/))
    cleanup()
    // Below 5 people: no figure, the words; no split either.
    f.api.myAudienceSummary = async () => ({ suppressed: true, threshold: 5, uniqueViewers: null, engagedViewers: null, passiveViewers: null, engagementRate: null, followerViewers: null, nonFollowerViewers: null, cliqueViewers: null, generalViewers: null, days: 28, posts: 1 })
    renderApp('/app/insights', f.api)
    const q = within(await screen.findByTestId('hub-view-overview'))
    await waitFor(() => expect(metricText(q.getByTestId('hub-reached'))).toBe('Fewer than 5'))
    expect(metricText(q.getByTestId('hub-engaged'))).toBe('Fewer than 5')
    expect(q.queryByTestId('hub-reached-split')).toBeNull()
    cleanup()
    // Before the migration: Not measured yet, never 0.
    f.api.myAudienceSummary = async () => null
    renderApp('/app/insights', f.api)
    const n = within(await screen.findByTestId('hub-view-overview'))
    await waitFor(() => expect(metricText(n.getByTestId('hub-reached'))).toBe('Not measured yet'))
  })

  it('UX-07: Reach figures from app_creator_insights are suppressed below 5 people (Fewer than 5, no ring, no share)', async () => {
    const f = fakeApi()
    const i = creatorInsightsFixture()
    f.intel.creator = { ...i, attention: { ...i.attention, reached: 3 }, retention: { ...i.retention, returning: 2 } }
    renderApp('/app/insights', f.api)
    const a = within(await screen.findByTestId('hub-view-audience'))
    await waitFor(() => expect(metricText(a.getByTestId('hub-followers-reached'))).toBe('Fewer than 5'))
    expect(metricText(a.getByTestId('hub-returning'))).toBe('Fewer than 5')
    expect(a.queryByTestId('reach-ring')).toBeNull()
    expect(a.queryByTestId('coverage-vs-reach')).toBeNull()
    expect(screen.getByTestId('hub-views').textContent).not.toMatch(/\b3 of 10\b|30%/)
    cleanup()
    // Nobody yet is a plain 0 (no person behind it).
    f.intel.creator = { ...i, attention: { ...i.attention, reached: 0 } }
    renderApp('/app/insights', f.api)
    const z = within(await screen.findByTestId('hub-view-audience'))
    await waitFor(() => expect(metricText(z.getByTestId('hub-followers-reached'))).toBe('0'))
  })

  it('20270124100000: the server suppresses small counts itself (null, people_minimum) and the hub reads exactly as before', async () => {
    const f = fakeApi()
    const i = creatorInsightsFixture()
    // What the server answers for the fixture since 20270124100000: returning 4 and last week's 3 are null, sources
    // below 5 are folded and dropped, top posts with 5 or more views stay.
    f.intel.creator = {
      ...i,
      people_minimum: 5,
      follow_source_minimum: 5,
      attention: { ...i.attention, sources: {} },
      retention: { ...i.retention, returning: null, connections_last_week: null },
    }
    renderApp('/app/insights', f.api)
    const audience = within(await screen.findByTestId('hub-view-audience'))
    await waitFor(() => expect(metricText(audience.getByTestId('hub-followers-reached'))).toBe('6'))
    expect(audience.getByTestId('coverage-vs-reach').textContent).toBe('6 of 10 followers saw a post.')
    expect(metricText(audience.getByTestId('hub-returning'))).toBe('Fewer than 5')
    expect(audience.getByTestId('follow-sources').textContent).toMatch(/Shown once at least 5 new followers come from one place/)
    const content = within(screen.getByTestId('hub-view-content'))
    expect(content.getByTestId('top-posts').textContent).toMatch(/Budget tips.*6 reached/)
    expect(content.getByTestId('change-engaged').textContent).toBe('Engaged followers this week5Fewer than 5 last week')
    cleanup()
    // A small reach: null from the server reads Fewer than 5, with no ring or share, as a raw 3 did.
    f.intel.creator = { ...i, people_minimum: 5, attention: { ...i.attention, reached: null }, retention: { ...i.retention, returning: null } }
    renderApp('/app/insights', f.api)
    const a = within(await screen.findByTestId('hub-view-audience'))
    await waitFor(() => expect(metricText(a.getByTestId('hub-followers-reached'))).toBe('Fewer than 5'))
    expect(metricText(a.getByTestId('hub-returning'))).toBe('Fewer than 5')
    expect(a.queryByTestId('reach-ring')).toBeNull()
    expect(a.queryByTestId('coverage-vs-reach')).toBeNull()
    // The story rules never print a suppressed count or a share worked out from it.
    const st = { ...i, people_minimum: 5, attention: { ...i.attention, reached: null }, retention: { ...i.retention, returning: null, connections_last_week: null } }
    expect(attentionStory(st).happened).toBe('Every post was available to all 10 followers. Fewer than 5 of them saw at least one.')
    expect(attentionStory(st).means).not.toMatch(/% of followers/)
    expect(retentionStory(st).happened).toBe('5 followers connected with your posts this week (commented, saved, reposted, shared or opened one).')
    expect(retentionStory(st).means).toMatch(/Fewer than 5 returned on more than one day/)
  })

  it('Insights never hides a view: with nothing yet each says "Not measured yet" and how to start', async () => {
    const f = fakeApi()
    const empty = creatorInsightsFixture()
    f.intel.creator = {
      ...empty,
      attention: { followers: 0, new_followers: 0, new_followers_before: 0, sources: {}, reached: 0, posts: 0, top_posts: [] },
      retention: { followers: 0, active_supporters: 0, clique: 0, returning: 0, connections_this_week: 0, connections_last_week: 0 },
      money: { actual_income_cents: 0, simulated_by_month: [], ads_with_your_posts: [] },
    }
    renderApp('/app/insights', f.api)
    for (const id of ['hub-overview', 'hub-audience', 'content-insights']) expect(await screen.findByTestId(id)).toBeTruthy()
    expect(within(await screen.findByTestId('hub-first-post')).getByRole('link', { name: 'Create a post' }).getAttribute('href')).toBe('/app/new')
    expect(within(screen.getByTestId('follow-sources')).getByTestId('not-yet-measured').textContent).toBe('Not measured yet. Appears once someone follows you.')
    expect(within(screen.getByTestId('hub-top-posts')).getByTestId('not-yet-measured').textContent).toMatch(/once a post reaches 5 people/)
    // Without the intelligence functions at all, the views stay and say so.
    cleanup()
    const g = fakeApi()
    renderApp('/app/insights', g.api)
    await waitFor(() => expect(within(screen.getByTestId('hub-top-posts')).getByTestId('not-yet-measured').textContent).toBe('Not measured yet.'))
    expect(within(screen.getByTestId('hub-change')).getByTestId('not-yet-measured').textContent).toBe('Not measured yet.')
    expect(within(screen.getByTestId('hub-followers-reached')).getByTestId('not-measured').textContent).toBe('Not measured yet')
  })

  it('UX-20: nothing on Insights duplicates My Split: no contributions, referrals, qualification or amounts, only a link-out labelled Simulated', async () => {
    const f = fakeApi()
    f.intel.creator = creatorInsightsFixture()
    f.intel.contribution = {
      connections_this_week: 2,
      connections_last_week: 1,
      referrals: { joined: 2, waiting_review: 1, approved: 1, not_approved: 0 },
      opportunities: [{ post_id: 'p9', creator: 'Kofi', username: 'kofi', excerpt: 'Weekly budget' }],
    }
    renderApp('/app/insights', f.api)
    await within(await screen.findByTestId('content-insights')).findByTestId('top-posts')
    expect(screen.queryByTestId('contribution-insight')).toBeNull()
    expect(screen.queryByTestId('money-face')).toBeNull()
    // The Overview tile links out to My Split, labelled Simulated, with no amount.
    const tile = screen.getByTestId('insights-split-link')
    expect(tile.getAttribute('href')).toBe('/app/split')
    expect(tile.textContent!.trim()).toBe('EarningsSimulatedIn My Split')
    expect(within(screen.getByTestId('hub-view-overview')).getByTestId('insights-split-link')).toBe(tile)
    // Everything but that tile.
    const page = document.querySelector('main')!.textContent!.replace(tile.textContent!, '')
    expect(page).not.toMatch(/\$|Monetization|Your support|Referral|joined through your link|Connection Points|qualif|Simulated|earn/i)
  })

  it('UX-24: top posts come from the thresholded list, each opening its Post insights, with reached and engaged, and the posts below 5 people only counted', async () => {
    const f = fakeApi()
    f.intel.creator = creatorInsightsFixture()
    const asked: number[] = []
    f.api.myTopPosts = async (days) => {
      asked.push(days ?? 30)
      return {
        days: 28,
        threshold: 5,
        belowThreshold: 2,
        posts: [
          { id: 'tp1', excerpt: 'Jollof for twelve', topic: 'food', createdAt: new Date().toISOString(), uniqueViewers: 40, engagedViewers: 10, engagementRate: 0.25, likes: 9, comments: 3, saves: 2, reposts: 1, shareTaps: 1 },
          { id: 'tp2', excerpt: 'Market day', topic: null, createdAt: new Date().toISOString(), uniqueViewers: 7, engagedViewers: 1, engagementRate: 1 / 7, likes: 0, comments: 0, saves: 0, reposts: 0, shareTaps: 0 },
        ],
      }
    }
    renderApp('/app/insights', f.api)
    const list = within(await screen.findByTestId('top-posts'))
    fireEvent.click(screen.getByRole('tab', { name: 'Content' }))
    const links = list.getAllByRole('link')
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/app/post/tp1/insights', '/app/post/tp2/insights'])
    expect(links[0].textContent).toMatch(/Jollof for twelve.*40 reached · 10 engaged, see Post insights/)
    expect(screen.getByTestId('top-posts-below').textContent).toBe('2 more posts reached fewer than 5 people, so they aren’t listed.')
    // Topics: only those of the listed posts, by people reached.
    await waitFor(() => expect(screen.getByTestId('hub-topics').textContent).toMatch(/Food & cooking40/))
    // The fallback list (Budget tips, 6 views) isn't used when the thresholded list answers.
    expect(screen.queryByText('Budget tips')).toBeNull()
    expect(asked).toEqual([28])
    cleanup()
    // Every post under the threshold: the real reason, no figures.
    f.api.myTopPosts = async () => ({ days: 28, threshold: 5, belowThreshold: 3, posts: [] })
    renderApp('/app/insights', f.api)
    expect((await within(await screen.findByTestId('hub-top-posts')).findByTestId('not-yet-measured')).textContent).toBe(
      'Not measured yet. Your top posts show here once a post reaches 5 people. This protects their privacy.',
    )
  })

  it('opening a post records qualifying consumption', async () => {
    const f = fakeApi()
    const post = f.seedPost('c1', 'Opened post')
    renderApp(`/app/post/${post}`, f.api)
    await screen.findByText('Opened post')
    await waitFor(() => expect(f.intel.opens).toEqual([post]))
  })

  it('the Control Center shows the North Star with test data excluded, labels every figure, and exports', async () => {
    const f = fakeApi('me', { founder: true })
    f.intel.overview = overviewFixture()
    renderApp('/app/control', f.api)
    expect((await screen.findByTestId('north-star')).textContent).toBe('17')
    const cc = screen.getByTestId('control-center')
    expect(cc.textContent).toMatch(/North Star · Actual.*2 from founder-dependent activity · 1 test-data connections excluded/)
    expect(cc.textContent).toMatch(/Fan pool.*Simulated.*\$62\.40/)
    expect(cc.textContent).toMatch(/Test accounts.*Test data.*3/)
    expect(document.body.textContent).toMatch(/Business hypotheses.*Hypothesis.*Not validated\. Simulated money is never evidence of commercial success/)
    const csv = overviewCsv(f.intel.overview)
    expect(csv.split('\n')[0]).toBe('section,metric,value,kind')
    expect(csv).toMatch(/rewards,open_pool_cents,6240,simulated/)
    expect(csv).toMatch(/members,test_members,3,test/)
    expect(csv).toMatch(/hypothesis$/m)
    expect(founderStory(f.intel.overview).happened).toMatch(/^17 creator-consumer connections this week, up 6% on last week; 2 involve you\./)
  })

  it('the founder insight links its referral review recommendation to the referral review page', async () => {
    const f = fakeApi('me', { founder: true })
    f.intel.overview = overviewFixture()
    // 2 referrals waiting, no open report: the recommendation is the referral review, and it is a link to it.
    expect(founderStory(f.intel.overview)).toMatchObject({ next: 'Review 2 qualified referrals.', nextLink: '/app/split/review' })
    // Other recommendations carry no link yet: open reports come first, and nothing waiting means no review link.
    const reports = overviewFixture()
    reports.governance.open_reports = 3
    expect(founderStory(reports).nextLink).toBeUndefined()
    const none = overviewFixture()
    none.rewards.referrals_waiting = 0
    expect(founderStory(none).nextLink).toBeUndefined()
    f.rewards.queue = [{ awardId: 7, referrer: 'ada', referred: 'ben', firstFollow: 'cara', createdAt: '2026-12-07T00:00:00Z', reviewReasons: ['integrity_flag'] }]
    renderApp('/app/control', f.api)
    const link = await screen.findByTestId('insight-next-link')
    expect(link.textContent).toBe('Review 2 qualified referrals.')
    expect(link.getAttribute('href')).toBe('/app/split/review')
    fireEvent.click(link)
    expect(await screen.findByText('Qualified referrals waiting for review')).toBeTruthy()
    // The review page says why the automatic confirmation kept it for the founder.
    expect((await screen.findByTestId('referral-review-reasons')).textContent).toBe('Kept for your review: an integrity flag links the two accounts.')
  })

  it('a founder-related referral kept for review can be declined but not approved on the review page (D1)', async () => {
    const f = fakeApi('me', { founder: true })
    f.rewards.queue = [
      { awardId: 8, referrer: 'me', referred: 'dan', firstFollow: 'cara', createdAt: '2026-12-07T00:00:00Z', reviewReasons: ['integrity_flag'], founderRelated: true },
      { awardId: 9, referrer: 'me', referred: 'eve', firstFollow: 'cara', createdAt: '2026-12-07T00:00:00Z', reviewReasons: null, founderRelated: true },
    ]
    renderApp('/app/split/review', f.api)
    const items = await screen.findAllByTestId('referral-founder-related')
    expect(items).toHaveLength(2)
    expect(items[0].textContent).toContain('approving it needs the owner approval with a written justification')
    expect(items[1].textContent).toBe('This referral involves you.')
    const list = await screen.findByTestId('referral-queue')
    const rows = list.querySelectorAll('li')
    expect(rows[0].textContent).not.toContain('Approve')
    expect(rows[0].textContent).toContain('Reject')
    expect(rows[1].textContent).toContain('Approve')
  })

  it('the Control Center splits early access from the pilot by cohort and by period (20261228000000)', async () => {
    const f = fakeApi('me', { founder: true })
    f.intel.overview = overviewFixture()
    const period = (total: number, ea: number, pi: number) => ({
      from: null,
      to: '2026-12-01T00:00:00Z',
      connections: { kind: 'actual' as const, definition: 'pairs', total, founder_dependent: 0, early_access_consumers: ea, pilot_consumers: pi, test: 1 },
      registrations: 3,
      posts: 9,
      meaningful_comments: 2,
      follows: 4,
      recognized_points: { kind: 'simulated' as const, points: 120 },
    })
    f.intel.program = {
      generated_at: '2026-11-29T00:00:00Z',
      pilot_starts_at: null,
      pilot_started: false,
      joining_now: 'early_access',
      cohorts: {
        early_access: { active_members: 12, registrations: 10, by_referral: 4, activation_eligible: 8, activated: 6 },
        pilot: { active_members: 0, registrations: 0, by_referral: 0, activation_eligible: 0, activated: 0 },
      },
      periods: { early_access: period(7, 7, 0), pilot: null },
      pilot_weeks: [],
    }
    renderApp('/app/control', f.api)
    const box = await screen.findByTestId('early-access-pilot')
    expect(within(box).getByTestId('pilot-baseline').textContent).toMatch(/No pilot start set yet: everyone who joins now is in early access\./)
    expect(within(box).getByTestId('cohort-early_access').textContent).toMatch(/Early access.*12.*10 \(4\).*75% · 6 of 8/)
    expect(within(box).getByTestId('program-periods').textContent).toMatch(/Early access7 \(7 early access · 0 pilot\).*PilotStarts at the pilot start/)
    expect(within(box).queryByTestId('pilot-weeks')).toBeNull()
    cleanup()

    const g = fakeApi('me', { founder: true })
    g.intel.overview = overviewFixture()
    g.intel.program = {
      ...(f.intel.program as FounderProgram),
      pilot_starts_at: '2026-12-01T05:00:00Z',
      pilot_started: true,
      joining_now: 'pilot',
      periods: { early_access: period(7, 7, 0), pilot: { ...period(5, 3, 2), from: '2026-12-01T05:00:00Z' } },
      pilot_weeks: [{ week_start: '2026-11-30T05:00:00Z', from: '2026-12-01T05:00:00Z', connections: 5, founder_dependent: 0, early_access_consumers: 3, pilot_consumers: 2, test: 0 }],
    }
    renderApp('/app/control', g.api)
    const box2 = await screen.findByTestId('early-access-pilot')
    expect(within(box2).getByTestId('pilot-baseline').textContent).toMatch(/^Pilot started .*Pilot figures count only activity from then/)
    expect(within(box2).getByTestId('program-periods').textContent).toMatch(/Pilot5 \(3 early access · 2 pilot\)/)
    expect(within(box2).getByTestId('pilot-weeks').textContent).toMatch(/North Star, pilot weeks: 5 \(this week: 3 from early-access members, 2 from pilot members\)/)
  })

  it('without the migration the split is simply absent', async () => {
    const f = fakeApi('me', { founder: true })
    f.intel.overview = overviewFixture()
    renderApp('/app/control', f.api)
    await screen.findByTestId('north-star')
    await waitFor(() => expect(screen.queryByText('Loading early access and pilot figures…')).toBeNull())
    expect(screen.queryByTestId('early-access-pilot')).toBeNull()
  })

  it('members cannot open the Control Center', async () => {
    const f = fakeApi()
    renderApp('/app/control', f.api)
    expect(await screen.findByText('Only the founder can see this.')).toBeTruthy()
  })

  it('advertiser observations: small samples are called noise; high negative feedback leads to a review', () => {
    const base: CampaignReport = {
      eligibleAudience: 12,
      served: 300,
      impressions: 250,
      clicks: 10,
      ctr: 0.04,
      reach: 40,
      relevant: 5,
      notRelevant: 10,
      hidden: 4,
      reported: 1,
      byMatch: { preference: { impressions: 150, clicks: 8 }, context: { impressions: 0, clicks: 0 }, general: { impressions: 100, clicks: 2 } },
      contentImpressions: 200,
      feedImpressions: 50,
      creativeKind: 'text',
      videoPlays: 0,
      videoCompletions: 0,
      verifiedConversions: 1,
      selfReportedConversions: 4,
      advertiserSatisfaction: null,
      simulatedRevenueCents: 0,
    }
    const s = campaignStory(base)
    expect(s.means).toMatch(/Preference-based delivery clicked at 5\.3% against 2\.0% when not personalized\. 15 members found it not relevant/)
    expect(s.next).toMatch(/Review the creative and categories/)
    expect(campaignStory({ ...base, byMatch: { ...base.byMatch, preference: { impressions: 20, clicks: 1 } } }).means).toMatch(/Too few impressions yet/)
  })
})

describe('unified account and progressive onboarding (20261211000000, 20261212000000)', () => {
  it('who invited you is on Discover, where first run lands (follow only by choice); Not now is remembered; no My Split step (SP-ACT-001 R1.10, BL-005)', async () => {
    const f = fakeApi('me', { details: 'new' })
    seenWelcome()
    f.onb.inviter = { id: 'c1', username: 'creator_1', displayName: 'Creator 1', following: false, postingTopics: [] }
    renderApp('/app', f.api)
    await screen.findByRole('heading', { name: 'What are you into?' })
    // Not during first run itself.
    expect(screen.queryByTestId('inviter-card')).toBeNull()
    fireEvent.click(screen.getByTestId('interests-skip-top'))
    // The optional photo step is not where the inviter is shown either.
    expect(await screen.findByTestId('first-run-photo')).toBeTruthy()
    expect(screen.queryByTestId('inviter-card')).toBeNull()
    await skipPhotoStep()
    await screen.findByRole('heading', { name: 'Discover', level: 1 })
    const card = await screen.findByTestId('inviter-card')
    expect(within(card).getAllByText(/Creator 1/).length).toBeGreaterThan(0)
    expect(f.follows.has(f.key('me', 'c1'))).toBe(false)
    fireEvent.click(within(card).getByRole('button', { name: 'Not now' }))
    expect(within(card).getByText(/You can follow them from their profile any time/)).toBeTruthy()
    expect(f.follows.has(f.key('me', 'c1'))).toBe(false)
    expect(screen.queryByRole('heading', { name: 'How My Split works' })).toBeNull()
    expect(screen.queryByTestId('my-split-intro')).toBeNull()
    expect(screen.queryByRole('link', { name: 'Set up my creator profile' })).toBeNull()
    // The same first post for everyone: from Create.
    expect(screen.getAllByRole('link', { name: 'Create' })[0].getAttribute('href')).toBe('/app/new')
    cleanup()
    renderApp('/app/discover', f.api)
    await screen.findByRole('heading', { name: 'Discover', level: 1 })
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30))
    })
    expect(screen.queryByTestId('inviter-card')).toBeNull()
  })

  it('following the inviter is one tap and is recorded; then the card is not shown again', async () => {
    const f = fakeApi('me', { details: 'new' })
    seenWelcome()
    f.onb.inviter = { id: 'c1', username: 'creator_1', displayName: 'Creator 1', following: false, postingTopics: [] }
    renderApp('/app', f.api)
    await screen.findByRole('heading', { name: 'What are you into?' })
    fireEvent.click(screen.getByTestId('interests-skip-bottom'))
    await skipPhotoStep()
    const card = await screen.findByTestId('inviter-card')
    fireEvent.click(within(card).getByRole('button', { name: 'Follow Creator 1' }))
    expect(await within(card).findByText("You're following Creator 1.")).toBeTruthy()
    expect(f.follows.has(f.key('me', 'c1'))).toBe(true)
    // Another device: the inviter is followed, so nothing to ask.
    cleanup()
    window.localStorage.clear()
    f.onb.inviter = { ...f.onb.inviter!, following: true }
    renderApp('/app/discover', f.api)
    await screen.findByRole('heading', { name: 'Discover', level: 1 })
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30))
    })
    expect(screen.queryByTestId('inviter-card')).toBeNull()
  })

  it('BL-005: there is no separate creator setup on Profile; publishing is guided from Create for everyone', async () => {
    const f = fakeApi()
    renderApp('/app/profile?edit=1', f.api)
    expect(await screen.findByRole('heading', { name: 'About you' })).toBeTruthy()
    expect(screen.queryByTestId('creator-setup')).toBeNull()
    expect(screen.queryByText('Topics you post about')).toBeNull()
    cleanup()
    renderApp('/app/new', f.api)
    expect(await screen.findByTestId('first-post-guide')).toBeTruthy()
  })

  it('any member can ask to advertise from Settings; the request waits for review', async () => {
    const f = fakeApi()
    renderApp('/app/settings', f.api)
    expect((await screen.findByRole('link', { name: 'Advertise with Splitpost' })).getAttribute('href')).toBe('/app/advertise')
    cleanup()
    renderApp('/app/advertise', f.api)
    expect(await screen.findByRole('heading', { name: 'Tell us about your business' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Send my request' }))
    expect(await screen.findByText(/Please answer every question/)).toBeTruthy()
    expect(f.onb.adRequests).toHaveLength(0)
    const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
    fill('Business name', 'Budgetly')
    fill('Website', 'https://budgetly.example')
    fill('What do you offer?', 'A budgeting app')
    fill('What problem does it solve?', 'Money stress')
    fill('What do your customers need?', 'A simple plan')
    fill('What outcome do you want for them?', 'Save more')
    fill('What should people do after seeing your ad?', 'Start a free trial')
    const categories = screen.getByRole('group', { name: 'What you sell' })
    fireEvent.click(within(categories).getAllByRole('button')[0])
    fireEvent.click(screen.getByRole('button', { name: 'Send my request' }))
    expect(await screen.findByText(/Your request is with the Splitpost team/)).toBeTruthy()
    expect(f.onb.adRequests[0]).toMatchObject({ name: 'Budgetly', objective: 'awareness' })
    expect(await screen.findByText('Waiting for review')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Tell us about your business' })).toBeNull()
  })

  it('a member asks to delete their account only after confirming what it means', async () => {
    const f = fakeApi()
    renderApp('/app/privacy', f.api)
    fireEvent.click(await screen.findByRole('radio', { name: /Delete my account/ }))
    // The consequences are explained before the member confirms (pilot closure policy).
    const note = await screen.findByTestId('deletion-consequences')
    await waitFor(() => expect(note.textContent).toMatch(/4 recognition points are removed/))
    expect(note.textContent).toMatch(/100 reward-eligible points not yet allocated are cancelled/)
    expect(note.textContent).toMatch(/\$12\.40 of simulated earnings not yet settled are closed/)
    expect(note.textContent).toMatch(/never become Splitpost revenue.*not how real earnings would be treated/)
    const send = screen.getByRole('button', { name: 'Send request' }) as HTMLButtonElement
    expect(send.disabled).toBe(true)
    fireEvent.click(screen.getByRole('checkbox', { name: /I understand my account/ }))
    fireEvent.click(send)
    expect(await screen.findByText(/We've received your request to delete your account/)).toBeTruthy()
    expect(f.onb.requests[0]).toMatchObject({ kind: 'deletion', status: 'open' })
    fireEvent.click(await screen.findByRole('button', { name: 'Withdraw' }))
    await waitFor(() => expect(f.onb.requests[0].status).toBe('withdrawn'))
  })

  it('BL-009: the founder reviews waitlist applicants, approves a cohort and sends invitations from Control Center', async () => {
    const f = fakeApi('me', { founder: true, waitlistMaySend: true })
    renderApp('/app/control', f.api)
    const panel = await screen.findByTestId('waitlist-panel')
    expect(within(panel).getByTestId('waitlist-may-send').textContent).toBe('Invitations can be sent.')
    expect(within(panel).getByText('ava@example.test')).toBeTruthy()
    expect(within(panel).getByText(/Creator · wants to create · youtube \(1k 10k\) · from a creator link/)).toBeTruthy()
    const send = () => within(panel).getByRole('button', { name: /Send approved invitations/ }) as HTMLButtonElement
    expect(send().disabled).toBe(true)
    fireEvent.click(within(panel).getByRole('checkbox', { name: 'Select ava@example.test' }))
    fireEvent.change(within(panel).getByLabelText('Cohort'), { target: { value: 'creator' } })
    fireEvent.click(within(panel).getByRole('button', { name: 'Approve selected (1)' }))
    expect(await within(panel).findByText(/Approved: creator/)).toBeTruthy()
    fireEvent.click(send())
    fireEvent.click(within(panel).getByRole('button', { name: 'Yes, send' }))
    expect((await within(panel).findByTestId('waitlist-result')).textContent).toBe('1 invitations accepted by the email provider (delivery is confirmed separately)')
    // Never called delivered without the provider's confirmation.
    const counts = within(panel).getByTestId('waitlist-counts')
    expect(within(counts).getByText('Accepted by the email provider').nextSibling?.textContent).toBe('1')
    expect(within(counts).getByText('Delivery confirmed').nextSibling?.textContent).toBe('0')
    // An expired invitation can be replaced by the founder.
    fireEvent.click(within(panel).getByRole('button', { name: 'Send a new invitation' }))
    expect((await within(panel).findByTestId('waitlist-result')).textContent).toBe('A new invitation was accepted by the email provider. The old link no longer works.')
    expect(within(panel).queryByText('ava@example.test')).toBeNull()
    // A deletion request removes the applicant here and is queued for the waitlist.
    fireEvent.click(within(panel).getByRole('button', { name: 'Delete on request' }))
    fireEvent.click(within(panel).getByRole('button', { name: 'Yes, delete' }))
    expect(await within(panel).findByText(/1 deletion request\(s\) waiting to reach the waitlist/)).toBeTruthy()
    // A deletion request received by email, for anyone on the waitlist.
    fireEvent.change(within(panel).getByLabelText('Delete a waitlist applicant by email'), { target: { value: 'someone@example.test' } })
    fireEvent.click(within(panel).getByRole('button', { name: 'Delete everywhere' }))
    expect((await within(panel).findByTestId('waitlist-result')).textContent).toBe('Deleted from the waitlist and from review.')
  })

  it('BL-009: while external access is closed, Control Center says so and offers no send', async () => {
    const f = fakeApi('me', { founder: true })
    renderApp('/app/control', f.api)
    const panel = await screen.findByTestId('waitlist-panel')
    expect(within(panel).getByTestId('waitlist-may-send').textContent).toMatch(/Invitations are closed/)
    fireEvent.click(within(panel).getByRole('checkbox', { name: 'Select ava@example.test' }))
    fireEvent.click(within(panel).getByRole('button', { name: 'Approve selected (1)' }))
    await within(panel).findByText(/Approved: member/)
    expect((within(panel).getByRole('button', { name: /Send approved invitations/ }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('the Control Center manages registration, invitation links, switches and deletion requests', async () => {
    const f = fakeApi('me', { founder: true })
    f.onb.requests = [
      {
        id: 7,
        kind: 'deletion',
        status: 'open',
        createdAt: '2026-12-01T00:00:00Z',
        resolvedAt: null,
        details: 'Please delete',
        username: 'dee',
        displayName: 'Dee',
      },
    ]
    renderApp('/app/control', f.api)
    const links = await screen.findByTestId('invitation-links-panel')
    fireEvent.change(within(links).getByLabelText("Creator's username (optional)"), { target: { value: 'creator_1' } })
    fireEvent.click(within(links).getByRole('button', { name: 'Create link' }))
    expect(await within(links).findByText('For @creator_1')).toBeTruthy()
    fireEvent.click(within(links).getByRole('button', { name: 'Stop this link' }))
    expect(await within(links).findByText('Stopped')).toBeTruthy()

    const reg = await screen.findByTestId('registration-panel')
    fireEvent.click(within(reg).getByRole('checkbox', { name: /Accept new registrations/ }))
    fireEvent.click(within(reg).getByRole('button', { name: 'Save registration settings' }))
    expect(await within(reg).findByText('Saved and recorded.')).toBeTruthy()
    expect(f.onb.registrationCalls.at(-1)?.paused).toBe(false)

    const sw = await screen.findByTestId('switches-panel')
    expect((within(sw).getByRole('button', { name: 'Turn new video uploads on' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(within(sw).getByLabelText('Reason'), { target: { value: 'Review a complaint' } })
    fireEvent.click(within(sw).getByRole('button', { name: 'Turn advertising off' }))
    expect(await within(sw).findByText('Advertising: Off')).toBeTruthy()
    expect(f.onb.switchCalls[0]).toEqual({ feature: 'ads', enabled: false, reason: 'Review a complaint' })

    const pr = await screen.findByTestId('privacy-requests-panel')
    fireEvent.change(within(pr).getByLabelText('Type the username to confirm'), { target: { value: 'someone' } })
    fireEvent.click(within(pr).getByRole('button', { name: 'Delete this account' }))
    expect(await within(pr).findByText(/Type the confirmation exactly/)).toBeTruthy()
    fireEvent.change(within(pr).getByLabelText('Type the username to confirm'), { target: { value: 'dee' } })
    fireEvent.click(within(pr).getByRole('button', { name: 'Delete this account' }))
    await waitFor(() => expect(f.onb.deleted).toEqual([{ id: 7, username: 'dee' }]))
  })
})

describe('video posts (20261213000000)', () => {
  const chooseVideo = (name = 'IMG_0001.MOV', type = 'video/quicktime') =>
    fireEvent.change(screen.getByTestId('media-input'), { target: { files: [new File([new Uint8Array(2000)], name, { type })] } })

  it('while video posts are off, the composer offers no video', async () => {
    const f = fakeApi('me')
    renderApp('/app', f.api)
    await screen.findByRole('heading', { name: 'Home' })
    await act(async () => {})
    expect(screen.queryByRole('button', { name: 'Add video' })).toBeNull()
    expect(screen.queryByTestId('media-input')).toBeNull()
  })

  it('a member adds a video: it is checked, prepared, uploaded and checked by the server, then posted once with a player that never autoplays', async () => {
    const f = fakeApi('me', { video: true })
    renderApp('/app/new', f.api)
    fireEvent.click(await screen.findByRole('button', { name: 'Add video' }))
    chooseVideo()
    expect(await screen.findByText(/Ready to post · 0:20/)).toBeTruthy()
    expect(f.video.calls.slice(0, 4)).toEqual(['begin:post', 'upload:v1', 'verify:v1', 'poster:v1'])
    // One video per post: no photo or second video while it is attached.
    expect(screen.queryByRole('button', { name: 'Add video' })).toBeNull()
    expect(screen.getByRole('textbox', { name: 'Write a post' }).getAttribute('placeholder')).toBe("What's on your mind?")
    const post = screen.getByRole('button', { name: 'Publish' })
    expect(post.hasAttribute('disabled')).toBe(false)
    fireEvent.click(post)
    fireEvent.click(post)
    // Home after publishing (UX-46) never shows your own post (UX-43): View post opens it.
    fireEvent.click(await screen.findByRole('button', { name: 'View post' }))
    const player = (await screen.findByTestId('post-video-player')) as HTMLVideoElement
    expect(f.video.calls.filter((c) => c.startsWith('publish'))).toHaveLength(1)
    expect(player.getAttribute('src')).toMatch(/^https:\/\/videos\.test\/p\d+\.mp4$/)
    expect(player.getAttribute('poster')).toMatch(/-poster\.jpg$/)
    expect(player.hasAttribute('autoplay')).toBe(false)
    expect(player.getAttribute('preload')).toBe('none')
    expect(player.hasAttribute('controls')).toBe(true)
    expect(player.getAttribute('aria-label')).toBe('Video by Mia')
    // Swipes over the player never reach the screen.
    expect(screen.getByTestId('post-video').hasAttribute('data-no-swipe')).toBe(true)
    // The duration is spoken, not shown: the player shows it (SP-PRODUCT-007 correction).
    expect(screen.getByText('Video, 0:20').className).toBe('sr-only')
    expect(screen.queryByTestId('video-attachment')).toBeNull()
  })

  it('a video that cannot be used shows a clear message and can be removed; nothing is posted', async () => {
    const f = fakeApi('me', { video: true })
    renderApp('/app/new', f.api)
    fireEvent.click(await screen.findByRole('button', { name: 'Add video' }))
    chooseVideo('clip.hevc', 'video/mp4')
    expect(await screen.findByText(/Most Compatible/)).toBeTruthy()
    expect(f.video.calls).toEqual([])
    expect(screen.getByRole('button', { name: 'Publish' }).hasAttribute('disabled')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Remove video' }))
    expect(screen.queryByTestId('video-attachment')).toBeNull()
    // The server's check refuses too.
    f.video.verify = new AppApiError('video_codec')
    fireEvent.click(screen.getByRole('button', { name: 'Add video' }))
    chooseVideo()
    expect(await screen.findByText("That video couldn't be used. Please choose another one.")).toBeTruthy()
    expect(f.video.calls.some((c) => c.startsWith('publish'))).toBe(false)
    // Over five minutes: refused before any upload.
    fireEvent.click(screen.getByRole('button', { name: 'Remove video' }))
    const before = f.video.calls.length
    fireEvent.click(screen.getByRole('button', { name: 'Add video' }))
    chooseVideo('talk.long.mp4', 'video/mp4')
    expect(await screen.findByText(/longer than five minutes/)).toBeTruthy()
    expect(f.video.calls.length).toBe(before)
  })

  it('SP-PRODUCT-007: only your own profile asks for the posters your videos are missing, once, after it settles; a visitor\'s never does', async () => {
    const f = fakeApi()
    const list = vi.fn(async () => [] as Array<{ postId: string; uploadId: string }>)
    f.api.myVideosWithoutPoster = list
    renderApp('/app/u/creator_1', f.api)
    expect(await screen.findByRole('heading', { name: 'Creator 1' })).toBeTruthy()
    await new Promise((r) => setTimeout(r, 4_500))
    expect(list).not.toHaveBeenCalled()
    cleanup()
    renderApp('/app/profile', f.api)
    await waitFor(() => expect(list).toHaveBeenCalledTimes(1), { timeout: 6_000 })
  }, 15_000)

  it('a video without a poster shows its first frame, not a blank player; a failure that survives a fresh link says so, and Try again recovers', async () => {
    const f = fakeApi('me', { video: true })
    const links = f.api.videoLinks.bind(f.api)
    f.api.videoLinks = async (ids) => Object.fromEntries(Object.entries(await links(ids)).map(([id, l]) => [id, { ...l, poster: null }]))
    renderApp('/app/new', f.api)
    fireEvent.click(await screen.findByRole('button', { name: 'Add video' }))
    chooseVideo()
    expect(await screen.findByText(/Ready to post · 0:20/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    fireEvent.click(await screen.findByRole('button', { name: 'View post' }))
    let player = (await screen.findByTestId('post-video-player')) as HTMLVideoElement
    // Only the start of the file (metadata) loads, so the browser can draw the first frame; never autoplay.
    expect(player.getAttribute('src')).toMatch(/^https:\/\/videos\.test\/p\d+\.mp4#t=0\.1$/)
    expect(player.getAttribute('preload')).toBe('metadata')
    expect(player.hasAttribute('poster')).toBe(false)
    expect(player.hasAttribute('autoplay')).toBe(false)
    // SP-PRODUCT-007: the branded placeholder, not a dark box, until the first frame is drawn; then the frame alone.
    expect(screen.getByTestId('post-video-placeholder').className).toContain('from-brand-700')
    expect(player.className).toContain('bg-transparent')
    fireEvent.loadedData(player)
    expect(screen.queryByTestId('post-video-placeholder')).toBeNull()
    expect(player.className).toContain('bg-surface-media')
    // The first error asks once for a fresh link; a second one is a real failure, shown with a way forward.
    const before = f.video.calls.filter((c) => c.startsWith('links:')).length
    fireEvent.error(player)
    await waitFor(() => expect(f.video.calls.filter((c) => c.startsWith('links:')).length).toBe(before + 1))
    player = (await screen.findByTestId('post-video-player')) as HTMLVideoElement
    expect(screen.queryByTestId('post-video-error')).toBeNull()
    fireEvent.error(player)
    const alert = await screen.findByTestId('post-video-error')
    expect(alert.textContent).toMatch(/This video couldn't play\. Check your connection and try again/)
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(screen.queryByTestId('post-video-error')).toBeNull())
    await waitFor(() => expect(f.video.calls.filter((c) => c.startsWith('links:')).length).toBe(before + 2))
    expect(await screen.findByTestId('post-video-player')).toBeTruthy()
  })

  it('BL-001: one media picker tells photos from videos by the file itself, with every existing check kept', async () => {
    expect(mediaKindOf({ type: 'video/quicktime', name: 'IMG_1.MOV' })).toBe('video')
    expect(mediaKindOf({ type: '', name: 'IMG_2.MOV' })).toBe('video')
    expect(mediaKindOf({ type: '', name: 'IMG_3.HEIC' })).toBe('photo')
    expect(mediaKindOf({ type: 'image/png', name: 'a.png' })).toBe('photo')
    expect(mediaKindOf({ type: 'application/pdf', name: 'notes.pdf' })).toBeNull()
    const f = fakeApi('me', { video: true, photos: true })
    renderApp('/app/new', f.api)
    // SP-UX-003 UX-02: two clear actions on the one file input; each narrows what the device offers.
    const add = await screen.findByRole('button', { name: 'Add video' })
    const addPhoto = screen.getByRole('button', { name: 'Add photo' })
    const input = screen.getByTestId('media-input') as HTMLInputElement
    expect(input.accept).toMatch(/image\/\*/)
    expect(input.accept).toMatch(/video\/mp4/)
    const click = vi.spyOn(input, 'click').mockImplementation(() => undefined)
    fireEvent.click(addPhoto)
    expect(input.accept).toMatch(/image\/\*/)
    expect(input.accept).not.toMatch(/video/)
    fireEvent.click(add)
    expect(input.accept).toMatch(/video\/mp4/)
    expect(input.accept).not.toMatch(/image/)
    expect(click).toHaveBeenCalledTimes(2)
    click.mockRestore()
    // SP-PRODUCT-007 (visual first, Dec 23): text alone no longer posts; Publish waits for a photo or video.
    fireEvent.change(screen.getByRole('textbox', { name: 'Write a post' }), { target: { value: 'Just words' } })
    expect((screen.getByRole('button', { name: 'Publish' }) as HTMLButtonElement).disabled).toBe(true)
    // A video goes through the video pipeline.
    fireEvent.click(add)
    fireEvent.change(input, { target: { files: [new File([new Uint8Array(2000)], 'IMG_0001.MOV', { type: 'video/quicktime' })] } })
    expect(await screen.findByText(/Ready to post · 0:20/)).toBeTruthy()
    expect(f.video.calls[0]).toBe('begin:post')
    expect(f.photo.calls).toEqual([])
    // Something else is refused before anything is sent.
    fireEvent.click(screen.getByRole('button', { name: 'Remove video' }))
    fireEvent.change(await screen.findByTestId('media-input'), { target: { files: [new File(['x'], 'notes.pdf', { type: 'application/pdf' })] } })
    expect((await screen.findByRole('alert')).textContent).toMatch(/isn't a photo or a video Splitpost can use/)
  })

  it('BL-003 and BL-004: portrait videos keep their shape, and grid tiles show the poster or first frame with a video mark', async () => {
    expect(clampRatio(9 / 16)).toBeCloseTo(0.5625)
    expect(clampRatio(1)).toBe(1)
    expect(clampRatio(16 / 9)).toBeCloseTo(1.7778)
    expect(clampRatio(0.2)).toBe(0.5)
    expect(clampRatio(Number.NaN)).toBeCloseTo(16 / 9)
    const f = fakeApi('me', { video: true })
    const withPoster = f.seedPost('c1', 'Portrait clip')
    const noPoster = f.seedPost('c1', '')
    f.posts.find((p) => p.id === withPoster)!.media = { kind: 'video', width: 720, height: 1280, description: null, durationMs: 11000, poster: true }
    f.posts.find((p) => p.id === noPoster)!.media = { kind: 'video', width: 1280, height: 720, description: null, durationMs: 65000, poster: false }
    // (Profiles show posts as feed cards since SP-UX-001, so no page shows the grid tiles' video thumbnails now.)
    // The post itself: a portrait box, not a landscape one.
    renderApp(`/app/post/${withPoster}`, f.api)
    await screen.findAllByTestId('post-video-player')
    const boxes = screen.getAllByTestId('post-video').map((el) => el.firstElementChild as HTMLElement)
    expect(boxes.some((b) => b.getAttribute('data-ratio') === '0.563')).toBe(true)
  })

  it('SP-PRODUCT-007 media consistency: photos and videos share one feed frame (width, radius, margin, shape bounds, height cap), videos fill it (cover), whole in full screen', async () => {
    expect(mediaFrameRatio(9 / 16)).toEqual({ ratio: 0.8, clamped: true })
    expect(mediaFrameRatio(1)).toEqual({ ratio: 1, clamped: false })
    expect(mediaFrameRatio(16 / 9).ratio).toBeCloseTo(1.7778)
    expect(mediaFrameRatio(3)).toEqual({ ratio: 1.91, clamped: true })
    expect(mediaFrameRatio(Number.NaN)).toEqual({ ratio: 4 / 3, clamped: true })
    const f = fakeApi('me', { video: true, photos: true })
    const shapes: Array<[string, number, number]> = [
      ['portrait', 720, 1280],
      ['square', 1080, 1080],
      ['landscape', 1280, 720],
    ]
    const ids: Record<string, string> = {}
    for (const [name, width, height] of shapes) {
      for (const kind of ['photo', 'video'] as const) {
        const id = f.seedPost('c1', `${kind} ${name}`)
        f.posts.find((p) => p.id === id)!.media =
          kind === 'photo'
            ? { kind: 'photo', width, height, description: null }
            : { kind: 'video', width, height, description: null, durationMs: 11000, poster: true }
        ids[`${kind}-${name}`] = id
      }
    }
    for (const [name] of shapes) {
      const frames: HTMLElement[] = []
      for (const kind of ['photo', 'video'] as const) {
        const view = renderApp(`/app/post/${ids[`${kind}-${name}`]}`, f.api)
        const frame = (await screen.findAllByText(`${kind} ${name}`)) && (await waitFor(() => {
          const el = document.querySelector<HTMLElement>(`[data-media-frame="${kind}"]`)
          if (!el) throw new Error(`no ${kind} frame`)
          return el
        }))
        frames.push(frame.cloneNode(false) as HTMLElement)
        view.unmount()
      }
      const [photo, video] = frames
      // The same frame: full width (no narrowing width rule), the same corner radius, the same shape and height cap.
      for (const el of [photo, video]) {
        expect(el.className).toContain('w-full')
        expect(el.className).toContain('rounded-media')
        expect(el.style.width).toBe('')
        expect(el.style.maxHeight).toBe('min(80vh, 680px)')
      }
      expect(video.style.aspectRatio).toBe(photo.style.aspectRatio)
      expect(video.getAttribute('data-frame')).toBe(photo.getAttribute('data-ratio'))
    }
    // SP-PRODUCT-007 correction (Dec 23): a 9:16 clip in a 4:5 frame fills it edge to edge (cover, centred, no bands,
    // never stretched), and full screen shows the whole original (contain). The duration line is for screen readers only.
    renderApp(`/app/post/${ids['video-portrait']}`, f.api)
    const v = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-media-frame="video"]')
      if (!el) throw new Error('no video frame')
      return el
    })
    expect(v.getAttribute('data-ratio')).toBe('0.563')
    expect(v.getAttribute('data-frame')).toBe('0.800')
    const player = await waitFor(() => {
      const el = v.querySelector('video')
      if (!el) throw new Error('no player')
      return el
    })
    expect(player.dataset.fit).toBe('cover')
    expect(player.className).toContain('object-cover')
    expect(player.className).toContain('object-center')
    expect(player.className).not.toMatch(/(^|\s)object-contain(\s|$)/)
    expect(player.className).toContain('[&:fullscreen]:object-contain')
    expect(player.className).toContain('[&:-webkit-full-screen]:object-contain')
    expect(player.className).toContain('inset-0')
    expect(player.className).toContain('h-full')
    expect(player.className).toContain('w-full')
    const duration = screen.getByTestId('post-video-duration')
    expect(duration.className).toBe('sr-only')
    expect(duration.textContent).toBe('Video, 0:11')
  })

  it('the device test page: testers check, convert and upload privately, see the times, play the clip and copy the results', async () => {
    const f = fakeApi('me', { tester: true })
    renderApp('/app/video-test', f.api)
    expect(await screen.findByRole('heading', { name: 'Video device test' })).toBeTruthy()
    fireEvent.click(await screen.findByRole('button', { name: 'Choose a video' }))
    fireEvent.change(screen.getByTestId('video-test-input'), { target: { files: [new File([new Uint8Array(3000)], 'IMG_0002.MOV', { type: 'video/quicktime' })] } })
    const runs = await screen.findByRole('list', { name: 'Test runs' })
    expect(await within(runs).findByText('IMG_0002.MOV: Pass')).toBeTruthy()
    expect(within(runs).getByText(/Check \d+\.\d s; Convert \d+\.\d s; Upload \d+\.\d s; Server check/)).toBeTruthy()
    expect(f.video.calls[0]).toBe('begin:device_test')
    fireEvent.click(screen.getByRole('button', { name: 'Play the uploaded clip' }))
    const player = (await screen.findByTestId('video-test-player')) as HTMLVideoElement
    expect(player.hasAttribute('autoplay')).toBe(false)
    expect(player.getAttribute('preload')).toBe('none')
    const summary = screen.getByLabelText('Summary to send to the Splitpost team') as HTMLTextAreaElement
    expect(summary.value).toMatch(/Run 1: IMG_0002\.MOV \(video\/quicktime, 0\.0 MB\): Pass/)
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    fireEvent.click(screen.getByRole('button', { name: 'Copy results' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(summary.value))
    expect(await screen.findByText(/Copied\./)).toBeTruthy()
  })

  it('the device test page is for the founder and testers only', async () => {
    const f = fakeApi('me')
    renderApp('/app/video-test', f.api)
    expect(await screen.findByText('The video device test is for the founder and testers.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Choose a video' })).toBeNull()
  })

  it('release decision (20261220000000): with the cap set and no device test, the founder can switch video uploads on; without the cap, not', async () => {
    const f = fakeApi('me', { founder: true })
    renderApp('/app/control', f.api)
    const panel = await screen.findByTestId('video-readiness-panel')
    const sw = await screen.findByTestId('switches-panel')
    const turnOn = () => within(sw).getByRole('button', { name: 'Turn new video uploads on' }) as HTMLButtonElement
    expect(within(panel).getByText(/Device tests are optional/)).toBeTruthy()
    // The delivery estimate counts issued links, never claims them as plays.
    expect(within(panel).getByText('28.6 MB across 3 video links issued')).toBeTruthy()
    expect(within(panel).getByText(/not a play count/)).toBeTruthy()
    expect(within(panel).queryByText(/over \d+ plays?/)).toBeNull()
    expect(turnOn().disabled).toBe(true)
    fireEvent.change(within(panel).getByLabelText('Video storage cap (GB)'), { target: { value: '50' } })
    fireEvent.click(within(panel).getByRole('button', { name: 'Save cap' }))
    expect(await within(panel).findByText('Video storage cap saved.')).toBeTruthy()
    await waitFor(() => expect(turnOn().disabled).toBe(false))
    fireEvent.change(within(sw).getByLabelText('Reason'), { target: { value: 'Video released as part of the MVP' } })
    fireEvent.click(turnOn())
    expect(await within(sw).findByText('New video uploads: On')).toBeTruthy()
    expect(f.video.on).toBe(true)
    // No device test was created along the way.
    expect(f.video.tests).toHaveLength(0)
  })

  it('the founder records device tests for diagnosis and sets the cap; the cap is what lets video posts be switched on', async () => {
    const f = fakeApi('me', { founder: true })
    renderApp('/app/control', f.api)
    const panel = await screen.findByTestId('video-readiness-panel')
    const sw = await screen.findByTestId('switches-panel')
    const turnOn = () => within(sw).getByRole('button', { name: 'Turn new video uploads on' }) as HTMLButtonElement
    expect(turnOn().disabled).toBe(true)
    expect(within(panel).getAllByText('Not tested yet')).toHaveLength(3)
    fireEvent.change(within(panel).getByLabelText('Device'), { target: { value: 'iphone_safari' } })
    fireEvent.change(within(panel).getByLabelText(/Notes/), { target: { value: 'iPhone 15: all passed' } })
    fireEvent.click(within(panel).getByRole('button', { name: 'Record result' }))
    expect(await within(panel).findByText('Device test recorded.')).toBeTruthy()
    fireEvent.change(within(panel).getByLabelText('Device'), { target: { value: 'android_chrome' } })
    fireEvent.click(within(panel).getByRole('radio', { name: 'Did not pass' }))
    fireEvent.click(within(panel).getByRole('button', { name: 'Record result' }))
    await waitFor(() => expect(f.video.tests).toHaveLength(2))
    expect(f.video.tests[1]).toMatchObject({ device: 'android_chrome', passed: false })
    fireEvent.click(within(panel).getByRole('radio', { name: 'Passed' }))
    fireEvent.click(within(panel).getByRole('button', { name: 'Record result' }))
    await waitFor(() => expect(f.video.tests).toHaveLength(3))
    // Device tests alone never switch video on: the cap is still needed.
    expect(turnOn().disabled).toBe(true)
    fireEvent.change(within(panel).getByLabelText('Video storage cap (GB)'), { target: { value: '50' } })
    fireEvent.click(within(panel).getByRole('button', { name: 'Save cap' }))
    expect(await within(panel).findByText('Video storage cap saved.')).toBeTruthy()
    expect(f.video.capBytes).toBe(50 * 1073741824)
    await waitFor(() => expect(turnOn().disabled).toBe(false))
    fireEvent.change(within(sw).getByLabelText('Reason'), { target: { value: 'Both phones passed' } })
    fireEvent.click(turnOn())
    expect(await within(sw).findByText('New video uploads: On')).toBeTruthy()
    expect(f.video.on).toBe(true)
  })
})

describe('one consolidated member profile (UX-004-04)', () => {
  /** A member with a bio, a link in bio and a text, a photo and a video post. */
  function profiled() {
    const f = fakeApi('me', { creators: 3, video: true })
    for (const id of ['me', 'c1']) {
      f.setDetails(id, { bio: `Bio of ${id}.` })
      f.websites.set(id, `https://${id}.example.org`)
      f.seedPost(id, `Text from ${id}`)
      const photo = f.seedPost(id, `Photo from ${id}`)
      const video = f.seedPost(id, `Video from ${id}`)
      f.posts.find((p) => p.id === photo)!.media = { kind: 'photo', width: 1600, height: 1067, description: null }
      f.posts.find((p) => p.id === video)!.media = { kind: 'video', width: 720, height: 1280, description: null, durationMs: 11000, poster: true }
    }
    // c1 has two followers (me and c2), one of them in their Clique; me has one follower (c1).
    f.follows.add(f.key('me', 'c1'))
    f.follows.add(f.key('c2', 'c1'))
    f.clique.add(f.key('c2', 'c1'))
    f.follows.add(f.key('c1', 'me'))
    return f
  }
  /** The page's structure, in document order: what is shown and where, never the actions inside. */
  // Founder directive A (the approved hierarchy): cover and picture, name and username, bio and link, counts, the actions, then the content tabs.
  const SECTIONS = ['profile-header', 'profile-cover', 'profile-picture', 'profile-identity', 'member-about', 'member-website', 'profile-counts', 'profile-actions', 'profile-posts']
  function layout() {
    const page = screen.getByTestId('profile')
    return [...page.querySelectorAll<HTMLElement>('[data-testid]')].map((el) => el.dataset.testid!).filter((id) => SECTIONS.includes(id))
  }
  const countLabels = () => [...screen.getByTestId('profile-counts').querySelectorAll('dt')].map((dt) => dt.textContent)
  async function ready(path: string, api: AppApi) {
    renderApp(path, api)
    await screen.findByTestId('member-website')
    await waitFor(() => expect(within(screen.getByTestId('profile-posts')).getAllByTestId('post')).toHaveLength(3))
  }

  it('your profile and another member’s have the same layout and information, in the same order', async () => {
    const f = profiled()
    await ready('/app/profile', f.api)
    expect(screen.getByTestId('profile').dataset.context).toBe('owner')
    const owner = layout()
    const ownerCounts = countLabels()
    const ownerPosts = within(screen.getByTestId('profile-posts')).getAllByTestId('post').length
    cleanup()
    await ready('/app/u/creator_1', f.api)
    expect(screen.getByTestId('profile').dataset.context).toBe('visitor')
    expect(layout()).toEqual(owner)
    expect(owner).toEqual(SECTIONS)
    expect(countLabels()).toEqual(ownerCounts)
    expect(ownerCounts).toEqual(['Followers', 'Following'])
    // Text, photo and video posts as feed cards (the approved preview), the same for both.
    expect(within(screen.getByTestId('profile-posts')).getAllByTestId('post')).toHaveLength(ownerPosts)
    expect(ownerPosts).toBe(3)
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Posts'])
  })

  it('your own address (/app/u/<you>) is the same profile as /app/profile, not a preview of it', async () => {
    const f = profiled()
    await ready('/app/u/mia', f.api)
    expect(screen.getByTestId('profile').dataset.context).toBe('owner')
    const there = layout()
    expect(screen.getByRole('link', { name: 'Edit profile' })).toBeTruthy()
    expect(screen.queryByTestId('owner-entries')).toBeNull()
    cleanup()
    await ready('/app/profile', f.api)
    expect(layout()).toEqual(there)
  })

  it('founder directive A: the counts are Followers and Following on one compact row, from the member’s data; no In Cliques, Active supporters or Published content', async () => {
    const f = profiled()
    await ready('/app/u/creator_1', f.api)
    const counts = screen.getByTestId('profile-counts')
    expect(counts.textContent).toBe('Followers2Following1')
    expect(counts.className).toMatch(/flex/)
    cleanup()
    await ready('/app/profile', f.api)
    expect(screen.getByTestId('profile-counts').textContent).toBe('Followers1Following1')
    for (const gone of ['In Cliques', 'Active supporters', 'Published content']) expect(within(screen.getByTestId('profile-header')).queryByText(gone)).toBeNull()
  })

  it('on a database without relationships, the same two counts are shown', async () => {
    const f = profiled()
    const member = f.api.member.bind(f.api)
    f.api.member = async (u) => {
      const m = await member(u)
      if (!m) return m
      const { cliqueCount: _c, activeSupporterCount: _a, ...rest } = m
      return rest
    }
    await ready('/app/u/creator_1', f.api)
    expect(countLabels()).toEqual(['Followers', 'Following'])
  })

  it('only the actions change: Edit profile and Share for you; Follow, Join Clique and Share for someone else, and no paid Support in their menu', async () => {
    const f = profiled()
    await ready('/app/profile', f.api)
    const own = within(screen.getByTestId('profile-actions'))
    expect(own.getByRole('link', { name: 'Edit profile' }).getAttribute('href')).toBe('/app/profile?edit=1')
    expect(own.getByRole('button', { name: 'Share profile' })).toBeTruthy()
    expect(own.queryByRole('button', { name: /Follow|Join Clique/ })).toBeNull()
    expect(screen.queryByTestId('support-button')).toBeNull()
    // No profile menu (report, block) on your own profile; your posts keep their own menu (package C's post card).
    expect(screen.queryByRole('button', { name: /^More options for (?!your post)/ })).toBeNull()
    cleanup()
    renderApp('/app/u/creator_2', f.api)
    await screen.findByRole('heading', { name: 'Creator 2' })
    const theirs = within(screen.getByTestId('profile-actions'))
    expect(theirs.getByRole('button', { name: 'Follow Creator 2' }).className).toMatch(/bg-brand-600 text-paper/)
    expect(theirs.getByRole('button', { name: "Share Creator 2's profile" })).toBeTruthy()
    // Join Clique only once following (eligibility unchanged). SP-PRODUCT-007: no paid Support option, in the actions or
    // the profile menu (Report and Block stay there).
    expect(theirs.queryByRole('button', { name: /Join Clique/ })).toBeNull()
    expect(theirs.queryByTestId('support-button')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'More options for Creator 2' }))
    const menu = within(screen.getByTestId('profile-more'))
    expect(await menu.findByRole('button', { name: /Report/ })).toBeTruthy()
    expect(menu.queryByTestId('support-button')).toBeNull()
    expect(screen.getByTestId('profile-more').textContent).not.toMatch(/Support|\$\d|a month|membership|pay/i)
    expect(theirs.queryByRole('link', { name: 'Edit profile' })).toBeNull()
    // No editing control for visitors: no camera buttons, no Add profile picture.
    for (const id of ['profile-picture-camera', 'profile-picture-open', 'profile-add-picture', 'cover-edit']) expect(screen.queryByTestId(id)).toBeNull()
    expect(screen.queryByRole('link', { name: 'Edit profile' })).toBeNull()
    cleanup()
    // Someone you follow: Join Clique.
    await ready('/app/u/creator_1', f.api)
    // Join Clique in seafoam (founder directive A, D), with dark type on it: the on-accent-2 on accent-2 token pair, AA in
    // light and dark. Its only text colour: a second one (secondary's text-ink-800) won the cascade and was soft white in dark.
    const join = within(screen.getByTestId('profile-actions')).getByRole('button', { name: 'Join Clique (Creator 1)' })
    expect(join.classList.contains('bg-accent-2')).toBe(true)
    expect(join.className.split(/\s+/).filter((c) => /^text-(?!xs|sm|base|lg|xl|caption|meta|body|micro|title|subhead|left|right|center)/.test(c))).toEqual(['text-on-accent-2'])
    expect(screen.getByRole('button', { name: 'More options for Creator 1' })).toBeTruthy()
  })

  it('UX-51: the profile has no Insights, Help or Settings rows (yours or anyone else’s), and does not load insight figures', async () => {
    const f = profiled()
    f.intel.creator = creatorInsightsFixture()
    const insights = vi.spyOn(f.api, 'creatorInsights')
    await ready('/app/profile', f.api)
    for (const id of ['owner-entries', 'insights-entry', 'help-entry', 'settings-entry']) expect(screen.queryByTestId(id)).toBeNull()
    expect(screen.queryByText('Only you see this')).toBeNull()
    expect(screen.queryByText(/Getting started/)).toBeNull()
    const profile = within(screen.getByTestId('profile'))
    for (const href of ['/app/insights', '/app/help', '/app/settings']) expect(profile.queryAllByRole('link').some((l) => l.getAttribute('href') === href)).toBe(false)
    // Identity, counts, actions and content stay.
    expect(screen.getByTestId('profile-header')).toBeTruthy()
    expect(screen.getByTestId('profile-counts')).toBeTruthy()
    expect(profile.getByRole('link', { name: 'Edit profile' })).toBeTruthy()
    expect(screen.getByTestId('profile-posts')).toBeTruthy()
    expect(insights).not.toHaveBeenCalled()
    cleanup()
    await ready('/app/u/creator_1', f.api)
    for (const id of ['owner-entries', 'insights-entry', 'help-entry', 'settings-entry']) expect(screen.queryByTestId(id)).toBeNull()
    for (const name of [/Your account/, /Privacy, sharing and ads/, /Your data and privacy/, /Saved posts/]) expect(within(screen.getByTestId('profile')).queryByRole('link', { name })).toBeNull()
    expect(insights).not.toHaveBeenCalled()
  })

  it.each([
    ['a member', {}],
    ['a moderator', { moderator: true }],
    ['the founder', { moderator: true, founder: true }],
  ] as const)('UX-51: every destination removed from the profile stays reachable for %s: Insights and Settings in the header, Help & getting started in Settings, Sign out last in Settings', async (_who, opts) => {
    const f = fakeApi('me', opts)
    f.intel.creator = creatorInsightsFixture()
    renderApp('/app/profile', f.api)
    await screen.findByTestId('profile-header')
    const header = within(screen.getByTestId('member-header'))
    expect(header.getByRole('link', { name: 'Insights' }).getAttribute('href')).toBe('/app/insights')
    expect(header.getByRole('link', { name: 'Settings' }).getAttribute('href')).toBe('/app/settings')
    // Insights opens the hub.
    fireEvent.click(header.getByRole('link', { name: 'Insights' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Insights' })).toBeTruthy()
    // Settings: Help & getting started (with its progress), then the list, then Sign out at the very end.
    fireEvent.click(within(screen.getByTestId('member-header')).getByRole('link', { name: 'Settings' }))
    await screen.findByRole('heading', { level: 1, name: 'Settings' })
    const help = await screen.findByTestId('settings-help')
    expect(help.getAttribute('href')).toBe('/app/help')
    expect(help.textContent).toMatch(/Help & getting started.*Getting started.*App tour/)
    const signOut = screen.getByTestId('settings-sign-out')
    expect(within(signOut).getByRole('button', { name: 'Sign out' })).toBeTruthy()
    const column = screen.getByTestId('member-column')
    const last = [...column.querySelectorAll('a, button')].pop()!
    expect(signOut.contains(last)).toBe(true)
    expect(help.compareDocumentPosition(signOut) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // Help opens.
    fireEvent.click(help)
    expect(await screen.findByRole('heading', { level: 1, name: 'Help & getting started' })).toBeTruthy()
  })

  it('the link in bio is a clickable, safe link on both', async () => {
    const f = profiled()
    for (const [path, url] of [
      ['/app/profile', 'https://me.example.org'],
      ['/app/u/creator_1', 'https://c1.example.org'],
    ]) {
      await ready(path, f.api)
      const link = screen.getByTestId('member-website') as HTMLAnchorElement
      expect(link.tagName).toBe('A')
      expect(link.getAttribute('href')).toBe(url)
      expect(link.getAttribute('target')).toBe('_blank')
      expect(link.getAttribute('rel')).toBe('nofollow ugc noopener noreferrer')
      expect(within(screen.getByTestId('profile-header')).getByRole('link', { name: url.replace('https://', '') })).toBe(link)
      cleanup()
    }
  })

  it('there is no "See as others do", no presentation switch and no creator or supporter split', async () => {
    const f = profiled()
    for (const path of ['/app/profile', '/app/u/mia', '/app/u/creator_1']) {
      await ready(path, f.api)
      const page = screen.getByTestId('profile')
      expect(page.textContent).not.toMatch(/See as others|as others see|Preview|View as|public view/i)
      expect(page.textContent).not.toMatch(/\b(creator|supporter|fan) (profile|mode|view|account)\b|\bas a (creator|supporter|fan)\b/i)
      // No presentation switch: the only tabs are Posts, Reposts (where shares exist, UX-04) and Saved, on your own profile.
      const tabs = within(page).queryAllByRole('tab').map((t) => t.textContent)
      expect(tabs).toEqual(path !== '/app/u/creator_1' ? tabs.filter((t) => ['Posts', 'Reposts', 'Saved'].includes(t ?? '')) : [])
      // Your own profile never links to itself as a second presentation.
      // (Your posts' own bylines link to you, as on every post card.)
      expect(within(page).queryAllByRole('link').filter((a) => a.getAttribute('href') === '/app/u/mia' && !a.closest('[data-testid="post"]'))).toHaveLength(0)
      cleanup()
    }
  })

  it('an empty profile looks the same for both, with Create for you and what happens next for others', async () => {
    const f = fakeApi('me', { creators: 2 })
    renderApp('/app/profile', f.api)
    const own = await screen.findByTestId('profile-posts-empty')
    expect(within(own).getByRole('link', { name: 'Create your first post' }).getAttribute('href')).toBe('/app/new')
    cleanup()
    renderApp('/app/u/creator_2', f.api)
    const theirs = await screen.findByTestId('profile-posts-empty')
    expect(theirs.className).toBe(own.className)
    expect(theirs.textContent).toBe("Creator 2 hasn't posted yet. Follow them to see their posts on Home when they do.")
    expect(within(theirs).queryByRole('link')).toBeNull()
  })

  it('one identity block: the branded default cover with the picture over it, and no cover control yet (UX-10 step 1)', async () => {
    const f = profiled()
    await ready('/app/profile', f.api)
    const header = screen.getByTestId('profile-header')
    const cover = within(header).getByTestId('profile-cover')
    expect(cover.getAttribute('aria-hidden')).toBe('true')
    // Founder directive A: a circular picture (never an oval or a rounded square) in a clean ivory border.
    const avatar = header.querySelector('[data-avatar]')!
    expect(avatar.className).toMatch(/rounded-full/)
    expect(avatar.getAttribute('style')).not.toMatch(/border-radius/)
    expect(avatar.parentElement!.closest('.bg-paper')).toBeTruthy()
    expect(within(header).queryByRole('button', { name: /cover/i })).toBeNull()
    // Your own profile: Edit profile and Share profile.
    const own = within(screen.getByTestId('profile-actions'))
    expect(own.getByRole('link', { name: 'Edit profile' })).toBeTruthy()
    expect(own.getByRole('button', { name: 'Share profile' })).toBeTruthy()
    cleanup()
    // Another member: the same default cover (UX-37 option A), and Share profile is yours only.
    await ready('/app/u/creator_1', f.api)
    expect(within(screen.getByTestId('profile-header')).getByTestId('profile-cover')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Share profile' })).toBeNull()
  })

  it('Share profile copies the link to your profile where there is no share sheet', async () => {
    const f = profiled()
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await ready('/app/profile', f.api)
    fireEvent.click(screen.getByRole('button', { name: 'Share profile' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/app/u/mia`))
    expect(await screen.findByText('Profile link copied')).toBeTruthy()
  })

  it('your own profile has a Reposts tab (UX-04, named Reposts in r2): your reposts, newest first, each the original post by its creator; only you see it', async () => {
    const f = profiled()
    const theirs = (await f.api.memberPosts('c1')).slice(0, 2)
    const at = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()
    const shares = vi.fn(async (memberId: string, before?: PostCursor) => (memberId === 'me' && !before ? theirs.map((p, i) => ({ ...p, activityAt: at(i + 1) })) : []))
    f.api.memberShares = shares
    await ready('/app/profile', f.api)
    const tabs = within(await screen.findByTestId('profile-tabs'))
    const postsTab = tabs.getByRole('tab', { name: 'Posts' })
    const sharedTab = tabs.getByRole('tab', { name: 'Reposts' })
    expect(postsTab.getAttribute('aria-selected')).toBe('true')
    expect(within(screen.getByTestId('profile-posts')).getAllByTestId('post')).toHaveLength(3)
    fireEvent.click(sharedTab)
    expect(sharedTab.getAttribute('aria-selected')).toBe('true')
    const panel = screen.getByTestId('profile-shared')
    expect(panel.getAttribute('role')).toBe('tabpanel')
    expect(within(panel).getByTestId('profile-shared-private').textContent).toBe('Only you can see this')
    const items = within(panel).getAllByTestId('shared-item')
    expect(items).toHaveLength(2)
    // Each is the original post, attributed to its creator, with when you shared it.
    expect(items[0].textContent).toMatch(/^You reposted this · 1h.*Creator 1/)
    expect(items[0].textContent).toContain(theirs[0].body)
    expect(items[1].textContent).toContain(theirs[1].body)
    // Arrow keys move between the two tabs.
    fireEvent.keyDown(sharedTab, { key: 'ArrowLeft' })
    expect(postsTab.getAttribute('aria-selected')).toBe('true')
    cleanup()
    // Never on anyone else's profile, and their shares are never asked for.
    shares.mockClear()
    await ready('/app/u/creator_1', f.api)
    expect(screen.queryByTestId('profile-tabs')).toBeNull()
    expect(screen.queryByRole('tab')).toBeNull()
    expect(shares).not.toHaveBeenCalled()
  })

  it('the Reposts tab says plainly when you have reposted nothing yet, and is not there before the migration', async () => {
    const f = profiled()
    f.api.memberShares = async () => []
    await ready('/app/profile', f.api)
    fireEvent.click(await screen.findByRole('tab', { name: 'Reposts' }))
    const empty = screen.getByTestId('profile-shared-empty')
    expect(empty.textContent).toMatch(/No reposts yet/)
    expect(empty.textContent).not.toMatch(/\d+ (people|followers|views)/)
    expect(within(empty).getByRole('link', { name: /Discover/ }).getAttribute('href')).toBe('/app/discover')
    cleanup()
    f.api.memberShares = async () => null
    await ready('/app/profile', f.api)
    // Before the reposts migration: no Reposts tab; Posts and your own Saved remain.
    expect((await screen.findAllByRole('tab')).map((t) => t.textContent)).toEqual(['Posts', 'Saved'])
  })

  it('Saved tab (founder, Dec 11): Posts | Reposts | Saved on your own profile, your saved posts with the same list, a plain empty state, never on anyone else’s profile', async () => {
    const f = profiled()
    f.api.memberShares = async () => []
    const theirs = (await f.api.memberPosts('c1')).slice(0, 1)
    const savedPosts = vi.fn(async (before?: PostCursor) => (before ? [] : theirs))
    f.api.savedPosts = savedPosts
    await ready('/app/profile', f.api)
    const tabs = within(await screen.findByTestId('profile-tabs'))
    expect(tabs.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Posts', 'Reposts', 'Saved'])
    // Saved posts are only asked for when the tab opens.
    expect(savedPosts).not.toHaveBeenCalled()
    fireEvent.click(tabs.getByRole('tab', { name: 'Saved' }))
    const panel = screen.getByTestId('profile-saved')
    expect(within(panel).getByTestId('profile-saved-private').textContent).toBe('Only you can see this')
    await waitFor(() => expect(within(panel).getAllByTestId('post')).toHaveLength(1))
    expect(savedPosts).toHaveBeenCalled()
    cleanup()
    f.api.savedPosts = async () => []
    await ready('/app/profile?tab=saved', fakeApiWith(f.api))
    fireEvent.click(await screen.findByRole('tab', { name: 'Saved' }))
    expect((await screen.findByTestId('profile-saved-empty')).textContent).toBe("You haven't saved any posts yet.")
    cleanup()
    // Someone else's profile: no Saved tab, and your saved posts are never asked for, even with ?tab=saved.
    const asked = vi.fn(async () => [])
    f.api.savedPosts = asked
    await ready('/app/u/creator_1?tab=saved', fakeApiWith(f.api))
    expect(screen.queryByRole('tab', { name: 'Saved' })).toBeNull()
    expect(screen.queryByTestId('profile-saved')).toBeNull()
    expect(asked).not.toHaveBeenCalled()
  })
  /** A fresh api object (the switches are read once per api object), the same fake behind it. */
  const fakeApiWith = (api: AppApi): AppApi => ({ ...api })

  it('UX-44: the Followers and Following counts open their lists on your own profile; on someone else’s only while follow_lists_public is on', async () => {
    const f = profiled()
    await ready('/app/profile', f.api)
    expect(screen.getByTestId('profile-followers-link').getAttribute('href')).toBe('/app/u/mia/followers')
    expect(screen.getByTestId('profile-following-link').getAttribute('href')).toBe('/app/u/mia/following')
    expect(screen.getByRole('link', { name: '1 followers, see the list' })).toBeTruthy()
    cleanup()
    await ready('/app/u/creator_1', fakeApiWith(f.api))
    expect(screen.queryByTestId('profile-followers-link')).toBeNull()
    expect(screen.queryByTestId('profile-following-link')).toBeNull()
    cleanup()
    f.onb.features = { ...f.onb.features, followListsPublic: true }
    await ready('/app/u/creator_1', fakeApiWith(f.api))
    expect(screen.getByTestId('profile-followers-link').getAttribute('href')).toBe('/app/u/creator_1/followers')
  })

  it('UX-44 before 20261231700000 (member Production without app_member_follow_list): the counts are plain numbers and your own list route says the lists aren\u2019t available yet', async () => {
    const f = profiled()
    const { followLists: _absent, ...older } = f.onb.features
    f.onb.features = { ...older, followListsPublic: false }
    f.api.followList = async () => null
    const read = vi.spyOn(f.api, 'features')
    await ready('/app/profile', f.api)
    await waitFor(() => expect(read).toHaveBeenCalled())
    await act(async () => {})
    expect(screen.getByTestId('profile-counts').textContent).toMatch(/Followers1Following1/)
    expect(screen.queryByTestId('profile-followers-link')).toBeNull()
    expect(screen.queryByTestId('profile-following-link')).toBeNull()
    cleanup()
    renderApp('/app/u/mia/followers', fakeApiWith(f.api))
    expect(await screen.findByText("This list isn't available")).toBeTruthy()
    expect(screen.getByText('Followers and Following lists aren\u2019t available yet.')).toBeTruthy()
    expect(screen.queryByText(/Only the member can see/)).toBeNull()
  })

  it('UX-44: your Followers list shows each person with their picture, name and @username linking to their profile, Follow / Following, a search and paging', async () => {
    const f = profiled()
    f.follows.add(f.key('c2', 'me'))
    const unfollow = vi.spyOn(f.api, 'unfollow')
    const follow = vi.spyOn(f.api, 'follow')
    renderApp('/app/u/mia/followers', f.api)
    const list = await screen.findByRole('list', { name: 'Followers' })
    await waitFor(() => expect(within(list).getAllByTestId('follow-row')).toHaveLength(2))
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Followers (yours)')
    const row = within(list).getAllByTestId('follow-row').find((r) => r.textContent?.includes('Creator 1'))!
    expect(within(row).getByRole('link', { name: 'Creator 1' }).getAttribute('href')).toBe('/app/u/creator_1')
    expect(within(row).getByTestId('member-username').textContent).toBe('@creator_1')
    expect(within(row).getByTestId('member-avatar-link').getAttribute('href')).toBe('/app/u/creator_1')
    const button = within(row).getByRole('button', { name: 'Following Creator 1' })
    expect(button.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(button)
    await waitFor(() => expect(unfollow).toHaveBeenCalledWith('c1'))
    expect(await within(row).findByRole('button', { name: 'Follow Creator 1' })).toBeTruthy()
    const other = within(list).getAllByTestId('follow-row').find((r) => r.textContent?.includes('Creator 2'))!
    fireEvent.click(within(other).getByRole('button', { name: 'Follow Creator 2' }))
    await waitFor(() => expect(follow).toHaveBeenCalledWith('c2', 'profile'))
    // Search narrows the list on the server.
    fireEvent.change(screen.getByLabelText('Search followers'), { target: { value: 'zzz' } })
    expect((await screen.findByTestId('follow-list-empty')).textContent).toBe('No one in this list matches "zzz".')
    fireEvent.change(screen.getByLabelText('Search followers'), { target: { value: 'creator 2' } })
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Followers' })).getAllByTestId('follow-row')).toHaveLength(1))
  })

  it('UX-44: someone else’s lists say they are not available while follow_lists_public is off, and open while it is on', async () => {
    const f = profiled()
    renderApp('/app/u/creator_1/following', f.api)
    expect(await screen.findByText("This list isn't available")).toBeTruthy()
    cleanup()
    f.onb.features = { ...f.onb.features, followListsPublic: true }
    renderApp('/app/u/creator_1/following', fakeApiWith(f.api))
    const list = await screen.findByRole('list', { name: 'Following' })
    await waitFor(() => expect(within(list).getAllByTestId('follow-row').map((r) => r.textContent)).toEqual([expect.stringContaining('Mia')]))
    // Your own row has no Follow button.
    expect(within(list).queryByRole('button')).toBeNull()
  })

  it('UX-44: your own row never shows a Follow button, even while the app is still finding out who you are', async () => {
    const f = profiled()
    f.onb.features = { ...f.onb.features, followListsPublic: true }
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const me = f.api.me.bind(f.api)
    const meSpy = vi.spyOn(f.api, 'me').mockImplementation(() => gate.then(me))
    renderApp('/app/u/creator_1/following', f.api)
    const list = await screen.findByRole('list', { name: 'Following' })
    await waitFor(() => expect(within(list).getAllByTestId('follow-row').map((r) => r.textContent)).toEqual([expect.stringContaining('Mia')]))
    // The list is showing and who you are is not known yet: still no Follow on your own row.
    expect(meSpy).toHaveBeenCalled()
    expect(within(list).queryByRole('button')).toBeNull()
    release()
    await waitFor(() => expect(meSpy.mock.results.length).toBeGreaterThan(0))
    await act(async () => { await gate })
    expect(within(list).queryByRole('button')).toBeNull()
    expect(within(list).queryByText(/Follow/)).toBeNull()
  })

  it('UX-44: a long list loads more as you go (Show more where the browser can\u2019t tell)', async () => {
    const f = profiled()
    const page = (n: number, from: number) => Array.from({ length: n }, (_, i) => ({ id: `p${from + i}`, username: `person_${from + i}`, displayName: `Person ${from + i}`, followedAt: new Date(Date.UTC(2026, 10, 30) - (from + i) * 60_000).toISOString(), followedByMe: false }))
    const calls: Array<string | undefined> = []
    f.api.followList = async (_id, _kind, _q, before) => {
      calls.push(before)
      return before ? page(5, 30) : page(30, 0)
    }
    renderApp('/app/u/mia/following', f.api)
    const list = await screen.findByRole('list', { name: 'Following' })
    await waitFor(() => expect(within(list).getAllByTestId('follow-row')).toHaveLength(30))
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
    await waitFor(() => expect(within(list).getAllByTestId('follow-row')).toHaveLength(35))
    expect(calls).toEqual([undefined, page(30, 0)[29].followedAt])
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
  })

  it('UX-33: another member’s Reposts tab shows only while profile_reposts is on; not_found or the switch off means no tab', async () => {
    const f = profiled()
    const theirs = (await f.api.memberPosts('me')).slice(0, 1)
    const at = new Date(Date.now() - 3600_000).toISOString()
    const shares = vi.fn(async (memberId: string, before?: PostCursor) => (memberId === 'c1' && !before ? theirs.map((p) => ({ ...p, activityAt: at })) : []))
    f.api.memberShares = shares
    // Off (the default): no tab, and their reposts are never asked for.
    await ready('/app/u/creator_1', f.api)
    expect(screen.queryByTestId('profile-tabs')).toBeNull()
    expect(shares).not.toHaveBeenCalled()
    cleanup()
    // On: the tab, named for them, with their reposts and no "only you" note.
    f.onb.features = { ...f.onb.features, profileReposts: true }
    const on = fakeApiWith(f.api)
    await ready('/app/u/creator_1', on)
    const tabs = within(await screen.findByTestId('profile-tabs'))
    expect(screen.getByRole('tablist').getAttribute('aria-label')).toBe("Creator 1's profile")
    fireEvent.click(tabs.getByRole('tab', { name: 'Reposts' }))
    const panel = screen.getByTestId('profile-shared')
    expect(within(panel).queryByTestId('profile-shared-private')).toBeNull()
    const items = within(panel).getAllByTestId('shared-item')
    expect(items).toHaveLength(1)
    expect(items[0].textContent).toMatch(/^Creator 1 reposted this · 1h/)
    expect(items[0].textContent).toContain(theirs[0].body)
    // Their reposts are the original posts, by their creator (here, you).
    expect(within(items[0]).getByTestId('post').getAttribute('aria-label')).toBe('Post by Mia')
    cleanup()
    // Your own list says who can see it while the switch is on.
    await ready('/app/profile', fakeApiWith(f.api))
    fireEvent.click(await screen.findByRole('tab', { name: 'Reposts' }))
    expect(screen.queryByTestId('profile-shared-private')).toBeNull()
    expect(screen.getByTestId('profile-shared-visible').textContent).toBe('Members who can see your profile can see your reposts')
    cleanup()
    // The server says not_found (blocked, hidden, or the switch turned off meanwhile): no tab.
    f.api.memberShares = async () => {
      throw new AppApiError('not_found')
    }
    await ready('/app/u/creator_1', fakeApiWith(f.api))
    expect(screen.queryByTestId('profile-tabs')).toBeNull()
  })

  it('SP-PRODUCT-004 (profile_grid on): Posts and Reposts are tiles that open each post, marked and labelled, in the same order', async () => {
    const f = profiled()
    const mine = await f.api.memberPosts('me')
    const at = new Date(Date.now() - 3600_000).toISOString()
    const theirs = (await f.api.memberPosts('c1')).slice(0, 1)
    f.api.memberShares = async (memberId: string, before?: PostCursor) => (memberId === 'me' && !before ? theirs.map((p) => ({ ...p, activityAt: at })) : [])
    f.onb.features = { ...f.onb.features, profileGrid: true }
    renderApp('/app/profile', fakeApiWith(f.api))
    const grid = await screen.findByTestId('profile-grid')
    const tiles = within(grid).getAllByTestId('grid-tile')
    // The same posts in the same order as the list, each one link to its post, and no full cards.
    expect(tiles.map((t) => t.dataset.postId)).toEqual(mine.map((p) => p.id))
    expect(tiles.map((t) => t.getAttribute('href'))).toEqual(mine.map((p) => `/app/post/${p.id}`))
    expect(within(screen.getByTestId('profile-posts')).queryAllByTestId('post')).toHaveLength(0)
    const byKind = Object.fromEntries(tiles.map((t) => [t.dataset.kind, t]))
    expect(byKind.photo.getAttribute('aria-label')).toBe('Photo by Mia: Photo from me')
    expect(within(byKind.video).getByTestId('video-thumb-badge').textContent).toContain('0:11')
    expect(within(byKind.text).getByTestId('grid-tile-text').textContent).toBe('Text from me')
    expect(within(grid).queryByTestId('grid-tile-repost')).toBeNull()
    // Reposts: the original by its creator, marked and labelled as your repost.
    fireEvent.click(screen.getByRole('tab', { name: 'Reposts' }))
    const shared = within(await screen.findByTestId('profile-shared'))
    const repost = shared.getByTestId('grid-tile')
    expect(repost.dataset.postId).toBe(theirs[0].id)
    expect(within(repost).getByTestId('grid-tile-repost')).toBeTruthy()
    // Named for what it shows, in order (WCAG 2.5.3): a video tile says its length, as its badge does.
    const sharedMedia = theirs[0].media
    const sharedWhat = sharedMedia?.kind === 'photo' ? 'Photo by Creator 1' : sharedMedia?.kind === 'video' ? `Video by Creator 1, ${formatDuration(sharedMedia.durationMs)}` : 'Post by Creator 1'
    expect(repost.getAttribute('aria-label')).toBe(`You reposted. ${sharedWhat}: ${theirs[0].body}`)
    expect(repost.getAttribute('aria-label')).toContain((repost.textContent ?? '').replace(/\s+/g, ' ').trim())
    expect(shared.getByTestId('profile-shared-private')).toBeTruthy()
    // Opening a tile opens the post.
    fireEvent.click(repost)
    await screen.findByRole('heading', { name: 'Post by Creator 1' })
  })

  it('SP-PRODUCT-004 (profile_grid on): older pages load in the grid, and Back from a post keeps them', async () => {
    const f = profiled()
    for (let i = 0; i < 22; i++) f.seedPost('me', `Older text ${i}`, Date.now() - (i + 2) * 86_400_000)
    // Pages of 20 on (time, id), newest first, as the server sends them.
    const everything = f.api.memberPosts.bind(f.api)
    const pages = vi.fn(async (memberId: string, before?: PostCursor) => {
      const all = await everything(memberId)
      const after = before ? all.filter((p) => p.createdAt < before.createdAt || (p.createdAt === before.createdAt && p.id < before.id)) : all
      return after.slice(0, 20)
    })
    f.api.memberPosts = pages
    f.onb.features = { ...f.onb.features, profileGrid: true, ux13Navigation: true }
    renderApp('/app/profile', fakeApiWith(f.api))
    const grid = await screen.findByTestId('profile-grid')
    await waitFor(() => expect(within(grid).getAllByTestId('grid-tile')).toHaveLength(20))
    // The first page draws a moment before its "more" button (the page's cursor settles after it): wait for the button.
    fireEvent.click(await within(grid).findByTestId('profile-grid-more'))
    await waitFor(() => expect(within(grid).getAllByTestId('grid-tile')).toHaveLength(25))
    expect(within(grid).queryByTestId('profile-grid-more')).toBeNull()
    const last = within(grid).getAllByTestId('grid-tile')[24]
    const calls = pages.mock.calls.length
    fireEvent.click(last)
    await screen.findByRole('heading', { name: 'Post by Mia' })
    fireEvent.click(await screen.findByRole('button', { name: 'Back' }))
    const again = await screen.findByTestId('profile-grid')
    await waitFor(() => expect(within(again).getAllByTestId('grid-tile')).toHaveLength(25))
    // The older page came from the grid's kept pages, not from another request for it.
    expect(pages.mock.calls.slice(calls).filter(([, before]) => before !== undefined)).toHaveLength(0)
  })

  it('SP-PRODUCT-004 (profile_grid on): with large text, tiles take two columns instead of three', async () => {
    const f = profiled()
    f.onb.features = { ...f.onb.features, profileGrid: true }
    document.documentElement.style.fontSize = '20px'
    try {
      renderApp('/app/profile', fakeApiWith(f.api))
      const grid = await screen.findByTestId('profile-grid')
      expect(grid.dataset.columns).toBe('2')
      expect(grid.querySelector('ul')!.className).toContain('grid-cols-2')
      cleanup()
      document.documentElement.style.fontSize = ''
      renderApp('/app/profile', fakeApiWith(f.api))
      const normal = await screen.findByTestId('profile-grid')
      expect(normal.dataset.columns).toBeUndefined()
      expect(normal.querySelector('ul')!.className).toContain('grid-cols-3')
    } finally {
      document.documentElement.style.fontSize = ''
    }
  })
})

describe('Home with reposts, one card per original post (SP-UX-002 M4, 20261231700000)', () => {
  const A = { id: 'c1', username: 'creator_1', displayName: 'Creator 1' }
  const B = { id: 'c2', username: 'creator_2', displayName: 'Creator 2' }
  const H = 3600_000
  /** D (me) follows c1, c2 and c3; c4 (X) is not followed; c1 is in the Clique. */
  function setup() {
    const f = fakeApi('me', { creators: 6 })
    for (const c of ['c1', 'c2', 'c3']) f.follows.add(f.key('me', c))
    f.clique.add(f.key('me', 'c1'))
    return f
  }
  const asPost = (f: ReturnType<typeof setup>, id: string, extra: Partial<Post> = {}): Post => {
    const p = f.posts.find((x) => x.id === id)!
    const author = { id: p.author, username: p.author === 'me' ? 'mia' : `creator_${p.author.slice(1)}`, displayName: p.author === 'me' ? 'Mia' : `Creator ${p.author.slice(1)}` }
    return { id, author, body: p.body, createdAt: new Date(p.at).toISOString(), likeCount: 7, commentCount: 4, likedByMe: false, authorInMyClique: p.author === 'c1', isMine: p.author === 'me', media: null, ...extra }
  }
  const bodies = () => screen.getAllByTestId('post').map((p) => p.querySelector('[data-testid="post-body"]')?.textContent ?? p.textContent ?? '')

  it('shows one card for a post several followed people reposted, with the creator’s identity and counts, and never merges the older resurfacing list', async () => {
    const f = setup()
    const now = Date.now()
    const x = f.seedPost('c4', 'X’s post, reposted by three', now - 10 * H)
    const own = f.seedPost('c2', 'A followed post', now - 2 * H)
    const resurfaced = vi.fn(async () => [])
    f.api.feedResurfaced = resurfaced
    f.api.homeFeed = vi.fn(async () => [
      asPost(f, own, { activityAt: new Date(now - 2 * H).toISOString() }),
      asPost(f, x, { activityAt: new Date(now - 5 * H).toISOString(), repostedBy: A, reposters: [A, B], reposterCount: 3 }),
    ])
    renderApp('/app', f.api)
    await screen.findByText('X’s post, reposted by three')
    const cards = screen.getAllByTestId('post').filter((p) => p.textContent?.includes('X’s post'))
    expect(cards).toHaveLength(1)
    expect(within(cards[0]).getByTestId('reposted-by').textContent).toBe('Creator 1 and 2 others reposted')
    expect(cards[0].getAttribute('aria-label')).toBe('Post by Creator 4')
    expect(within(cards[0]).getByTestId('post-permalink').getAttribute('href')).toBe(`/app/post/${x}`)
    expect(cards[0].textContent).toContain('7')
    // The followed post has no attribution line and keeps its place.
    const followed = screen.getAllByTestId('post').find((p) => p.textContent?.includes('A followed post'))!
    expect(within(followed).queryByTestId('reposted-by')).toBeNull()
    expect(bodies().findIndex((b) => b.includes('A followed post'))).toBeLessThan(bodies().findIndex((b) => b.includes('X’s post')))
    expect(resurfaced).not.toHaveBeenCalled()
  })

  it('UX-43: Home never lists the member’s own post, even one a followed member reposted (dropped defensively if a server sends it)', async () => {
    const f = setup()
    const mine = f.seedPost('me', 'My own post, reposted by Creator 1')
    const theirs = f.seedPost('c2', 'A followed post')
    f.api.homeFeed = async () => [asPost(f, mine, { reposters: [A], reposterCount: 1 }), asPost(f, theirs)]
    renderApp('/app', f.api)
    await screen.findByText('A followed post')
    expect(screen.queryByText('My own post, reposted by Creator 1')).toBeNull()
    expect(screen.getAllByTestId('post')).toHaveLength(1)
  })

  it('SP-PRODUCT-004 (home_own_posts on): a slower answer from before the switches loaded never hides a just-published post', async () => {
    window.sessionStorage.clear()
    const f = setup()
    const mine = f.seedPost('me', 'My just-published post')
    const theirs = f.seedPost('c2', 'A followed post')
    const features = f.api.features.bind(f.api)
    f.api.features = async () => {
      await new Promise((r) => setTimeout(r, 10))
      return { ...(await features())!, homeOwnPosts: true }
    }
    // The first Home request (made before the switches are known) answers last.
    let calls = 0
    f.api.homeFeed = async () => {
      const k = ++calls
      if (k === 1) await new Promise((r) => setTimeout(r, 300))
      return [asPost(f, mine), asPost(f, theirs)]
    }
    rememberPublished('me', mine)
    renderApp('/app', f.api)
    await screen.findByText('My just-published post')
    await new Promise((r) => setTimeout(r, 500))
    expect(calls).toBe(2)
    expect(screen.queryByText('My just-published post')).not.toBeNull()
    expect(bodies().filter((b) => b.includes('My just-published post'))).toHaveLength(1)
    window.sessionStorage.clear()
  })

  it('SP-PRODUCT-004 (home_own_posts on): Home shows the member’s own posts the server sends, once, in its order, and stops bridging them', async () => {
    window.sessionStorage.clear()
    const f = setup()
    const mine = f.seedPost('me', 'My own post from another device')
    const theirs = f.seedPost('c2', 'A followed post')
    const features = f.api.features.bind(f.api)
    f.api.features = async () => ({ ...(await features())!, homeOwnPosts: true })
    f.api.homeFeed = async () => [asPost(f, mine), asPost(f, theirs)]
    // This tab also remembered it as just published: the server's list holds it now, so it is shown once and settled.
    rememberPublished('me', mine)
    renderApp('/app', f.api)
    await screen.findByText('My own post from another device')
    const cards = screen.getAllByTestId('post').map((p) => p.textContent ?? '')
    expect(cards).toHaveLength(2)
    expect(cards[0]).toContain('My own post from another device')
    expect(cards[1]).toContain('A followed post')
    await waitFor(() => expect(recentPublished('me')).toEqual([]))
    window.sessionStorage.clear()
  })

  it('UX-43 without app_home_feed_page: the older feed and resurfaced shares drop the member’s own posts by author, and paging still continues', async () => {
    const f = setup()
    const now = Date.now()
    // A full first page of the older feed (20 rows), two of them the member's own; the server's is_mine is not relied on.
    const followed = Array.from({ length: 18 }, (_, i) => f.seedPost('c2', `Followed post ${i}`, now - (i + 1) * H))
    const mine = f.seedPost('me', 'My own post in the older feed', now - 30 * 60_000)
    const mineToo = f.seedPost('me', 'My second own post', now - 19 * H - 30 * 60_000)
    const older = f.seedPost('c3', 'An older followed post', now - 40 * H)
    const mineOlder = f.seedPost('me', 'My own older post', now - 41 * H)
    const page1 = [asPost(f, mine, { isMine: false }), ...followed.slice(0, 18).map((id) => asPost(f, id)), asPost(f, mineToo, { isMine: false })]
    const page2 = [asPost(f, older), asPost(f, mineOlder, { isMine: false })]
    const feed = vi.fn(async (before?: PostCursor) => (before ? page2 : page1))
    f.api.feed = feed
    f.api.feedResurfaced = async () => [{ ...asPost(f, mine, { isMine: false }), activityAt: new Date(now).toISOString(), resurfacedAt: new Date(now).toISOString(), sharedBy: A, otherSharers: 0 }]
    expect(await f.api.homeFeed()).toBeNull()
    renderApp('/app', f.api)
    await screen.findByText('Followed post 0')
    expect(screen.queryByText('My own post in the older feed')).toBeNull()
    expect(screen.queryByText('My second own post')).toBeNull()
    expect(bodies()).toHaveLength(18)
    // The next page still loads (the server sent a full page), starting after the last row it sent, and drops them too.
    fireEvent.click(await screen.findByRole('button', { name: 'Show older posts' }))
    await screen.findByText('An older followed post')
    expect(feed).toHaveBeenLastCalledWith({ createdAt: new Date(now - 19 * H - 30 * 60_000).toISOString(), id: mineToo }, 'all')
    expect(screen.queryByText('My own older post')).toBeNull()
    expect(bodies()).toHaveLength(19)
    expect(notByMember([asPost(f, mine), asPost(f, older)], 'me').map((p) => p.id)).toEqual([older])
    expect(notByMember([asPost(f, mine)], undefined).map((p) => p.id)).toEqual([mine])
  })

  it('the attribution line reads "A reposted", "A and B reposted" (both linked) or "A and N others reposted"', async () => {
    const f = setup()
    const one = f.seedPost('c4', 'One reposter')
    const two = f.seedPost('c5', 'Two reposters')
    const many = f.seedPost('c6', 'Five reposters')
    f.api.homeFeed = async () => [
      asPost(f, one, { reposters: [A], reposterCount: 1 }),
      asPost(f, two, { reposters: [A, B], reposterCount: 2 }),
      asPost(f, many, { reposters: [B, A], reposterCount: 5 }),
    ]
    renderApp('/app', f.api)
    await screen.findByText('Five reposters')
    const line = (text: string) => within(screen.getAllByTestId('post').find((p) => p.textContent?.includes(text))!).getByTestId('reposted-by')
    expect(line('One reposter').textContent).toBe('Creator 1 reposted')
    expect(line('Two reposters').textContent).toBe('Creator 1 and Creator 2 reposted')
    expect(within(line('Two reposters')).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/app/u/creator_1', '/app/u/creator_2'])
    expect(line('Five reposters').textContent).toBe('Creator 2 and 4 others reposted')
  })

  it('UX-49: Home shows no filter strip; the default feed is the relationship feed (followed posts, their reposts, Clique first), never the member’s own, each post once', async () => {
    const f = setup()
    const clique = f.seedPost('c1', 'From my Clique')
    const other = f.seedPost('c2', 'From someone I follow')
    const reposted = f.seedPost('c4', 'Reposted by someone I follow')
    const mine = f.seedPost('me', 'My own post')
    const home = vi.fn(async (_before?: PostCursor, _filter: FeedFilter = 'all') => [
      asPost(f, other),
      asPost(f, reposted, { reposters: [A], reposterCount: 1 }),
      asPost(f, mine),
      asPost(f, clique),
      // A defensive repeat of the same original post: shown once.
      asPost(f, reposted, { reposters: [B], reposterCount: 1 }),
    ])
    f.api.homeFeed = home
    f.api.homePriority = vi.fn(async () => [asPost(f, clique)])
    renderApp('/app', f.api)
    await waitFor(() => expect(bodies()).toHaveLength(3))
    // No All / Following / My Clique strip, and nothing in its place.
    expect(screen.queryByRole('radiogroup')).toBeNull()
    expect(screen.queryByTestId('home-filter')).toBeNull()
    expect(screen.queryByRole('radio')).toBeNull()
    expect(screen.queryByRole('tab')).toBeNull()
    // The default relationship list, with no filter chosen.
    expect(home).toHaveBeenCalledWith(undefined, 'all')
    expect(home.mock.calls.every(([, filter]) => filter === 'all')).toBe(true)
    expect(bodies()[0]).toContain('From my Clique')
    expect(screen.getByTestId('clique-first-group')).toBeTruthy()
    expect(bodies().some((b) => b.includes('From someone I follow'))).toBe(true)
    const card = screen.getAllByTestId('post').find((p) => p.textContent?.includes('Reposted by someone I follow'))!
    expect(within(card).getByTestId('reposted-by').textContent).toBe('Creator 1 reposted')
    expect(screen.getAllByText('Reposted by someone I follow')).toHaveLength(1)
    expect(screen.queryByText('My own post')).toBeNull()
    // Unseen Clique content stays a tap away in the Clique row (catch-up).
    expect(within(screen.getByTestId('clique-row')).getAllByRole('link').some((l) => l.getAttribute('href')?.startsWith('/app/catch-up/'))).toBe(true)
    cleanup()
    // An old ?feed= address (from before UX-49) opens the same default feed.
    home.mockClear()
    renderApp('/app?feed=clique', f.api)
    await waitFor(() => expect(bodies()).toHaveLength(3))
    expect(screen.queryByRole('radiogroup')).toBeNull()
    expect(home.mock.calls.every(([, filter]) => filter === 'all')).toBe(true)
  })

  it('defends against a repeated original post across pages and a refresh: each post shows once', async () => {
    const f = setup()
    const now = Date.now()
    const ids = Array.from({ length: 21 }, (_, i) => f.seedPost('c2', `Post ${i}`, now - i * H))
    const repeat = f.seedPost('c4', 'Reposted original', now - 30 * H)
    const page1 = [...ids.slice(0, 19), repeat].map((id) => asPost(f, id))
    const page2 = [asPost(f, repeat, { reposters: [A], reposterCount: 1 }), asPost(f, ids[5]), asPost(f, ids[20])]
    f.api.homeFeed = vi.fn(async (before?: PostCursor) => (before ? page2 : page1))
    renderApp('/app', f.api)
    await screen.findByText('Reposted original')
    fireEvent.click(await screen.findByRole('button', { name: 'Show older posts' }))
    await screen.findByText('Post 20')
    expect(screen.getAllByText('Reposted original')).toHaveLength(1)
    expect(screen.getAllByText('Post 5')).toHaveLength(1)
    expect(screen.getAllByTestId('post')).toHaveLength(21)
  })

  it('SP-UX-002 v1.3 S5: a labelled suggestion shows its reason and Follow; "Show fewer posts like this" removes that topic; paging counts only the page’s own posts', async () => {
    const f = setup()
    const now = Date.now()
    const ids = Array.from({ length: 21 }, (_, i) => f.seedPost('c2', `Followed ${i}`, now - i * H))
    const sugA = f.seedPost('c5', 'A suggested recipe', now - 5 * H - 60_000)
    const sugB = f.seedPost('c6', 'Another suggested recipe', now - 30 * H)
    const label = 'Suggested for you · because you like Recipes'
    const suggestion = { reason: 'interest' as const, label, topic: 'top.recipes', divider: null }
    // 20 followed posts (a full page) plus two suggestions, the last row of the page a suggestion.
    const page1 = [...ids.slice(0, 6).map((id) => asPost(f, id)), asPost(f, sugA, { suggestion }), ...ids.slice(6, 20).map((id) => asPost(f, id)), asPost(f, sugB, { suggestion })]
    const page2 = [asPost(f, ids[20])]
    const home = vi.fn(async (before?: PostCursor) => (before ? page2 : page1))
    f.api.homeFeed = home
    const fewer = vi.fn(async () => true)
    f.api.homeShowFewer = fewer
    const follow = vi.spyOn(f.api, 'follow')
    renderApp('/app', f.api)
    await screen.findByText('A suggested recipe')
    const card = screen.getAllByTestId('post').find((p) => p.textContent?.includes('A suggested recipe'))!
    expect(within(card).getByTestId('suggestion-label').textContent).toContain(label)
    // Followed posts carry no label.
    const followed = screen.getAllByTestId('post').find((p) => p.textContent?.includes('Followed 0'))!
    expect(within(followed).queryByTestId('suggestion-label')).toBeNull()
    expect(screen.getAllByTestId('suggestion-label')).toHaveLength(2)
    fireEvent.click(within(card).getByRole('button', { name: 'Follow Creator 5' }))
    await waitFor(() => expect(follow).toHaveBeenCalledWith('c5', 'suggestion'))
    // The next page starts after the last followed post, never after the suggestion below it.
    fireEvent.click(await screen.findByRole('button', { name: 'Show older posts' }))
    await screen.findByText('Followed 20')
    expect(home).toHaveBeenLastCalledWith({ createdAt: new Date(now - 19 * H).toISOString(), id: ids[19] }, 'all')
    const other = screen.getAllByTestId('post').find((p) => p.textContent?.includes('Another suggested recipe'))!
    fireEvent.click(within(other).getByRole('button', { name: 'More options for this post by Creator 6' }))
    fireEvent.click(within(other).getByRole('button', { name: 'Show fewer posts like this' }))
    await waitFor(() => expect(screen.queryByText('Another suggested recipe')).toBeNull())
    expect(fewer).toHaveBeenCalledWith('top.recipes')
    expect(screen.queryByText('A suggested recipe')).toBeNull()
    expect(await screen.findByText('Got it. You’ll see fewer posts like this.')).toBeTruthy()
    // Followed posts never carry the menu item.
    fireEvent.click(within(screen.getAllByTestId('post').find((p) => p.textContent?.includes('Followed 1'))!).getByRole('button', { name: 'More options for this post by Creator 2' }))
    expect(screen.queryByRole('button', { name: 'Show fewer posts like this' })).toBeNull()
  })

  it('SP-UX-002 v1.3 S5: at cold start Home shows the welcome line and the divider above the suggestions; without suggestions, neither', async () => {
    const f = setup()
    const a = f.seedPost('c5', 'Picked from your interests')
    const b = f.seedPost('c6', 'Popular right now')
    f.api.homeFeed = async () => [
      asPost(f, a, { suggestion: { reason: 'interest', label: 'Suggested for you · based on your interests', topic: 'top.recipes', divider: 'Picked for you' } }),
      asPost(f, b, { suggestion: { reason: 'popular', label: 'Popular on Splitpost · suggested while you find people to follow', topic: null, divider: null } }),
    ]
    renderApp('/app', f.api)
    await screen.findByText('Popular right now')
    expect(screen.getByTestId('home-suggestions-welcome').textContent).toContain('Until you follow people, Home shows labelled posts')
    expect(screen.getByRole('separator').textContent).toBe('Picked for you')
    // A popular suggestion has no topic, so no "Show fewer" item.
    const pop = screen.getAllByTestId('post').find((p) => p.textContent?.includes('Popular right now'))!
    fireEvent.click(within(pop).getByRole('button', { name: 'More options for this post by Creator 6' }))
    expect(screen.queryByRole('button', { name: 'Show fewer posts like this' })).toBeNull()
    cleanup()
    const g = setup()
    const c = g.seedPost('c2', 'Just a followed post')
    g.api.homeFeed = async () => [asPost(g, c)]
    renderApp('/app', g.api)
    await screen.findByText('Just a followed post')
    expect(screen.queryByTestId('home-suggestions-welcome')).toBeNull()
    expect(screen.queryByTestId('suggestion-label')).toBeNull()
  })

  it('before the migration (null), Home merges the feed and the resurfaced shares as before (the default feed, even on an old ?feed= address)', async () => {
    const f = setup()
    const id = f.seedPost('c2', 'The original, shared')
    f.seedPost('c3', 'A newer post')
    const original = (await f.api.feed()).find((p) => p.id === id)!
    f.api.feedResurfaced = async () => [{ ...original, activityAt: new Date(Date.now() + 60_000).toISOString(), resurfacedAt: new Date().toISOString(), sharedBy: A, otherSharers: 1 }]
    const feed = vi.spyOn(f.api, 'feed')
    renderApp('/app?feed=following', f.api)
    await screen.findByText('A newer post')
    await waitFor(() => expect(screen.getAllByTestId('post')[0].textContent).toContain('The original, shared'))
    expect(within(screen.getAllByTestId('post')[0]).getByTestId('reposted-by').textContent).toBe('Creator 1 and 1 other reposted')
    expect(screen.getAllByTestId('post')).toHaveLength(2)
    expect(feed).toHaveBeenCalledWith(undefined, 'all')
    expect(feed).not.toHaveBeenCalledWith(undefined, 'following')
  })
})

describe('unified Connection and Rewards Progression (SP-GAM-002)', () => {
  const LEVELS = [
    { level: 1, name: 'Member', threshold: 0 },
    { level: 2, name: 'Connector', threshold: 100 },
    { level: 3, name: 'Contributor', threshold: 500 },
    { level: 4, name: 'Influencer', threshold: 2500 },
    { level: 5, name: 'Ambassador', threshold: 10000 },
    { level: 6, name: 'Champion', threshold: 25000 },
  ]
  const progressAt = (score: number, today = 12): ConnectionProgress => {
    const i = [...LEVELS].reverse().find((l) => score >= l.threshold)!
    const next = LEVELS.find((l) => l.level === i.level + 1) ?? null
    return {
      score,
      today,
      level: i.level,
      levelName: i.name,
      nextLevel: next?.level ?? null,
      nextName: next?.name ?? null,
      nextThreshold: next?.threshold ?? null,
      remaining: next ? next.threshold - score : null,
      progressPct: next ? Math.floor(((score - i.threshold) / (next.threshold - i.threshold)) * 100) : 100,
      qualificationTarget: 2500,
      cliqueMultiplier: 5,
      levels: LEVELS,
      thisMonth: 0,
      dailyLimit: 0,
      meetsQualificationTarget: score >= 2500,
      unifiedEconomy: false,
      unsettled: 0,
      settled: 0,
      onHold: 0,
      qualified: false,
      qualificationState: null,
      eligibilityPaused: false,
      settledLockedCents: 0,
      settledUnlockedCents: 0,
      onHoldCents: 0,
    }
  }
  const SCHEDULE: PointsScheduleItem[] = [
    // The final schedule (gam2-v1 with the founder's correction): likes and original posts earn 0.
    { action: 'like', label: 'Like a post', general: 0, clique: 0, dailyLimit: 10 },
    { action: 'save', label: 'Save a post', general: 2, clique: 10, dailyLimit: 5 },
    { action: 'meaningful_comment', label: 'Meaningful comment', general: 3, clique: 15, dailyLimit: 5 },
    { action: 'video_completion', label: 'Qualified video completion', general: 3, clique: 15, dailyLimit: 5 },
    { action: 'repost', label: 'Repost', general: 5, clique: 25, dailyLimit: 3 },
    { action: 'external_share', label: 'Verified share', general: 5, clique: 25, dailyLimit: 3 },
    { action: 'original_post', label: 'Original post', general: 0, clique: null, dailyLimit: 2 },
    { action: 'qualified_referral', label: 'Qualified referral', general: 20, clique: null, dailyLimit: 2 },
  ]
  const live = (f: ReturnType<typeof fakeApi>, score = 1234) => {
    f.gam.progress = progressAt(score)
    f.gam.schedule = SCHEDULE
  }
  const settle = () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 40))
    })

  it('SP-PRODUCT-006A (design_v2 on, Signature): the Connection Points are in the header (a link to My Split with the ring, the balance and today), Home has no points card, and the Clique strip leads', async () => {
    const f = fakeApi()
    live(f)
    f.follows.add(f.key('me', 'c1'))
    f.clique.add(f.key('me', 'c1'))
    f.seedPost('c1', 'First')
    const features = f.api.features.bind(f.api)
    f.api.features = async () => ({ ...(await features())!, designV2: true })
    renderApp('/app', f.api)
    const header = await screen.findByTestId('member-header')
    const points = await within(header).findByTestId('header-points')
    const band = await screen.findByTestId('clique-row')
    // The header: wordmark, the points control (the tour's points anchor), the bell side; no card, strip or fold on Home.
    expect(points.getAttribute('href')).toBe('/app/split')
    expect(points.getAttribute('data-tour')).toBe('score')
    expect(within(points).getByTestId('header-points-balance').textContent).toBe('1,234 CP')
    // SP-PRODUCT-007 Cobalt (Dec 23, final): "+N today" is no longer in the header (My Split keeps it).
    expect(within(points).queryByTestId('header-points-today')).toBeNull()
    expect(points.textContent).not.toMatch(/today/)
    expect(points.getAttribute('aria-label')).not.toMatch(/today/)
    await waitFor(() => expect(points.getAttribute('data-goal')).toBe('level'))
    expect(points.getAttribute('aria-label')).toContain('1,266 to Influencer')
    expect(points.getAttribute('aria-label')).toContain('Simulated points, no cash value')
    expect(screen.queryByTestId('connection-card')).toBeNull()
    expect(screen.queryByTestId('score-chip')).toBeNull()
    expect(screen.queryByTestId('points-strip-fold')).toBeNull()
    expect(within(header).queryByTestId('header-messages')).toBeNull()
    // Header Option A (Dec 23, second review; supersedes section 2's Search, Insights, bell): logo, the points (balance
    // over the bar), then Activity, Insights and Settings, in that order. Search is not on Home's header (it stays in
    // Discover); Saved is not in the header (it stays in the Profile).
    const end = within(header).getByTestId('header-actions')
    // (The bell leads them when the Activity Centre is on; it is off in this fixture.)
    expect([...end.querySelectorAll('a,button')].map((el) => el.getAttribute('data-testid'))).toEqual(['header-insights', 'header-settings'])
    expect(within(end).getByTestId('header-insights').getAttribute('href')).toBe('/app/insights')
    expect(within(end).getByTestId('header-settings').getAttribute('href')).toBe('/app/settings')
    for (const el of end.querySelectorAll('a,button')) expect(el.className).toMatch(/\bsize-11\b/)
    expect(within(header).queryByTestId('header-search')).toBeNull()
    expect(within(header).queryByRole('link', { name: 'Search' })).toBeNull()
    expect(within(header).queryByRole('link', { name: /Saved/ })).toBeNull()
    const order = [...header.querySelectorAll('[data-testid="member-brand"],[data-testid="header-points"],[data-testid="header-actions"]')].map((el) => el.getAttribute('data-testid'))
    expect(order).toEqual(['member-brand', 'header-points', 'header-actions'])
    // SP-PRODUCT-007B (Porcelain), Fine Frame (second review): no heading; each member a framed portrait (picture in a
    // thin cobalt frame with a white inset since Cobalt, a small dot while unseen) with the first name beneath; Manage Clique (replacing
    // Add to Clique) last, a tile of the same size and frame with a sliders icon, opening the Clique management.
    expect(band.dataset.layout).toBe('ux13')
    expect(band.dataset.design).toBe('porcelain')
    expect(band.dataset.frame).toBe('fine')
    expect(within(band).queryByRole('heading')).toBeNull()
    const links = within(band).getAllByRole('link')
    expect(links.at(-1)!.getAttribute('data-testid')).toBe('clique-manage')
    const manage = within(band).getByRole('link', { name: 'Manage Clique' })
    expect(manage).toBe(links.at(-1))
    expect(manage.getAttribute('href')).toBe('/app/clique')
    // SP-PRODUCT-007 Cobalt: the same (slightly smaller) tile as the portraits.
    expect(manage.className).toMatch(/\bw-\[4\.75rem\]/)
    expect(within(manage).getByTestId('clique-frame').className).toMatch(/\bh-\[5\.75rem\][\s\S]*\bborder-\[1\.5px\][\s\S]*\bborder-accent-edge\b/)
    expect(within(manage).getByTestId('clique-manage-icon')).toBeTruthy()
    expect(within(band).queryByText('Add to Clique')).toBeNull()
    const portraits = within(band).getAllByTestId('clique-portrait')
    expect(portraits).toHaveLength(1)
    for (const p of portraits) {
      expect(p.className).toMatch(/\bw-\[4\.75rem\]/)
      const frame = within(p).getByTestId('clique-frame')
      // Cobalt: a finer cobalt frame with a white (card surface) inset.
      expect(frame.className).toMatch(/\bh-\[5\.75rem\][\s\S]*\brounded-\[14px\][\s\S]*\bborder-\[1\.5px\][\s\S]*\bborder-accent-edge\b[\s\S]*\bbg-surface-card\b[\s\S]*\bp-\[3px\]/)
      expect(p.querySelector('[data-avatar]')!.getAttribute('class')).toMatch(/\bh-full!/)
    }
    expect(portraits[0].getAttribute('data-unseen')).toBe('true')
    expect(within(portraits[0]).getByTestId('unseen-dot')).toBeTruthy()
    expect(within(band).queryByTestId('unseen-badge')).toBeNull()
    expect(portraits[0].querySelector('.truncate')!.textContent!.length).toBeGreaterThan(0)
    expect(within(band).getByRole('link', { name: 'Creator 1 has 1 new post' })).toBe(portraits[0])
    const posts = await screen.findAllByTestId('post')
    expect(band.compareDocumentPosition(posts[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('Home shows the Connection Score chip above the feed (UX-09): score, level, one labelled seam and points today; tapping opens the details and My Split', async () => {
    const f = fakeApi()
    live(f)
    f.follows.add(f.key('me', 'c1'))
    f.seedPost('c1', 'First')
    f.seedPost('c1', 'Second')
    renderApp('/app', f.api)
    const card = await screen.findByTestId('connection-card')
    const chip = within(card).getByTestId('score-chip')
    expect(within(chip).getByTestId('connection-score').textContent).toBe('1,234')
    expect(within(chip).getByTestId('connection-level').textContent).toBe('Level 3, Contributor')
    expect(within(chip).getByTestId('connection-today-chip').textContent).toBe('+12today (points earned today)')
    // One labelled seam to the next milestone, and no other progress element on Home.
    expect(within(chip).getByRole('progressbar', { name: 'Progress to Influencer' }).getAttribute('aria-valuenow')).toBe('36')
    expect(within(chip).getByTestId('connection-bar-label').textContent).toBe('1,266 to Influencer')
    expect(document.querySelectorAll('main [role="progressbar"]')).toHaveLength(1)
    // Above the feed, which keeps its newest-first order.
    const posts = screen.getAllByTestId('post')
    expect(card.compareDocumentPosition(posts[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(posts.map((p) => (p.textContent?.includes('Second') ? 'Second' : 'First'))).toEqual(['Second', 'First'])
    // The sheet: score and points told apart, the Clique note, and My Split.
    fireEvent.click(chip)
    const sheet = within(await screen.findByRole('dialog', { name: 'Connection Score' }))
    // SP-UX-001 r2: "cumulative" said in words, without "lifetime"; Boost your score first, then My Split.
    expect(sheet.getByText('All the points you keep, added up. It never resets.')).toBeTruthy()
    expect(document.querySelector('[role="dialog"]')!.textContent).not.toMatch(/lifetime/i)
    expect(sheet.getByTestId('connection-today').textContent).toBe('Points today+12')
    expect(sheet.getByTestId('connection-next').textContent).toBe('1,266 points to Level 4, Influencer')
    expect(sheet.getByTestId('connection-clique-tip').textContent).toBe('Clique ×5 after 24 hours.')
    expect(sheet.getByRole('link', { name: 'Open My Split' }).getAttribute('href')).toBe('/app/split#connection')
    const boost = sheet.getByRole('link', { name: 'Boost your score' })
    expect(boost.getAttribute('href')).toBe('/app/boost')
    expect(boost.compareDocumentPosition(sheet.getByRole('link', { name: 'Open My Split' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(boost)
    expect(await screen.findByRole('heading', { level: 1, name: 'Boost your score' })).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('the chip adapts at the top level and renders when this device blocks storage', async () => {
    const f = fakeApi()
    live(f, 30000)
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    try {
      renderApp('/app', f.api)
      const card = await screen.findByTestId('connection-card', {}, { timeout: 3000 })
      expect(within(card).getByTestId('connection-level').textContent).toBe('Level 6, Champion')
      expect(within(card).getByTestId('connection-bar-label').textContent).toBe('Champion, the top level')
      expect(within(card).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('100')
      fireEvent.click(within(card).getByTestId('score-chip'))
      expect((await screen.findByTestId('connection-next')).textContent).toMatch(/You've reached Champion, the top level/)
    } finally {
      get.mockRestore()
      set.mockRestore()
    }
  })

  it('cards carry no points prompt (UX-07); the Share sheet states each option exactly as the register, from the schedule', async () => {
    const f = fakeApi()
    live(f)
    f.follows.add(f.key('me', 'c1'))
    f.seedPost('c1', 'General post')
    const mineId = f.seedPost('me', 'My own post')
    renderApp('/app', f.api)
    await screen.findAllByTestId('post')
    const byText = (t: string) => screen.getAllByTestId('post').find((p) => p.textContent?.includes(t))!
    expect(screen.queryByTestId('potential-points')).toBeNull()
    fireEvent.click(within(byText('General post')).getByRole('button', { name: 'Share' }))
    const sheet = within(await screen.findByRole('dialog', { name: "Share Creator's post" }))
    // SP-UX-001 r2: outside Splitpost only; sharing with followers is the card's Repost.
    expect(sheet.queryByRole('button', { name: /Share with my followers/ })).toBeNull()
    expect(sheet.getAllByRole('button', { name: /^(Share outside Splitpost|Copy link)/ })).toHaveLength(2)
    expect(sheet.getAllByTestId('share-points').map((e) => e.textContent)).toEqual([
      'Nothing for the share itself. Earns 5 Connection Points only when another signed-in member opens it and engages with the post.',
      'Nothing for copying. Earns 5 Connection Points only when another signed-in member opens it and engages with the post.',
    ])
    fireEvent.click(sheet.getByRole('button', { name: 'Close' }))
    // Your own post (on its own page; never on your own Home, UX-43): no points prompt and no points claims at all.
    cleanup()
    renderApp(`/app/post/${mineId}`, f.api)
    await screen.findByText('My own post')
    expect(screen.queryByTestId('potential-points')).toBeNull()
    fireEvent.click(within(byText('My own post')).getByRole('button', { name: 'Share' }))
    const own = within(await screen.findByRole('dialog', { name: 'Share your post' }))
    expect(own.queryAllByTestId('share-points')).toHaveLength(0)
  })

  it('after an action succeeds, only the server-confirmed award is announced, once, politely; the score refreshes without a reload', async () => {
    const f = fakeApi()
    live(f)
    f.follows.add(f.key('me', 'c1'))
    f.clique.add(f.key('me', 'c1'))
    const id = f.seedPost('c1', 'Worth keeping')
    // Likes earn nothing (founder, Nov 29): no award is asked for and nothing is said.
    f.gam.award = { status: 'recognized', points: 5, clique: true }
    renderApp('/app', f.api)
    const card = within(await screen.findByTestId('post'))
    fireEvent.click(card.getByRole('button', { name: 'Like' }))
    await card.findByRole('button', { name: 'Unlike, 1 like' })
    await settle()
    expect(f.gam.awardCalls).toEqual([])
    expect(screen.queryByTestId('recognition')).toBeNull()
    // A save the server did not record asks for no award and says nothing.
    f.failures.save = new AppApiError('rate_limited')
    fireEvent.click(await card.findByRole('button', { name: 'Save' }))
    await card.findByRole('button', { name: 'Save' })
    await settle()
    expect(f.gam.awardCalls).toEqual([])
    expect(screen.queryByTestId('recognition')).toBeNull()
    delete f.failures.save
    // A recognized Clique award.
    f.gam.award = { status: 'recognized', points: 10, clique: true }
    const before = f.gam.progressCalls
    f.gam.progress = progressAt(1239)
    fireEvent.click(card.getByRole('button', { name: 'Save' }))
    // SP-UX-002 UX-41: the confirmed amount rises beside Save (no separate message), and is said once, politely.
    expect((await card.findByTestId('cp-float')).textContent).toBe('+10 CP')
    const said = screen.getByTestId('points-live')
    expect(said.getAttribute('aria-live')).toBe('polite')
    await waitFor(() => expect(said.textContent).toBe('+10 Connection Points, Clique.'))
    expect(f.gam.awardCalls).toEqual([{ postId: id, action: 'save' }])
    // The confirmed score comes from the server's read; the shown number then counts up to it (600 ms per change,
    // which a busy CI runner can stretch past waitFor's default second).
    await waitFor(() => expect(screen.getByTestId('connection-score').getAttribute('data-value')).toBe('1239'))
    await waitFor(() => expect(screen.getByTestId('connection-score').textContent).toBe('1,239'), { timeout: 4000 })
    expect(f.gam.progressCalls).toBeGreaterThan(before)
    expect(screen.queryByTestId('recognition')).toBeNull()
  })

  it('a save pending review says so; an action with no award says nothing; a general award has no Clique thanks', async () => {
    const f = fakeApi()
    live(f)
    f.follows.add(f.key('me', 'c1'))
    const id = f.seedPost('c1', 'A post')
    renderApp('/app', f.api)
    const card = within(await screen.findByTestId('post'))
    f.gam.award = { status: 'pending_review', points: 2, clique: false }
    fireEvent.click(await card.findByRole('button', { name: 'Save' }))
    expect((await screen.findByTestId('recognition')).textContent).toMatch(/\+2 Connection Points pending review.*once the review is done/)
    expect(f.gam.awardCalls).toEqual([{ postId: id, action: 'save' }])
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    f.gam.award = { status: 'none', points: 0, clique: false }
    fireEvent.click(card.getByRole('button', { name: 'Repost' }))
    await waitFor(() => expect(f.gam.awardCalls).toHaveLength(2))
    await settle()
    expect(f.gam.awardCalls[1]).toEqual({ postId: id, action: 'repost' })
    // The repost is always confirmed; points never, when none were awarded.
    expect(screen.getByText('Added to your Reposts.')).toBeTruthy()
    expect(screen.queryByText(/Connection Points/)).toBeNull()
    expect(screen.queryByTestId('recognition')).toBeNull()
    cleanup()
    // A comment, recognized, outside the Clique.
    f.gam.award = { status: 'recognized', points: 3, clique: false }
    renderApp(`/app/post/${id}`, f.api)
    fireEvent.change(await screen.findByLabelText('Write a comment'), { target: { value: 'This was genuinely useful, thank you.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Comment' }))
    const msg = await screen.findByTestId('recognition')
    expect(msg.textContent).toMatch(/^\+3 Connection Points/)
    expect(msg.textContent).not.toMatch(/Clique/)
    expect(f.gam.awardCalls[2]).toEqual({ postId: id, action: 'meaningful_comment' })
  })

  it('My Split is in the SP-GAM-002 order: My Split, Connection Score, Connection Journey, Ways to Earn, My Activity, Referrals', async () => {
    const f = fakeApi()
    live(f)
    f.rewards.points = { recognized: 970, redeemablePending: 0, redeemableApproved: 270, settled: 0, simulatedPointValueCents: 0, simulatedValueCents: 315 }
    f.progression.my = {
      enabled: true,
      goodStanding: true,
      creator: { status: 'in_progress', qualifiedAt: null, goalsSince: null, steps: [{ metric: 'original_posts', value: 0, target: 20 }] },
      consumer: { status: 'in_progress', qualifiedAt: null, goalsSince: null, steps: [{ metric: 'clique_creators', value: 3, target: 10 }] },
      notices: [],
      earnings: { creator: { accumulatedCents: 0, lockedCents: 0, eligibleCents: 0, settledCents: 0, pausedCents: 0 }, consumer: { accumulatedCents: 1240, lockedCents: 1240, eligibleCents: 0, settledCents: 0, pausedCents: 0 } },
    }
    f.gam.referrals = { registered: 4, emailVerified: 3, pendingQualification: 2, qualifiedPendingReview: 1, pointsAwarded: 1, rejected: 0 }
    renderApp('/app/split', f.api)
    const page = await screen.findByTestId('split-progression')
    await within(page).findByTestId('referral-journey')
    // SP-UX-001 r2: points earned, how close to qualifying, what you've earned, how to earn more, recent activity;
    // then the detail, folded under "More about My Split"; the disclosure stays on the page. No step rail, no carousel.
    const order = [
      'split-points-hero',
      'split-qualify',
      'split-earned',
      'split-boost',
      'split-activity-section',
      'split-more',
      'split-connection-journey',
      'split-earnings-detail',
      'split-referrals-section',
      'split-disclosure',
    ].map((id) => within(page).getByTestId(id))
    for (let i = 1; i < order.length; i++) expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    for (const id of ['split-flow', 'split-insights', 'split-insight-dots']) expect(within(page).queryByTestId(id)).toBeNull()
    expect(within(page).getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(
      expect.arrayContaining(['Connection Score', 'How close you are to qualifying', "What you've earned", 'Earn more Connection Points', 'Recent activity', 'Connection Journey', 'Referrals']),
    )
    // The detail is one tap away: folded by default.
    const folds = [...screen.getByTestId('split-more').querySelectorAll<HTMLDetailsElement>(':scope > div > details')]
    expect(folds.map((d) => d.querySelector('summary')!.textContent)).toEqual(['Where your points came from', 'Levels', 'Your simulated earnings in detail', 'Referrals', 'How My Split works'])
    for (const d of folds) expect(d.open).toBe(false)
    expect(within(screen.getByTestId('split-boost')).getByRole('link', { name: 'Boost your score' }).getAttribute('href')).toBe('/app/boost')
    // One score display: the hero, not a second Connection Score section.
    expect(screen.queryByTestId('split-connection-score')).toBeNull()
    expect(screen.getAllByText('1,234')).toHaveLength(1)
    // (1) Simulated earnings and eligibility keep their labels and disclosures.
    expect(screen.getByTestId('split-rewards').textContent).toMatch(/Simulated/)
    expect(screen.getByTestId('split-points').textContent).toMatch(/Reward-eligible270/)
    expect(screen.getByTestId('split-disclosure').textContent).toMatch(/simulated.*no cash value.*nothing is paid out/i)
    expect(screen.getByTestId('split-qualification-progress').textContent).toBe('1,234 of 2,500')
    // (2) Score, level and the next milestone.
    expect(screen.getByTestId('split-connection-total').textContent).toBe('1,234')
    expect(screen.getByTestId('split-connection-level').textContent).toBe('Level 3, Contributor')
    expect(screen.getByTestId('split-connection-next').textContent).toBe('1,266 points to Level 4, Influencer')
    // How close to qualifying carries the progression level too.
    expect(within(screen.getByTestId('split-qualify')).getByTestId('split-level-line').textContent).toBe('Level 3 of 6, Contributor · 1,266 points to Influencer')
    // The hero is points first: the score, today and this month, never a dollar figure; "lifetime" is gone from the label,
    // and a help button says the score is cumulative.
    const hero = screen.getByTestId('split-points-hero')
    expect(within(hero).getByRole('heading', { level: 2 }).textContent).toBe('Connection Score')
    expect(within(hero).getByTestId('split-hero-today').textContent).toBe('today (points earned)+12')
    expect(within(hero).queryByTestId('split-hero-target')).toBeNull()
    expect(hero.textContent).not.toMatch(/\$|lifetime/i)
    const help = within(hero).getByRole('button', { name: 'About the Connection Score' })
    expect(help.getAttribute('aria-expanded')).toBe('false')
    expect((within(hero).getByTestId('split-score-help') as HTMLElement).hidden).toBe(true)
    fireEvent.click(help)
    expect(help.getAttribute('aria-expanded')).toBe('true')
    expect(within(hero).getByTestId('split-score-help').textContent).toMatch(/adds up every Connection Point you've earned.*never resets/)
    // (3) The six levels, with where the member stands.
    const levels = within(screen.getByTestId('split-connection-journey')).getAllByTestId('journey-level')
    expect(levels.map((l) => l.getAttribute('data-state'))).toEqual(['reached', 'reached', 'current', 'ahead', 'ahead', 'ahead'])
    expect(levels.map((l) => l.textContent)).toEqual([
      'Level 1, MemberWhere everyone starts',
      'Level 2, ConnectorFrom 100 points',
      'Level 3, ContributorYou are hereFrom 500 points',
      '4Level 4, InfluencerFrom 2,500 points',
      '5Level 5, AmbassadorFrom 10,000 points',
      '6Level 6, ChampionFrom 25,000 points',
    ])
    expect(levels[2].getAttribute('aria-current')).toBe('step')
    // (4) The schedule moved to Boost your score (SP-UX-001 UX-22): My Split keeps the button, not a second list.
    expect(screen.queryByTestId('split-ways-to-earn')).toBeNull()
    expect(screen.getByTestId('split-boost').textContent).toBe('Earn more Connection PointsBoost your score')
    // The rules text follows the schedule instead of the old list of what earns nothing.
    expect(screen.getByTestId('explain-recognized').textContent).toMatch(/is in Boost your score/)
    expect(screen.getByTestId('explain-recognized').textContent).not.toMatch(/Likes, follows/)
    // No goal lists, no percentages, no value per point in the new sections.
    for (const id of ['splitpost-journey', 'journey-goal', 'split-next-actions', 'split-achievements']) expect(within(page).queryAllByTestId(id)).toHaveLength(0)
    for (const id of ['split-connection-journey', 'split-referrals-section'])
      expect(screen.getByTestId(id).textContent).not.toMatch(/\d\s*%|\$|cents?\b|per point/i)
  })

  it('Referrals show the stages as counts, the rule that registering earns nothing, the review, and rejected only when there are any', async () => {
    const f = fakeApi()
    live(f)
    f.gam.referrals = { registered: 5, emailVerified: 4, pendingQualification: 2, qualifiedPendingReview: 1, pointsAwarded: 1, rejected: 0 }
    renderApp('/app/split#referrals', f.api)
    const j = await screen.findByTestId('referral-journey')
    const stages = within(j).getAllByTestId('referral-stage')
    expect(stages.map((s) => s.textContent)).toEqual(['Registered5', 'Email verified4', 'Pending qualification2', 'Qualified1Waiting for review', 'Points awarded1'])
    expect(within(j).getByTestId('referral-rule').textContent).toBe(
      'Registering or verifying an email alone earns nothing. A referral qualifies when the person you invited completes the qualification steps, and every qualified referral is reviewed by Splitpost before its points are awarded (+20 Connection Points).',
    )
    // The personal link stays in Referrals; nobody referred is named.
    expect(within(screen.getByTestId('split-referrals-section')).getByRole('heading', { name: "Invite someone who'd value it" })).toBeTruthy()
    expect(j.textContent).not.toMatch(/@/)
    expect(j.textContent).not.toMatch(/100/)
    cleanup()
    f.gam.referrals = { ...f.gam.referrals, rejected: 2 }
    renderApp('/app/split', f.api)
    const again = await screen.findByTestId('referral-journey')
    expect(within(again).getAllByTestId('referral-stage').map((s) => s.getAttribute('data-stage'))).toEqual([
      'registered',
      'email_verified',
      'pending_qualification',
      'qualified',
      'points_awarded',
      'rejected',
    ])
    expect(within(again).getAllByTestId('referral-stage')[5].textContent).toBe('Not approved2')
  })

  it('profiles show a level beside the name and score, level and progress only when the server returns them, never earnings', async () => {
    const f = fakeApi()
    live(f)
    f.seedPost('c2', 'Creator 2 writes')
    // Switch off (the default): null, and nothing is shown.
    renderApp('/app/u/creator_2', f.api)
    await screen.findByRole('heading', { name: 'Creator 2' })
    await settle()
    expect(f.gam.memberCalls).toContain('c2')
    expect(screen.queryByTestId('profile-level-badge')).toBeNull()
    expect(screen.queryByTestId('profile-connection')).toBeNull()
    cleanup()
    f.gam.members = { c2: { score: 640, level: 3, levelName: 'Contributor', nextThreshold: 2500, progressPct: 7 } }
    renderApp('/app/u/creator_2', f.api)
    const badge = await screen.findByTestId('profile-level-badge')
    expect(badge.textContent).toBe('Level 3, Contributor')
    expect(within(screen.getByTestId('profile-identity')).getByTestId('profile-level-badge')).toBe(badge)
    const panel = screen.getByTestId('profile-connection')
    expect(panel.textContent).toBe('Connection Score 640Contributor')
    expect(within(panel).getByRole('progressbar', { name: "Creator 2's progress to the next level" }).getAttribute('aria-valuenow')).toBe('7')
    expect(screen.getByTestId('profile').textContent).not.toMatch(/Reward-eligible|simulated|\$\d|allocat|review/i)
  })

  // SP-MVP-EXT-001 round 3: with clique_loyalty on, three Boost statuses per Clique creator replace the six levels.
  const loyaltySummary = (creators: Array<{ id: string; name: string; status: 'building' | 'introductory' | 'boosted'; earning?: boolean }>) => ({
    points: { available: 40, pending: 0, base: 32, bonus: 8 },
    rewardsPaused: false,
    earningStatus: 'earning' as const,
    earningStatusExplanation: 'You are earning points by keeping up with your Clique.',
    earningStatusReviewBy: null,
    configVersion: 'loyalty-eb2',
    configApproved: false,
    creators: creators.map((c) => ({
      creator: c.id,
      username: null,
      displayName: c.name,
      earning: c.earning !== false,
      slotReason: null,
      nextSlotAt: c.earning === false ? new Date(Date.now() + 86400000).toISOString() : null,
      progress: { status: c.status, credits: 1, multiplier: 1, nextStatus: null, creditsToNext: null, periodDays: 7, thisPeriod: null, creatorQuiet: false },
      bonusRemaining: null,
    })),
  })

  it('with clique_loyalty on, My Split, Home and profiles show Connected, Boost and Boost Plus per Clique creator instead of the six levels', async () => {
    const f = fakeApi()
    live(f)
    f.onb.features = { ...f.onb.features, cliqueLoyalty: true }
    let calls = 0
    f.api.loyaltySummary = async () => {
      calls++
      return loyaltySummary([
        { id: 'c1', name: 'Creator 1', status: 'boosted' },
        { id: 'c2', name: 'Creator 2', status: 'introductory' },
        { id: 'c3', name: 'Creator 3', status: 'building', earning: false },
      ])
    }
    f.gam.members = { c2: { score: 640, level: 3, levelName: 'Contributor', nextThreshold: 2500, progressPct: 7 } }
    f.progression.my = {
      enabled: true,
      goodStanding: true,
      creator: { status: 'in_progress', qualifiedAt: null, goalsSince: null, steps: [{ metric: 'original_posts', value: 0, target: 20 }] },
      consumer: { status: 'in_progress', qualifiedAt: null, goalsSince: null, steps: [{ metric: 'clique_creators', value: 3, target: 10 }] },
      notices: [],
      earnings: { creator: { accumulatedCents: 0, lockedCents: 0, eligibleCents: 0, settledCents: 0, pausedCents: 0 }, consumer: { accumulatedCents: 1240, lockedCents: 1240, eligibleCents: 0, settledCents: 0, pausedCents: 0 } },
    }
    f.gam.referrals = { registered: 4, emailVerified: 3, pendingQualification: 2, qualifiedPendingReview: 1, pointsAwarded: 1, rejected: 0 }
    f.seedPost('c2', 'Creator 2 writes')
    renderApp('/app/split', f.api)
    const page = await screen.findByTestId('split-progression')
    const section = await within(page).findByTestId('split-boost-status')
    expect(calls).toBeGreaterThan(0)
    // The fold is titled Boost status; the six levels and the level line are gone.
    const folds = [...screen.getByTestId('split-more').querySelectorAll<HTMLDetailsElement>(':scope > div > details')]
    expect(folds.map((d) => d.querySelector('summary')!.textContent)).toContain('Boost status')
    expect(folds.map((d) => d.querySelector('summary')!.textContent)).not.toContain('Levels')
    expect(screen.queryByTestId('split-connection-journey')).toBeNull()
    expect(screen.queryAllByTestId('journey-level')).toHaveLength(0)
    expect(screen.queryByTestId('split-level-line')).toBeNull()
    const rows = within(section).getAllByTestId('boost-status-creator')
    expect(rows.map((r) => within(r).getByTestId('boost-status').textContent)).toEqual(['Boost Plus', 'Boost', 'Connected'])
    // L6: the date of the next available Clique slot itself, never a bare reference.
    expect(rows[2].textContent).toMatch(/This Clique slot is not earning yet\. Your next available Clique slot opens on \d{1,2} [A-Z][a-z]+\./)
    expect(rows[2].textContent).not.toMatch(/See your Next available Clique slot/)
    // Never a value: the configuration is not approved.
    expect(section.textContent).not.toMatch(/\+\d|\d+ points|\$|per point|level/i)
    cleanup()
    // Home: the chip shows no level; the sheet says Boost status.
    f.follows.add(f.key('me', 'c1'))
    f.seedPost('c1', 'First')
    renderApp('/app', f.api)
    const chip = within(await screen.findByTestId('connection-card')).getByTestId('score-chip')
    await settle()
    expect(within(chip).queryByTestId('connection-level')).toBeNull()
    expect(chip.textContent).not.toMatch(/Contributor|Influencer|Level/)
    fireEvent.click(chip)
    const sheet = within(await screen.findByRole('dialog', { name: 'Connection Score' }))
    expect(sheet.getByTestId('connection-boost-status').textContent).toMatch(/1 Boost Plus, 1 Boost/)
    expect(document.querySelector('[role="dialog"]')!.textContent).not.toMatch(/Level \d|Contributor/)
    cleanup()
    // A profile: the viewer's own Boost status with that creator, no level, the score only.
    renderApp('/app/u/creator_2', f.api)
    const badge = await screen.findByTestId('profile-boost-status')
    expect(badge.textContent).toBe('Boost')
    expect(screen.queryByTestId('profile-level-badge')).toBeNull()
    expect((await screen.findByTestId('profile-connection')).textContent).toBe('Connection Score 640')
  })

  it('with clique_loyalty off (Production today) the levels stay exactly as they were and the summary is not read', async () => {
    const f = fakeApi()
    live(f)
    let calls = 0
    f.api.loyaltySummary = async () => {
      calls++
      return loyaltySummary([{ id: 'c2', name: 'Creator 2', status: 'boosted' }])
    }
    f.gam.members = { c2: { score: 640, level: 3, levelName: 'Contributor', nextThreshold: 2500, progressPct: 7 } }
    f.progression.my = {
      enabled: true,
      goodStanding: true,
      creator: { status: 'in_progress', qualifiedAt: null, goalsSince: null, steps: [{ metric: 'original_posts', value: 0, target: 20 }] },
      consumer: { status: 'in_progress', qualifiedAt: null, goalsSince: null, steps: [{ metric: 'clique_creators', value: 3, target: 10 }] },
      notices: [],
      earnings: { creator: { accumulatedCents: 0, lockedCents: 0, eligibleCents: 0, settledCents: 0, pausedCents: 0 }, consumer: { accumulatedCents: 1240, lockedCents: 1240, eligibleCents: 0, settledCents: 0, pausedCents: 0 } },
    }
    f.gam.referrals = { registered: 4, emailVerified: 3, pendingQualification: 2, qualifiedPendingReview: 1, pointsAwarded: 1, rejected: 0 }
    f.seedPost('c2', 'Creator 2 writes')
    renderApp('/app/split', f.api)
    const page = await screen.findByTestId('split-progression')
    await within(page).findByTestId('referral-journey')
    await settle()
    expect(calls).toBe(0)
    expect(screen.queryByTestId('split-boost-status')).toBeNull()
    expect(within(screen.getByTestId('split-connection-journey')).getAllByTestId('journey-level')).toHaveLength(6)
    cleanup()
    // Switched on but the server has no summary (member Production: the function is missing): the levels too.
    f.onb.features = { ...f.onb.features, cliqueLoyalty: true }
    f.api.loyaltySummary = async () => null
    renderApp('/app/u/creator_2', f.api)
    expect((await screen.findByTestId('profile-level-badge')).textContent).toBe('Level 3, Contributor')
    expect(screen.queryByTestId('profile-boost-status')).toBeNull()
  })

  // The rewards consolidation (founder, Dec 5): every change waits for app_features().rewards_consolidated.
  const MY_PROGRESS = {
    enabled: true as const,
    goodStanding: true,
    creator: { status: 'in_progress' as const, qualifiedAt: null, goalsSince: null, steps: [{ metric: 'original_posts', value: 4, target: 20 }] },
    consumer: { status: 'in_progress' as const, qualifiedAt: null, goalsSince: null, steps: [{ metric: 'clique_creators', value: 3, target: 10 }] },
    notices: [],
    earnings: {
      creator: { accumulatedCents: 500, lockedCents: 500, eligibleCents: 0, settledCents: 0, pausedCents: 0 },
      consumer: { accumulatedCents: 1240, lockedCents: 1240, eligibleCents: 0, settledCents: 0, pausedCents: 0 },
    },
  }
  const consolidatedSetup = (on: boolean | undefined) => {
    const f = fakeApi()
    live(f)
    f.progression.my = MY_PROGRESS
    f.gam.referrals = { registered: 4, emailVerified: 3, pendingQualification: 2, qualifiedPendingReview: 1, pointsAwarded: 1, rejected: 0 }
    f.gam.members = { c2: { score: 640, level: 3, levelName: 'Contributor', nextThreshold: 2500, progressPct: 7 } }
    if (on !== undefined) f.onb.features = { ...f.onb.features, rewardsConsolidated: on }
    return f
  }

  it('rewards_consolidated absent or false (Production today): levels, supporter goals, Locked and the referral limit exactly as before', async () => {
    for (const on of [undefined, false]) {
      const f = consolidatedSetup(on)
      renderApp('/app', f.api)
      const chip = await screen.findByTestId('score-chip')
      expect(within(chip).getByTestId('connection-level').textContent).toBe('Level 3, Contributor')
      expect(within(chip).getByTestId('connection-figure-name').textContent).toBe('Connection Score')
      expect(within(chip).getByTestId('connection-bar-label').textContent).toBe('1,266 to Influencer')
      cleanup()
      renderApp('/app/split', f.api)
      const page = await screen.findByTestId('split-progression')
      await within(page).findByTestId('referral-journey')
      await settle()
      expect(screen.getByTestId('split-subtitle').textContent).toBe("Your points, how close you are to qualifying, and what you've earned.")
      expect(within(screen.getByTestId('split-qualify')).getByRole('heading', { level: 2 }).textContent).toBe('How close you are to qualifying')
      expect(screen.getByTestId('split-eligibility-consumer')).toBeTruthy()
      expect(screen.getByTestId('split-eligibility-creator')).toBeTruthy()
      expect(screen.queryByTestId('split-supporter-retired')).toBeNull()
      expect(within(screen.getByTestId('split-qualify')).getByTestId('split-level-line').textContent).toBe('Level 3 of 6, Contributor · 1,266 points to Influencer')
      expect(screen.getByTestId('split-rewards-consumer').textContent).toMatch(/Supporter, locked\$12\.40/)
      expect(screen.getByTestId('split-rewards-creator').textContent).toMatch(/Creator, locked\$5\.00/)
      expect([...screen.getByTestId('split-more').querySelectorAll('summary')].map((x) => x.textContent)).toContain('Levels')
      expect(within(screen.getByTestId('split-connection-journey')).getAllByTestId('journey-level')).toHaveLength(6)
      expect(screen.getByTestId('referral-rule').textContent).toBe(
        'Registering or verifying an email alone earns nothing. A referral qualifies when the person you invited completes the qualification steps, and every qualified referral is reviewed by Splitpost before its points are awarded (+20 Connection Points).',
      )
      expect(screen.getByTestId('explain-locked')).toBeTruthy()
      cleanup()
      renderApp('/app/u/creator_2', f.api)
      expect((await screen.findByTestId('profile-level-badge')).textContent).toBe('Level 3, Contributor')
      cleanup()
    }
  })

  it('rewards_consolidated on: no level anywhere, one cumulative figure, supporter qualification retired, creator qualification unchanged', async () => {
    const f = consolidatedSetup(true)
    renderApp('/app', f.api)
    const chip = await screen.findByTestId('score-chip')
    await waitFor(() => expect(within(chip).getByTestId('connection-figure-name').textContent).toBe('Connection Points'))
    expect(within(chip).queryByTestId('connection-level')).toBeNull()
    expect(chip.textContent).not.toMatch(/Level \d|Contributor|Influencer|qualify/)
    expect(within(chip).getByTestId('connection-bar-label').textContent).toBe('Grows with every confirmed contribution')
    fireEvent.click(chip)
    const sheet = await screen.findByRole('dialog', { name: 'Connection Points' })
    expect(sheet.textContent).not.toMatch(/Level \d|Levels are|Contributor|Influencer|Connection Score/)
    expect(within(sheet).getByTestId('connection-next').textContent).toBe('Your total keeps growing with every confirmed contribution. It never resets.')
    cleanup()
    renderApp('/app/split', f.api)
    const page = await screen.findByTestId('split-progression')
    await within(page).findByTestId('referral-journey')
    await waitFor(() => expect(screen.getByTestId('split-supporter-retired')).toBeTruthy())
    expect(screen.getByTestId('split-subtitle').textContent).toBe("Your Connection Points, what's counting toward this month's simulated pool, and your simulated earnings.")
    // One cumulative figure: the hero names Connection Points, never a competing Connection Score.
    const hero = screen.getByTestId('split-points-hero')
    expect(within(hero).getByRole('heading', { level: 2 }).textContent).toBe('Connection Points')
    // Supporter: no goals, no target, no Locked, no qualify prompt.
    const qualify = screen.getByTestId('split-qualify')
    expect(within(qualify).getByRole('heading', { level: 2 }).textContent).toBe('Creator earnings qualification')
    expect(within(qualify).queryByTestId('split-eligibility-consumer')).toBeNull()
    expect(within(qualify).queryByTestId('split-qualification-progress')).toBeNull()
    expect(within(qualify).queryByTestId('split-level-line')).toBeNull()
    expect(screen.getByTestId('split-supporter-retired').textContent).toMatch(/Supporters don't need to qualify.*first qualifying contribution.*nothing is shown as Locked/)
    // Creator: the status pill exactly as before.
    expect(within(qualify).getByTestId('split-eligibility-creator').textContent).toBe('Creator earningsIn progress')
    const consumer = screen.getByTestId('split-rewards-consumer')
    expect(consumer.getAttribute('data-consolidated')).toBe('true')
    expect(consumer.textContent).toBe('Supporter, simulated earnings$12.40')
    expect(screen.getByTestId('split-rewards-creator').textContent).toMatch(/Creator, locked\$5\.00.*Creator, unlocked.*Creator, on hold/)
    expect(screen.getByTestId('split-rewards-note').textContent).toMatch(/not money.*can’t be redeemed.*midnight on the 1st, Toronto time, count toward that month.*calculated a few days later/)
    // No levels row, no ladder; the earnings detail shows the creator status only.
    const folds = [...screen.getByTestId('split-more').querySelectorAll('summary')].map((x) => x.textContent)
    expect(folds).not.toContain('Levels')
    expect(screen.queryByTestId('split-connection-journey')).toBeNull()
    expect(screen.queryByTestId('entitlement-consumer')).toBeNull()
    expect(screen.getByTestId('entitlement-creator')).toBeTruthy()
    expect(screen.getByTestId('entitlement-consumer-retired')).toBeTruthy()
    // How it works: no supporter Locked or unlock explanation; the month cutoff apart from the close.
    expect(screen.queryByTestId('explain-locked')).toBeNull()
    expect(screen.queryByTestId('explain-unlock')).toBeNull()
    expect(screen.getByTestId('explain-eligible').textContent).toMatch(/from your first qualifying contribution.*midnight on the 1st, Toronto time.*simulated settlement may be calculated a few days later/)
    expect(screen.getByTestId('explain-qualification').textContent).toMatch(/Supporters no longer need to qualify.*Creator earnings still qualify/)
    expect(screen.getByTestId('split-terms').textContent).toMatch(/Supporter earnings are never locked/)
    // Referrals: 10 points each, no daily limit, own audience 10, recruiting never the main way.
    const rule = screen.getByTestId('referral-rule').textContent ?? ''
    // The server awards 10 once consolidated (sim.referral_award), whatever the legacy schedule row (20 here) says.
    expect(rule).toMatch(/each qualified referral earns 10 Connection Points, with no daily limit/)
    expect(rule).toMatch(/you earn 10 points per person, outside the simulated fan pool/)
    expect(rule).toMatch(/Recruiting is never required: enjoying new posts from your Clique is the main way to earn\./)
    expect(rule).not.toMatch(/a day|2 a day|limit of/)
    expect(page.textContent).not.toMatch(/Level \d|Levels are|Contributor|Influencer/)
    cleanup()
    renderApp('/app/u/creator_2', f.api)
    expect(await screen.findByTestId('profile-connection')).toBeTruthy()
    expect(screen.getByTestId('profile-connection').textContent).toBe('Connection Points 640')
    expect(screen.queryByTestId('profile-level-badge')).toBeNull()
  })

  it('rewards_consolidated on: the server-carried referral values, with no daily limit in the schedule', async () => {
    const f = consolidatedSetup(true)
    f.gam.schedule = SCHEDULE.map((x) => (x.action === 'qualified_referral' ? { ...x, general: 10 } : x))
    renderApp('/app/split', f.api)
    await screen.findByTestId('referral-journey')
    await waitFor(() => expect(screen.getByTestId('referral-rule').textContent).toMatch(/earns 10 Connection Points, with no daily limit/))
    expect(screen.getByTestId('referral-rule').textContent).toMatch(/you earn 10 points per person, outside the simulated fan pool\. Each person who joins counts once\./)
  })

  it('degrades to today’s app when none of the new functions exist', async () => {
    const f = fakeApi()
    f.follows.add(f.key('me', 'c1'))
    f.clique.add(f.key('me', 'c1'))
    f.seedPost('c1', 'Clique post')
    f.rewards.history = []
    renderApp('/app', f.api)
    const card = within(await screen.findByTestId('post'))
    await settle()
    expect(screen.queryByTestId('connection-card')).toBeNull()
    expect(screen.queryByTestId('potential-points')).toBeNull()
    // A like says nothing (as before); a save falls back to the earlier recognition.
    fireEvent.click(card.getByRole('button', { name: 'Like' }))
    await card.findByRole('button', { name: 'Unlike, 1 like' })
    await settle()
    expect(screen.queryByTestId('recognition')).toBeNull()
    f.rewards.history = [{ id: 11, action: 'save', points: 2, redeemable: false, status: 'recognized', createdAt: new Date().toISOString(), creator: null, postId: null }]
    fireEvent.click(await card.findByRole('button', { name: 'Save' }))
    expect((await screen.findByTestId('recognition')).textContent).toMatch(/Save recognized/)
    cleanup()
    renderApp('/app/split', f.api)
    await screen.findByTestId('split-referrals-section')
    await settle()
    for (const id of ['split-connection-score', 'split-connection-journey', 'split-ways-to-earn', 'referral-journey', 'split-qualification-target']) expect(screen.queryByTestId(id)).toBeNull()
    expect(screen.getByTestId('explain-recognized').textContent).toMatch(/Likes, follows/)
    cleanup()
    renderApp('/app/u/creator_1', f.api)
    await screen.findByRole('heading', { name: 'Creator 1' })
    await settle()
    expect(screen.queryByTestId('profile-level-badge')).toBeNull()
  })
})

describe('the Splitpost Connection Economy in the member app (SP-GAM-003)', () => {
  const LEVELS = [
    { level: 1, name: 'Member', threshold: 0 },
    { level: 2, name: 'Connector', threshold: 100 },
    { level: 3, name: 'Contributor', threshold: 500 },
    { level: 4, name: 'Influencer', threshold: 2500 },
    { level: 5, name: 'Ambassador', threshold: 10000 },
    { level: 6, name: 'Champion', threshold: 25000 },
  ]
  const economy = (over: Partial<ConnectionProgress> = {}): ConnectionProgress => ({
    score: 1234,
    today: 12,
    level: 3,
    levelName: 'Contributor',
    nextLevel: 4,
    nextName: 'Influencer',
    nextThreshold: 2500,
    remaining: 1266,
    progressPct: 36,
    qualificationTarget: 2500,
    cliqueMultiplier: 5,
    levels: LEVELS,
    thisMonth: 340,
    dailyLimit: 200,
    meetsQualificationTarget: false,
    unifiedEconomy: true,
    unsettled: 340,
    settled: 894,
    onHold: 0,
    qualified: false,
    qualificationState: 'not_eligible',
    eligibilityPaused: false,
    settledLockedCents: 1240,
    settledUnlockedCents: 0,
    onHoldCents: 0,
    ...over,
  })
  const SCHEDULE: PointsScheduleItem[] = [
    { action: 'like', label: 'Like a post', general: 0, clique: 0, dailyLimit: 10 },
    { action: 'save', label: 'Save a post', general: 2, clique: 10, dailyLimit: 5 },
    { action: 'meaningful_comment', label: 'Meaningful comment', general: 3, clique: 15, dailyLimit: 5 },
    { action: 'video_completion', label: 'Qualified video completion', general: 3, clique: 15, dailyLimit: 5 },
    { action: 'repost', label: 'Repost', general: 5, clique: 25, dailyLimit: 3 },
    { action: 'external_share', label: 'Verified share', general: 5, clique: 25, dailyLimit: 3 },
    { action: 'qualified_referral', label: 'Qualified referral', general: 20, clique: null, dailyLimit: 2 },
  ]
  const TOKEN = '6f1c2b8a-4d3e-4f5a-9b7c-1d2e3f4a5b6c'
  const settle = () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 40))
    })
  /** jsdom reports the page as "prerender"; the tracker only counts playback while it is visible. */
  function visible(state: 'visible' | 'hidden' = 'visible') {
    Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
  }
  afterEach(() => {
    delete (document as unknown as Record<string, unknown>).visibilityState
  })

  it('Home shows today against the daily limit, this month, and the way to qualification, with points on hold said plainly', async () => {
    const f = fakeApi()
    f.gam.progress = economy()
    f.gam.schedule = SCHEDULE
    const open = async () => {
      renderApp('/app', f.api)
      const button = await screen.findByTestId('score-chip')
      const chip = within(button)
      fireEvent.click(button)
      return { chip, sheet: within(await screen.findByRole('dialog', { name: 'Connection Score' })) }
    }
    let { chip, sheet } = await open()
    // The chip's one seam: to the qualification target before qualifying.
    expect(chip.getByRole('progressbar', { name: 'Progress to qualification' }).getAttribute('aria-valuenow')).toBe('49')
    expect(chip.getByTestId('connection-bar-label').textContent).toBe('49% of 2,500 to qualify as a supporter')
    // Points, labelled apart from the score, with the daily limit, all from the server.
    expect(sheet.getByTestId('connection-today').textContent).toBe('Points today, of 200+12')
    expect(sheet.getByTestId('connection-month').textContent).toBe('Points this month+340')
    expect(sheet.getByTestId('connection-daily-limit').textContent).toBe('At most 200 Connection Points a day in all.')
    expect(sheet.getByTestId('connection-next').textContent).toBe('1,266 points to 2,500, not counting points under review. Then, in good standing, Splitpost reviews your account before it qualifies.')
    expect(sheet.queryByRole('progressbar')).toBeNull()
    expect(sheet.queryByTestId('connection-on-hold')).toBeNull()
    expect(sheet.queryByTestId('connection-limit')).toBeNull()
    cleanup()
    // Points on integrity hold don't count toward the 2,500 until the review clears them.
    f.gam.progress = economy({ onHold: 100 })
    ;({ chip, sheet } = await open())
    expect(chip.getByTestId('connection-bar-label').textContent).toBe('45% of 2,500 to qualify as a supporter')
    expect(sheet.getByTestId('connection-next').textContent).toMatch(/^1,366 points to 2,500/)
    expect(sheet.getByTestId('connection-on-hold').textContent).toBe("100 points are on hold for review. They don't count toward the 2,500 until the review clears them.")
    cleanup()
    // Once qualified (or without the one-currency economy), the next level instead.
    f.gam.progress = economy({ score: 3100, qualified: true, qualificationState: 'qualified', meetsQualificationTarget: true, level: 4, levelName: 'Influencer', nextLevel: 5, nextName: 'Ambassador', nextThreshold: 10000, remaining: 6900 })
    ;({ chip, sheet } = await open())
    expect(chip.getByTestId('connection-bar-label').textContent).toBe('6,900 to Ambassador')
    expect(sheet.getByTestId('connection-next').textContent).toBe('6,900 points to Level 5, Ambassador')
    cleanup()
    f.gam.progress = economy({ unifiedEconomy: false, onHold: 100 })
    ;({ chip, sheet } = await open())
    expect(sheet.getByTestId('connection-next').textContent).toBe('1,266 points to Level 4, Influencer')
    expect(screen.queryByTestId('connection-on-hold')).toBeNull()
  })

  it('Home says plainly when today’s limit is reached (clique_loyalty off, legacy content not retired)', async () => {
    const f = fakeApi()
    f.gam.progress = economy({ today: 200 })
    f.onb.features = { ...f.onb.features, cliqueLoyalty: false, legacyContentRetired: false }
    renderApp('/app', f.api)
    fireEvent.click(await screen.findByTestId('score-chip'))
    expect((await screen.findByTestId('connection-limit')).textContent).toBe("You've reached today's points limit. You can keep engaging; points start again tomorrow.")
    expect(screen.getByTestId('connection-today').textContent).toBe('Points today, of 200+200')
  })

  it('feedback says when an award is on hold for review, or when a daily limit was reached (clique_loyalty off, legacy content not retired)', async () => {
    const f = fakeApi()
    f.gam.progress = economy()
    f.gam.schedule = SCHEDULE
    f.onb.features = { ...f.onb.features, cliqueLoyalty: false, legacyContentRetired: false }
    f.follows.add(f.key('me', 'c1'))
    f.seedPost('c1', 'A post')
    renderApp('/app', f.api)
    const card = within(await screen.findByTestId('post'))
    f.gam.award = { status: 'held', points: 2, clique: false }
    fireEvent.click(await card.findByRole('button', { name: 'Save' }))
    expect((await screen.findByTestId('recognition')).textContent).toMatch(/^\+2 Connection Points on hold for review/)
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    f.gam.award = { status: 'limit_reached', points: 0, clique: false }
    fireEvent.click(card.getByRole('button', { name: 'Repost' }))
    // The repost is confirmed; then the server's answer about points, in the same place.
    expect(await screen.findByText('Added to your Reposts.')).toBeTruthy()
    expect(await screen.findByText('Daily points limit reached')).toBeTruthy()
    expect(screen.getByText("You've reached today's points limit for this. You can keep engaging; points start again tomorrow.")).toBeTruthy()
  })

  // The counterpart: after the legacy handover the same server answers say nothing about legacy points or limits.
  for (const [label, flags] of [
    ['clique_loyalty on', { cliqueLoyalty: true, legacyContentRetired: true }],
    ['clique_loyalty off after the handover', { cliqueLoyalty: false, legacyContentRetired: true }],
  ] as const) {
    it(`feedback says nothing about a held legacy award or a daily limit after the handover (${label})`, async () => {
      const f = fakeApi()
      f.gam.progress = economy()
      f.gam.schedule = SCHEDULE
      f.onb.features = { ...f.onb.features, ...flags }
      f.follows.add(f.key('me', 'c1'))
      f.seedPost('c1', 'A post')
      renderApp('/app', f.api)
      const card = within(await screen.findByTestId('post'))
      f.gam.award = { status: 'held', points: 2, clique: false }
      fireEvent.click(await card.findByRole('button', { name: 'Save' }))
      await settle()
      expect(screen.queryByText(/Connection Points on hold for review/)).toBeNull()
      f.gam.award = { status: 'limit_reached', points: 0, clique: false }
      fireEvent.click(card.getByRole('button', { name: 'Repost' }))
      expect(await screen.findByText('Added to your Reposts.')).toBeTruthy()
      await settle()
      expect(screen.queryByText('Daily points limit reached')).toBeNull()
      expect(screen.queryByText("You've reached today's points limit for this. You can keep engaging; points start again tomorrow.")).toBeNull()
      expect(document.body.textContent).not.toMatch(/points limit|start again tomorrow/)
    })
  }

  // The legacy handover (20270116000000): with clique_loyalty on, or retired with the switch off again, the legacy
  // per-action rewards are over: no award text, daily limit, schedule or Clique multiplier anywhere.
  for (const [label, flags] of [
    ['clique_loyalty on', { cliqueLoyalty: true }],
    ['legacy content retired, clique_loyalty off again', { legacyContentRetired: true }],
  ] as const) {
    it(`after the legacy handover (${label}) no legacy award, daily limit or per-action schedule is said or shown`, async () => {
      const f = fakeApi()
      f.gam.progress = economy({ today: 200 })
      f.gam.schedule = SCHEDULE
      f.onb.features = { ...f.onb.features, ...flags }
      f.follows.add(f.key('me', 'c1'))
      f.seedPost('c1', 'A post')
      renderApp('/app', f.api)
      const card = within(await screen.findByTestId('post'))
      await settle()
      expect(screen.queryByTestId('potential-points')).toBeNull()
      f.gam.award = { status: 'limit_reached', points: 0, clique: false }
      fireEvent.click(await card.findByRole('button', { name: 'Save' }))
      fireEvent.click(card.getByRole('button', { name: 'Repost' }))
      expect(await screen.findByText('Added to your Reposts.')).toBeTruthy()
      await settle()
      expect(screen.queryByText('Daily points limit reached')).toBeNull()
      expect(document.body.textContent).not.toMatch(/points limit|Connection Points on hold|\+\d+ Connection Points/)
      // The score sheet: the score and today's points stay; no limit, no daily total, no Clique multiplier.
      fireEvent.click(screen.getByTestId('score-chip'))
      await screen.findByRole('dialog', { name: 'Connection Score' })
      expect(screen.queryByTestId('connection-limit')).toBeNull()
      expect(screen.getByTestId('connection-today').textContent).toBe('Points today+200')
      expect(screen.queryByTestId('connection-daily-limit')).toBeNull()
      expect(screen.queryByTestId('connection-clique-tip')).toBeNull()
    })
  }

  it('with neither switch nor retirement (member Production today) the legacy award text, limit and schedule are exactly as before', async () => {
    const f = fakeApi()
    f.gam.progress = economy({ today: 200 })
    f.gam.schedule = SCHEDULE
    f.onb.features = { ...f.onb.features, cliqueLoyalty: false, legacyContentRetired: false }
    f.follows.add(f.key('me', 'c1'))
    f.seedPost('c1', 'A post')
    renderApp('/app', f.api)
    const card = within(await screen.findByTestId('post'))
    await settle()
    f.gam.award = { status: 'limit_reached', points: 0, clique: false }
    fireEvent.click(await card.findByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Daily points limit reached')).toBeTruthy()
    fireEvent.click(screen.getByTestId('score-chip'))
    expect((await screen.findByTestId('connection-limit')).textContent).toMatch(/today's points limit/)
    expect(screen.getByTestId('connection-daily-limit')).toBeTruthy()
  })

  it('after the legacy handover My Split explains the new earning without daily limits', async () => {
    const f = fakeApi()
    f.gam.progress = economy()
    f.gam.schedule = SCHEDULE
    f.onb.features = { ...f.onb.features, legacyContentRetired: true }
    renderApp('/app/split', f.api)
    const how = await screen.findByTestId('explain-recognized')
    await waitFor(() => expect(how.textContent).toMatch(/creators in your Clique that you read or watch/))
    expect(how.textContent).toMatch(/with no daily limit/)
    expect(how.textContent).toMatch(/referral points/)
    expect(how.textContent).not.toMatch(/daily limits apply|engaging with your Clique earns more/)
  })

  it('after the legacy handover a video the server closes as limited or awarded says nothing', async () => {
    visible()
    const f = fakeApi('me', { video: true })
    f.gam.progress = economy()
    f.gam.schedule = SCHEDULE
    f.onb.features = { ...f.onb.features, legacyContentRetired: true }
    f.follows.add(f.key('me', 'c1'))
    const id = f.seedPost('c1', 'Morning routine')
    f.posts.find((p) => p.id === id)!.media = { kind: 'video', width: 1280, height: 720, description: null, durationMs: 20000, poster: true }
    f.gam.videoStart = { eligible: true, session: 'sess-1', durationMs: 20000, requiredMs: 18000, minSeconds: 10 }
    f.gam.videoAnswers = [{ status: 'limit_reached', coveragePct: 92, points: 0, clique: false }]
    renderApp('/app', f.api)
    const post = within(await screen.findByTestId('post'))
    const player = (await post.findByTestId('post-video-player')) as HTMLVideoElement
    await settle()
    const state = { currentTime: 0, paused: false, ended: false, seeking: false }
    for (const k of Object.keys(state) as Array<keyof typeof state>) Object.defineProperty(player, k, { get: () => state[k], configurable: true })
    fireEvent.play(player)
    await settle()
    for (let s = 0; s <= 18; s += 0.5) {
      state.currentTime = s
      fireEvent.timeUpdate(player)
    }
    state.paused = true
    state.ended = true
    fireEvent.ended(player)
    await settle()
    expect(f.gam.videoReports.length).toBeGreaterThan(0)
    expect(screen.queryByTestId('recognition')).toBeNull()
    expect(screen.queryByTestId('cp-float')).toBeNull()
    expect(document.body.textContent).not.toMatch(/points limit/)
  })

  it('a video reports only visible, forward playback to its server session, and only the server’s award is said', async () => {
    visible()
    const f = fakeApi('me', { video: true })
    f.gam.progress = economy()
    f.gam.schedule = SCHEDULE
    f.follows.add(f.key('me', 'c1'))
    f.clique.add(f.key('me', 'c1'))
    const id = f.seedPost('c1', 'Morning routine')
    f.posts.find((p) => p.id === id)!.media = { kind: 'video', width: 1280, height: 720, description: null, durationMs: 20000, poster: true }
    f.gam.videoStart = { eligible: true, session: 'sess-1', durationMs: 20000, requiredMs: 18000, minSeconds: 10 }
    f.gam.videoAnswers = [{ status: 'recorded', coveragePct: 40, points: 0, clique: false }]
    renderApp('/app', f.api)
    const post = within(await screen.findByTestId('post'))
    const player = (await post.findByTestId('post-video-player')) as HTMLVideoElement
    const state = { currentTime: 0, paused: true, ended: false, seeking: false }
    for (const k of Object.keys(state) as Array<keyof typeof state>) Object.defineProperty(player, k, { get: () => state[k], configurable: true })
    const at = (s: number) => {
      state.currentTime = s
      fireEvent.timeUpdate(player)
    }
    state.paused = false
    fireEvent.play(player)
    expect(f.gam.videoStarts).toEqual([id])
    await settle()
    for (let s = 0; s <= 4; s += 0.5) at(s)
    // A seek is never playback.
    state.seeking = true
    at(15)
    state.seeking = false
    at(15)
    // Hidden: nothing counts, and what played so far is sent.
    visible('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    at(16)
    visible()
    at(16)
    at(17)
    await settle()
    expect(f.gam.videoReports[0]).toEqual({ session: 'sess-1', intervals: [[0, 4000, 1]], final: false })
    expect(screen.queryByTestId('recognition')).toBeNull()
    // The end: a final report; the server recognizes the completion, and only then is it said.
    f.gam.videoAnswers = [{ status: 'recognized', coveragePct: 92, points: 15, clique: true }]
    at(18)
    state.paused = true
    state.ended = true
    fireEvent.ended(player)
    // SP-UX-002 UX-41: the server's amount rises on the player and is said once.
    expect((await screen.findByTestId('cp-float')).textContent).toBe('+15 CP')
    await waitFor(() => expect(screen.getByTestId('points-live').textContent).toBe('+15 Connection Points, Clique.'))
    const last = f.gam.videoReports[f.gam.videoReports.length - 1]
    expect(last).toEqual({ session: 'sess-1', intervals: [[16000, 18000, 1]], final: true })
    // Done for this video: playing again opens no new session.
    state.paused = false
    state.ended = false
    fireEvent.play(player)
    await settle()
    expect(f.gam.videoStarts).toEqual([id])
    expect(document.body.textContent).not.toMatch(/attention|proves? you watched/i)
  })

  it('SP-PRODUCT-004 3.1: the original playing on the take screen opens no session and counts nothing', async () => {
    visible()
    const f = fakeApi('me', { video: true })
    f.gam.progress = economy()
    f.gam.schedule = SCHEDULE
    const id = f.seedPost('c1', 'Morning routine')
    f.posts.find((p) => p.id === id)!.media = { kind: 'video', width: 1280, height: 720, description: null, durationMs: 20000, poster: true }
    const features = f.api.features.bind(f.api)
    f.api.features = async () => ({ ...(await features())!, reactions: true, reactionsAvailable: true, takeV2: true })
    f.api.postReactions = async (ids: string[]) => Object.fromEntries(ids.map((i) => [i, { takes: 0, takeAllowed: true, reaction: null }]))
    renderApp(`/app/new?take=${id}`, f.api)
    const hero = within(await screen.findByTestId('take-original-hero'))
    const player = (await hero.findByTestId('post-video-player')) as HTMLVideoElement
    const state = { currentTime: 0, paused: false, ended: false, seeking: false, playbackRate: 1 }
    for (const k of Object.keys(state) as Array<keyof typeof state>) Object.defineProperty(player, k, { get: () => state[k], configurable: true })
    fireEvent.play(player)
    for (let s = 0; s <= 19; s += 0.5) {
      state.currentTime = s
      fireEvent.timeUpdate(player)
    }
    state.ended = true
    fireEvent.ended(player)
    await settle()
    expect(f.gam.videoStarts).toEqual([])
    expect(f.gam.videoReports).toEqual([])
  })

  it('PTS-2: playback before the server opens the session is never counted, and each part carries its speed', async () => {
    visible()
    const f = fakeApi('me', { video: true })
    f.gam.progress = economy()
    f.gam.schedule = SCHEDULE
    f.follows.add(f.key('me', 'c1'))
    const id = f.seedPost('c1', 'Morning routine')
    f.posts.find((p) => p.id === id)!.media = { kind: 'video', width: 1280, height: 720, description: null, durationMs: 20000, poster: true }
    f.gam.videoAnswers = [{ status: 'recorded', coveragePct: 40, points: 0, clique: false }]
    // A slow connection: the session start answers only when the test says so.
    let open: (s: typeof f.gam.videoStart) => void = () => undefined
    const slow = new Promise<typeof f.gam.videoStart>((r) => (open = r))
    const base = f.api.videoSessionStart!.bind(f.api)
    f.api.videoSessionStart = async (postId: string) => {
      await base(postId)
      return slow
    }
    renderApp('/app', f.api)
    const post = within(await screen.findByTestId('post'))
    const player = (await post.findByTestId('post-video-player')) as HTMLVideoElement
    const state = { currentTime: 0, paused: true, ended: false, seeking: false, playbackRate: 1 }
    for (const k of Object.keys(state) as Array<keyof typeof state>) Object.defineProperty(player, k, { get: () => state[k], configurable: true })
    const at = (s: number) => {
      state.currentTime = s
      fireEvent.timeUpdate(player)
    }
    state.paused = false
    fireEvent.play(player)
    await settle()
    // Three seconds play while the start is still on its way: not counted.
    for (let s = 0; s <= 3; s += 0.5) at(s)
    open({ eligible: true, session: 'sess-1', durationMs: 20000, requiredMs: 18000, minSeconds: 10 })
    await settle()
    // Counting starts from where the video is when the session opens; 1.5x is ordinary viewing.
    state.playbackRate = 1.5
    for (let s = 3; s <= 9; s += 0.375) at(s)
    // Faster than 2x: not counted (never a finding either).
    state.playbackRate = 3
    for (let s = 9; s <= 12; s += 0.75) at(s)
    state.paused = true
    fireEvent.pause(player)
    await settle()
    expect(f.gam.videoReports.map((r) => r.intervals).flat()).toEqual([[3000, 9000, 1.5]])
  })

  it('SP-PRODUCT-004 (video_autoplay): a video plays muted on screen and pauses away; autoplay alone never opens a session or reports, engaging does', async () => {
    visible()
    const watched = new Map<Element, IntersectionObserverCallback>()
    const original = globalThis.IntersectionObserver
    class IO {
      constructor(private cb: IntersectionObserverCallback) {}
      observe(el: Element) {
        watched.set(el, this.cb)
      }
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return []
      }
    }
    vi.stubGlobal('IntersectionObserver', IO)
    const show = (el: Element, ratio: number) =>
      act(() => watched.get(el)?.([{ target: el, intersectionRatio: ratio, isIntersecting: ratio > 0 } as unknown as IntersectionObserverEntry], {} as IntersectionObserver))
    try {
      for (const switchOn of [true, false]) {
        const f = fakeApi('me', { video: true })
        f.gam.progress = economy()
        f.gam.schedule = SCHEDULE
        f.follows.add(f.key('me', 'c1'))
        const id = f.seedPost('c1', 'Morning routine')
        f.posts.find((p) => p.id === id)!.media = { kind: 'video', width: 1280, height: 720, description: null, durationMs: 20000, poster: true }
        f.gam.videoAnswers = [{ status: 'recorded', coveragePct: 40, points: 0, clique: false }]
        f.gam.videoStart = { eligible: true, session: 'sess-auto', durationMs: 20000, requiredMs: 18000, minSeconds: 10 }
        const features = f.api.features.bind(f.api)
        f.api.features = async () => ({ ...(await features())!, videoAutoplay: switchOn })
        renderApp('/app', f.api)
        const player = (await within(await screen.findByTestId('post')).findByTestId('post-video-player')) as HTMLVideoElement
        const state = { currentTime: 0, paused: true, ended: false, seeking: false, playbackRate: 1 }
        for (const k of Object.keys(state) as Array<keyof typeof state>) Object.defineProperty(player, k, { get: () => state[k], configurable: true })
        const play = vi.fn(() => {
          state.paused = false
          fireEvent.play(player)
          return Promise.resolve()
        })
        const pause = vi.fn(() => {
          state.paused = true
          fireEvent.pause(player)
        })
        player.play = play
        player.pause = pause
        await settle()
        show(player, 0.75)
        await settle()
        if (!switchOn) {
          // Off: exactly as before, nothing starts by itself.
          expect(play).not.toHaveBeenCalled()
          expect(player.dataset.autoplay).toBeUndefined()
          cleanup()
          continue
        }
        expect(play).toHaveBeenCalledTimes(1)
        expect(player.muted).toBe(true)
        await waitFor(() => expect(player.dataset.autoplay).toBe('played'))
        // Fifteen seconds of autoplay, then scrolled away: nothing opened, nothing reported.
        for (let t = 0; t <= 15; t += 0.5) {
          state.currentTime = t
          fireEvent.timeUpdate(player)
        }
        show(player, 0.1)
        await settle()
        expect(pause).toHaveBeenCalledTimes(1)
        expect(f.gam.videoStarts).toEqual([])
        expect(f.gam.videoReports).toEqual([])
        // Back on screen it plays again by itself, still counting nothing.
        show(player, 0.9)
        await settle()
        expect(play).toHaveBeenCalledTimes(2)
        expect(f.gam.videoStarts).toEqual([])
        // Touches, swipes, taps, clicks and keyboard navigation that land on the player are not engagement.
        fireEvent.pointerDown(player, { pointerType: 'touch' })
        fireEvent.touchStart(player, { touches: [{ clientX: 100, clientY: 400 }] })
        fireEvent.touchMove(player, { touches: [{ clientX: 102, clientY: 120 }] })
        fireEvent.touchEnd(player)
        fireEvent.pointerUp(player, { pointerType: 'touch' })
        fireEvent.pointerDown(player, { pointerType: 'mouse' })
        fireEvent.click(player)
        fireEvent.focus(player)
        for (const key of ['Tab', 'ArrowDown', 'ArrowUp', 'PageDown', 'Shift']) fireEvent.keyDown(player, { key })
        fireEvent.scroll(window)
        await settle()
        expect(f.gam.videoStarts).toEqual([])
        expect(f.gam.videoReports).toEqual([])
        // A deliberate action, turning the sound on: from now on it is an ordinary play, with its session.
        state.currentTime = 15
        player.muted = false
        fireEvent.volumeChange(player)
        await settle()
        expect(f.gam.videoStarts).toEqual([id])
        // Only playback after engaging is reported: the fifteen autoplayed seconds never are.
        for (let t = 15; t <= 18; t += 0.5) {
          state.currentTime = t
          fireEvent.timeUpdate(player)
        }
        // Scrolled away again: paused and reported; it does not start again by itself.
        show(player, 0.1)
        await settle()
        const reported = f.gam.videoReports.map((r) => r.intervals).flat() as number[][]
        expect(reported.length).toBeGreaterThan(0)
        expect(Math.min(...reported.map((r) => r[0]))).toBeGreaterThanOrEqual(15000)
        show(player, 0.9)
        await settle()
        expect(play).toHaveBeenCalledTimes(2)
        cleanup()
      }
    } finally {
      vi.stubGlobal('IntersectionObserver', original)
    }
  })

  it('SP-PRODUCT-004 (video_autoplay): only pressing play or moving the timeline also engage; the app resuming after a refreshed link does not', async () => {
    visible()
    const watched = new Map<Element, IntersectionObserverCallback>()
    const original = globalThis.IntersectionObserver
    class IO {
      constructor(private cb: IntersectionObserverCallback) {}
      observe(el: Element) {
        watched.set(el, this.cb)
      }
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return []
      }
    }
    vi.stubGlobal('IntersectionObserver', IO)
    try {
      for (const action of ['play', 'seek'] as const) {
        const f = fakeApi('me', { video: true })
        f.gam.progress = economy()
        f.follows.add(f.key('me', 'c1'))
        const id = f.seedPost('c1', 'Clip')
        f.posts.find((p) => p.id === id)!.media = { kind: 'video', width: 1280, height: 720, description: null, durationMs: 20000, poster: true }
        const features = f.api.features.bind(f.api)
        f.api.features = async () => ({ ...(await features())!, videoAutoplay: true })
        renderApp('/app', f.api)
        const player = (await within(await screen.findByTestId('post')).findByTestId('post-video-player')) as HTMLVideoElement
        const state = { currentTime: 0, paused: true, ended: false, seeking: false, playbackRate: 1 }
        for (const k of Object.keys(state) as Array<keyof typeof state>) Object.defineProperty(player, k, { get: () => state[k], configurable: true })
        player.play = vi.fn(() => {
          state.paused = false
          fireEvent.play(player)
          return Promise.resolve()
        })
        player.pause = vi.fn(() => {
          state.paused = true
          fireEvent.pause(player)
        })
        await settle()
        act(() => watched.get(player)?.([{ target: player, intersectionRatio: 0.8, isIntersecting: true } as unknown as IntersectionObserverEntry], {} as IntersectionObserver))
        await settle()
        expect(player.play).toHaveBeenCalledTimes(1)
        expect(f.gam.videoStarts).toEqual([])
        if (action === 'play') {
          // The member pauses (nothing to count), then presses play: that play is theirs.
          state.paused = true
          fireEvent.pause(player)
          await settle()
          expect(f.gam.videoStarts).toEqual([])
          state.paused = false
          fireEvent.play(player)
        } else {
          // The member moves the timeline while it autoplays.
          state.currentTime = 9
          fireEvent.seeking(player)
        }
        await settle()
        expect(f.gam.videoStarts).toEqual([id])
        cleanup()
      }
    } finally {
      vi.stubGlobal('IntersectionObserver', original)
    }
  })

  describe('playback hand-off (founder report, Dec 26): Home to the post page and back carries on from the same moment', () => {
    // jsdom has no media playback: each video element gets its own clock, play and pause, set on the prototype so the
    // post page's new player has them from the moment it mounts.
    type Clock = { currentTime: number; paused: boolean; ended: boolean; seeking: boolean; playbackRate: number; readyState: number }
    const clocks = new WeakMap<HTMLMediaElement, Clock>()
    const clock = (el: HTMLMediaElement) => {
      let c = clocks.get(el)
      if (!c) clocks.set(el, (c = { currentTime: 0, paused: true, ended: false, seeking: false, playbackRate: 1, readyState: 0 }))
      return c
    }
    const saved = new Map<string, PropertyDescriptor | undefined>()
    let refuseSound = false
    beforeEach(() => {
      cleanup()
      clearLoadCache()
      clearHandoffs()
      refuseSound = false
      for (const k of ['currentTime', 'paused', 'ended', 'seeking', 'playbackRate', 'readyState'] as const) {
        saved.set(k, Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, k))
        Object.defineProperty(HTMLMediaElement.prototype, k, {
          configurable: true,
          get(this: HTMLMediaElement) {
            return clock(this)[k]
          },
          set(this: HTMLMediaElement, v: number) {
            ;(clock(this) as Record<string, unknown>)[k] = v
            if (k === 'currentTime') fireEvent.seeking(this)
          },
        })
      }
      vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
        if (refuseSound && !this.muted) return Promise.reject(new DOMException('Not allowed', 'NotAllowedError'))
        clock(this).paused = false
        fireEvent.play(this)
        return Promise.resolve()
      })
      vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
        clock(this).paused = true
        fireEvent.pause(this)
      })
    })
    // Captured before each test, so whatever a test stubs (IntersectionObserver, timers, the page's visibility) is put
    // back even when it fails part-way, and one failure cannot leak into the tests after it.
    let observer: typeof IntersectionObserver | undefined
    beforeEach(() => {
      observer = globalThis.IntersectionObserver
    })
    afterEach(() => {
      try {
        cleanup()
      } finally {
        vi.useRealTimers()
        vi.unstubAllGlobals()
        if (globalThis.IntersectionObserver !== observer) globalThis.IntersectionObserver = observer as typeof IntersectionObserver
        delete (document as unknown as Record<string, unknown>).visibilityState
        clearLoadCache()
        vi.restoreAllMocks()
        for (const [k, d] of saved) {
          if (d) Object.defineProperty(HTMLMediaElement.prototype, k, d)
          else delete (HTMLMediaElement.prototype as unknown as Record<string, unknown>)[k]
        }
        saved.clear()
        clearHandoffs()
      }
    })
    const tick = (el: HTMLMediaElement, from: number, to: number) => {
      for (let t = from; t <= to; t += 0.5) {
        clock(el).currentTime = t
        fireEvent.timeUpdate(el)
      }
    }
    function stubObserver() {
      const watched = new Map<Element, IntersectionObserverCallback>()
      class IO {
        constructor(private cb: IntersectionObserverCallback) {}
        observe(el: Element) {
          watched.set(el, this.cb)
        }
        unobserve() {}
        disconnect() {}
        takeRecords() {
          return []
        }
      }
      vi.stubGlobal('IntersectionObserver', IO)
      return (el: Element, ratio: number) =>
        act(() => watched.get(el)?.([{ target: el, intersectionRatio: ratio, isIntersecting: ratio > 0 } as unknown as IntersectionObserverEntry], {} as IntersectionObserver))
    }
    function seed(autoplay: boolean) {
      const f = fakeApi('me', { video: true })
      f.gam.progress = economy()
      f.gam.schedule = SCHEDULE
      f.follows.add(f.key('me', 'c1'))
      const id = f.seedPost('c1', 'Morning routine')
      f.posts.find((p) => p.id === id)!.media = { kind: 'video', width: 1280, height: 720, description: null, durationMs: 60000, poster: true }
      f.gam.videoAnswers = [{ status: 'recorded', coveragePct: 10, points: 0, clique: false }]
      f.gam.videoStart = { eligible: true, session: 'sess-h', durationMs: 60000, requiredMs: 54000, minSeconds: 10 }
      const features = f.api.features.bind(f.api)
      f.api.features = async () => ({ ...(await features())!, videoAutoplay: autoplay })
      return { f, id }
    }
    const homePlayer = async () => (await within(await screen.findByTestId('post', {}, { timeout: 4000 })).findByTestId('post-video-player')) as HTMLVideoElement
    async function openPost(from: HTMLVideoElement) {
      fireEvent.click(within(screen.getByTestId('post')).getByTestId('post-permalink'))
      return (await waitFor(() => {
        const el = screen.getAllByTestId('post-video-player').find((v) => v !== from)
        if (!el) throw new Error('no post page player yet')
        return el
      })) as HTMLVideoElement
    }

    it('a muted autoplay carries on, muted and by itself, from the same moment on the post page, and back on Home; nothing is counted', async () => {
      visible()
      const original = globalThis.IntersectionObserver
      const show = stubObserver()
      try {
        const { f, id } = seed(true)
        const viewed = vi.spyOn(f.api, 'markViewed')
        renderApp('/app', f.api)
        const feed = await homePlayer()
        await settle()
        show(feed, 0.8)
        await settle()
        expect(clock(feed).paused).toBe(false)
        expect(feed.muted).toBe(true)
        tick(feed, 0, 7)
        // Tapping through to the post: a new player, carrying on at 7 s, muted, by itself.
        const detail = await openPost(feed)
        await settle()
        expect(detail).not.toBe(feed)
        expect(clock(detail).paused).toBe(false)
        expect(detail.muted).toBe(true)
        expect(detail.dataset.autoplay).toBe('played')
        // The poster covers the player until it shows its moment: no dark flash, no glimpse of the start.
        const cover = screen.getByTestId('post-video-handoff-cover')
        expect(cover.getAttribute('src')).toBe(`https://videos.test/${id}-poster.jpg`)
        clock(detail).readyState = 1
        fireEvent.loadedMetadata(detail)
        expect(clock(detail).currentTime).toBe(7)
        fireEvent.seeked(detail)
        expect(screen.queryByTestId('post-video-handoff-cover')).toBeNull()
        // The app's seek is not the member moving the timeline: still nothing opened, nothing reported.
        tick(detail, 7, 12)
        await settle()
        expect(f.gam.videoStarts).toEqual([])
        expect(f.gam.videoReports).toEqual([])
        // Back on Home (the post page leaves the screen and Home mounts again): the card takes the post page's moment,
        // and plays only as autoplay does (muted, once on screen).
        cleanup()
        renderApp('/app', f.api)
        const again = await homePlayer()
        await settle()
        expect(clock(again).paused).toBe(true)
        expect(screen.queryByTestId('post-video-handoff-cover')).toBeNull()
        show(again, 0.8)
        await settle()
        expect(clock(again).paused).toBe(false)
        expect(again.muted).toBe(true)
        clock(again).readyState = 1
        fireEvent.loadedMetadata(again)
        expect(clock(again).currentTime).toBe(12)
        await settle()
        expect(f.gam.videoStarts).toEqual([])
        expect(f.gam.videoReports).toEqual([])
        // The view rule is today's: only posts on screen are marked viewed, never a "played" view from the hand-off.
        expect(viewed.mock.calls.filter(([, basis]) => basis === 'played')).toEqual([])
      } finally {
        vi.stubGlobal('IntersectionObserver', original)
      }
    })

    it('a video the member was listening to carries on with its sound as their play: one session, as pressing play there would open', async () => {
      visible()
      for (const refused of [false, true]) {
        const { f, id } = seed(false)
        renderApp('/app', f.api)
        const feed = await homePlayer()
        await settle()
        // The member presses play and turns the sound on (switch off: nothing plays by itself).
        clock(feed).paused = false
        fireEvent.play(feed)
        feed.muted = false
        await settle()
        expect(f.gam.videoStarts).toEqual([id])
        tick(feed, 0, 9)
        refuseSound = refused
        const detail = await openPost(feed)
        await settle()
        expect(clock(detail).paused).toBe(false)
        // With sound where the browser allows it; muted (the player's own sound control to turn it on) where it does not.
        expect(detail.muted).toBe(refused)
        clock(detail).readyState = 1
        fireEvent.loadedMetadata(detail)
        expect(clock(detail).currentTime).toBe(9)
        await settle()
        // Exactly one more session (the post page's play), never one for the app's seek or the muted retry.
        expect(f.gam.videoStarts).toEqual([id, id])
        // Played time after the moment is reported from the moment, never the first nine seconds again.
        tick(detail, 9, 12)
        clock(detail).paused = true
        fireEvent.pause(detail)
        await settle()
        const reported = f.gam.videoReports.slice(-1).map((r) => r.intervals).flat() as number[][]
        expect(reported.length).toBeGreaterThan(0)
        expect(Math.min(...reported.map((r) => r[0]))).toBeGreaterThanOrEqual(9000)
        cleanup()
        clearLoadCache()
        clearHandoffs()
      }
    })

    it('a recorded reaction carries its moment to its own page (playing on, as it was) and back to Home (the moment only); nothing is counted', async () => {
      visible()
      const f = fakeApi()
      f.follows.add(f.key('me', 'c2'))
      const originalId = f.seedPost('c1', 'The original thought')
      const takeId = f.seedPost('c2', 'My take on it')
      const author = { id: 'c1', username: 'c1', displayName: 'Priya', avatarUrl: null }
      f.api.postReactions = async (ids: string[]) =>
        Object.fromEntries(ids.map((i) => [i, i === takeId
          ? { takes: 0, takeAllowed: false, reaction: { state: 'available', originalCreator: author, original: { id: originalId, author, body: 'The original thought', createdAt: new Date().toISOString(), media: { kind: 'video', width: 720, height: 1280, description: null, durationMs: 60000, poster: false } } } }
          : { takes: 0, takeAllowed: false, reaction: null }]))
      const pieces: TakePiece[] = [
        { position: 1, placement: 'alongside', atMs: 0, text: null, clip: true, durationMs: 5000 },
        { position: 2, placement: 'after', atMs: null, text: null, clip: true, durationMs: 3000 },
      ]
      f.api.takeSegments = async (ids: string[]) => (ids.includes(takeId) ? { [takeId]: pieces } : {})
      f.api.takeClipLinks = async () => ({ [`${takeId}:1`]: { src: 'https://x.test/1.mp4', poster: 'https://x.test/1.jpg' }, [`${takeId}:2`]: { src: 'https://x.test/2.mp4', poster: null } })
      f.api.videoLinks = async (ids: string[]) => Object.fromEntries(ids.map((i) => [i, { src: `https://x.test/${i}.mp4`, poster: `https://x.test/${i}.jpg` }]))
      const session = vi.fn(async () => null)
      f.api.videoSessionStart = session
      const features = f.api.features.bind(f.api)
      f.api.features = async () => ({ ...(await features())!, reactions: true, reactionsAvailable: true, takeSequencing: true, takeV2: true })
      const player = async () => {
        const card = await screen.findByTestId('recorded-reaction', {}, { timeout: 4000 })
        const p = within(card).getByTestId('reaction-player')
        await waitFor(() => expect(within(p).getAllByTestId('reaction-clip')).toHaveLength(2))
        return p
      }
      renderApp('/app', f.api)
      let p = await player()
      fireEvent.click(within(p).getByRole('button', { name: /^Play .+'s reaction to Priya's video$/ }))
      expect(p.dataset.state).toBe('playing')
      const clip = within(p).getAllByTestId('reaction-clip')[0] as HTMLVideoElement
      clock(clip).currentTime = 3
      fireEvent.timeUpdate(clip)
      await settle()
      expect((within(p).getByTestId('reaction-scrubber') as HTMLInputElement).value).toBe('3000')
      // Opening the reaction: its page carries on, playing, from three seconds in.
      cleanup()
      renderApp(`/app/post/${takeId}`, f.api)
      p = await player()
      await settle()
      expect(p.dataset.state).toBe('playing')
      expect((within(p).getByTestId('reaction-scrubber') as HTMLInputElement).value).toBe('3000')
      expect(clock(within(p).getAllByTestId('reaction-clip')[0] as HTMLVideoElement).currentTime).toBe(3)
      const again = within(p).getAllByTestId('reaction-clip')[0] as HTMLVideoElement
      clock(again).currentTime = 4
      fireEvent.timeUpdate(again)
      await settle()
      // Back on Home: the moment, not playing (the member presses play, as on Home today).
      cleanup()
      renderApp('/app', f.api)
      p = await player()
      await settle()
      expect(p.dataset.state).toBe('paused')
      expect((within(p).getByTestId('reaction-scrubber') as HTMLInputElement).value).toBe('4000')
      expect(session).not.toHaveBeenCalled()
    })

    it('a video playing muted shows its sound button and progress without a tap; the button turns the sound on (the member engaging) and goes', async () => {
      visible()
      const original = globalThis.IntersectionObserver
      const show = stubObserver()
      try {
        const { f, id } = seed(true)
        renderApp('/app', f.api)
        const feed = await homePlayer()
        await settle()
        expect(screen.queryByTestId('post-video-sound-cue')).toBeNull()
        show(feed, 0.8)
        await settle()
        expect(feed.muted).toBe(true)
        // Visible as soon as it autoplays muted, with words for the first seconds, and a progress line.
        const cue = screen.getByTestId('post-video-sound-cue')
        expect(cue.getAttribute('aria-label')).toBe('Turn sound on')
        expect(within(cue).getByTestId('post-video-sound-cue-label').textContent).toBe('Tap for sound')
        tick(feed, 0, 15)
        expect(screen.getByTestId('post-video-progress').firstElementChild?.getAttribute('style')).toContain('width: 25%')
        // Autoplay with the cue showing still counts nothing.
        await settle()
        expect(f.gam.videoStarts).toEqual([])
        fireEvent.click(cue)
        await settle()
        expect(feed.muted).toBe(false)
        expect(screen.queryByTestId('post-video-sound-cue')).toBeNull()
        expect(screen.queryByTestId('post-video-progress')).toBeNull()
        // Turning the sound on is the member's action, as the player's own volume control always was.
        expect(f.gam.videoStarts).toEqual([id])
      } finally {
        vi.stubGlobal('IntersectionObserver', original)
      }
    })

    it('the sound button drops its words after a few seconds; a video playing with sound (or paused) shows none', async () => {
      visible()
      const { f } = seed(false)
      renderApp('/app', f.api)
      const feed = await homePlayer()
      await settle()
      clock(feed).paused = false
      feed.muted = false
      fireEvent.play(feed)
      await settle()
      expect(screen.queryByTestId('post-video-sound-cue')).toBeNull()
      feed.muted = true
      fireEvent.volumeChange(feed)
      await settle()
      expect(screen.getByTestId('post-video-sound-cue').dataset.label).toBe('on')
      await act(async () => {
        await new Promise((r) => setTimeout(r, CUE_LABEL_MS + 100))
      })
      expect(screen.getByTestId('post-video-sound-cue').dataset.label).toBe('off')
      expect(screen.queryByTestId('post-video-sound-cue-label')).toBeNull()
      clock(feed).paused = true
      fireEvent.pause(feed)
      await settle()
      expect(screen.queryByTestId('post-video-sound-cue')).toBeNull()
    })

    it('a paused video only takes the moment: nothing plays until the member presses play, and that play is counted as today', async () => {
      visible()
      const { f, id } = seed(false)
      renderApp('/app', f.api)
      const feed = await homePlayer()
      await settle()
      clock(feed).paused = false
      fireEvent.play(feed)
      tick(feed, 0, 5)
      clock(feed).paused = true
      fireEvent.pause(feed)
      await settle()
      expect(f.gam.videoStarts).toEqual([id])
      const detail = await openPost(feed)
      await settle()
      expect(clock(detail).paused).toBe(true)
      expect(screen.queryByTestId('post-video-handoff-cover')).toBeNull()
      expect(f.gam.videoStarts).toEqual([id])
      // The member presses play: it starts at the moment, and opens a session exactly as before.
      clock(detail).paused = false
      fireEvent.play(detail)
      clock(detail).readyState = 1
      fireEvent.loadedMetadata(detail)
      expect(clock(detail).currentTime).toBe(5)
      await settle()
      expect(f.gam.videoStarts).toEqual([id, id])
    })
  })

  it('SP-PRODUCT-004 (video_autoplay, decision 5): Settings offers sound at start, muted by default; hidden while the switch is off', async () => {
    window.localStorage.removeItem('splitpost.video_sound')
    const f = fakeApi('me')
    const features = f.api.features.bind(f.api)
    f.api.features = async () => ({ ...(await features())!, videoAutoplay: false })
    renderApp('/app/settings', f.api)
    await screen.findByTestId('settings-list')
    await settle()
    expect(screen.queryByTestId('settings-video-sound')).toBeNull()
    cleanup()
    f.api.features = async () => ({ ...(await features())!, videoAutoplay: true })
    renderApp('/app/settings', f.api)
    const toggle = (await screen.findByRole('switch', { name: /Start videos with sound/ })) as HTMLInputElement
    expect(toggle.checked).toBe(false)
    fireEvent.click(toggle)
    expect(toggle.checked).toBe(true)
    expect(window.localStorage.getItem('splitpost.video_sound')).toBe('on')
    fireEvent.click(toggle)
    expect(window.localStorage.getItem('splitpost.video_sound')).toBeNull()
  })

  it('SP-PRODUCT-004 (video_autoplay): no autoplay with reduced motion; the app turning the sound off is not the member engaging', async () => {
    visible()
    const watched = new Map<Element, IntersectionObserverCallback>()
    const original = globalThis.IntersectionObserver
    const originalMatch = window.matchMedia
    class IO {
      constructor(private cb: IntersectionObserverCallback) {}
      observe(el: Element) {
        watched.set(el, this.cb)
      }
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return []
      }
    }
    vi.stubGlobal('IntersectionObserver', IO)
    try {
      for (const reduced of [true, false]) {
        window.matchMedia = ((q: string) => ({ matches: reduced && q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
        const f = fakeApi('me', { video: true })
        f.gam.progress = economy()
        f.follows.add(f.key('me', 'c1'))
        const id = f.seedPost('c1', 'Clip')
        f.posts.find((p) => p.id === id)!.media = { kind: 'video', width: 1280, height: 720, description: null, durationMs: 20000, poster: true }
        const features = f.api.features.bind(f.api)
        f.api.features = async () => ({ ...(await features())!, videoAutoplay: true })
        renderApp('/app', f.api)
        const player = (await within(await screen.findByTestId('post')).findByTestId('post-video-player')) as HTMLVideoElement
        const play = vi.fn(() => {
          fireEvent.play(player)
          return Promise.resolve()
        })
        player.play = play
        player.muted = false
        await settle()
        act(() => watched.get(player)?.([{ target: player, intersectionRatio: 0.8, isIntersecting: true } as unknown as IntersectionObserverEntry], {} as IntersectionObserver))
        await settle()
        // The app mutes before it plays; that volume change is its own, never an engagement.
        fireEvent.volumeChange(player)
        await settle()
        expect(play).toHaveBeenCalledTimes(reduced ? 0 : 1)
        expect(f.gam.videoStarts).toEqual([])
        cleanup()
      }
    } finally {
      vi.stubGlobal('IntersectionObserver', original)
      window.matchMedia = originalMatch
    }
  })

  it('your own video, an ineligible one, or a database without sessions: nothing is tracked or said', async () => {
    visible()
    const f = fakeApi('me', { video: true })
    f.gam.progress = economy()
    f.follows.add(f.key('me', 'c1'))
    const id = f.seedPost('c1', 'Short clip')
    f.posts.find((p) => p.id === id)!.media = { kind: 'video', width: 1280, height: 720, description: null, durationMs: 8000, poster: true }
    // app_video_session_start not deployed.
    renderApp('/app', f.api)
    let player = (await screen.findByTestId('post-video-player')) as HTMLVideoElement
    fireEvent.play(player)
    fireEvent.ended(player)
    await settle()
    expect(f.gam.videoStarts).toEqual([id])
    expect(f.gam.videoReports).toEqual([])
    cleanup()
    // Too short: no session, no reports.
    f.gam.videoStart = { eligible: false, reason: 'too_short' }
    renderApp('/app', f.api)
    player = (await screen.findByTestId('post-video-player')) as HTMLVideoElement
    fireEvent.play(player)
    await settle()
    fireEvent.ended(player)
    await settle()
    expect(f.gam.videoReports).toEqual([])
    expect(screen.queryByTestId('recognition')).toBeNull()
  })

  it('sharing someone’s post puts the member’s share token in the link, and says the points come from engagement, not the click', async () => {
    const f = fakeApi()
    f.gam.progress = economy()
    f.gam.shareToken = TOKEN
    const id = f.seedPost('c1', 'Pass this on')
    const writeText = vi.fn(async () => undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    renderApp(`/app/post/${id}`, f.api)
    fireEvent.click(await screen.findByRole('button', { name: 'Share' }))
    fireEvent.click(await screen.findByRole('button', { name: /^Copy link/ }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/p/${id}?r=0123456789abcdef&s=${TOKEN}`))
    expect(f.gam.shareLinkCalls).toEqual([{ postId: id, channel: 'copy_link' }])
    expect(await screen.findByText('Link copied')).toBeTruthy()
    expect(
      screen.getByText('Sharing earns no points by itself. You earn Connection Points when someone you shared with opens it on Splitpost and engages with the post.'),
    ).toBeTruthy()
    // app_share_link records the share itself: it is not recorded twice.
    await settle()
    expect(f.shares).toEqual([])
    expect(f.gam.awardCalls).toEqual([])
    cleanup()
    // Before the function exists: the earlier link and recording.
    f.gam.shareToken = null
    writeText.mockClear()
    renderApp(`/app/post/${id}`, f.api)
    fireEvent.click(await screen.findByRole('button', { name: 'Share' }))
    fireEvent.click(await screen.findByRole('button', { name: /^Copy link/ }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/p/${id}?r=0123456789abcdef`))
    await waitFor(() => expect(f.shares).toEqual([{ id, channel: 'copy_link' }]))
  })

  it('a signed-in member opening a shared link tells the server once, and the token leaves the address', async () => {
    const f = fakeApi()
    f.gam.openShared = { post: 'p001' }
    const id = f.seedPost('c1', 'Shared with you')
    renderApp(`/app/post/${id}?s=${TOKEN}`, f.api)
    expect(await screen.findByText('Shared with you')).toBeTruthy()
    await settle()
    expect(f.gam.openCalls).toEqual([TOKEN])
    cleanup()
    // Not a token: nothing is sent.
    renderApp(`/app/post/${id}?s=not-a-token`, f.api)
    expect(await screen.findByText('Shared with you')).toBeTruthy()
    await settle()
    expect(f.gam.openCalls).toEqual([TOKEN])
  })

  it('the public preview sends a signed-in member with a share token to the post in the members area; a visitor signs in to it', async () => {
    const post = '1b2c3d4e-5f60-4a1b-8c2d-3e4f5a6b7c8d'
    const Where = () => {
      const l = useLocation()
      return <p data-testid="where">{l.pathname + l.search}</p>
    }
    render(
      <AuthProvider client={fakeAuthClient()}>
        <MemoryRouter initialEntries={[`/p/${post}?s=${TOKEN}`]}>
          <Routes>
            <Route path="p/:id" element={<PublicPostPage />} />
            <Route path="app/post/:id" element={<Where />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>,
    )
    expect((await screen.findByTestId('where')).textContent).toBe(`/app/post/${post}?s=${TOKEN}`)
    cleanup()
    render(
      <AuthProvider client={null}>
        <MemoryRouter initialEntries={[`/p/${post}?s=${TOKEN}`]}>
          <Routes>
            <Route path="p/:id" element={<PublicPostPage />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>,
    )
    const signIn = await screen.findByRole('link', { name: "I'm a member: sign in" })
    expect(signIn.getAttribute('href')).toBe(`/sign-in?next=${encodeURIComponent(`/app/post/${post}?s=${TOKEN}`)}`)
    // R1.10 follow-up: a visitor with an invitation joins from here and lands on this post (with the share token).
    cleanup()
    render(
      <AuthProvider client={null}>
        <MemoryRouter initialEntries={[`/p/${post}?s=${TOKEN}&r=0123456789abcdef`]}>
          <Routes>
            <Route path="p/:id" element={<PublicPostPage />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>,
    )
    const join = await screen.findByRole('link', { name: 'Join with this invitation' })
    expect(join.getAttribute('href')).toBe(`/register/0123456789abcdef?next=${encodeURIComponent(`/app/post/${post}?s=${TOKEN}`)}`)
    window.localStorage.clear()
  })

  it('a new member whose confirmation link opened a shared post does first run there and lands on the post, not Discover', async () => {
    const f = fakeApi('me', { profile: { username: null, displayName: null }, details: 'new' })
    seenWelcome()
    const id = f.seedPost('c1', 'The post they joined for')
    renderApp(`/app/post/${id}`, f.api)
    fireEvent.change(await screen.findByLabelText('Username'), { target: { value: 'mia' } })
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Mia' } })
    expect(screen.getByText(/pick a few interests if you like, then on to the page you opened/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByRole('heading', { name: 'What are you into?' })).toBeTruthy()
    fireEvent.click(await screen.findByRole('button', { name: 'Tech' }))
    fireEvent.click(screen.getByTestId('interests-skip-bottom'))
    await skipPhotoStep()
    expect(await screen.findByText('The post they joined for')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Discover', level: 1 })).toBeNull()
    expect(f.savedDetails).toEqual([{ identity: null, bio: null, followReason: null, topics: ['tech'] }])
  })

  it('My Split in the one-currency economy: one currency, locked until you qualify, then unlocked; no separate reward-eligible figure', async () => {
    const f = fakeApi()
    f.rewards.points = { recognized: 970, redeemablePending: 0, redeemableApproved: 270, settled: 0, simulatedPointValueCents: 0, simulatedValueCents: 315 }
    f.gam.schedule = SCHEDULE
    f.gam.progress = economy({ onHold: 40, onHoldCents: 55 })
    renderApp('/app/split', f.api)
    const unified = await screen.findByTestId('split-unified')
    expect(within(unified).getByTestId('unified-locked').textContent).toBe('Locked until you qualify$12.40')
    expect(within(unified).getByTestId('unified-unlocked').textContent).toBe('Unlocked$0.00')
    expect(within(unified).getByTestId('unified-on-hold').textContent).toBe('On hold$0.55')
    // SP-UX-001 r2: Actual, Simulated (not settled yet) and Settled are kept apart, each labelled; no value per point.
    const earned = within(unified).getByTestId('split-rewards')
    expect(earned.querySelector('h2')!.textContent).toBe("What you've earned")
    // Decision 5 (Dec 1): Actual income and Simulated earnings named; Paid to you, Not settled yet and Settled kept as sub-rows.
    expect([...earned.querySelectorAll('h3')].map((h) => h.textContent)).toEqual(['Actual incomeActual', 'Simulated earningsSimulated'])
    expect([...earned.querySelectorAll('h4')].map((h) => h.textContent)).toEqual(['Paid to you', 'Not settled yet', 'Settled'])
    expect(within(earned).getByTestId('split-earned-actual').textContent).toMatch(/Nothing paid/)
    expect(within(earned).getByTestId('split-unsettled-points').textContent).toBe('Connection Points waiting to settle340')
    expect(within(earned).getByTestId('split-rewards-supporter').textContent).toMatch(/^SettledLocked until you qualify\$12\.40/)
    expect(within(unified).getByTestId('split-rewards-note').textContent).toMatch(/^Simulated supporter rewards, settled monthly\. /)
    // Points first: the hero has the score and this month, the eligibility panel what isn't settled yet.
    const hero = screen.getByTestId('split-points-hero')
    expect(within(hero).getByTestId('split-connection-total').textContent).toBe('1,234')
    expect(within(hero).getByTestId('split-hero-month').textContent).toBe('this month (points earned)+340')
    expect(hero.textContent).not.toMatch(/\$/)
    expect(hero.compareDocumentPosition(unified) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(unified).getByTestId('split-unsettled').textContent).toMatch(/^340 Connection Points not yet settled/)
    expect(within(unified).getByTestId('unified-qualification-state').textContent).toBe('Not qualified yet')
    expect(within(unified).getByTestId('unified-qualification-line').textContent).toBe(
      "Reach 2,500 Connection Points, not counting points under review, while in good standing. Then Splitpost reviews your account; if it's approved, your settled rewards unlock. 1,306 to go.",
    )
    expect(within(unified).getByTestId('connection-on-hold').textContent).toMatch(/^40 points are on hold for review/)
    const first = screen.getByTestId('split-earned')
    expect(first.textContent).not.toMatch(/Reward-eligible/)
    expect(screen.queryByTestId('split-points')).toBeNull()
    expect(unified.textContent).toMatch(/Simulated/)
    expect(screen.getByTestId('split-disclosure').textContent).toMatch(/simulated.*no cash value.*nothing is paid out/i)
    expect(screen.getByTestId('explain-qualification').textContent).toMatch(/Reach 2,500 Connection Points in good standing/)
    expect(screen.getByTestId('explain-unlock').textContent).toMatch(/all your settled rewards unlock at once, and later months unlock as they settle/)
    expect(document.body.textContent).not.toMatch(/\d\s*%\s*(of|redemption)|per point/i)
    cleanup()
    // Under review, then qualified: unlocked.
    f.gam.progress = economy({ score: 2600, meetsQualificationTarget: true, qualificationState: 'eligible_awaiting_review' })
    renderApp('/app/split', f.api)
    expect((await screen.findByTestId('unified-qualification-line')).textContent).toMatch(/^You've reached 2,500 Connection Points\. Splitpost is reviewing your account/)
    cleanup()
    f.gam.progress = economy({ score: 2600, meetsQualificationTarget: true, qualified: true, qualificationState: 'qualified', settledLockedCents: 0, settledUnlockedCents: 1240 })
    renderApp('/app/split', f.api)
    expect((await screen.findByTestId('unified-unlocked')).textContent).toBe('Unlocked$12.40')
    expect(screen.getByTestId('unified-locked').textContent).toMatch(/\$0\.00/)
    expect(screen.getByTestId('unified-qualification-line').textContent).toBe('Qualified. Your settled rewards are unlocked, and later months unlock as they settle.')
    expect(screen.queryByTestId('connection-on-hold')).toBeNull()
    cleanup()
    f.gam.progress = economy({ score: 2600, qualificationState: 'not_approved' })
    renderApp('/app/split', f.api)
    expect((await screen.findByTestId('unified-qualification-line')).textContent).toMatch(/wasn’t approved after review, so your settled rewards stay locked/)
  })

  it('without the one-currency economy, My Split is unchanged: the Reward-eligible figure stays', async () => {
    const f = fakeApi()
    f.rewards.points = { recognized: 970, redeemablePending: 0, redeemableApproved: 270, settled: 0, simulatedPointValueCents: 0, simulatedValueCents: 315 }
    f.gam.progress = economy({ unifiedEconomy: false })
    renderApp('/app/split', f.api)
    expect((await screen.findByTestId('split-points')).textContent).toMatch(/Reward-eligible270/)
    expect(screen.queryByTestId('split-unified')).toBeNull()
    expect(screen.getByTestId('explain-qualification').textContent).toMatch(/two independent qualifications/)
  })
})

describe('updated policies: existing members accept a later required version (20261231200000, Terms section 14)', () => {
  const appVersions = () => Object.fromEntries(APPROVED_MEMBER_POLICIES.map((p) => [p.key, p.version]))
  it('a member with an outstanding document sees only the update until they accept; acceptance sends exactly the versions shown', async () => {
    const { api, policy } = fakeApi()
    policy.status = { required: appVersions(), outstanding: ['rewards'] }
    renderApp('/app', api)
    expect(await screen.findByRole('heading', { name: 'Updated Splitpost policies' })).toBeTruthy()
    expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull()
    const doc = screen.getByTestId('policy-update-rewards')
    expect(within(doc).getByRole('link').getAttribute('href')).toBe('/rewards-rules')
    expect(screen.queryByTestId('policy-update-terms')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Accept and continue' }))
    expect(await screen.findByText('Please confirm that you have read and agree to the updated documents.')).toBeTruthy()
    expect(policy.accepts).toHaveLength(0)
    fireEvent.click(screen.getByLabelText(/I have read and agree to the updated Rewards Rules\./))
    fireEvent.click(screen.getByRole('button', { name: 'Accept and continue' }))
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeTruthy()
    expect(policy.accepts).toEqual([{ wording: POLICY_REACCEPTANCE_WORDING, versions: appVersions() }])
  })

  it('nothing outstanding, or a database without the step: straight into the app', async () => {
    for (const status of [null, { required: appVersions(), outstanding: [] }]) {
      const { api, policy } = fakeApi()
      policy.status = status
      const { unmount } = renderApp('/app', api)
      expect(await screen.findByRole('heading', { name: 'Home' })).toBeTruthy()
      expect(screen.queryByTestId('policy-update')).toBeNull()
      unmount()
    }
  })

  it('when the required versions are not the ones this app publishes, nothing can be accepted yet', async () => {
    const { api, policy } = fakeApi()
    policy.status = { required: { ...appVersions(), rewards: '9.9-interim' }, outstanding: ['rewards'] }
    renderApp('/app', api)
    expect(await screen.findByText(/documents are being updated\. Please reload this page/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Accept and continue' })).toBeNull()
    expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull()
  })

  it('a refusal from the server is explained, and the member stays on the update', async () => {
    const { api, policy } = fakeApi()
    policy.status = { required: appVersions(), outstanding: ['rewards'] }
    policy.fail = 'versions_changed'
    renderApp('/app', api)
    fireEvent.click(await screen.findByLabelText(/I have read and agree to the updated Rewards Rules\./))
    fireEvent.click(screen.getByRole('button', { name: 'Accept and continue' }))
    expect(await screen.findByText(/were just updated\. Reload the page/)).toBeTruthy()
    expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull()
  })

  // SP-ACT-001 R1.9 (founder decision D13): the app offers whichever version is required.
  it('R1.9 deploy before the requirement: the earlier version still required is offered (kept in the app) and exactly it is accepted', async () => {
    const { api, policy } = fakeApi()
    const required = { ...appVersions(), rewards: '1.2-interim' }
    policy.status = { required, outstanding: ['rewards'] }
    renderApp('/app', api)
    expect(await screen.findByRole('heading', { name: 'Updated Splitpost policies' })).toBeTruthy()
    const link = within(screen.getByTestId('policy-update-rewards')).getByRole('link')
    expect(link.textContent).toBe('Rewards Rules, version 1.2-interim')
    expect(link.getAttribute('href')).toBe('/rewards-rules/1.2-interim')
    expect(screen.queryByText(/documents are being updated/)).toBeNull()
    fireEvent.click(screen.getByLabelText(/I have read and agree to the updated Rewards Rules\./))
    fireEvent.click(screen.getByRole('button', { name: 'Accept and continue' }))
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeTruthy()
    expect(policy.accepts).toEqual([{ wording: POLICY_REACCEPTANCE_WORDING, versions: required }])
  })

  it('R1.9 the requirement moves while the update is open: the new version is shown, unaccepted, and accepted explicitly', async () => {
    const { api, policy } = fakeApi()
    policy.status = { required: { ...appVersions(), rewards: '1.2-interim' }, outstanding: ['rewards'] }
    const accept = api.acceptCurrentPolicies.bind(api)
    let first = true
    api.acceptCurrentPolicies = async (wording, versions) => {
      if (first) {
        first = false
        policy.status = { required: appVersions(), outstanding: ['rewards'] }
        throw new AppApiError('versions_changed')
      }
      return accept(wording, versions)
    }
    renderApp('/app', api)
    fireEvent.click(await screen.findByLabelText(/I have read and agree to the updated Rewards Rules\./))
    fireEvent.click(screen.getByRole('button', { name: 'Accept and continue' }))
    expect(await screen.findByText(POLICY_UPDATED_MESSAGE)).toBeTruthy()
    const link = within(screen.getByTestId('policy-update-rewards')).getByRole('link')
    expect(link.getAttribute('href')).toBe('/rewards-rules')
    expect(link.textContent).toBe(`Rewards Rules, version ${appVersions().rewards}`)
    expect(policy.accepts).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Accept and continue' }))
    expect(await screen.findByText('Please confirm that you have read and agree to the updated documents.')).toBeTruthy()
    expect(policy.accepts).toHaveLength(0)
    fireEvent.click(screen.getByLabelText(/I have read and agree to the updated Rewards Rules\./))
    fireEvent.click(screen.getByRole('button', { name: 'Accept and continue' }))
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeTruthy()
    expect(policy.accepts).toEqual([{ wording: POLICY_REACCEPTANCE_WORDING, versions: appVersions() }])
  })

  it('shows the bullet points of a text\'s "What changed" section', () => {
    const text = ['# Rules', '', '## What changed in version 1.1', '', '* There is now **one kind** of point.', '* Likes earn nothing.', '', '## 1. Points', '* Not this one.'].join('\n')
    expect(whatChanged(text)).toEqual(['There is now one kind of point.', 'Likes earn nothing.'])
    expect(whatChanged('# Rules\n\n## 1. Points\n* Nothing changed here.')).toEqual([])
  })
})

describe('SP-UX-001 Home (packages C and E): resurfaced shares, inline comments, the Share sheet and aggregate insights', () => {
  const settle = () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 40))
    })
  const at = (iso: string) => ({ createdAt: iso, activityAt: iso })
  const base = (id: string, iso: string, extra: Partial<Post> = {}): Post => ({
    id,
    author: { id: 'c2', username: 'creator_2', displayName: 'Creator 2' },
    body: `Post ${id}`,
    likeCount: 0,
    commentCount: 0,
    likedByMe: false,
    authorInMyClique: false,
    isMine: false,
    ...at(iso),
    ...extra,
  })
  const resurfaced = (id: string, iso: string, others = 0, extra: Partial<Post> = {}): ResurfacedPost => ({
    ...base(id, '2026-11-20T08:00:00Z', extra),
    activityAt: iso,
    resurfacedAt: iso,
    sharedBy: { id: 'c1', username: 'creator_1', displayName: 'Creator 1' },
    otherSharers: others,
  })

  it('mergeFeed: newest activity first, each post once (the resurfaced, newer occurrence wins), and nothing lands before its page', () => {
    const feed = [base('a', '2026-11-30T10:00:00Z'), base('b', '2026-11-30T08:00:00Z'), base('c', '2026-11-29T08:00:00Z')]
    const r = [resurfaced('c', '2026-11-30T09:00:00Z'), resurfaced('old', '2026-11-01T09:00:00Z')]
    // While older pages remain, a resurfacing older than the last loaded post waits.
    expect(mergeFeed(feed, r, undefined, false).map((p) => p.id)).toEqual(['a', 'c', 'b'])
    expect(mergeFeed(feed, r, undefined, false)[1]).toHaveProperty('sharedBy')
    // At the end of the feed, everything is in.
    expect(mergeFeed(feed, r, undefined, true).map((p) => p.id)).toEqual(['a', 'c', 'b', 'old'])
    // Posts already shown above the list (Clique first) count as seen.
    expect(mergeFeed(feed, r, new Set(['c']), true).map((p) => p.id)).toEqual(['a', 'b', 'old'])
    // A later page that repeats a resurfaced post never shows it twice.
    expect(mergeFeed([...feed, base('c', '2026-11-28T08:00:00Z')], r, undefined, true).filter((p) => p.id === 'c')).toHaveLength(1)
  })

  it('UX-04: a share by someone you follow resurfaces the original card on Home, labelled, with no duplicate; nothing changes before the migration', async () => {
    const f = fakeApi()
    f.follows.add(f.key('me', 'c1'))
    f.follows.add(f.key('me', 'c2'))
    const id = f.seedPost('c2', 'The original, shared twice')
    f.seedPost('c1', 'A newer post')
    const original = (await f.api.feed()).find((p) => p.id === id)!
    f.api.feedResurfaced = async () => [{ ...original, activityAt: new Date(Date.now() + 60_000).toISOString(), resurfacedAt: new Date().toISOString(), sharedBy: { id: 'c1', username: 'creator_1', displayName: 'Creator 1' }, otherSharers: 2 }]
    renderApp('/app', f.api)
    await screen.findByText('A newer post')
    const posts = screen.getAllByTestId('post')
    // One card for the post, at the top, with the sharers named once.
    expect(posts.filter((p) => p.textContent?.includes('The original, shared twice'))).toHaveLength(1)
    expect(posts[0].textContent).toContain('The original, shared twice')
    expect(within(posts[0]).getByTestId('reposted-by').textContent).toBe('Creator 1 and 2 others reposted')
    // The card is the original's: its author, id and counts.
    expect(posts[0].getAttribute('aria-label')).toBe('Post by Creator 2')
    cleanup()
    // Before the migration (null): Home as today.
    f.api.feedResurfaced = async () => null
    renderApp('/app', f.api)
    await screen.findByText('A newer post')
    expect(screen.queryByTestId('reposted-by')).toBeNull()
    expect(screen.getAllByTestId('post')).toHaveLength(2)
  })

  it('UX-05 (r2): after Repost a toast says where it now appears (never how many people), with Undo, then points only once the server confirms them', async () => {
    const f = fakeApi()
    f.follows.add(f.key('me', 'c1'))
    f.seedPost('c1', 'Worth sharing')
    f.gam.award = { status: 'recognized', points: 5, clique: false }
    renderApp('/app', f.api)
    const card = within(await screen.findByTestId('post'))
    fireEvent.click(card.getByRole('button', { name: 'Share' }))
    const sheet = within(await screen.findByRole('dialog', { name: "Share Creator's post" }))
    expect(sheet.getByText('Creator 1 stays credited wherever it goes.')).toBeTruthy()
    fireEvent.click(sheet.getByRole('button', { name: 'Close' }))
    const repost = (await card.findByRole('button', { name: 'Repost' })) as HTMLButtonElement
    await waitFor(() => expect(repost.disabled).toBe(false))
    fireEvent.click(repost)
    expect(await screen.findByText('Added to your Reposts.')).toBeTruthy()
    expect(screen.getByTestId('toast-action').textContent).toBe('Undo')
    // SP-UX-002 UX-41: the confirmed points rise beside Repost, not in a second message.
    expect((await within(repost).findByTestId('cp-float')).textContent).toBe('+5 CP')
    expect(screen.queryByText('+5 Connection Points')).toBeNull()
    expect(f.gam.awardCalls).toEqual([{ postId: expect.any(String), action: 'repost' }])
    expect(document.body.textContent).not.toMatch(/\d+ (people|followers|members) (will )?see/)
  })

  it('UX-07: Comment opens inline (one card at a time) with the latest comments, a real-reply placeholder and no counter or points prompt; the count updates and points show only once confirmed', async () => {
    const f = fakeApi()
    f.follows.add(f.key('me', 'c1'))
    const first = f.seedPost('c1', 'First post')
    f.seedPost('c1', 'Second post')
    for (let i = 1; i <= 4; i++) f.commentStore.push({ id: `cm${i}`, post: first, author: 'c2', body: `Earlier comment ${i}`, at: i, deleted: false })
    f.gam.award = { status: 'recognized', points: 3, clique: false }
    renderApp('/app', f.api)
    await screen.findByText('First post')
    const byText = (t: string) => within(screen.getAllByTestId('post').find((p) => p.textContent?.includes(t))!)
    // Let Home's other loads land and the cards' effects run first: the open card is held in a
    // store the card subscribes to in an effect, so a click before that only shows once it runs.
    await waitFor(() => expect(screen.getByTestId('home-feed').getAttribute('data-loaded')).toBe('true'))
    await settle()
    const toggle = () => byText('First post').getByRole('button', { name: '4 comments' })
    fireEvent.click(toggle())
    await waitFor(() => expect(toggle().getAttribute('aria-expanded')).toBe('true'))
    const card = byText('First post')
    // The latest three, and a way to all of them, without leaving Home.
    expect(await card.findByText('Earlier comment 4')).toBeTruthy()
    expect(card.queryByText('Earlier comment 1')).toBeNull()
    expect(card.getByRole('link', { name: 'View all 4 comments' }).getAttribute('href')).toBe(`/app/post/${first}`)
    const box = card.getByLabelText('Reply to Creator 1') as HTMLTextAreaElement
    expect(box.placeholder).toBe('Reply to Creator…')
    expect(card.getByTestId('inline-comments').textContent).not.toMatch(/\/1000|\d+\/\d+|Connection Points|points/i)
    // One card at a time.
    fireEvent.click(byText('Second post').getByRole('button', { name: 'Comment' }))
    await waitFor(() => expect(card.queryByTestId('inline-comments')).toBeNull())
    fireEvent.click(card.getByRole('button', { name: '4 comments' }))
    const reply = (await card.findByLabelText('Reply to Creator 1')) as HTMLTextAreaElement
    fireEvent.change(reply, { target: { value: 'This is a genuinely useful thread, thank you.' } })
    fireEvent.click(card.getByRole('button', { name: 'Post' }))
    expect(await card.findByText('This is a genuinely useful thread, thank you.')).toBeTruthy()
    expect(await card.findByRole('button', { name: '5 comments' })).toBeTruthy()
    expect((await card.findByTestId('comment-confirmed')).textContent).toBe('+3 Connection Points')
    expect(f.gam.awardCalls).toEqual([{ postId: first, action: 'meaningful_comment' }])
    // Nothing is said for a comment that earns nothing.
    f.gam.award = { status: 'none', points: 0, clique: false }
    fireEvent.change(card.getByLabelText('Reply to Creator 1'), { target: { value: 'Yes' } })
    fireEvent.click(card.getByRole('button', { name: 'Post' }))
    expect(await card.findByText('Yes')).toBeTruthy()
    await settle()
    expect(card.getAllByTestId('comment-confirmed')).toHaveLength(1)
  })

  it('no top comments under a card in Home, with design_v3 on, off or absent, and none are read for them; the count still opens the comments', async () => {
    for (const designV3 of [undefined, false, true]) {
      const f = fakeApi()
      f.follows.add(f.key('me', 'c1'))
      const first = f.seedPost('c1', 'First post')
      for (let i = 1; i <= 3; i++) f.commentStore.push({ id: `cm${i}`, post: first, author: 'c2', body: `Earlier comment ${i}`, at: i, deleted: false })
      const features = f.api.features.bind(f.api)
      if (designV3 !== undefined) f.api.features = async () => ({ ...(await features())!, designV2: designV3, designV3 })
      const reads: string[] = []
      const comments = f.api.comments.bind(f.api)
      f.api.comments = async (postId: string) => (reads.push(`comments:${postId}`), comments(postId))
      if (f.api.conversation) {
        const conversation = f.api.conversation.bind(f.api)
        f.api.conversation = async (postId: string) => (reads.push(`conversation:${postId}`), conversation(postId))
      }
      renderApp('/app', f.api)
      await screen.findByText('First post')
      await waitFor(() => expect(screen.getByTestId('home-feed').getAttribute('data-loaded')).toBe('true'))
      await settle()
      const card = within(screen.getAllByTestId('post').find((p) => p.textContent?.includes('First post'))!)
      const toggle = () => card.getByRole('button', { name: '3 comments' })
      expect(toggle()).toBeTruthy()
      await settle()
      expect(card.queryByTestId('top-comments')).toBeNull()
      expect(card.queryByText('Earlier comment 3')).toBeNull()
      expect(reads).toEqual([])
      fireEvent.click(toggle())
      expect(await card.findByTestId('inline-comments')).toBeTruthy()
      expect(await card.findByText('Earlier comment 3')).toBeTruthy()
      expect(toggle().getAttribute('aria-expanded')).toBe('true')
      cleanup()
    }
  })

  it('UX-07: a retry after a lost answer is stored once, and a restricted member sees the restriction message', async () => {
    const f = fakeApi()
    f.follows.add(f.key('me', 'c1'))
    f.seedPost('c1', 'Discuss inline')
    const ids: string[] = []
    const add = f.api.addComment.bind(f.api)
    let lose = true
    f.api.addComment = async (postId, body, requestId) => {
      ids.push(requestId ?? 'none')
      const id = await add(postId, body, requestId)
      if (lose) {
        lose = false
        throw new AppApiError('network')
      }
      return id
    }
    renderApp('/app', f.api)
    const card = within(await screen.findByTestId('post'))
    fireEvent.click(card.getByRole('button', { name: 'Comment' }))
    fireEvent.change(await card.findByLabelText('Reply to Creator 1'), { target: { value: 'Worth saying once.' } })
    fireEvent.click(card.getByRole('button', { name: 'Post' }))
    expect(await card.findByText("We couldn't reach Splitpost. Check your connection and try again.")).toBeTruthy()
    fireEvent.click(card.getByRole('button', { name: 'Post' }))
    expect(await card.findByRole('button', { name: '1 comment' })).toBeTruthy()
    expect(ids).toHaveLength(2)
    expect(ids[1]).toBe(ids[0])
    expect(f.commentStore.filter((c) => c.body === 'Worth saying once.')).toHaveLength(1)
    cleanup()
    f.api.addComment = async () => {
      throw new AppApiError('restricted')
    }
    renderApp('/app', f.api)
    const again = within(await screen.findByTestId('post'))
    fireEvent.click(again.getByRole('button', { name: '1 comment' }))
    fireEvent.change(await again.findByLabelText('Reply to Creator 1'), { target: { value: 'Trying anyway' } })
    fireEvent.click(again.getByRole('button', { name: 'Post' }))
    expect(await again.findByText("You can't post, comment or repost while a restriction is in place. Your notices say when it ends.")).toBeTruthy()
  })

  const figures = (extra: Partial<AudienceInsights> = {}): AudienceInsights => ({
    suppressed: false,
    threshold: 5,
    uniqueViewers: 12,
    engagedViewers: 3,
    passiveViewers: 9,
    engagementRate: 0.25,
    followerViewers: 8,
    nonFollowerViewers: 4,
    cliqueViewers: 2,
    generalViewers: 10,
    ...extra,
  })

  it('UX-06 (r2): your own post shows its viewer count at the right; the eye opens Post insights (the original read before the detail), and never who', async () => {
    const f = fakeApi()
    const id = f.seedPost('me', 'My post with views')
    f.follows.add(f.key('me', 'c1'))
    f.seedPost('c1', 'Not mine')
    const asked: string[] = []
    f.api.postInsights = async (p) => {
      asked.push(p)
      return figures()
    }
    renderApp('/app', f.api)
    await screen.findByText('Not mine')
    const byText = (t: string) => within(screen.getAllByTestId('post').find((p) => p.textContent?.includes(t))!)
    // Only on your own posts, which are on your Profile (never on your own Home, UX-43).
    expect(byText('Not mine').queryByTestId('post-views')).toBeNull()
    expect(screen.queryByText('My post with views')).toBeNull()
    cleanup()
    renderApp('/app/profile', f.api)
    await screen.findByText('My post with views')
    const views = await byText('My post with views').findByRole('link', { name: '12 viewers, see Post insights' })
    expect(views.getAttribute('href')).toBe(`/app/post/${id}/insights`)
    expect(views.className).toContain('ml-auto')
    expect(asked.every((p) => p === id)).toBe(true)
    fireEvent.click(views)
    // A page of its own (a proper destination), not a sheet.
    expect(await screen.findByRole('heading', { level: 1, name: 'Post insights' })).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    const page = within(screen.getByTestId('post-insights'))
    expect(page.getByTestId('post-insights-excerpt').textContent).toBe('My post with views')
    // The detail read isn't deployed here: the original read answers, and what it can't say is "Not available yet", never 0.
    expect((await page.findByTestId('insight-views')).getAttribute('data-source')).toBe('basic')
    const overview = within(page.getByTestId('insight-view-overview'))
    expect(overview.getByTestId('figure-unique').textContent).toBe('People reached12')
    expect(overview.getByTestId('figure-engaged').textContent).toBe('People engaged3')
    expect(overview.getByTestId('figure-passive').textContent).toBe('Viewed only9')
    expect(overview.getByTestId('figure-rate').textContent).toBe('Engagement rate25%')
    expect(overview.getByTestId('meter-saves').textContent).toBe('SavesNot available yet')
    expect(overview.getByTestId('figure-total-views').textContent).toBe('Total viewsNot measured yet')
    const audience = within(page.getByTestId('insight-view-audience'))
    expect(audience.getByTestId('split-follow').textContent).toMatch(/Followers8.*Not following4/)
    expect(audience.getByTestId('split-clique').textContent).toMatch(/In your Clique2.*Not in your Clique10/)
    expect(screen.getByTestId('no-identities').textContent).toBe('Totals only. We never show who viewed.')
    // No member is named or linked inside the views.
    expect(screen.getByTestId('insight-views').querySelectorAll('a, [data-avatar]')).toHaveLength(0)
  })

  it('UX-06: below 5 viewers there are no figures, only the threshold; before the migration there is no count at all', async () => {
    const f = fakeApi()
    f.seedPost('me', 'A quiet post')
    f.api.postInsights = async () => figures({ suppressed: true, uniqueViewers: null, engagedViewers: null, passiveViewers: null, engagementRate: null, followerViewers: null, nonFollowerViewers: null, cliqueViewers: null, generalViewers: null })
    // Your own cards are on your Profile (never on your own Home, UX-43).
    renderApp('/app/profile', f.api)
    // Below the threshold the eye shows no number (never a 0), and still opens Post insights.
    const eye = await screen.findByRole('link', { name: 'Post insights: how this post is doing' })
    expect(eye.textContent).toBe('')
    fireEvent.click(eye)
    const page = within(await screen.findByTestId('post-insights'))
    const reasons = await page.findAllByTestId('insights-suppressed')
    expect(reasons).toHaveLength(3)
    expect(reasons[0].textContent).toBe("Insights show after 5 viewersThis protects viewers' privacy.")
    expect(page.queryByTestId('audience-figures')).toBeNull()
    expect(screen.getByTestId('insight-views').textContent).not.toMatch(/\d+%|Viewers\d/)
    cleanup()
    f.api.postInsights = async () => null
    renderApp('/app/profile', f.api)
    await screen.findByText('A quiet post')
    await settle()
    expect(screen.queryByTestId('post-views')).toBeNull()
  })

  it('UX-23 (decision F3): every member who may see a post sees its viewers from 5; one batched read; only the creator opens Post insights', async () => {
    const f = fakeApi()
    const mine = f.seedPost('me', 'My busy post')
    const quietMine = f.seedPost('me', 'My quiet post')
    f.follows.add(f.key('me', 'c1'))
    const theirs = f.seedPost('c1', 'Their busy post')
    const quiet = f.seedPost('c1', 'Their quiet post')
    f.ux.viewerCounts = { [mine]: 1240, [quietMine]: 4, [theirs]: 48, [quiet]: 3 }
    let insightReads = 0
    f.api.postInsights = async () => {
      insightReads++
      return figures()
    }
    renderApp('/app', f.api)
    await screen.findByText('Their quiet post')
    const byText = (t: string) => within(screen.getAllByTestId('post').find((p) => p.textContent?.includes(t))!)
    // Someone else's post: the eye and the number, a plain label named "48 viewers" (nothing to tap).
    const eye = await byText('Their busy post').findByTestId('post-views')
    expect(eye.tagName).toBe('SPAN')
    expect(eye.getAttribute('title')).toBe('48 viewers')
    expect(eye.querySelector('.sr-only')!.textContent).toBe('48 viewers')
    expect(eye.querySelector('a, button')).toBeNull()
    // Below 5 on someone else's post: no eye at all (never a 0, never a made-up figure).
    expect(byText('Their quiet post').queryByTestId('post-views')).toBeNull()
    // One batched read for every card on screen, never a read per card; and the word is viewers, never views.
    expect(f.ux.viewerCountCalls.length).toBe(1)
    expect([...f.ux.viewerCountCalls[0]].sort()).toEqual([theirs, quiet].sort())
    expect(screen.getAllByTestId('post-views').map((e) => `${e.textContent} ${e.getAttribute('aria-label') ?? ''} ${e.getAttribute('title') ?? ''}`).join(' ')).not.toMatch(/\bviews?\b/i)
    // Your own posts are on your Profile (never on your own Home, UX-43).
    expect(screen.queryByText('My busy post')).toBeNull()
    cleanup()
    f.ux.viewerCountCalls.length = 0
    renderApp('/app/profile', f.api)
    await screen.findByText('My quiet post')
    // Your own: the eye opens Post insights, with the number from 5 and without one below.
    const own = await byText('My busy post').findByRole('link', { name: '1.2k viewers, see Post insights' })
    expect(own.getAttribute('href')).toBe(`/app/post/${mine}/insights`)
    const ownQuiet = byText('My quiet post').getByRole('link', { name: 'Post insights: how this post is doing' })
    expect(ownQuiet.textContent).toBe('')
    expect(f.ux.viewerCountCalls.length).toBe(1)
    expect([...f.ux.viewerCountCalls[0]].sort()).toEqual([mine, quietMine].sort())
    expect(insightReads).toBe(0)
    expect(screen.getAllByTestId('post-views').map((e) => `${e.textContent} ${e.getAttribute('aria-label') ?? ''} ${e.getAttribute('title') ?? ''}`).join(' ')).not.toMatch(/\bviews?\b/i)
    cleanup()
    // The post's own page shows the same eye, still not a link for someone else's post.
    renderApp(`/app/post/${theirs}`, f.api)
    const pageEye = await screen.findByTestId('post-views')
    expect(pageEye.tagName).toBe('SPAN')
    expect(pageEye.textContent).toBe('4848 viewers')
  })

  it('D2 (SP-UX-003 UX-13): no Post Connection Score anywhere a member looks, even where the server would send one; the data stays untouched', async () => {
    const f = fakeApi()
    const mine = f.seedPost('me', 'My scored post')
    f.follows.add(f.key('me', 'c1'))
    const theirs = f.seedPost('c1', 'Their scored post')
    // The switch on and figures on the server: still nothing on cards, nothing read.
    f.ux.postScores = { [mine]: 12, [theirs]: 1042 }
    f.ux.postScoreCalls.length = 0
    renderApp('/app', f.api)
    await screen.findByText('Their scored post')
    await settle()
    expect(screen.queryByTestId('post-score')).toBeNull()
    expect(screen.queryByTestId('post-score-chip')).toBeNull()
    expect(document.body.textContent).not.toMatch(/Post Connection Score|Connection Score \d|meaningful (relationships|connections)/i)
    expect(f.ux.postScoreCalls).toEqual([])
    cleanup()
    renderApp('/app/profile', f.api)
    await screen.findByText('My scored post')
    await settle()
    expect(screen.queryByTestId('post-score-chip')).toBeNull()
    expect(screen.queryByRole('link', { name: /Post Connection Score/ })).toBeNull()
    cleanup()
    // Post insights: no score section, no weighted breakdown, no contributor figure.
    f.ux.postScoreDetail = {
      suppressed: false,
      threshold: 5,
      score: 12,
      contributors: 2,
      scorePerContributor: 6,
      breakdown: [{ type: 'save', count: 2, weight: 2, points: 4 }],
    }
    renderApp(`/app/post/${mine}/insights`, f.api)
    await screen.findByTestId('no-identities')
    await settle()
    expect(screen.queryByTestId('post-score-section')).toBeNull()
    expect(document.body.textContent).not.toMatch(/Post Connection Score|meaningful contributors|meaningful (relationships|connections)/i)
  })
})

describe('SP-UX-001 r2: familiar things familiar', () => {
  it('the header has Insights and Settings (no Create); each opens its one destination, which shows as current', async () => {
    const f = fakeApi()
    renderApp('/app', f.api)
    const header = within(await screen.findByTestId('member-header'))
    expect(header.queryByRole('link', { name: /Create/ })).toBeNull()
    fireEvent.click(header.getByRole('link', { name: 'Settings' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeTruthy()
    expect(header.getByRole('link', { name: 'Settings' }).getAttribute('aria-current')).toBe('page')
    expect(header.getByRole('link', { name: 'Insights' }).getAttribute('aria-current')).toBeNull()
    fireEvent.click(header.getByRole('link', { name: 'Insights' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Insights' })).toBeTruthy()
    // Create stays in the navigation (rail and bar), once each.
    for (const nav of screen.getAllByRole('navigation', { name: 'Main' })) expect(within(nav).getAllByRole('link', { name: 'Create' })).toHaveLength(1)
  })

  it('Post insights is for the creator only: someone else’s post says so and asks the server for nothing', async () => {
    const f = fakeApi()
    f.follows.add(f.key('me', 'c1'))
    const theirs = f.seedPost('c1', 'Not my post')
    const asked = vi.fn(async () => null)
    f.api.postInsights = asked
    renderApp(`/app/post/${theirs}/insights`, f.api)
    expect((await screen.findByTestId('post-insights-not-yours')).textContent).toMatch(/Only the person who posted it/)
    expect(screen.queryByTestId('audience-figures')).toBeNull()
    expect(asked).not.toHaveBeenCalled()
    cleanup()
    renderApp('/app/post/nope/insights', f.api)
    expect(await screen.findByTestId('post-insights-gone')).toBeTruthy()
  })

  it('the Reposts tab opens from ?tab=reposts (and the older ?tab=shared)', async () => {
    for (const tab of ['reposts', 'shared']) {
      const f = fakeApi()
      f.api.memberShares = async () => []
      renderApp(`/app/profile?tab=${tab}`, f.api)
      const reposts = await screen.findByRole('tab', { name: 'Reposts' })
      expect(reposts.getAttribute('aria-selected')).toBe('true')
      expect(screen.getByTestId('profile-shared-empty').textContent).toMatch(/No reposts yet/)
      cleanup()
    }
  })

  it('Boost your score has a real title and a way back, never placeholder text', async () => {
    const f = fakeApi()
    renderApp('/app/boost', f.api)
    expect(await screen.findByRole('heading', { level: 1, name: 'Boost your score' })).toBeTruthy()
    expect(screen.getByTestId('boost-page').textContent).not.toMatch(/lorem|ipsum|TODO|coming soon/i)
    expect(screen.getByTestId('boost-back').getAttribute('href')).toBe('/app/split')
  })

  it('a link to a folded My Split section opens it', async () => {
    const f = fakeApi()
    renderApp('/app/split#referrals', f.api)
    const referrals = await screen.findByTestId('split-referrals-section')
    await waitFor(() => expect((referrals.closest('details') as HTMLDetailsElement).open).toBe(true))
  })
})

describe('SP-UX-002 package A: photos, the Reposts view, repost copy and the Discover grid', () => {
  it('UX-35: photos keep their proportions (held to 4:5..1.91:1, whole, never cropped) in a card, a reposted card and on the post page; 4:3 without dimensions', async () => {
    const f = fakeApi()
    f.follows.add(f.key('me', 'c1'))
    f.follows.add(f.key('me', 'c2'))
    const shapes = [
      ['Portrait 3:4', 900, 1200, 0.8, true],
      ['Square', 1080, 1080, 1, false],
      ['Landscape 16:9', 1600, 900, 1600 / 900, false],
      ['Panorama 3:1', 3000, 1000, 1.91, true],
      ['No dimensions', 0, 0, 4 / 3, true],
    ] as const
    const ids: Record<string, string> = {}
    for (const [body, width, height] of shapes) {
      ids[body] = f.seedPost('c1', body)
      f.posts.find((p) => p.id === ids[body])!.media = { kind: 'photo', width, height, description: body }
    }
    renderApp('/app', f.api)
    for (const [body, , , ratio, letterbox] of shapes) {
      const card = (await screen.findByText(body)).closest('[data-testid="post"]') as HTMLElement
      const box = within(card).getByTestId('post-photo')
      expect(Number(box.dataset.ratio)).toBeCloseTo(ratio, 2)
      expect(box.style.aspectRatio).toBe(String(ratio))
      expect(box.dataset.cropped).toBe(String(letterbox))
      expect(box.className).toContain('w-full')
      const img = await within(card).findByRole('img', { name: body })
      expect(img.className).toContain('object-cover')
      expect(within(box).queryByTestId('photo-expand-hint') !== null).toBe(letterbox)
    }
    cleanup()
    // A reposted card is the same card: the same shape.
    const original = (await f.api.feed()).find((p) => p.id === ids['Portrait 3:4'])!
    f.api.feedResurfaced = async () => [{ ...original, activityAt: new Date(Date.now() + 60_000).toISOString(), resurfacedAt: new Date().toISOString(), sharedBy: { id: 'c2', username: 'creator_2', displayName: 'Creator 2' }, otherSharers: 0 }]
    renderApp('/app', f.api)
    await screen.findByTestId('reposted-by')
    const reposted = screen.getByTestId('reposted-by').closest('[data-testid="post"]') as HTMLElement
    expect(within(reposted).getByTestId('post-photo').dataset.ratio).toBe('0.800')
    cleanup()
    // The post page.
    renderApp(`/app/post/${ids['Landscape 16:9']}`, f.api)
    const page = await screen.findByTestId('post-photo')
    expect(page.dataset.ratio).toBe((1600 / 900).toFixed(3))
    expect(page.dataset.cropped).toBe('false')
  })

  it('UX-34: the Reposts tab is content only; Insights, Settings and Help stay reachable from the header and Settings', async () => {
    const f = fakeApi()
    const id = f.seedPost('c1', 'A post worth passing on')
    f.api.memberShares = async (memberId: string, before?: PostCursor) => (memberId === 'me' && !before ? [{ ...(await f.api.post(id))!, activityAt: new Date().toISOString() }] : [])
    renderApp('/app/profile', f.api)
    const reposts = await screen.findByRole('tab', { name: 'Reposts' })
    // UX-51: no private rows on either tab.
    expect(screen.queryByTestId('owner-entries')).toBeNull()
    fireEvent.click(reposts)
    expect(await within(screen.getByTestId('profile-shared')).findByText('A post worth passing on')).toBeTruthy()
    for (const t of ['owner-entries', 'insights-entry', 'help-entry', 'settings-entry']) expect(screen.queryByTestId(t)).toBeNull()
    expect(screen.queryByText('Only you see this')).toBeNull()
    expect(screen.queryByText(/Getting started/)).toBeNull()
    // Still one tap away.
    expect(screen.getByTestId('header-insights').getAttribute('href')).toBe('/app/insights')
    expect(screen.getByTestId('header-settings').getAttribute('href')).toBe('/app/settings')
    cleanup()
    renderApp('/app/settings', f.api)
    expect(within(await screen.findByTestId('settings-list')).getByRole('link', { name: /Help & getting started/ }).getAttribute('href')).toBe('/app/help')
    expect(screen.getAllByRole('link', { name: /Help & getting started/ })).toHaveLength(1)
  })

  it('repost copy: the approved toast, Help explains what a repost does, and your own post still can’t be reposted', async () => {
    const f = fakeApi()
    f.follows.add(f.key('me', 'c1'))
    f.seedPost('c1', 'Worth sharing')
    const mineId = f.seedPost('me', 'My own post')
    renderApp('/app', f.api)
    const theirs = (await screen.findByText('Worth sharing')).closest('[data-testid="post"]') as HTMLElement
    const repost = (await within(theirs).findByTestId('repost-action')) as HTMLButtonElement
    await waitFor(() => expect(repost.disabled).toBe(false))
    fireEvent.click(repost)
    expect(await screen.findByText('Added to your Reposts.')).toBeTruthy()
    expect(screen.queryByText(/followers' Home feeds/)).toBeNull()
    // Your own post (on its own page; never on your own Home, UX-43).
    expect(screen.queryByText('My own post')).toBeNull()
    cleanup()
    renderApp(`/app/post/${mineId}`, f.api)
    const mine = (await screen.findByText('My own post')).closest('[data-testid="post"]') as HTMLElement
    expect(within(mine).getByTestId('repost-action').dataset.state).toBe('own')
    expect(within(mine).getByTestId('repost-action').tagName).not.toBe('BUTTON')
    cleanup()
    renderApp('/app/help', f.api)
    expect((await screen.findByTestId('help-reposts')).textContent).toBe('Reposts. Repost content you want others to discover. It appears on your profile and can reach people who follow you.')
  })

  it('SP-UX-003: For you shows the post cards Home uses (text, photo, video); a post opens with why it was shown; Back returns to the same place without reloading', async () => {
    const fake = fakeApi('me', { video: true })
    fake.setDetails('me', { topics: ['food'] })
    const make = async (author: string, body: string, media?: Post['media']) => {
      const id = fake.seedPost(author, body)
      fake.postTopics.set(id, 'food')
      if (media) fake.posts.find((p) => p.id === id)!.media = media
      return { ...(await fake.api.post(id))!, tier: 1 as const, reason: 'Because you’re interested in Food & cooking' }
    }
    fake.ux.feed = [
      await make('c2', 'Three cookbooks that taught me more than culinary school did'),
      await make('c3', 'Basil, okra and aubergine', { kind: 'photo', width: 1200, height: 1600, description: null }),
      await make('c4', 'Knife skills in a minute', { kind: 'video', width: 720, height: 1280, description: null, durationMs: 42000, poster: true }),
    ]
    const feed = vi.spyOn(fake.api, 'discoverFeed')
    const scrollTo = vi.fn()
    window.scrollTo = scrollTo as unknown as typeof window.scrollTo
    renderApp('/app/discover', fake.api)
    const list = await screen.findByTestId('discover-posts')
    const items = within(list).getAllByTestId('discover-post')
    expect(items).toHaveLength(3)
    // Full post cards, as on Home: no tiles, no grid.
    expect(screen.getAllByTestId('post').map((p) => p.getAttribute('aria-label'))).toEqual(['Post by Creator 2', 'Post by Creator 3', 'Post by Creator 4'])
    expect(within(items[0]).getByTestId('like-action')).toBeTruthy()
    expect(screen.queryByTestId('discover-grid')).toBeNull()
    expect(screen.queryByTestId('discover-tile')).toBeNull()
    expect(within(items[1]).getByTestId('discover-reason').textContent?.trim()).toBe('Because you’re interested in Food & cooking')
    Object.defineProperty(window, 'scrollY', { value: 640, configurable: true })
    fireEvent.click(within(items[1]).getByTestId('post-permalink'))
    expect(await screen.findByTestId('post-discover-reason')).toBeTruthy()
    expect(screen.getByTestId('post-discover-reason').textContent).toBe('Because you’re interested in Food & cooking')
    fireEvent.click(screen.getByRole('button', { name: 'Back to Discover' }))
    await screen.findByTestId('discover-posts')
    expect(screen.getAllByTestId('discover-post')).toHaveLength(3)
    expect(feed).toHaveBeenCalledTimes(1)
    expect(scrollTo).toHaveBeenCalledWith(0, 640)
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
  })
})

describe('UX-46: after publishing from Create', () => {
  // Discover, then Create (as from the navigation), with a Back button standing in for the browser's.
  function renderCreate(api: AppApi) {
    const Where = () => {
      const l = useLocation()
      const navigate = useNavigate()
      return (
        <>
          <p data-testid="where">{l.pathname}</p>
          <button type="button" onClick={() => navigate(-1)}>
            Browser back
          </button>
        </>
      )
    }
    return render(
      <AuthProvider client={fakeAuthClient()}>
        <MemoryRouter initialEntries={['/app/discover', '/app/new']} initialIndex={1}>
          <Where />
          <Routes>
            <Route path="app" element={<MemberArea api={api} />}>
              <Route index element={<FeedPage />} />
              <Route path="discover" element={<DiscoverPage />} />
              <Route path="new" element={<ComposePage />} />
              <Route path="post/:id" element={<PostPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </AuthProvider>,
    )
  }
  const where = () => screen.getByTestId('where').textContent

  it('closes the composer for Home, confirms with View post, and Back never reopens it', async () => {
    const { api } = fakeApi('me', { photos: true })
    renderCreate(api)
    fireEvent.change(await screen.findByLabelText('Write a post'), { target: { value: 'Published from Create' } })
    await attachPhoto()
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    await waitFor(() => expect(where()).toBe('/app'))
    expect(screen.getByTestId('toast-region').textContent).toContain(POSTED_TOAST)
    await screen.findByTestId('home-feed')
    // SP-PRODUCT-004 (supersedes UX-43 for a post just published): Home shows it, once.
    await waitFor(() => expect(screen.getAllByText('Published from Create')).toHaveLength(1))
    // Any composer on Home starts empty: the completed post is not kept as a draft.
    for (const box of screen.queryAllByLabelText('Write a post')) expect((box as HTMLTextAreaElement).value).toBe('')
    // View post opens it; Back returns to Home, and Back again to where Create was opened from, never to Create.
    fireEvent.click(screen.getByTestId('toast-action'))
    await waitFor(() => expect(where()).toMatch(/^\/app\/post\//))
    expect(await screen.findByText('Published from Create')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Browser back' }))
    await waitFor(() => expect(where()).toBe('/app'))
    fireEvent.click(screen.getByRole('button', { name: 'Browser back' }))
    await waitFor(() => expect(where()).toBe('/app/discover'))
  })

  it('posting again from Create publishes a second post, each once with its own request id', async () => {
    const { api } = fakeApi('me', { photos: true })
    const sent: [string, string][] = []
    const createPhotoPost = api.createPhotoPost.bind(api)
    api.createPhotoPost = async (body, requestId, uploadId, description) => {
      sent.push([body, requestId ?? ''])
      return createPhotoPost(body, requestId, uploadId, description)
    }
    renderCreate(api)
    fireEvent.change(await screen.findByLabelText('Write a post'), { target: { value: 'First' } })
    await attachPhoto()
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    await waitFor(() => expect(where()).toBe('/app'))
    fireEvent.click(screen.getAllByRole('link', { name: 'Create' })[0])
    await waitFor(() => expect(where()).toBe('/app/new'))
    fireEvent.change(await screen.findByLabelText('Write a post'), { target: { value: 'Second' } })
    await attachPhoto()
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    await waitFor(() => expect(where()).toBe('/app'))
    // The newest confirmation's View post opens the second one.
    const actions = await screen.findAllByTestId('toast-action')
    fireEvent.click(actions[actions.length - 1])
    await waitFor(() => expect(where()).toMatch(/^\/app\/post\//))
    expect(await screen.findByText('Second')).toBeTruthy()
    expect(screen.queryByText('First')).toBeNull()
    expect(sent.map((s) => s[0])).toEqual(['First', 'Second'])
    expect(new Set(sent.map((s) => s[1])).size).toBe(2)
  })

  it('a failed publication stays on Create with the text and the error, and no confirmation', async () => {
    const { api } = fakeApi('me', { photos: true })
    api.createPhotoPost = async () => {
      throw new AppApiError('network')
    }
    renderCreate(api)
    fireEvent.change(await screen.findByLabelText('Write a post'), { target: { value: 'Keep me' } })
    await attachPhoto()
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    expect(await screen.findByText("We couldn't reach Splitpost. Check your connection and try again.")).toBeTruthy()
    expect(where()).toBe('/app/new')
    expect((screen.getByLabelText('Write a post') as HTMLTextAreaElement).value).toBe('Keep me')
    expect(screen.queryByText(POSTED_TOAST)).toBeNull()
  })
})

describe('SP-UX-002 UX-41: real-time Connection Points feedback', () => {
  const LEVELS = [
    { level: 1, name: 'Member', threshold: 0 },
    { level: 2, name: 'Connector', threshold: 100 },
    { level: 3, name: 'Contributor', threshold: 500 },
    { level: 4, name: 'Influencer', threshold: 2500 },
    { level: 5, name: 'Ambassador', threshold: 10000 },
    { level: 6, name: 'Champion', threshold: 25000 },
  ]
  const SCHEDULE: PointsScheduleItem[] = [
    { action: 'like', label: 'Like a post', general: 0, clique: 0, dailyLimit: 10 },
    { action: 'save', label: 'Save a post', general: 2, clique: 10, dailyLimit: 5 },
    { action: 'meaningful_comment', label: 'Meaningful comment', general: 3, clique: 15, dailyLimit: 5 },
    { action: 'repost', label: 'Repost', general: 5, clique: 25, dailyLimit: 3 },
    { action: 'external_share', label: 'Verified share', general: 5, clique: 25, dailyLimit: 3 },
  ]
  const at = (score: number, today: number, onHold = 0): ConnectionProgress => {
    const i = [...LEVELS].reverse().find((l) => score >= l.threshold)!
    const next = LEVELS.find((l) => l.level === i.level + 1) ?? null
    return {
      score,
      today,
      level: i.level,
      levelName: i.name,
      nextLevel: next?.level ?? null,
      nextName: next?.name ?? null,
      nextThreshold: next?.threshold ?? null,
      remaining: next ? next.threshold - score : null,
      progressPct: next ? Math.floor(((score - i.threshold) * 100) / (next.threshold - i.threshold)) : 100,
      qualificationTarget: 2500,
      cliqueMultiplier: 5,
      levels: LEVELS,
      thisMonth: today + 300,
      dailyLimit: 200,
      meetsQualificationTarget: score - onHold >= 2500,
      unifiedEconomy: true,
      unsettled: 0,
      settled: 0,
      onHold,
      qualified: false,
      qualificationState: 'not_eligible',
      eligibilityPaused: false,
      settledLockedCents: 0,
      settledUnlockedCents: 0,
      onHoldCents: 0,
    }
  }
  const RULES: Record<string, [number, number]> = { save: [2, 10], meaningful_comment: [3, 15], repost: [5, 25] }
  /**
   * A stand-in for the server's award path (sim.award, gam2-v1): each rewarded action writes one ledger row, once per
   * member, post and action, and moves the score; app_latest_award reads that row back. Likes earn nothing.
   */
  function server(f: ReturnType<typeof fakeApi>, start = 1240, opts: { clique?: boolean } = {}) {
    let id = 100
    let score = start
    let today = 18
    const awards = new Map<string, LatestAward>()
    f.rewards.history = [{ id: 99, action: 'save', points: 2, redeemable: false, status: 'recognized', createdAt: '2026-11-30T10:00:00Z', creator: null, postId: 'earlier' }]
    f.gam.progress = at(score, today)
    f.gam.schedule = SCHEDULE
    const write = (postId: string, action: string) => {
      if (awards.has(`${postId}:${action}`)) return
      const points = RULES[action][opts.clique ? 1 : 0]
      id += 1
      score += points
      today += points
      f.rewards.history = [{ id, action, points, redeemable: false, status: 'recognized', createdAt: new Date().toISOString(), creator: null, postId }, ...f.rewards.history]
      awards.set(`${postId}:${action}`, { status: 'recognized', points, clique: opts.clique === true })
      f.gam.progress = at(score, today)
    }
    const save = f.api.save.bind(f.api)
    f.api.save = async (p) => {
      await save(p)
      write(p, 'save')
    }
    const repost = f.api.repost.bind(f.api)
    f.api.repost = async (p) => {
      await repost(p)
      write(p, 'repost')
    }
    const comment = f.api.addComment.bind(f.api)
    f.api.addComment = async (p, body, requestId) => {
      const c = await comment(p, body, requestId)
      if (body.trim().length >= 20) write(p, 'meaningful_comment')
      return c
    }
    f.api.latestAward = async (postId, action) => {
      f.gam.awardCalls.push({ postId, action })
      return awards.get(`${postId}:${action}`) ?? { status: 'none', points: 0, clique: false }
    }
    return { ledger: () => f.rewards.history.filter((r) => r.id > 99), score: () => score }
  }
  const settle = () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 40))
    })
  const chipScore = () => Number(screen.getByTestId('connection-score').getAttribute('data-value'))
  const session = () => screen.queryByTestId('points-session')?.textContent ?? null
  async function home(f: ReturnType<typeof fakeApi>) {
    renderApp('/app', f.api)
    await screen.findByTestId('connection-card')
    const card = within(await screen.findByTestId('post'))
    await waitFor(() => expect((card.getByRole('button', { name: 'Repost' }) as HTMLButtonElement).disabled).toBe(false))
    return card
  }

  it('shows the exact amount the server recorded beside Save, then the score counts up and the session counter appears', async () => {
    const f = fakeApi()
    f.follows.add(f.key('me', 'c1'))
    f.seedPost('c1', 'Worth keeping')
    const s = server(f)
    const card = await home(f)
    expect(chipScore()).toBe(1240)
    expect(session()).toBeNull()
    fireEvent.click(card.getByRole('button', { name: 'Save' }))
    const float = await within(card.getByTestId('save-action')).findByTestId('cp-float')
    // The float is the ledger row's amount, never an estimate.
    expect(s.ledger()).toHaveLength(1)
    expect(float.textContent).toBe(`+${s.ledger()[0].points} CP`)
    expect(float.getAttribute('aria-hidden')).toBe('true')
    await waitFor(() => expect(chipScore()).toBe(1242))
    // The shown number counts up (600 ms), which a busy CI runner can stretch past waitFor's default second.
    await waitFor(() => expect(screen.getByTestId('connection-score').textContent).toBe('1,242'), { timeout: 4000 })
    expect(screen.getByTestId('connection-today-chip').textContent).toContain('+20')
    expect(session()).toBe('+2 this session2 Connection Points earned this session.')
    expect(screen.getByTestId('points-live').textContent).toBe('+2 Connection Points.')
    // No second message: the float and the chip say it.
    expect(screen.queryByTestId('recognition')).toBeNull()
  })

  it('accumulates across several actions (save, repost, a meaningful comment), each by its ledger amount', async () => {
    const f = fakeApi()
    f.follows.add(f.key('me', 'c1'))
    f.seedPost('c1', 'Worth supporting')
    const s = server(f)
    const card = await home(f)
    fireEvent.click(card.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(chipScore()).toBe(1242))
    fireEvent.click(card.getByRole('button', { name: 'Repost' }))
    expect((await within(card.getByTestId('repost-action')).findByTestId('cp-float')).textContent).toBe('+5 CP')
    await waitFor(() => expect(chipScore()).toBe(1247))
    fireEvent.click(card.getByRole('button', { name: 'Comment' }))
    fireEvent.change(await card.findByLabelText('Reply to Creator 1'), { target: { value: 'This is a genuinely useful thread, thank you.' } })
    fireEvent.click(card.getByRole('button', { name: 'Post' }))
    expect((await card.findByTestId('comment-confirmed')).textContent).toBe('+3 Connection Points')
    await waitFor(() => expect(chipScore()).toBe(1250))
    const total = s.ledger().reduce((n, r) => n + r.points, 0)
    expect(total).toBe(10)
    expect(chipScore()).toBe(s.score())
    await waitFor(() => expect(session()).toBe(`+${total} this session${total} Connection Points earned this session.`))
    // The bar moved with it (toward the 2,500 qualification target: 1,250 = 50%).
    expect(screen.getByTestId('connection-bar').getAttribute('aria-valuenow')).toBe('50')
  })

  it('a like gets its normal confirmation and no Connection Points', async () => {
    const f = fakeApi()
    f.follows.add(f.key('me', 'c1'))
    f.seedPost('c1', 'Nice')
    server(f)
    const card = await home(f)
    fireEvent.click(card.getByRole('button', { name: 'Like' }))
    await card.findByRole('button', { name: 'Unlike, 1 like' })
    await settle()
    expect(f.gam.awardCalls).toEqual([])
    expect(screen.queryByTestId('cp-float')).toBeNull()
    expect(session()).toBeNull()
    expect(chipScore()).toBe(1240)
    expect(screen.getByTestId('points-live').textContent).toBe('')
  })

  it('never shows an award twice: an unsave and save again, and a reload, show nothing new (award key from the ledger)', async () => {
    const f = fakeApi()
    f.follows.add(f.key('me', 'c1'))
    f.seedPost('c1', 'Keep this')
    const s = server(f)
    let card = await home(f)
    fireEvent.click(card.getByRole('button', { name: 'Save' }))
    await card.findByTestId('cp-float')
    await waitFor(() => expect(card.queryByTestId('cp-float')).toBeNull(), { timeout: 2500 })
    fireEvent.click(card.getByRole('button', { name: 'Saved (tap to remove)' }))
    fireEvent.click(await card.findByRole('button', { name: 'Save' }))
    await card.findByRole('button', { name: 'Saved (tap to remove)' })
    await settle()
    await settle()
    expect(f.gam.awardCalls).toHaveLength(2)
    expect(card.queryByTestId('cp-float')).toBeNull()
    expect(screen.queryByTestId('recognition')).toBeNull()
    expect(s.ledger()).toHaveLength(1)
    expect(session()).toBe('+2 this session2 Connection Points earned this session.')
    expect(chipScore()).toBe(1242)
    // After a reload the same award is still known (it is in the ledger read), so nothing is said again.
    cleanup()
    card = await home(f)
    expect(chipScore()).toBe(1242)
    fireEvent.click(card.getByRole('button', { name: 'Saved (tap to remove)' }))
    fireEvent.click(await card.findByRole('button', { name: 'Save' }))
    await card.findByRole('button', { name: 'Saved (tap to remove)' })
    await settle()
    await settle()
    expect(card.queryByTestId('cp-float')).toBeNull()
    expect(chipScore()).toBe(1242)
    expect(session()).toBe('+2 this session2 Connection Points earned this session.')
  })

  it('a refresh or a new sign-in keeps the confirmed balance (always the server read)', async () => {
    const f = fakeApi()
    f.follows.add(f.key('me', 'c1'))
    f.seedPost('c1', 'Keep this too')
    server(f)
    const card = await home(f)
    fireEvent.click(card.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(chipScore()).toBe(1242))
    cleanup()
    await home(f)
    expect(chipScore()).toBe(1242)
    expect(screen.getByTestId('connection-score').textContent).toBe('1,242')
    // A new sign-in (a fresh tab): the same balance, and the session counter starts again.
    cleanup()
    window.sessionStorage.clear()
    await home(f)
    expect(chipScore()).toBe(1242)
    expect(session()).toBeNull()
  })

  it('with reduced motion there is no float: the score changes at once and the award is said in the message', async () => {
    const original = window.matchMedia
    window.matchMedia = ((q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia
    try {
      const f = fakeApi()
      f.follows.add(f.key('me', 'c1'))
      f.seedPost('c1', 'Calm')
      server(f)
      const card = await home(f)
      fireEvent.click(card.getByRole('button', { name: 'Save' }))
      const msg = await screen.findByTestId('recognition')
      expect(msg.textContent).toMatch(/^\+2 Connection Points/)
      expect(screen.queryByTestId('cp-float')).toBeNull()
      // Never mid-count: the text is the value itself.
      await waitFor(() => expect(chipScore()).toBe(1242))
      expect(screen.getByTestId('connection-score').textContent).toBe('1,242')
      expect(screen.queryByTestId('connection-gain')).toBeNull()
      expect(screen.getByTestId('points-live').textContent).toBe('')
    } finally {
      window.matchMedia = original
    }
  })

  it('the Score chip, My Split and Boost your score show the same confirmed balance from one store', async () => {
    const f = fakeApi()
    f.follows.add(f.key('me', 'c1'))
    f.seedPost('c1', 'One balance')
    server(f)
    // Boost's own read lags behind (an older score): the store's confirmed figures still win.
    f.ux.boost = {
      ruleVersion: 'gam2-v1', rewardsPaused: false, timeZone: 'America/Toronto',
      actions: [{ action: 'save', label: 'Save a post', earns: true, general: 2, clique: 10, dailyLimit: 5, usedToday: 0, leftToday: 5 }],
      dailyIssuance: { limit: 200, usedToday: 18, leftToday: 182 }, creatorDailyLimit: 100,
      clique: { multiplier: 5, minAgeHours: 24, ready: 0, waiting: 0 }, video: { minSeconds: 10, requiredShare: 0.9 },
      shareRequiresVerification: true, duplicateWindowDays: 7, commentMinChars: 20,
      progress: { score: 1240, qualifyingScore: 1240, qualificationTarget: 2500, meetsQualificationTarget: false, level: 3, levelName: 'Contributor', nextLevel: 4, nextName: 'Influencer', nextThreshold: 2500, remaining: 1260, progressPct: 37, today: 18, thisMonth: 318 },
      levels: [], recent: [],
    }
    const card = await home(f)
    fireEvent.click(card.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(chipScore()).toBe(1242))
    fireEvent.click(screen.getByTestId('score-chip'))
    fireEvent.click(await screen.findByRole('link', { name: 'Open My Split' }))
    const total = await screen.findByTestId('split-connection-total')
    expect(total.getAttribute('data-value')).toBe('1242')
    expect(total.textContent).toBe('1,242')
    expect(screen.getByTestId('split-hero-today').textContent).toContain('+20')
    fireEvent.click(screen.getAllByRole('link', { name: 'Boost your score' })[0])
    const boost = await screen.findByTestId('boost-score')
    expect(boost.getAttribute('data-value')).toBe('1242')
    expect(boost.textContent).toBe('1,242')
    expect(screen.getByTestId('boost-today').textContent).toContain('+20')
    expect(screen.getByTestId('boost-today').textContent).toContain('180 of 200 left')
  })

  it('pending points (review, integrity hold) are shown apart and never added to the score or progress', async () => {
    const f = fakeApi()
    f.follows.add(f.key('me', 'c1'))
    f.seedPost('c1', 'Pending')
    server(f)
    f.gam.progress = at(1240, 18, 0)
    f.rewards.history = [
      { id: 120, action: 'qualified_referral', points: 20, redeemable: true, status: 'pending_review', createdAt: '2026-12-01T10:00:00Z', creator: null, postId: null },
      ...f.rewards.history,
    ]
    await home(f)
    const pill = await screen.findByTestId('points-pending')
    expect(pill.textContent).toContain('+20 CP pending review')
    expect(chipScore()).toBe(1240)
    expect(screen.getByTestId('connection-today-chip').textContent).toContain('+18')
    // 1,240 of 2,500, unchanged by the pending 20.
    expect(screen.getByTestId('connection-bar').getAttribute('aria-valuenow')).toBe('50')
    expect(screen.getByTestId('connection-score').textContent).toBe('1,240')
    fireEvent.click(screen.getByTestId('score-chip'))
    fireEvent.click(await screen.findByRole('link', { name: 'Open My Split' }))
    expect((await screen.findByTestId('split-connection-total')).textContent).toBe('1,240')
    expect(screen.getByTestId('points-pending-note').textContent).toBe('+20 CP pending review. Shown separately. Added to your score only if the review confirms it.')
  })

  it('a pending award from an action is said as pending, kept apart, and nothing floats', async () => {
    const f = fakeApi()
    f.follows.add(f.key('me', 'c1'))
    f.seedPost('c1', 'Review me')
    server(f)
    f.api.latestAward = async () => ({ status: 'pending_review', points: 2, clique: false })
    const card = await home(f)
    fireEvent.click(card.getByRole('button', { name: 'Save' }))
    expect((await screen.findByTestId('recognition')).textContent).toMatch(/^\+2 Connection Points pending review/)
    expect(screen.queryByTestId('cp-float')).toBeNull()
    await settle()
    expect(session()).toBeNull()
  })

  it('while points are paused: no CP indicator, no pending, the paused wording on the chip, the sheet, My Split and Boost', async () => {
    const f = fakeApi()
    f.follows.add(f.key('me', 'c1'))
    f.seedPost('c1', 'Paused')
    server(f)
    f.onb.features = { ...f.onb.features, rewards: false }
    f.ux.boost = null
    f.rewards.history = [
      { id: 120, action: 'qualified_referral', points: 20, redeemable: true, status: 'pending_review', createdAt: '2026-12-01T10:00:00Z', creator: null, postId: null },
      ...f.rewards.history,
    ]
    // While paused the server writes nothing: app_latest_award says none.
    f.api.latestAward = async (postId, action) => {
      f.gam.awardCalls.push({ postId, action })
      return { status: 'none', points: 0, clique: false }
    }
    f.api.save = async () => undefined
    const card = await home(f)
    const chip = await screen.findByTestId('connection-paused')
    expect(chip.textContent).toContain(POINTS_COPY.pausedChip)
    expect(chip.textContent).toContain(POINTS_COPY.pausedScore)
    expect(screen.queryByTestId('connection-today-chip')).toBeNull()
    expect(screen.queryByTestId('points-pending')).toBeNull()
    expect(screen.queryByTestId('potential-points')).toBeNull()
    fireEvent.click(card.getByRole('button', { name: 'Save' }))
    await card.findByRole('button', { name: 'Saved (tap to remove)' })
    await settle()
    expect(screen.queryByTestId('cp-float')).toBeNull()
    expect(screen.queryByTestId('recognition')).toBeNull()
    expect(document.body.textContent).not.toMatch(/\+\d+ CP|\+\d+ Connection Points/)
    fireEvent.click(screen.getByTestId('score-chip'))
    expect((await screen.findByTestId('connection-sheet-paused')).textContent).toBe(POINTS_COPY.pausedScore)
    expect(screen.queryByTestId('connection-today')).toBeNull()
    expect(screen.getByTestId('connection-rules').getAttribute('data-paused')).toBe('true')
    fireEvent.click(await screen.findByRole('link', { name: 'Open My Split' }))
    expect((await screen.findByTestId('points-paused')).textContent).toBe(POINTS_COPY.pausedPage)
    expect(screen.queryByTestId('split-hero-stats')).toBeNull()
    expect(screen.queryByTestId('points-pending-note')).toBeNull()
    fireEvent.click(screen.getAllByRole('link', { name: 'Boost your score' })[0])
    expect((await screen.findByTestId('boost-hero-paused')).textContent).toBe(POINTS_COPY.pausedPage)
    expect(screen.getByTestId('boost-paused').textContent).toBe(POINTS_COPY.pausedPage)
    expect(screen.getByTestId('points-paused-tag').textContent).toBe('Paused')
    expect(screen.queryByTestId('boost-today')).toBeNull()
    // Never implies points building up (simulated earnings' "Accumulated" label is money, not points).
    expect(document.body.textContent).not.toMatch(/pending review|will be added|points? (are )?(building|accumulating)|accumulated points/i)
  })

  it('a level reached gets brief recognition on the chip (no modal), said once', async () => {
    const f = fakeApi()
    f.follows.add(f.key('me', 'c1'))
    f.seedPost('c1', 'Big moment')
    server(f, 495)
    const card = await home(f)
    fireEvent.click(card.getByRole('button', { name: 'Repost' }))
    await waitFor(() => expect(screen.getByTestId('score-chip').getAttribute('data-milestone')).toBe('level:3'))
    expect(screen.getByTestId('connection-level').textContent).toBe('Level 3, Contributor reached')
    expect(screen.getByTestId('connection-milestone').textContent).toBe('Level 3, Contributor. Levels are recognition only.')
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(screen.getByTestId('points-live').textContent).toBe('+5 Connection Points. Contributor reached. Level 3, Contributor. Levels are recognition only.'))
  })

  it('reaching the qualification target gets brief recognition on the chip (no modal)', async () => {
    const f = fakeApi()
    f.follows.add(f.key('me', 'c1'))
    f.seedPost('c1', 'Target')
    server(f, 2495)
    const card = await home(f)
    fireEvent.click(card.getByRole('button', { name: 'Repost' }))
    await waitFor(() => expect(screen.getByTestId('score-chip').getAttribute('data-milestone')).toBe('qualification'))
    expect(screen.getByTestId('connection-milestone').textContent).toBe('2,500 reached. Splitpost reviews your account next.')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('a delayed award (a verified share) surfaces on the background re-read, once, and counts in the session', async () => {
    const f = fakeApi()
    f.follows.add(f.key('me', 'c1'))
    f.seedPost('c1', 'Shared')
    server(f)
    await home(f)
    await settle()
    // Someone opened the member's link and engaged: the server wrote the sharer's award in another session.
    f.rewards.history = [
      { id: 130, action: 'external_share', points: 5, redeemable: false, status: 'recognized', createdAt: new Date().toISOString(), creator: null, postId: 'shared-post' },
      ...f.rewards.history,
    ]
    f.gam.progress = at(1245, 23)
    const now = Date.now()
    const spy = vi.spyOn(Date, 'now').mockReturnValue(now + 30_000)
    try {
      act(() => {
        window.dispatchEvent(new Event('focus'))
      })
      expect((await screen.findByTestId('recognition')).textContent).toMatch(/^Your share was verified: \+5 Connection Points/)
      await waitFor(() => expect(chipScore()).toBe(1245))
      expect(session()).toBe('+5 this session5 Connection Points earned this session.')
      // The next re-read finds nothing new.
      spy.mockReturnValue(now + 60_000)
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
      act(() => {
        window.dispatchEvent(new Event('focus'))
      })
      await settle()
      expect(screen.queryByTestId('recognition')).toBeNull()
      expect(session()).toBe('+5 this session5 Connection Points earned this session.')
    } finally {
      spy.mockRestore()
    }
  })
})

describe('publishing refinement: Create publishes without holding the member', () => {
  function hold() {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    return { gate, release }
  }
  const chooseFile = (name: string, type: string) =>
    fireEvent.change(screen.getByTestId('media-input'), { target: { files: [new File([new Uint8Array(2000)], name, { type })] } })
  const leaveFor = async (name: string) => {
    fireEvent.click(screen.getAllByRole('link', { name })[0])
    await act(async () => {})
    await act(async () => new Promise((r) => setTimeout(r, 5)))
  }

  it('caption (visual first: with its photo, held at the create step): "Publishing your post…" with an indeterminate Cobalt line; "Your post is live!" only after the server confirms', async () => {
    const f = fakeApi('me', { photos: true })
    const h = hold()
    const create = f.api.createPhotoPost.bind(f.api)
    f.api.createPhotoPost = async (b, r, u, d) => (await h.gate, create(b, r, u, d))
    renderApp('/app/new', f.api)
    fireEvent.change(await screen.findByLabelText('Write a post'), { target: { value: 'Hello there' } })
    await attachPhoto()
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    const status = await screen.findByTestId('publishing-status')
    expect(within(status).getByRole('status').textContent).toBe('Publishing your post…')
    expect(within(status).getByRole('progressbar').getAttribute('data-indeterminate')).toBe('true')
    expect(within(status).getByRole('progressbar').hasAttribute('aria-valuenow')).toBe(false)
    expect(screen.getByRole('button', { name: 'Publishing…' }).hasAttribute('disabled')).toBe(true)
    // The text stays on screen while it publishes.
    expect((screen.getByLabelText('Write a post') as HTMLTextAreaElement).value).toBe('Hello there')
    expect(screen.queryByText(POSTED_TOAST)).toBeNull()
    expect(POSTED_TOAST).toBe('Your post is live!')
    h.release()
    expect(await screen.findByText(POSTED_TOAST)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'View post' })).toBeTruthy()
  })

  it('photo: the preview stays on screen while it publishes, with no invented percentage', async () => {
    const f = fakeApi('me', { photos: true })
    const h = hold()
    const up = f.api.uploadPhoto.bind(f.api)
    f.api.uploadPhoto = async (b) => (await h.gate, up(b))
    renderApp('/app/new', f.api)
    fireEvent.click(await screen.findByRole('button', { name: 'Add photo' }))
    chooseFile('IMG_0001.HEIC', 'image/heic')
    await screen.findByRole('img', { name: "The photo you're adding" })
    fireEvent.change(screen.getByLabelText('Write a post'), { target: { value: 'Canal' } })
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    const status = await screen.findByTestId('publishing-status')
    expect(status.textContent).toMatch(/Publishing your post…/)
    expect(status.textContent).not.toMatch(/%|upload|storage|encod|compress/i)
    expect(screen.getByRole('img', { name: "The photo you're adding" })).toBeTruthy()
    expect(within(status).getByRole('progressbar').getAttribute('data-indeterminate')).toBe('true')
    h.release()
    expect(await screen.findByText(POSTED_TOAST)).toBeTruthy()
    expect(f.photo.calls.filter((c) => c.startsWith('publish'))).toHaveLength(1)
  })

  it('video: Post can be pressed while it gets ready; the line follows the measured progress; the member can leave and the indicator follows them to "live"', async () => {
    const f = fakeApi('me', { video: true })
    const h = hold()
    let report: ((p: number) => void) | null = null
    f.api.uploadVideoFile = async (ticket, _file, onProgress) => {
      f.video.calls.push(`upload:${ticket.uploadId}`)
      onProgress(0.3)
      report = onProgress
      await h.gate
      onProgress(1)
    }
    renderApp('/app/new', f.api)
    fireEvent.click(await screen.findByRole('button', { name: 'Add video' }))
    chooseFile('IMG_0001.MOV', 'video/quicktime')
    const draft = await screen.findByTestId('video-attachment')
    await waitFor(() => expect(within(draft).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('30'))
    expect(within(draft).getByRole('status').textContent).toBe('Getting your video ready…')
    expect(draft.textContent).not.toMatch(/upload|convert|encod|compress|%/i)
    fireEvent.change(screen.getByLabelText('Write a post'), { target: { value: 'My clip' } })
    const post = screen.getByRole('button', { name: 'Publish' })
    expect(post.hasAttribute('disabled')).toBe(false)
    fireEvent.click(post)
    fireEvent.click(post)
    const status = await screen.findByTestId('publishing-status')
    expect(within(status).getByRole('status').textContent).toBe('Publishing your post…')
    expect(within(status).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('30')
    act(() => report!(0.55))
    expect(within(status).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('55')
    // Leave Create: the publish carries on and a compact line follows on every page.
    await leaveFor('Discover')
    const row = await screen.findByTestId('publishing-row')
    expect(row.getAttribute('data-phase')).toBe('sending')
    expect(within(row).getByRole('status').textContent).toBe('Publishing your post…')
    expect(row.textContent).toMatch(/Keep Splitpost open until it's live\./)
    expect(screen.queryByText(POSTED_TOAST)).toBeNull()
    // Founder report, Dec 17: the Splitpost badge shows the progress on Home too, on the post's thumbnail.
    const badge = within(row).getByTestId('publishing-badge')
    expect(within(badge).getByRole('progressbar', { name: 'Publishing your post…' }).getAttribute('aria-valuenow')).toBe('55')
    expect(badge.querySelector('[data-badge]')).not.toBeNull()
    expect(f.video.calls.filter((c) => c.startsWith('publish'))).toHaveLength(0)
    h.release()
    await waitFor(() => expect(screen.getByTestId('publishing-row').getAttribute('data-phase')).toBe('live'))
    expect(within(screen.getByTestId('publishing-row')).getByRole('status').textContent).toBe('Your post is live!')
    expect(f.video.calls.filter((c) => c.startsWith('publish'))).toHaveLength(1)
    fireEvent.click(within(screen.getByTestId('publishing-row')).getByRole('button', { name: 'View post' }))
    expect(await screen.findByText('My clip')).toBeTruthy()
    expect(screen.queryByTestId('publishing-row')).toBeNull()
  })

  it('failure away from Create: the line says so with the reason; Try again keeps everything and posts once', async () => {
    const f = fakeApi('me', { photos: true })
    const h = hold()
    let fail = true
    const create = f.api.createPhotoPost.bind(f.api)
    f.api.createPhotoPost = async (...a) => {
      await h.gate
      if (fail) {
        fail = false
        throw new AppApiError('network')
      }
      return create(...a)
    }
    renderApp('/app/new', f.api)
    fireEvent.click(await screen.findByRole('button', { name: 'Add photo' }))
    chooseFile('IMG_0001.HEIC', 'image/heic')
    await screen.findByRole('img', { name: "The photo you're adding" })
    fireEvent.change(screen.getByLabelText('Write a post'), { target: { value: 'Keep this caption' } })
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    await screen.findByTestId('publishing-status')
    await leaveFor('Discover')
    h.release()
    await waitFor(() => expect(screen.getByTestId('publishing-row').getAttribute('data-phase')).toBe('failed'))
    const row = screen.getByTestId('publishing-row')
    expect(within(row).getByRole('alert').textContent).toBe("Your post couldn't be published.")
    expect(row.textContent).toMatch(/couldn't reach Splitpost/)
    expect(screen.queryByText(POSTED_TOAST)).toBeNull()
    fireEvent.click(within(row).getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(screen.getByTestId('publishing-row').getAttribute('data-phase')).toBe('live'))
    expect(f.photo.calls.filter((c) => c === 'upload')).toHaveLength(1)
    expect(f.posts.filter((p) => p.media)).toHaveLength(1)
    expect(f.posts.find((p) => p.media)?.body).toBe('Keep this caption')
  })

  it('a refusal away from Create offers Edit, which reopens Create with the caption and photo', async () => {
    const f = fakeApi('me', { photos: true })
    const h = hold()
    f.api.createPhotoPost = async () => {
      await h.gate
      throw new AppApiError('photo_limit')
    }
    renderApp('/app/new', f.api)
    fireEvent.click(await screen.findByRole('button', { name: 'Add photo' }))
    chooseFile('IMG_0001.HEIC', 'image/heic')
    await screen.findByRole('img', { name: "The photo you're adding" })
    fireEvent.change(screen.getByLabelText('Write a post'), { target: { value: 'Tomorrow then' } })
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    await screen.findByTestId('publishing-status')
    await leaveFor('Discover')
    h.release()
    await waitFor(() => expect(screen.getByTestId('publishing-row').getAttribute('data-phase')).toBe('failed'))
    const row = screen.getByTestId('publishing-row')
    expect(row.textContent).toMatch(/You can post 10 photos a day/)
    expect(within(row).queryByRole('button', { name: 'Try again' })).toBeNull()
    fireEvent.click(within(row).getByRole('button', { name: 'Edit' }))
    expect(await screen.findByRole('heading', { name: 'New post' })).toBeTruthy()
    expect((screen.getByLabelText('Write a post') as HTMLTextAreaElement).value).toBe('Tomorrow then')
    expect(screen.queryByTestId('publishing-row')).toBeNull()
  })

  it('an interrupted connection is shown at once; closing the tab mid-publish asks first, and stops asking once it is live', async () => {
    const f = fakeApi('me', { video: true })
    const h = hold()
    f.api.uploadVideoFile = async (_t, _file, onProgress) => {
      onProgress(0.2)
      await h.gate
      onProgress(1)
    }
    renderApp('/app/new', f.api)
    fireEvent.click(await screen.findByRole('button', { name: 'Add video' }))
    chooseFile('IMG_0001.MOV', 'video/quicktime')
    await screen.findByTestId('video-attachment')
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    const status = await screen.findByTestId('publishing-status')
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    act(() => {
      window.dispatchEvent(new Event('offline'))
    })
    expect(status.textContent).toMatch(/You're offline\. We'll carry on when your connection is back\./)
    onLine.mockReturnValue(true)
    act(() => {
      window.dispatchEvent(new Event('online'))
    })
    expect(status.textContent).not.toMatch(/offline/)
    onLine.mockRestore()
    const ev = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(true)
    h.release()
    expect(await screen.findByText(POSTED_TOAST)).toBeTruthy()
    const after = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(after)
    expect(after.defaultPrevented).toBe(false)
  })
})

describe('publishing refinement: across every destination, and a second post meanwhile', () => {
  it('a video keeps publishing across Home, Discover, Clique, My Split, Profile and Settings; a second post can be drafted but waits, then posts once', async () => {
    const f = fakeApi('me', { video: true, photos: true })
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    f.api.uploadVideoFile = async (_t, _file, onProgress) => {
      onProgress(0.4)
      await gate
      onProgress(1)
    }
    // Visual first (Dec 23): the second post carries a photo too.
    const sent: string[] = []
    const createPhotoPost = f.api.createPhotoPost.bind(f.api)
    f.api.createPhotoPost = async (b, r, u, d) => (sent.push(`${b}|${r}`), createPhotoPost(b, r, u, d))
    renderApp('/app/new', f.api)
    fireEvent.click(await screen.findByRole('button', { name: 'Add video' }))
    fireEvent.change(screen.getByTestId('media-input'), { target: { files: [new File([new Uint8Array(2000)], 'IMG_0001.MOV', { type: 'video/quicktime' })] } })
    await screen.findByTestId('video-attachment')
    fireEvent.change(screen.getByLabelText('Write a post'), { target: { value: 'First, a video' } })
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    await screen.findByTestId('publishing-status')
    const stillPublishing = async () => {
      const row = await screen.findByTestId('publishing-row')
      expect(['preparing', 'sending', 'processing']).toContain(row.getAttribute('data-phase'))
    }
    for (const name of ['Home', 'Discover', 'My Split', 'Profile', 'Settings']) {
      fireEvent.click(screen.getAllByRole('link', { name })[0])
      await stillPublishing()
    }
    // The Clique, through an in-app link (it has no tab of its own).
    await waitFor(() => expect(document.querySelector('a[href="/app/clique"]')).not.toBeNull())
    fireEvent.click(document.querySelector('a[href="/app/clique"]')!)
    await stillPublishing()
    fireEvent.click(screen.getAllByRole('link', { name: 'Create' })[0])
    const box = (await screen.findByLabelText('Write a post')) as HTMLTextAreaElement
    // The first post's line is still there, on Create too.
    expect(screen.getByTestId('publishing-row')).toBeTruthy()
    fireEvent.change(box, { target: { value: 'Second, words' } })
    fireEvent.change(screen.getByTestId('media-input'), { target: { files: [new File([new Uint8Array(2000)], 'b.jpg', { type: 'image/jpeg' })] } })
    await screen.findByTestId('photo-attachment')
    const post = screen.getByRole('button', { name: 'Publish' })
    expect(post.hasAttribute('disabled')).toBe(true)
    expect(screen.getByTestId('other-publishing').textContent).toBe("Your other post is still publishing. You can post this one as soon as it's live.")
    fireEvent.click(post)
    expect(sent).toEqual([])
    release()
    await waitFor(() => expect(screen.getByTestId('publishing-row').getAttribute('data-phase')).toBe('live'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Publish' }).hasAttribute('disabled')).toBe(false))
    expect(screen.queryByTestId('other-publishing')).toBeNull()
    expect(box.value).toBe('Second, words')
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    expect(await screen.findByText(POSTED_TOAST)).toBeTruthy()
    expect(f.video.calls.filter((c) => c.startsWith('publish'))).toHaveLength(1)
    expect(sent).toHaveLength(1)
    expect(f.posts.filter((p) => p.body === 'Second, words')).toHaveLength(1)
  })
})

// SP-MVP-EXT-001, the loyalty member experience (L1 to L7; 08 screens 09a to 09d and 10a; 06 R11). Every surface is
// gated on app_features: clique_loyalty for the one balance and the award, reading_sessions for the reading tracker,
// legacy_content_retired (or clique_loyalty) for the retired legacy items. Off: exactly as before (member Production).
/**
 * D3 (SP-UX-003 UX-06): "How points work" in the approved words, exactly, with the Rewards Rules link always
 * visible, in either variant; no inline detail and no reading time.
 */
function expectHowPointsWork(el: HTMLElement, variant: 'full' | 'compact', v: { base: number; referral: number } = { base: 4, referral: 10 }) {
  const how = within(el).getByTestId('how-points-work')
  expect(how.getAttribute('data-variant')).toBe(variant)
  const w = within(how)
  if (variant === 'compact') expect(w.getByTestId('points-title').textContent).toBe('How points work')
  else expect(w.queryByTestId('points-title')).toBeNull()
  expect(w.getByTestId('points-lead').textContent).toBe('Stay connected. Earn points.')
  expect(w.getAllByTestId('how-points-step').map((s) => s.getAttribute('data-step'))).toEqual(['clique', 'posts', 'consistent', 'invite'])
  expect(w.getAllByTestId('how-points-step-title').map((s) => s.textContent)).toEqual(['1. Build your Clique', '2. Keep up with their posts', '3. Stay consistent', '4. Invite friends'])
  expect(w.getAllByTestId('how-points-step-body').map((s) => s.textContent)).toEqual([
    'Add your favourite creators.',
    `Earn ${v.base} points for each qualifying post you read, watch or view.`,
    'Earn bonus points for regularly keeping up with a creator.',
    `Earn ${v.referral} points for each qualifying referral.`,
  ])
  expect(w.getAllByTestId('how-points-value').map((s) => s.textContent)).toEqual([`+${v.base}points`, 'Bonus', `+${v.referral}points`])
  expect(w.getByTestId('points-no-engagement').textContent).toBe('No need to like or comment to earn.')
  expect(w.getByTestId('points-simulated').textContent).toBe('During early access, earnings are simulated and points have no monetary value.')
  const link = w.getByRole('link', { name: 'View full Rewards Rules' })
  expect(link.getAttribute('href')).toBe('/rewards-rules')
  expect(link).toBe(w.getByTestId('points-rules-link'))
  // The detail is the Rewards Rules: nothing folded inline, no reading time in seconds.
  expect(how.querySelector('details')).toBeNull()
  expect(w.queryByTestId('points-details')).toBeNull()
  expect(how.textContent).not.toMatch(/\bseconds?\b|\b\d+ ?s\b|within 7 days/i)
}

describe('the loyalty member experience (L1 to L7)', () => {
  const PROGRESS: ConnectionProgress = {
    score: 1234, today: 12, level: 3, levelName: 'Contributor', nextLevel: 4, nextName: 'Influencer', nextThreshold: 2500, remaining: 1266, progressPct: 36,
    qualificationTarget: 2500, cliqueMultiplier: 5, cliqueMinAgeHours: 24, levels: [], thisMonth: 340, dailyLimit: 200, meetsQualificationTarget: false, unifiedEconomy: true,
    unsettled: 340, settled: 894, onHold: 0, qualified: false, qualificationState: 'not_eligible', eligibilityPaused: false,
    settledLockedCents: 0, settledUnlockedCents: 0, onHoldCents: 0,
  }
  const SCHEDULE: PointsScheduleItem[] = [
    { action: 'save', label: 'Save a post', general: 2, clique: 10, dailyLimit: 5 },
    { action: 'repost', label: 'Repost', general: 5, clique: 25, dailyLimit: 3 },
    { action: 'qualified_referral', label: 'Qualified referral', general: 20, clique: null, dailyLimit: 2 },
  ]
  /** The fake's schedule is the legacy one (not consolidated): How points work shows the server's referral value. */
  const REFERRAL_IN_FAKE = 20
  const settle = (ms = 40) =>
    act(async () => {
      await new Promise((r) => setTimeout(r, ms))
    })
  const AWARD = (over: Partial<LoyaltyAward> = {}): LoyaltyAward => ({
    post: 'p001', status: 'issued', recorded: true, awarded: true, pending: false, base: 4, bonus: 0, total: 4, pendingPoints: 0, reason: null,
    explanationKey: 'earned_base_points', explanation: 'You earned Connection Points for this post.', boost: null, progress: null,
    review: { status: 'none', dueAt: null }, nextSlotAt: null, configApproved: false, replayed: false, ...over,
  })
  const SUMMARY = (over: Partial<LoyaltySummary> = {}): LoyaltySummary => ({
    points: { available: 40, pending: 4, base: 32, bonus: 8 }, rewardsPaused: false, earningStatus: 'earning',
    earningStatusExplanation: 'You are earning points by keeping up with your Clique.', earningStatusReviewBy: null,
    configVersion: 'loyalty-eb2', configApproved: false, creators: [], ...over,
  })
  const today = new Date().toISOString()
  const ENTRY = (id: number, over: Partial<PointsActivityEntry>): PointsActivityEntry => ({
    source: 'clique_loyalty', id, at: today, award: id, component: 'base', kind: 'award', state: 'issued', points: 4, post: null, creator: 'c1', creatorUsername: 'creator_1',
    ruleVersion: 'loyalty-eb2', fundingClass: 'simulated', financialEligibility: 'none', countsInBalance: true, explanationKey: 'earned_base_points',
    explanation: 'You earned Connection Points for this post.', triggeredByPost: null, ...over,
  })
  const ACTIVITY: PointsActivityEntry[] = [
    ENTRY(3, { state: 'pending_review', countsInBalance: false, explanationKey: 'points_pending_review' }),
    ENTRY(2, { component: 'bonus', points: 10, explanationKey: 'weekly_points_boost', explanation: 'Points boost: you kept up with creator_1 last week' }),
    ENTRY(1, {}),
  ]
  const BALANCE: PointsBalance = { balance: 1256, pending: 4, redeemable: false, sources: [], lifetime: null, periodEligible: null, simulatedEarningsCents: null, supporterQualificationRetired: false }

  /** Fakes the loyalty and reading functions: the post page's reading session qualifies at its first report. */
  function loyal(f: ReturnType<typeof fakeApi>, features: Partial<Features>, award: (post: string) => LoyaltyAward | null = (post) => AWARD({ post })) {
    f.gam.progress = PROGRESS
    f.gam.schedule = SCHEDULE
    f.onb.features = { ...f.onb.features, ...features }
    const calls: string[] = []
    const on = () => f.onb.features?.cliqueLoyalty === true
    let balance = BALANCE
    f.api.loyaltySummary = async () => (on() ? SUMMARY() : null)
    f.api.pointsBalance = async () => (on() ? balance : null)
    f.api.pointsActivity = async () => (on() ? ACTIVITY : null)
    f.api.loyaltyAward = async (post) => {
      calls.push(`award:${post}`)
      const a = on() ? award(post) : null
      if (a?.awarded) balance = { ...balance, balance: balance.balance + a.total }
      return a
    }
    const state = (qualified: boolean): ReadingState => ({ session: 's1', status: qualified ? 'qualified' : 'recording', qualified, visibleMs: qualified ? 6000 : 0, requiredMs: 6000, replayed: false })
    const reading = () => f.onb.features?.readingSessions === true
    f.api.readingSessionStart = async (post) => {
      calls.push(`start:${post}`)
      return reading()
        ? { eligible: true, state: state(false), format: 'text', rules: { maxSessionMs: 1800000, reportEveryMs: 1000, visibleShare: 0.6, viewportShare: 0.6, interactionWindowMs: 30000, maxIntervals: 50, minStretchMs: 0, scrollSettleShare: 0.25 } }
        : null
    }
    f.api.readingSessionReport = async () => (calls.push('report'), reading() ? state(true) : null)
    f.api.readingSessionEnd = async () => (calls.push('end'), reading() ? state(true) : null)
    return calls
  }
  const ON = { cliqueLoyalty: true, readingSessions: true, legacyContentRetired: true }

  const CONSOLIDATED: PointsBalance = { ...BALANCE, lifetime: 2480, periodEligible: 312, simulatedEarningsCents: 1875, supporterQualificationRetired: true }

  it('consolidated balance fields stay hidden until rewards_consolidated is on, then lifetime, this month and simulated earnings are told apart', async () => {
    const f = fakeApi()
    loyal(f, ON)
    f.api.pointsBalance = async () => CONSOLIDATED
    renderApp('/app/split', f.api)
    const hero = await screen.findByTestId('split-points-hero')
    await waitFor(() => expect(hero.getAttribute('data-loyalty')).toBe('true'))
    await settle()
    // Off: the server already sends the new fields, the member sees exactly today's balance.
    expect(within(hero).getByRole('heading', { level: 2 }).textContent).toBe('Connection Points')
    expect(hero.textContent).toMatch(/1,256/)
    for (const id of ['split-hero-period', 'split-hero-simulated', 'split-loyalty-lifetime', 'split-loyalty-cutoff']) expect(within(hero).queryByTestId(id)).toBeNull()
    cleanup()
    f.onb.features = { ...f.onb.features, rewardsConsolidated: true }
    renderApp('/app/split', f.api)
    const on = await screen.findByTestId('split-points-hero')
    await waitFor(() => expect(within(on).getByTestId('split-hero-period')).toBeTruthy())
    expect(on.textContent).toMatch(/2,480/)
    expect(within(on).getByTestId('split-loyalty-lifetime').textContent).toBe('Lifetime total. It never resets, and settlement never reduces it.')
    expect(within(on).getByTestId('split-hero-period').textContent).toBe("counting toward this month's simulated pool312")
    expect(within(on).getByTestId('split-hero-simulated').textContent).toBe('simulated earnings, not money, not redeemable$18.75')
    expect(within(on).getByTestId('split-loyalty-cutoff').textContent).toMatch(/^Points confirmed by midnight on the 1st, Toronto time, count toward that month\. The month’s simulated settlement may be calculated a few days later/)
    cleanup()
    renderApp('/app', f.api)
    const chip = await screen.findByTestId('score-chip')
    await waitFor(() => expect(within(chip).getByTestId('loyalty-balance').getAttribute('data-value')).toBe('2480'))
    fireEvent.click(chip)
    const sheet = within(await screen.findByRole('dialog', { name: 'Connection Points' }))
    expect(sheet.getByTestId('loyalty-sheet-balance').textContent).toBe('Lifetime total2,480')
    expect(sheet.getByTestId('loyalty-sheet-period').textContent).toBe("Counting toward this month's simulated pool312")
    expect(sheet.getByTestId('loyalty-sheet-simulated').textContent).toBe('Simulated earnings, not money$18.75')
    expect(sheet.getByTestId('loyalty-sheet-simulated-note').textContent).toMatch(/not money.*can't be redeemed/)
  })

  it('consolidated with clique_loyalty: the 2,500 supporter route is retired too (its code stays inactive)', async () => {
    const f = fakeApi()
    loyal(f, { ...ON, rewardsConsolidated: true })
    f.api.pointsBalance = async () => CONSOLIDATED
    renderApp('/app/split', f.api)
    await screen.findByTestId('split-points-hero')
    await waitFor(() => expect(screen.getByTestId('split-supporter-retired')).toBeTruthy())
    expect(screen.queryByTestId('unified-qualification')).toBeNull()
    expect(screen.queryByTestId('split-unified')).toBeNull()
    expect(screen.queryByTestId('unified-locked')).toBeNull()
    expect(document.body.textContent).not.toMatch(/of 2,500|to qualify as a supporter|Locked until you qualify/)
  })

  it('on: the Home chip shows the one Connection Points balance, Simulated, today and the pending points apart (L3, L7)', async () => {
    const f = fakeApi()
    loyal(f, ON)
    f.follows.add(f.key('me', 'c1'))
    f.seedPost('c1', 'First')
    renderApp('/app', f.api)
    const chip = await screen.findByTestId('score-chip')
    await waitFor(() => expect(chip.getAttribute('data-loyalty')).toBe('true'))
    expect(within(chip).getByText('Connection Points')).toBeTruthy()
    expect(within(chip).getByTestId('loyalty-simulated').textContent).toBe('Simulated')
    // At 360px the label and the chip don't fit on one line: the chip wraps below; the label is never cut ("CONNECTION POIN…").
    const label = within(chip).getByTestId('loyalty-label')
    expect(label.textContent).toBe('Connection Points')
    for (const c of ['truncate', 'text-ellipsis', 'whitespace-nowrap', 'overflow-hidden']) expect(label.classList.contains(c), c).toBe(false)
    const labelRow = within(chip).getByTestId('loyalty-label-row')
    expect(labelRow.classList.contains('flex-wrap')).toBe(true)
    expect(labelRow.classList.contains('whitespace-nowrap')).toBe(false)
    await waitFor(() => expect(within(chip).getByTestId('loyalty-balance').textContent).toBe('1,256'))
    // Today: the server's entries of today that count in the balance (4 base + 10 Points boost; the pending one is apart).
    expect(within(chip).getByTestId('loyalty-today').textContent).toContain('+14')
    // PTS-1: confirmed points only; nothing pending is said on the chip.
    expect(within(chip).queryByTestId('loyalty-pending')).toBeNull()
    expect(chip.textContent).not.toMatch(/pending/i)
    expect(within(chip).queryByTestId('loyalty-earning-status')).toBeNull()
    // No level, no score label, no seam to a level.
    expect(within(chip).queryByTestId('connection-level')).toBeNull()
    expect(within(chip).queryByTestId('connection-score')).toBeNull()
    expect(chip.textContent).not.toMatch(/Connection Score|Level|a day|limit/)
    fireEvent.click(chip)
    const sheet = await screen.findByTestId('connection-card-body')
    // D3: the compact four steps with their own heading and the Rewards Rules link; no rule terms in the sheet.
    expectHowPointsWork(sheet, 'compact', { base: 4, referral: REFERRAL_IN_FAKE })
    expect(sheet.textContent).not.toMatch(/eligib|canonical|config|emergency|cooldown/i)
    expect(within(sheet).queryByTestId('loyalty-sheet-pending')).toBeNull()
    expect(sheet.textContent).not.toMatch(/pending a check/i)
    expect(within(sheet).queryByTestId('connection-clique-tip')).toBeNull()
    expect(within(sheet).queryByTestId('connection-daily-limit')).toBeNull()
  })

  it('on: Help has How points work, the four D3 steps and the Rewards Rules link (no folded detail)', async () => {
    const f = fakeApi()
    loyal(f, ON)
    renderApp('/app/help', f.api)
    const help = await screen.findByTestId('help-points')
    expect(within(help).getByRole('heading', { level: 2 }).textContent).toBe('How points work')
    await waitFor(() => expectHowPointsWork(help, 'full', { base: 4, referral: REFERRAL_IN_FAKE }))
  })

  it('D3: the two values are the server’s where it sends them (base points from the loyalty configuration, the referral from the consolidated schedule)', async () => {
    const f = fakeApi()
    loyal(f, { ...ON, rewardsConsolidated: true })
    f.api.loyaltySummary = async () => SUMMARY({ basePoints: 5 })
    renderApp('/app/help', f.api)
    const help = await screen.findByTestId('help-points')
    await waitFor(() => expectHowPointsWork(help, 'full', { base: 5, referral: 10 }))
  })

  it('D3: no member-facing points copy states a reading time in seconds', () => {
    const lines = [...HOW_POINTS_WORK.map((s) => `${s.title} ${s.body}`), ...TOUR_STEPS.map((s) => s.body({ legacyRetired: true, progress: PROGRESS, schedule: SCHEDULE } as unknown as TourFigures))]
    for (const l of lines) expect(l).not.toMatch(/\bseconds?\b|\b\d+ ?s\b/i)
  })

  it('L7: a paused earning status shows on the chip and in the My Split hero', async () => {
    const f = fakeApi()
    loyal(f, ON)
    f.api.loyaltySummary = async () => SUMMARY({ earningStatus: 'earning_paused', earningStatusExplanation: 'Earning is paused for now. Points you already have are safe, and nothing is waiting to be added later.' })
    renderApp('/app', f.api)
    const chip = await screen.findByTestId('score-chip')
    await waitFor(() => expect(within(chip).getByTestId('loyalty-earning-status').textContent).toBe('Earning paused'))
    cleanup()
    renderApp('/app/split', f.api)
    const hero = await screen.findByTestId('split-points-hero')
    await waitFor(() => expect(hero.getAttribute('data-loyalty')).toBe('true'))
    expect(within(hero).getByTestId('split-loyalty-status').textContent).toBe('Earning paused')
    expect(within(hero).getByTestId('split-loyalty-status-line').textContent).toContain('Points you already have are safe')
    expect(within(hero).queryByTestId('split-loyalty-pending')).toBeNull()
  })

  it('on: My Split shows the 10a hero, R11 How it works and Recent activity with Points boosts apart (L3, L4)', async () => {
    const f = fakeApi()
    loyal(f, ON)
    renderApp('/app/split', f.api)
    const hero = await screen.findByTestId('split-points-hero')
    await waitFor(() => expect(hero.getAttribute('data-loyalty')).toBe('true'))
    expect(within(hero).getByTestId('split-connection-total').getAttribute('data-value')).toBe('1256')
    expect(within(hero).getByTestId('split-loyalty-simulated').textContent).toBe('Simulated')
    expect(within(hero).getByTestId('split-loyalty-pilot').textContent).toBe(
      "Points are part of the Splitpost pilot. They are simulated, have no cash value and can't be redeemed yet.",
    )
    expect(hero.textContent).not.toMatch(/Connection Score|\$/)
    const how = screen.getByTestId('split-how-points')
    expect(how.id).toBe('how-points-work')
    expect(within(how).getByRole('heading', { level: 2 }).textContent).toBe('How points work')
    // D3: the four steps in full, the Rewards Rules always visible; the detail is behind that link, not folded here.
    await waitFor(() => expectHowPointsWork(how, 'full', { base: 4, referral: REFERRAL_IN_FAKE }))
    const entries = within(screen.getByTestId('split-activity-section')).getAllByTestId('loyalty-activity-entry')
    expect(entries.map((e) => e.getAttribute('data-kind'))).toEqual(['base', 'boost', 'base'])
    // PTS-1: the review is shown in the activity history, plainly, never as "pending a check".
    expect(entries[0].textContent).toContain('Under review · not in your balance yet')
    expect(entries[0].textContent).not.toMatch(/pending a check/i)
    expect(entries[1].textContent).toContain('Points boost: you kept up with creator_1 last week')
    expect(entries[1].textContent).toContain('+10')
    expect(screen.queryByTestId('points-history')).toBeNull()
    // L4: no "daily limits apply" anywhere on My Split once the legacy rules are over.
    for (const d of screen.getByTestId('split-more').querySelectorAll('details')) d.open = true
    expect(screen.getByTestId('split-more').parentElement!.textContent).not.toMatch(/daily limits apply|within your daily limits|Clique ×|At most \d+/i)
  })

  it('L1, L2: a qualified reading of a Clique post asks for its award: +N in the toast, the card and this session (09a)', async () => {
    const f = fakeApi()
    const calls = loyal(f, ON)
    f.follows.add(f.key('me', 'c1'))
    f.clique.add(f.key('me', 'c1'))
    const id = f.seedPost('c1', 'Slow Sunday, last frames on a roll')
    renderApp(`/app/post/${id}`, f.api)
    const toast = await screen.findByTestId('recognition', {}, { timeout: 8000 })
    expect(calls).toContain(`start:${id}`)
    expect(calls).toContain(`award:${id}`)
    expect(toast.textContent).toContain('+4 Connection Points')
    expect(toast.textContent).toContain('For keeping up with Creator · confirmed')
    const line = await screen.findByTestId('loyalty-card-line')
    expect(line.getAttribute('data-tone')).toBe('confirmed')
    expect(line.textContent).toBe('+4 points · confirmed')
    // Asked once per post per visit, however many reports follow.
    await settle(1500)
    expect(calls.filter((c) => c === `award:${id}`)).toHaveLength(1)
  }, 15000)

  it('SP-PRODUCT-007B-C (Porcelain, design_v2): the loyalty line is quiet (no filled ground) and sits below the action row, never between the caption and the actions', async () => {
    const f = fakeApi()
    const calls = loyal(f, { ...ON, designV2: true })
    f.follows.add(f.key('me', 'c1'))
    f.clique.add(f.key('me', 'c1'))
    const id = f.seedPost('c1', 'Slow Sunday, last frames on a roll')
    renderApp(`/app/post/${id}`, f.api)
    const line = await screen.findByTestId('loyalty-card-line', {}, { timeout: 8000 })
    expect(line.getAttribute('data-tone')).toBe('confirmed')
    expect(line.textContent).toBe('+4 points · confirmed')
    expect(line.getAttribute('data-subtle')).toBe('true')
    expect(line.getAttribute('role')).toBe('status')
    expect(line.className).not.toMatch(/\bbg-/)
    expect(line.className).toMatch(/\btext-sp-secondary-text\b/)
    const article = line.closest('article')!
    const actions = within(article).getByTestId('post-actions')
    const caption = within(article).getByTestId('post-caption')
    const follows = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    expect(follows(caption, actions)).toBe(true)
    expect(follows(actions, line)).toBe(true)
    expect(actions.contains(line)).toBe(false)
    // Exactly one line, and the award asked once, as before.
    expect(screen.getAllByTestId('loyalty-card-line')).toHaveLength(1)
    await settle(1500)
    expect(calls.filter((c) => c === `award:${id}`)).toHaveLength(1)
  }, 15000)

  it('L2: the server issues the award inside the qualification, so it answers replayed; this visit qualified it, so it is said as new', async () => {
    const f = fakeApi()
    const calls = loyal(f, ON, (post) => AWARD({ post, replayed: true }))
    f.clique.add(f.key('me', 'c1'))
    const id = f.seedPost('c1', 'Light on the harbour, early')
    renderApp(`/app/post/${id}`, f.api)
    const toast = await screen.findByTestId('recognition', {}, { timeout: 8000 })
    expect(calls).toContain(`award:${id}`)
    expect(toast.textContent).toContain('+4 Connection Points')
    expect((await screen.findByTestId('loyalty-card-line')).getAttribute('data-tone')).toBe('confirmed')
  }, 15000)

  it('L2: a read that qualified elsewhere (already_qualified) is not said again as new', async () => {
    const f = fakeApi()
    const calls = loyal(f, ON, (post) => AWARD({ post, replayed: true }))
    const done = (): ReadingState => ({ session: 's1', status: 'already_qualified', qualified: true, visibleMs: 6000, requiredMs: 6000, replayed: false })
    f.api.readingSessionReport = async () => (calls.push('report'), done())
    f.api.readingSessionEnd = async () => (calls.push('end'), done())
    f.clique.add(f.key('me', 'c1'))
    const id = f.seedPost('c1', 'Light on the harbour, opened on a second device')
    renderApp(`/app/post/${id}`, f.api)
    const line = await screen.findByTestId('loyalty-card-line', {}, { timeout: 8000 })
    expect(calls).toContain(`award:${id}`)
    expect(line.getAttribute('data-tone')).toBe('confirmed')
    await settle(300)
    expect(screen.queryByTestId('recognition')).toBeNull()
  }, 15000)

  it('L2 (PTS-1): an award under review is never added and says nothing on the card or in a toast; why no points (already earned) is on the card only', async () => {
    const f = fakeApi()
    const held = loyal(f, ON, (post) => AWARD({ post, status: 'pending_review', awarded: false, pending: true, total: 0, pendingPoints: 4, explanationKey: 'points_pending_review' }))
    f.clique.add(f.key('me', 'c1'))
    const id = f.seedPost('c1', 'Notes from a rainy reading week')
    renderApp(`/app/post/${id}`, f.api)
    await waitFor(() => expect(held).toContain(`award:${id}`), { timeout: 8000 })
    await new Promise((r) => setTimeout(r, 300))
    expect(screen.queryByTestId('recognition')).toBeNull()
    expect(screen.queryByTestId('loyalty-card-line')).toBeNull()
    expect(document.body.textContent).not.toMatch(/pending a check/i)
    expect(screen.queryByTestId('points-session')).toBeNull()
    cleanup()
    const g = fakeApi()
    const calls = loyal(g, ON, (post) => AWARD({ post, status: 'not_awarded', awarded: false, total: 0, base: 0, explanationKey: 'already_earned_for_this_post', explanation: 'You have already earned points for this post.' }))
    g.clique.add(g.key('me', 'c1'))
    const again = g.seedPost('c1', 'Slow Sunday (opened again)')
    renderApp(`/app/post/${again}`, g.api)
    const why = await screen.findByTestId('loyalty-card-line', {}, { timeout: 8000 })
    expect(calls).toContain(`award:${again}`)
    expect(why.getAttribute('data-tone')).toBe('none')
    expect(why.textContent).toBe('Already earned')
    expect(screen.queryByTestId('recognition')).toBeNull()
  }, 20000)

  it('off (member Production today): no reading session, no award, the Connection Score chip, levels and legacy rules exactly as before', async () => {
    const f = fakeApi()
    const calls = loyal(f, {})
    f.clique.add(f.key('me', 'c1'))
    const id = f.seedPost('c1', 'Read me')
    renderApp(`/app/post/${id}`, f.api)
    await screen.findByTestId('post')
    await settle(2500)
    expect(calls).toEqual([])
    expect(screen.queryByTestId('loyalty-card-line')).toBeNull()
    cleanup()
    renderApp('/app', f.api)
    const chip = await screen.findByTestId('score-chip')
    expect(chip.getAttribute('data-loyalty')).toBeNull()
    expect(within(chip).getByTestId('connection-score').textContent).toBe('1,234')
    expect(within(chip).getByTestId('connection-level').textContent).toContain('Contributor')
    fireEvent.click(chip)
    const sheet = await screen.findByTestId('connection-card-body')
    expect(within(sheet).getByTestId('connection-clique-tip').textContent).toBe('Clique ×5 after 24 hours.')
    expect(within(sheet).getByTestId('connection-daily-limit').textContent).toBe('At most 200 Connection Points a day in all.')
    expect(within(sheet).queryByTestId('how-points-work')).toBeNull()
    cleanup()
    renderApp('/app/split', f.api)
    const hero = await screen.findByTestId('split-points-hero')
    await settle()
    expect(hero.getAttribute('data-loyalty')).toBeNull()
    expect(screen.queryByTestId('split-how-points')).toBeNull()
    expect(screen.queryByTestId('loyalty-activity')).toBeNull()
    expect(screen.queryByTestId('loyalty-activity-empty')).toBeNull()
  })

  it('off after on (legacy content retired, clique_loyalty off again): no balance, no award, no reading; the legacy items stay retired', async () => {
    const f = fakeApi()
    const calls = loyal(f, { cliqueLoyalty: false, readingSessions: false, legacyContentRetired: true })
    f.clique.add(f.key('me', 'c1'))
    const id = f.seedPost('c1', 'Read me')
    renderApp(`/app/post/${id}`, f.api)
    await screen.findByTestId('post')
    await settle(2500)
    expect(calls).toEqual([])
    expect(screen.queryByTestId('loyalty-card-line')).toBeNull()
    expect(screen.queryByTestId('potential-points')).toBeNull()
    cleanup()
    renderApp('/app', f.api)
    const chip = await screen.findByTestId('score-chip')
    await settle()
    // The Production-compatible chip (the legacy score), with no legacy limit or multiplier.
    expect(chip.getAttribute('data-loyalty')).toBeNull()
    expect(within(chip).getByTestId('connection-score').textContent).toBe('1,234')
    fireEvent.click(chip)
    const sheet = await screen.findByTestId('connection-card-body')
    expect(within(sheet).queryByTestId('connection-clique-tip')).toBeNull()
    expect(within(sheet).queryByTestId('connection-daily-limit')).toBeNull()
    expect(sheet.textContent).not.toMatch(/Clique ×|after 24 hours|At most 200|a day in all/)
    cleanup()
    renderApp('/app/split', f.api)
    await screen.findByTestId('split-points-hero')
    // D3's four steps where 10a shows them, the legacy activity list (no loyalty balance to list).
    expect(await screen.findByTestId('split-how-points')).toBeTruthy()
    expect(screen.queryByTestId('loyalty-activity')).toBeNull()
    for (const d of screen.getByTestId('split-more').querySelectorAll('details')) d.open = true
    expect(screen.getByTestId('split-more').parentElement!.textContent).not.toMatch(/daily limits apply|within your daily limits/i)
    cleanup()
    renderApp('/app/boost', f.api)
    await screen.findByTestId('boost-body')
    await settle()
    expect(screen.queryByRole('heading', { name: 'Ways to earn' })).toBeNull()
    expect(screen.getByTestId('boost-earn-loyalty').textContent).toContain('1. Build your Clique')
    expect(screen.queryByTestId('boost-clique')).toBeNull()
    expect(screen.getByTestId('boost-body').textContent).not.toMatch(/Clique: \d+×|At most \d+|a day|daily/i)
  })

  it('L4 negative: with legacy content retired, the tour says no multiplier, no daily limit and no per-action earning', async () => {
    const f = { legacyRetired: true, progress: PROGRESS, schedule: SCHEDULE } as unknown as TourFigures
    const text = TOUR_STEPS.map((s) => s.body(f)).join(' ')
    expect(text).not.toMatch(/count five times|after 24 hours|daily limit|limits apply|Saves, meaningful comments/i)
    expect(text).toContain('You can have up to 25.')
  })
})

describe('SP-ACT-001 R1.6: finishing joining (20270119000000)', () => {
  const versions = () => Object.fromEntries(APPROVED_MEMBER_POLICIES.map((p) => [p.key, p.version]))
  const CODE = '0123456789abcdef'
  beforeEach(() => window.localStorage.clear())

  it('without the function (member Production before the migration), the no-access screen is as before', async () => {
    const { api, access } = fakeApi()
    access.status = 'none'
    access.registration = 'link_required'
    renderApp('/app', api)
    expect(await screen.findByRole('heading', { name: "Your pilot access isn't active" })).toBeTruthy()
    expect(screen.getByTestId('no-pilot-access').getAttribute('data-registration')).toBe('link_required')
    expect(screen.queryByTestId('finish-joining')).toBeNull()
  })

  it('documents required since sign-up, without the function, reads as try again (never as a dead end)', async () => {
    const { api, access } = fakeApi()
    access.status = 'none'
    access.registration = 'policies_required'
    renderApp('/app', api)
    expect((await screen.findByTestId('no-pilot-access')).getAttribute('data-registration')).toBe('retry')
  })

  it.each(['full', 'paused', 'closed', 'referrer_limit', 'retry'] as const)('a %s claim keeps the no-access screen (nothing to finish)', async (registration) => {
    const { api, access, joining } = fakeApi()
    access.status = 'none'
    access.registration = registration
    joining.status = { required: null, adultAttested: true, member: false }
    renderApp('/app', api)
    expect((await screen.findByTestId('no-pilot-access')).getAttribute('data-registration')).toBe(registration)
  })

  it('an account with no link enters a code, confirms 18+, accepts the current documents and is in', async () => {
    const { api, access, joining } = fakeApi()
    access.status = 'none'
    access.registration = 'link_required'
    joining.status = { required: versions(), adultAttested: false, member: false }
    renderApp('/app', api)
    const box = await screen.findByTestId('finish-joining')
    fireEvent.click(within(box).getByRole('button', { name: 'Finish joining' }))
    expect(await within(box).findByText('Enter the invitation or referral code from your link, or open the link again.')).toBeTruthy()
    fireEvent.change(within(box).getByLabelText('Invitation or referral code'), { target: { value: `https://splitpost.example/register/${CODE.toUpperCase()}` } })
    fireEvent.click(within(box).getByRole('button', { name: 'Finish joining' }))
    expect(await within(box).findByText('Please confirm that you are at least 18 years old and have reached the age of majority where you live.')).toBeTruthy()
    fireEvent.click(within(box).getByTestId('finish-joining-adult'))
    fireEvent.click(within(box).getByRole('button', { name: 'Finish joining' }))
    expect(await within(box).findByText('Please confirm that you have read and agree to the documents.')).toBeTruthy()
    expect(joining.calls).toHaveLength(0)
    fireEvent.click(within(box).getByTestId('finish-joining-accept'))
    fireEvent.click(within(box).getByRole('button', { name: 'Finish joining' }))
    await waitFor(() => expect(screen.queryByTestId('finish-joining')).toBeNull())
    expect(joining.calls).toEqual([{ code: CODE, adult: true, policyWording: 'joining-v1', versions: versions() }])
  })

  it('documents required since sign-up: no 18+ question for an account that confirmed it, and no documents sent when none are required', async () => {
    const { api, access, joining } = fakeApi()
    access.status = 'none'
    access.registration = 'invalid'
    joining.status = { required: null, adultAttested: true, member: false }
    joining.outcome = 'full'
    renderApp('/app', api)
    const box = await screen.findByTestId('finish-joining')
    expect(within(box).queryByTestId('finish-joining-adult')).toBeNull()
    expect(within(box).queryByTestId('finish-joining-accept')).toBeNull()
    fireEvent.change(within(box).getByLabelText('Invitation or referral code'), { target: { value: CODE } })
    fireEvent.click(within(box).getByRole('button', { name: 'Finish joining' }))
    // The claim's refusal, in the members area's words; the member stays on the step.
    expect(await within(box).findByText('The pilot is full for now. Please try again later, or join the waitlist.')).toBeTruthy()
    expect(joining.calls).toEqual([{ code: CODE, adult: true, policyWording: 'joining-v1', versions: null }])
  })

  it('required versions this app does not publish: no form, a reload message', async () => {
    const { api, access, joining } = fakeApi()
    access.status = 'none'
    access.registration = 'policies_required'
    joining.status = { required: { ...versions(), terms: '9.9-interim' }, adultAttested: true, member: false }
    renderApp('/app', api)
    const box = await screen.findByTestId('finish-joining')
    expect(within(box).getByText(/documents are being updated/)).toBeTruthy()
    expect(within(box).queryByRole('button', { name: 'Finish joining' })).toBeNull()
  })

  it('R1.9 an earlier version still required is offered (kept in the app) and exactly it is sent', async () => {
    const { api, access, joining } = fakeApi()
    access.status = 'none'
    access.registration = 'policies_required'
    const required = { ...versions(), privacy: '1.1-interim' }
    joining.status = { required, adultAttested: true, member: false }
    renderApp('/app', api)
    const box = await screen.findByTestId('finish-joining')
    expect(within(box).getByRole('link', { name: 'Member Privacy Notice' }).getAttribute('href')).toBe('/member-privacy/1.1-interim')
    expect(within(box).getByRole('link', { name: 'Terms of Service' }).getAttribute('href')).toBe('/terms')
    fireEvent.change(within(box).getByLabelText('Invitation or referral code'), { target: { value: CODE } })
    fireEvent.click(within(box).getByTestId('finish-joining-accept'))
    fireEvent.click(within(box).getByRole('button', { name: 'Finish joining' }))
    await waitFor(() => expect(screen.queryByTestId('finish-joining')).toBeNull())
    expect(joining.calls).toEqual([{ code: CODE, adult: true, policyWording: 'joining-v1', versions: required }])
  })

  it('R1.9 the requirement moves while finishing joining: the new versions are shown, unaccepted', async () => {
    const { api, access, joining } = fakeApi()
    access.status = 'none'
    access.registration = 'policies_required'
    joining.status = { required: { ...versions(), privacy: '1.1-interim' }, adultAttested: true, member: false }
    const finish = api.finishJoining.bind(api)
    let first = true
    api.finishJoining = async (input) => {
      if (first) {
        first = false
        joining.status = { required: versions(), adultAttested: true, member: false }
        throw new AppApiError('versions_changed')
      }
      return finish(input)
    }
    renderApp('/app', api)
    const box = await screen.findByTestId('finish-joining')
    fireEvent.change(within(box).getByLabelText('Invitation or referral code'), { target: { value: CODE } })
    fireEvent.click(within(box).getByTestId('finish-joining-accept'))
    fireEvent.click(within(box).getByRole('button', { name: 'Finish joining' }))
    // The step is drawn again with the new versions (a fresh box).
    expect(await screen.findByText(POLICY_UPDATED_MESSAGE)).toBeTruthy()
    const again = screen.getByTestId('finish-joining')
    expect(within(again).getByRole('link', { name: 'Member Privacy Notice' }).getAttribute('href')).toBe('/member-privacy')
    expect((within(again).getByTestId('finish-joining-accept') as HTMLInputElement).checked).toBe(false)
    fireEvent.click(within(again).getByTestId('finish-joining-accept'))
    fireEvent.click(within(again).getByRole('button', { name: 'Finish joining' }))
    await waitFor(() => expect(screen.queryByTestId('finish-joining')).toBeNull())
    expect(joining.calls).toEqual([{ code: CODE, adult: true, policyWording: 'joining-v1', versions: versions() }])
  })

  it('documents that changed while the page was open say so', async () => {
    const { api, access, joining } = fakeApi()
    access.status = 'none'
    access.registration = 'policies_required'
    joining.status = { required: versions(), adultAttested: true, member: false }
    joining.fail = 'versions_changed'
    renderApp('/app', api)
    const box = await screen.findByTestId('finish-joining')
    fireEvent.change(within(box).getByLabelText('Invitation or referral code'), { target: { value: CODE } })
    fireEvent.click(within(box).getByTestId('finish-joining-accept'))
    fireEvent.click(within(box).getByRole('button', { name: 'Finish joining' }))
    expect(await within(box).findByText("Splitpost's documents were just updated. Reload the page to see the current versions.")).toBeTruthy()
  })

  it('reads a code from a pasted link or the code alone', () => {
    expect(joiningCode(` https://x.example/register/${CODE.toUpperCase()}/ `)).toBe(CODE)
    expect(joiningCode(CODE)).toBe(CODE)
    expect(joiningCode('   ')).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// SP-UX-002 v1.3 S2 (post and views), behind ux13_post_layout. Off: the card
// as it always was (every test above runs with the switch absent). On: media,
// then caption, then the public topic tags; the eye in the media's bottom-left
// corner (the text panel's for text posts); Share and Save stay in the bar.

describe('SP-UX-002 v1.3 S2: post and views (ux13_post_layout)', () => {
  const settle = () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 40))
    })
  const TAGS = [
    { id: 'top.recipes', label: 'Home cooking & recipes', interest: 'int.food', interestLabel: 'Food & cooking' },
    { id: 'top.african', label: 'African cuisine', interest: 'int.food', interestLabel: 'Food & cooking' },
  ]
  const before = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
  function setup(on: boolean | undefined) {
    const f = fakeApi()
    f.follows.add(f.key('me', 'c1'))
    const photo = f.seedPost('c1', 'Sunday jollof')
    f.posts.find((p) => p.id === photo)!.media = { kind: 'photo', width: 1600, height: 1200, description: 'A pot of jollof' }
    const text = f.seedPost('c1', 'Three things I wish I knew')
    const mine = f.seedPost('me', 'My own photo')
    f.posts.find((p) => p.id === mine)!.media = { kind: 'photo', width: 1600, height: 1200, description: 'My photo' }
    const mineText = f.seedPost('me', 'My own words')
    f.ux.viewerCounts = { [photo]: 1248, [text]: 48, [mine]: 1240, [mineText]: 4 }
    if (on !== undefined) f.onb.features = { ...f.onb.features, ux13PostLayout: on }
    const topicCalls: string[][] = []
    f.api.postTopics = async (ids) => {
      topicCalls.push(ids)
      return Object.fromEntries(ids.map((id) => [id, TAGS]))
    }
    return { f, photo, text, mine, mineText, topicCalls }
  }
  const card = (t: string) => screen.getAllByTestId('post').find((p) => p.textContent?.includes(t))!

  for (const on of [undefined, false] as const) {
    it(`switch ${on === undefined ? 'absent' : 'off'}: the card is unchanged (caption above the media, the eye in the bar, no tags, no tag read)`, async () => {
      const { f, topicCalls } = setup(on)
      renderApp('/app', f.api)
      await screen.findByText('Three things I wish I knew')
      await settle()
      const c = card('Sunday jollof')
      const eye = await within(c).findByTestId('post-views')
      expect(within(c).getByTestId('post-actions').contains(eye)).toBe(true)
      expect(eye.getAttribute('data-placement')).toBeNull()
      expect(before(within(c).getByText('Sunday jollof'), within(c).getByTestId('post-photo'))).toBe(true)
      expect(screen.queryByTestId('post-tags')).toBeNull()
      expect(screen.queryByTestId('media-overlay')).toBeNull()
      expect(screen.queryByTestId('post-text-panel')).toBeNull()
      expect(topicCalls).toEqual([])
    })
  }

  it('switch on: media, then caption, then tags, then the bar; the eye on the media bottom left; Share and Save in the bar; one tag read for the page', async () => {
    const { f, photo, text, topicCalls } = setup(true)
    renderApp('/app', f.api)
    await screen.findByText('Three things I wish I knew')
    await settle()
    const c = card('Sunday jollof')
    const media = within(c).getByTestId('post-photo')
    const caption = within(c).getByTestId('post-caption')
    const tags = await within(c).findByTestId('post-tags')
    const bar = within(c).getByTestId('post-actions')
    expect(caption.textContent).toBe('Sunday jollof')
    expect(before(media, caption) && before(caption, tags) && before(tags, bar)).toBe(true)
    // The eye: inside the picture's frame, bottom-left, a plain label on someone else's post; never in the bar.
    const eye = within(c).getByTestId('post-views')
    expect(media.contains(eye)).toBe(true)
    expect(eye.getAttribute('data-placement')).toBe('media')
    expect(eye.tagName).toBe('SPAN')
    expect(eye.getAttribute('title')).toBe('1,248 viewers')
    const overlay = within(media).getByTestId('media-overlay')
    expect(overlay.className).toMatch(/\bleft-2\.5\b/)
    expect(overlay.className).toMatch(/\bbottom-2\.5\b/)
    expect(within(bar).queryByTestId('post-views')).toBeNull()
    // Share and Save stay where they are: in the bar, never on the media.
    expect(within(bar).getByTestId('share-action')).toBeTruthy()
    expect(within(bar).getByTestId('save-button')).toBeTruthy()
    expect(within(media).queryByTestId('share-action')).toBeNull()
    expect(within(media).queryByTestId('save-button')).toBeNull()
    // Tags: the creator's order, each a link to its topic page.
    const links = within(tags).getAllByRole('link')
    expect(links.map((l) => l.textContent)).toEqual(['Home cooking & recipes', 'African cuisine'])
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/app/topics/int.food/top.recipes', '/app/topics/int.food/top.african'])
    // A text post: the eye at the bottom of its text panel.
    const t = card('Three things I wish I knew')
    const panel = within(t).getByTestId('post-text-panel')
    expect(within(panel).getByTestId('post-views').getAttribute('data-placement')).toBe('panel')
    expect(before(panel, within(t).getByTestId('post-tags'))).toBe(true)
    // One batched read for every card on screen.
    expect(topicCalls.length).toBe(1)
    expect([...topicCalls[0]].sort()).toEqual([photo, text].sort())
  })

  // FA-05 (founder acceptance, Dec 10, 2026): an approved requirement, AC-4.2-1. Every full-sized post surface
  // renders the photo or video above the caption, then the tags, then the bar; a post without words shows no
  // caption at all; a text post is unchanged.
  describe('FA-05: media before the caption on every full-sized post surface', () => {
    function media(f: ReturnType<typeof fakeApi>) {
      const video = f.seedPost('c1', 'Matchday warm-up')
      f.posts.find((p) => p.id === video)!.media = { kind: 'video', width: 1280, height: 720, description: null, durationMs: 20000, poster: true }
      const bare = f.seedPost('c1', '')
      f.posts.find((p) => p.id === bare)!.media = { kind: 'photo', width: 1600, height: 1200, description: 'A sunset' }
      return { video, bare }
    }
    const order = (c: HTMLElement, kind: 'photo' | 'video') => {
      const m = within(c).getByTestId(kind === 'photo' ? 'post-photo' : 'post-video')
      const caption = within(c).getByTestId('post-caption')
      const bar = within(c).getByTestId('post-actions')
      return before(m, caption) && before(caption, bar)
    }
    const byMedia = (testId: string) => screen.getAllByTestId('post').filter((p) => within(p).queryByTestId(testId))

    it('Home: photo and video above their captions; media-only shows no caption; the text post unchanged', async () => {
      const { f } = setup(true)
      media(f)
      renderApp('/app', f.api)
      await screen.findByText('Matchday warm-up')
      await settle()
      expect(order(card('Sunday jollof'), 'photo')).toBe(true)
      expect(order(card('Matchday warm-up'), 'video')).toBe(true)
      const bare = byMedia('post-photo').find((p) => !p.textContent?.includes('Sunday jollof'))!
      expect(within(bare).queryByTestId('post-caption')).toBeNull()
      const t = card('Three things I wish I knew')
      expect(within(t).queryByTestId('post-photo')).toBeNull()
      expect(within(within(t).getByTestId('post-text-panel')).getByTestId('post-caption').textContent).toBe('Three things I wish I knew')
    })

    it('the post page, Saved and the Reposts tab: media above the caption', async () => {
      const { f, photo } = setup(true)
      const { video } = media(f)
      renderApp(`/app/post/${video}`, f.api)
      await screen.findByText('Matchday warm-up')
      await settle()
      expect(order(card('Matchday warm-up'), 'video')).toBe(true)
      cleanup()
      f.saves.set(f.key('me', photo), Date.now())
      f.saves.set(f.key('me', video), Date.now() - 1000)
      renderApp('/app/saved', f.api)
      await screen.findByText('Matchday warm-up')
      await settle()
      expect(order(card('Sunday jollof'), 'photo')).toBe(true)
      expect(order(card('Matchday warm-up'), 'video')).toBe(true)
      cleanup()
      const theirs = (await f.api.memberPosts('c1')).filter((p) => p.id === photo || p.id === video)
      f.api.memberShares = async (memberId: string, before?: PostCursor) => (memberId === 'me' && !before ? theirs.map((p) => ({ ...p, activityAt: new Date().toISOString() })) : [])
      renderApp('/app/profile?tab=reposts', f.api)
      await screen.findByText('Matchday warm-up')
      await settle()
      expect(order(card('Sunday jollof'), 'photo')).toBe(true)
      expect(order(card('Matchday warm-up'), 'video')).toBe(true)
    })

    it('your own profile: your photo above its caption', async () => {
      const { f } = setup(true)
      renderApp('/app/profile', f.api)
      await screen.findByText('My own photo')
      await settle()
      expect(order(card('My own photo'), 'photo')).toBe(true)
    })

    it('one failed read of the switches does not pin the earlier layout: it is read again and the media moves above the caption', async () => {
      const { f } = setup(true)
      const real = f.api.features.bind(f.api)
      let calls = 0
      f.api.features = async () => {
        calls++
        if (calls === 1) throw new Error('canceling statement due to statement timeout')
        return real()
      }
      renderApp('/app', f.api)
      await screen.findByText('Three things I wish I knew')
      await waitFor(() => expect(order(card('Sunday jollof'), 'photo')).toBe(true), { timeout: 3000 })
      expect(calls).toBeGreaterThanOrEqual(2)
    })
  })

  it('switch on: a tag opens its topic route, and the app does not break before the topic pages exist', async () => {
    const { f } = setup(true)
    renderApp('/app', f.api)
    await screen.findByText('Three things I wish I knew')
    const tags = await within(card('Sunday jollof')).findByTestId('post-tags')
    fireEvent.click(within(tags).getByRole('link', { name: 'African cuisine' }))
    expect(await screen.findByText("This page isn't available")).toBeTruthy()
  })

  it('switch off: on your own post the eye is still the link straight to Post insights (no sheet)', async () => {
    const { f, mine, mineText } = setup(false)
    renderApp('/app/profile', f.api)
    await screen.findByText('My own words')
    await settle()
    const own = await within(card('My own photo')).findByRole('link', { name: '1.2k viewers, see Post insights' })
    expect(own.getAttribute('href')).toBe(`/app/post/${mine}/insights`)
    expect(own.getAttribute('data-testid')).toBe('post-views')
    const quiet = within(card('My own words')).getByRole('link', { name: 'Post insights: how this post is doing' })
    expect(quiet.getAttribute('href')).toBe(`/app/post/${mineText}/insights`)
    fireEvent.click(own)
    expect(screen.queryByTestId('views-sheet')).toBeNull()
    await waitFor(() => expect(screen.queryByTestId('post-photo')).toBeNull())
  })

  it('switch on (journey 10): on your own post the eye opens "Views on your post", which explains the public count; Open Insights goes on to Post insights', async () => {
    const { f, mine } = setup(true)
    renderApp('/app/profile', f.api)
    await screen.findByText('My own words')
    await settle()
    const media = within(card('My own photo')).getByTestId('post-photo')
    const eye = await within(media).findByRole('button', { name: '1,240 viewers, what this number means' })
    expect(eye.getAttribute('data-testid')).toBe('post-views')
    expect(eye.getAttribute('data-placement')).toBe('media')
    expect(eye.getAttribute('aria-haspopup')).toBe('dialog')
    expect(within(media).queryByRole('link')).toBeNull()
    expect(within(card('My own photo')).getByTestId('post-actions').querySelector('[data-testid="post-views"]')).toBeNull()
    expect(screen.queryByTestId('views-sheet')).toBeNull()
    eye.focus()
    fireEvent.click(eye)
    const sheet = await screen.findByRole('dialog', { name: 'Views on your post' })
    expect(sheet.contains(document.activeElement)).toBe(true)
    expect(sheet.getAttribute('data-testid')).toBe('views-sheet')
    expect(within(sheet).getByRole('heading', { name: 'Views on your post' })).toBeTruthy()
    expect(within(sheet).getByTestId('views-sheet-count').textContent).toBe('1,240 viewers')
    expect(within(sheet).getByTestId('views-explained').textContent).toBe(
      "Everyone sees this number. It counts each member once, and never shows who viewed." +
        "Qualified views, the ones that can earn Connection Points, are counted separately under stricter rules. They aren't shown here.",
    )
    // Escape closes it, and focus goes back to the eye.
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByTestId('views-sheet')).toBeNull()
    expect(document.activeElement).toBe(eye)
    // The close button too.
    fireEvent.click(eye)
    fireEvent.click(within(await screen.findByTestId('views-sheet')).getByRole('button', { name: 'Close' }))
    expect(screen.queryByTestId('views-sheet')).toBeNull()
    // Open Insights goes to Post insights.
    fireEvent.click(eye)
    const open = within(await screen.findByTestId('views-sheet')).getByRole('link', { name: 'Open Insights' })
    expect(open.getAttribute('href')).toBe(`/app/post/${mine}/insights`)
    fireEvent.click(open)
    await waitFor(() => expect(screen.queryByTestId('post-photo')).toBeNull())
    expect(screen.queryByTestId('views-sheet')).toBeNull()
  })

  it('switch on (journey 10): under 5 viewers the sheet says so and never shows a number', async () => {
    const { f } = setup(true)
    renderApp('/app/profile', f.api)
    await screen.findByText('My own words')
    await settle()
    const panel = within(card('My own words')).getByTestId('post-text-panel')
    const eye = within(panel).getByRole('button', { name: 'Views on your post: what this number means' })
    expect(eye.getAttribute('data-placement')).toBe('panel')
    expect(eye.textContent).toBe('')
    fireEvent.click(eye)
    const sheet = await screen.findByTestId('views-sheet')
    expect(within(sheet).getByTestId('views-sheet-count').textContent).toBe('Fewer than 5 viewers so far')
    expect(sheet.textContent).not.toMatch(/\b0\b|\b4\b/)
    expect(within(sheet).getByTestId('views-explained')).toBeTruthy()
    expect(within(sheet).getByRole('link', { name: 'Open Insights' })).toBeTruthy()
  })

  it("switch on (journey 10): another member's post keeps the plain label (no button, no sheet)", async () => {
    const { f } = setup(true)
    renderApp('/app', f.api)
    await screen.findByText('Three things I wish I knew')
    await settle()
    const eye = await within(card('Sunday jollof')).findByTestId('post-views')
    expect(eye.tagName).toBe('SPAN')
    fireEvent.click(eye)
    expect(screen.queryByTestId('views-sheet')).toBeNull()
  })

  it('preview size: one link opens the post; the eye on the media bottom left as a plain label; the first tag', async () => {
    const { f, photo } = setup(true)
    const post: Post = {
      id: photo,
      author: { id: 'c1', username: 'creator_1', displayName: 'Creator 1' },
      body: 'Sunday jollof',
      createdAt: new Date().toISOString(),
      likeCount: 0,
      commentCount: 0,
      likedByMe: false,
      authorInMyClique: false,
      isMine: false,
      media: { kind: 'photo', width: 1600, height: 1200, description: null },
    } as Post
    render(
      <AuthProvider client={fakeAuthClient()}>
        <MemoryRouter initialEntries={['/app/preview']}>
          <Routes>
            <Route path="app" element={<MemberArea api={f.api} />}>
              <Route path="preview" element={<PostItem post={post} size="preview" />} />
              <Route path="post/:id" element={<PostPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </AuthProvider>,
    )
    const preview = await screen.findByTestId('post-preview')
    const eye = await within(preview).findByTestId('post-views')
    expect(within(preview).getByTestId('preview-media').contains(eye)).toBe(true)
    expect(eye.tagName).toBe('SPAN')
    expect(eye.getAttribute('data-placement')).toBe('preview')
    expect(await within(preview).findByText('Home cooking & recipes')).toBeTruthy()
    expect(within(preview).queryByTestId('post-actions')).toBeNull()
    const links = within(preview).getAllByRole('link')
    expect(links).toHaveLength(1)
    expect(links[0].getAttribute('href')).toBe(`/app/post/${photo}`)
  })
})

// SP-PRODUCT-003 v3.1 Package A: My Split as three tabs while my_split_tabs is on; exactly as before while off.
describe('Package A: My Split tabs', () => {
  const earningRules = async () => ({
    rewardsPaused: false,
    cliqueLoyalty: true,
    loyalty: null,
    reading: null,
    referralPoints: 10,
    contentAdSplit: { creatorPct: 40, poolPct: 20, splitpostPct: 40 },
  })

  it('with the switch off, My Split has no tabs and never reads the earning rules', async () => {
    const fake = fakeApi()
    const read = vi.fn(earningRules)
    fake.api.earningRules = read
    renderApp('/app/split', fake.api)
    expect(await screen.findByRole('heading', { name: 'How My Split works' })).toBeTruthy()
    expect(screen.queryByTestId('split-tabs')).toBeNull()
    expect(screen.queryByRole('tablist')).toBeNull()
    expect(read).not.toHaveBeenCalled()
  })

  it('with the switch on: Overview, How to Earn and History, moved between with a click or the arrow keys', async () => {
    const fake = fakeApi()
    // A schedule that still says +20 for a referral, and someone referred, so the referral card shows its rule.
    fake.gam.schedule = [{ action: 'qualified_referral', label: 'Qualified referral', general: 20, clique: null, dailyLimit: 2 }]
    fake.gam.referrals = { registered: 1, emailVerified: 1, pendingQualification: 0, qualifiedPendingReview: 0, pointsAwarded: 1, rejected: 0 }
    fake.onb.features = { ...fake.onb.features, mySplitTabs: true }
    fake.api.earningRules = vi.fn(earningRules)
    renderApp('/app/split', fake.api)
    const tabs = await screen.findByTestId('split-tabs')
    expect(within(tabs).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Overview', 'How to Earn', 'History'])
    expect(tabs.getAttribute('data-tab')).toBe('overview')
    expect(screen.getByTestId('split-tab-overview')).toBeTruthy()
    expect(screen.queryByTestId('split-tab-earn')).toBeNull()
    fireEvent.click(screen.getByTestId('split-tab-button-earn'))
    expect(screen.getByTestId('split-tab-button-earn').getAttribute('aria-selected')).toBe('true')
    const earn = screen.getByTestId('split-tab-earn')
    expect(await within(earn).findByTestId('split-earn')).toBeTruthy()
    expect(within(earn).getAllByTestId('split-earn-rule').map((r) => r.getAttribute('data-rule'))).toEqual(['referrals', 'creators'])
    // Before the handover the referral rule and the card both show the schedule's value (what the award gives then).
    expect(within(earn).getAllByTestId('split-earn-rule').find((r) => r.getAttribute('data-rule') === 'referrals')!.textContent).toContain('earns 20 points')
    expect((await within(earn).findByTestId('referral-rule')).textContent).toContain('(+20 Connection Points)')
    fireEvent.keyDown(screen.getByRole('tablist'), { key: 'ArrowRight' })
    expect(tabs.getAttribute('data-tab')).toBe('history')
    expect(screen.getByTestId('split-tab-history')).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('tablist'), { key: 'ArrowRight' })
    expect(tabs.getAttribute('data-tab')).toBe('overview')
  })

  it('once rewards are consolidated, How to Earn and the referral card both show the 10 the award writes', async () => {
    const fake = fakeApi()
    fake.onb.features = { ...fake.onb.features, mySplitTabs: true, legacyContentRetired: true, rewardsConsolidated: true }
    fake.gam.schedule = [{ action: 'qualified_referral', label: 'Qualified referral', general: 20, clique: null, dailyLimit: 2 }]
    fake.gam.referrals = { registered: 1, emailVerified: 1, pendingQualification: 0, qualifiedPendingReview: 0, pointsAwarded: 1, rejected: 0 }
    fake.api.earningRules = vi.fn(async () => ({ ...(await earningRules()), referralPoints: 10 }))
    renderApp('/app/split#earn', fake.api)
    const earn = await screen.findByTestId('split-tab-earn')
    const ruleItem = (await within(earn).findAllByTestId('split-earn-rule')).find((r) => r.getAttribute('data-rule') === 'referrals')!
    expect(ruleItem.textContent).toContain('earns 10 points')
    expect((await within(earn).findByTestId('referral-rule')).textContent).toMatch(/each qualified referral earns 10 Connection Points/)
    expect(earn.textContent).not.toMatch(/\b20 (Connection )?points/i)
  })

  it('an old section link opens the tab that holds it', async () => {
    const fake = fakeApi()
    fake.onb.features = { ...fake.onb.features, mySplitTabs: true }
    fake.api.earningRules = vi.fn(earningRules)
    renderApp('/app/split#referrals', fake.api)
    expect((await screen.findByTestId('split-tabs')).getAttribute('data-tab')).toBe('earn')
    cleanup()
    renderApp('/app/split#activity', fake.api)
    expect((await screen.findByTestId('split-tabs')).getAttribute('data-tab')).toBe('history')
  })
})

// ---------------------------------------------------------------------------
// SP-PRODUCT-004A refined minimalist feed (founder decision, Dec 16, 2026; the locked 004A visual baseline). With
// design_v2 a post in a list sits flat on the page ground between fine dividers, its photo or video presented as on
// Production; React to this is a full-width 44px cobalt pill directly beneath the action row. Regression tests for the
// two Staging defects: the topic chip on an immersive video read ~1.6:1 in light mode, and media bled 2px past each
// side of a 390px phone (the page 394px wide).

describe('SP-PRODUCT-004A refined minimalist feed (Dec 16 founder decision)', () => {
  const TAGS = [{ id: 'top.recipes', label: 'Home cooking & recipes', interest: 'int.food', interestLabel: 'Food & cooking' }]
  const settle = () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 40))
    })
  function setup() {
    const f = fakeApi('me', { photos: true, video: true })
    f.follows.add(f.key('me', 'c1'))
    const text = f.seedPost('c1', 'A plain thought')
    const photo = f.seedPost('c1', 'Sunday jollof')
    f.posts.find((p) => p.id === photo)!.media = { kind: 'photo', width: 1600, height: 1200, description: 'A pot of jollof' }
    const video = f.seedPost('c1', 'Market morning')
    f.posts.find((p) => p.id === video)!.media = { kind: 'video', width: 1280, height: 720, description: null, durationMs: 6000, poster: true }
    f.onb.features = { ...f.onb.features, ux13PostLayout: true }
    const features = f.api.features.bind(f.api)
    f.api.features = async () => ({ ...(await features())!, designV2: true, photos: true, videoPosts: true, reactions: true, reactionsAvailable: true })
    f.api.postReactions = async (ids: string[]) => Object.fromEntries(ids.map((i) => [i, { takes: 0, takeAllowed: true, reaction: null }]))
    f.api.postTopics = async (ids) => Object.fromEntries(ids.map((id) => [id, TAGS]))
    return { f, text, photo, video }
  }
  const card = (t: string) => screen.getAllByTestId('post').find((p) => p.textContent?.includes(t))!

  it('every post in the list is flat (no card, no immersive variant, no inset panel) with a fine divider below it; a short text post is a Porcelain statement', async () => {
    const { f } = setup()
    renderApp('/app', f.api)
    await screen.findByText('Market morning')
    await settle()
    for (const t of ['A plain thought', 'Sunday jollof', 'Market morning']) {
      const article = card(t)
      expect(article.getAttribute('data-variant'), t).toBeNull()
      const frame = article.parentElement as HTMLElement
      expect(frame.dataset.testid, t).toBe('post-flat')
      expect(frame.className, t).toMatch(/\bborder-b\b/)
      expect(frame.className, t).toMatch(/\bborder-hairline\b/)
      expect(frame.className, t).not.toMatch(/shadow|rounded-card|bg-card/)
    }
    expect(screen.queryByTestId('post-immersive')).toBeNull()
    expect(screen.queryByTestId('post-editorial')).toBeNull()
    expect(document.querySelector('[data-variant="immersive"]')).toBeNull()
    const panel = within(card('A plain thought')).getByTestId('post-text-panel')
    expect(panel.className).not.toMatch(/bg-surface-inset|rounded-media|border-card-edge/)
    // SP-PRODUCT-007B-C (Porcelain): a short text post is set as a statement in the display face (30-36px).
    const caption = within(card('A plain thought')).getByTestId('post-caption')
    expect(caption.dataset.tier).toBe('short')
    expect(caption.className).toMatch(/\bfont-display\b/)
    expect(caption.className).toContain('text-[clamp(1.875rem,')
    expect(caption.className).not.toMatch(/\btext-body\b|\bline-clamp/)
    expect(caption.textContent).toBe('A plain thought')
    // Photos and videos as on Production: rounded media, the caption below it.
    const photo = within(card('Sunday jollof')).getByTestId('post-photo')
    expect(photo.matches('.rounded-media') || photo.querySelector('.rounded-media') !== null).toBe(true)
    const v = within(card('Market morning')).getByTestId('post-video')
    expect(v.matches('.rounded-media') || v.querySelector('.rounded-media') !== null).toBe(true)
    const before = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    expect(before(photo, within(card('Sunday jollof')).getByTestId('post-caption'))).toBe(true)
  })

  it('SP-PRODUCT-006A: with design_v2 on the media always comes before the caption (ux13_post_layout off too), the time sits on the right of the byline, and a long caption folds behind Read more', async () => {
    const { f } = setup()
    f.onb.features = { ...f.onb.features, ux13PostLayout: false }
    const long = f.seedPost('c1', Array.from({ length: 12 }, (_, i) => `Line ${i + 1} of a long caption about the jollof.`).join('\n'))
    f.posts.find((p) => p.id === long)!.media = { kind: 'photo', width: 1200, height: 1200, description: null }
    // jsdom lays nothing out: a clamped caption reports more content than it shows.
    const sh = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollHeight')
    const ch = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight')
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get() { return this.classList.contains('line-clamp-6') ? ((this.textContent ?? '').includes('Line 12') ? 300 : 150) : 0 } })
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get() { return this.classList.contains('line-clamp-6') ? 150 : 0 } })
    try {
      renderApp('/app', f.api)
      await screen.findByText('Market morning')
      await settle()
      const before = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
      for (const [t, media] of [['Sunday jollof', 'post-photo'], ['Market morning', 'post-video']] as const) {
        const article = card(t)
        expect(before(within(article).getByTestId(media), within(article).getByTestId('post-caption')), t).toBe(true)
        // Avatar, name, then the time (the permalink) on the right, before the menu.
        const header = article.querySelector('header')!
        expect(within(header).getByTestId('post-time').contains(within(header).getByTestId('post-permalink'))).toBe(true)
        expect(within(article).queryByTestId('caption-more'), t).toBeNull()
      }
      const article = card('Line 1 of a long caption')
      const caption = within(article).getByTestId('post-caption')
      expect(caption.className).toMatch(/\bline-clamp-6\b/)
      const more = within(article).getByRole('button', { name: 'Read more' })
      expect(more.getAttribute('aria-expanded')).toBe('false')
      expect(more.getAttribute('aria-controls')).toBe(caption.id)
      fireEvent.click(more)
      expect(caption.className).not.toMatch(/\bline-clamp-6\b/)
      expect(within(article).getByRole('button', { name: 'Show less' }).getAttribute('aria-expanded')).toBe('true')
      // The whole caption is in place, links and all; nothing navigated.
      expect(caption.textContent).toContain('Line 12 of a long caption')
      expect(screen.getAllByTestId('post').length).toBeGreaterThan(1)
    } finally {
      if (sh) Object.defineProperty(HTMLElement.prototype, 'scrollHeight', sh)
      if (ch) Object.defineProperty(HTMLElement.prototype, 'clientHeight', ch)
    }
  })

  it('SP-PRODUCT-006A: with design_v2 off (and ux13_post_layout off) the caption keeps its place before the media and nothing folds', async () => {
    const { f } = setup()
    f.onb.features = { ...f.onb.features, ux13PostLayout: false }
    const features = f.api.features.bind(f.api)
    f.api.features = async () => ({ ...(await features())!, designV2: false })
    renderApp('/app', f.api)
    await screen.findByText('Sunday jollof')
    await settle()
    const article = card('Sunday jollof')
    const photo = within(article).getByTestId('post-photo')
    const text = within(article).getByText('Sunday jollof')
    expect((text.compareDocumentPosition(photo) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0).toBe(true)
    expect(within(article).queryByTestId('post-time')).toBeNull()
    expect(screen.queryByTestId('caption-more')).toBeNull()
  })

  describe('SP-PRODUCT-007B-C (Porcelain): text post sizes', () => {
    const MEDIUM = 'I got up early to catch the sunrise. By the time I found the right angle, the best light was gone.\n\nTomorrow I am going back to the same spot. This time, the camera stays in my bag.'
    const LONG = Array.from({ length: 6 }, (_, i) => `Paragraph ${i + 1}: my dad used to wake us up before dawn on Saturdays, pack a blanket and drive us to the lake.`).join('\n\n')
    // jsdom lays nothing out: each caption reports a line height and a height from the lines the test gives it.
    function layout(lines: (el: HTMLElement) => number) {
      const sh = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollHeight')
      const ch = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight')
      const real = window.getComputedStyle.bind(window)
      const style = vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element, pseudo?: string | null) => {
        const s = real(el, pseudo)
        if (!(el as HTMLElement).dataset?.tier) return s
        return new Proxy(s, { get: (t, k) => (k === 'lineHeight' ? '20px' : k === 'fontSize' ? '16px' : Reflect.get(t, k)) })
      })
      Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get() { return this.dataset?.tier ? lines(this) * 20 : 0 } })
      Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get() { return this.dataset?.tier ? Math.min(lines(this), this.classList.contains('line-clamp-10') ? 10 : 999) * 20 : 0 } })
      return () => {
        style.mockRestore()
        if (sh) Object.defineProperty(HTMLElement.prototype, 'scrollHeight', sh)
        if (ch) Object.defineProperty(HTMLElement.prototype, 'clientHeight', ch)
      }
    }

    it('short, medium and long text posts each get their own size; paragraphs are kept, the text is selectable, and only long prose folds behind Read more', async () => {
      const { f } = setup()
      f.seedPost('c1', MEDIUM)
      f.seedPost('c1', LONG)
      const restore = layout((el) => (el.textContent!.startsWith('Paragraph') ? 24 : 3))
      try {
        renderApp('/app', f.api)
        await screen.findByText('Market morning')
        await settle()
        const cap = (t: string) => within(card(t)).getByTestId('post-caption')
        const short = cap('A plain thought')
        const medium = cap('I got up early')
        const long = cap('Paragraph 1')
        expect([short, medium, long].map((c) => c.dataset.tier)).toEqual(['short', 'medium', 'long'])
        expect(short.className).toContain('text-[clamp(1.875rem,')
        expect(medium.className).toContain('text-[clamp(1.25rem,')
        expect(medium.className).toMatch(/\bfont-display\b/)
        expect(long.className).toContain('text-[clamp(1.0625rem,')
        expect(long.className).not.toMatch(/\bfont-display\b/)
        for (const c of [short, medium, long]) {
          expect(c.className).toMatch(/\bwhitespace-pre-wrap\b/)
          expect(c.className).toMatch(/\bselect-text\b/)
          expect(c.className).not.toMatch(/\bselect-none\b/)
        }
        // Paragraphs kept exactly as written.
        expect(medium.textContent).toBe(MEDIUM)
        expect(long.textContent).toBe(LONG)
        // Only long prose folds; short and medium never offer Read more.
        expect(within(card('A plain thought')).queryByTestId('caption-more')).toBeNull()
        expect(within(card('I got up early')).queryByTestId('caption-more')).toBeNull()
        expect(long.className).toMatch(/\bline-clamp-10\b/)
        expect(long.dataset.clamped).toBe('true')
        const posts = screen.getAllByTestId('post').length
        const more = within(card('Paragraph 1')).getByRole('button', { name: 'Read more' })
        expect(more.getAttribute('aria-expanded')).toBe('false')
        expect(more.getAttribute('aria-controls')).toBe(long.id)
        fireEvent.click(more)
        // Opened in place: the same element, the whole text, nothing navigated or added.
        expect(cap('Paragraph 1')).toBe(long)
        expect(long.className).not.toMatch(/\bline-clamp-10\b/)
        expect(long.textContent).toBe(LONG)
        expect(within(card('Paragraph 1')).getByRole('button', { name: 'Show less' }).getAttribute('aria-expanded')).toBe('true')
        expect(screen.getAllByTestId('post')).toHaveLength(posts)
        fireEvent.click(within(card('Paragraph 1')).getByRole('button', { name: 'Show less' }))
        expect(long.className).toMatch(/\bline-clamp-10\b/)
      } finally {
        restore()
      }
    })

    it('a post that wraps past its size\'s line budget (a narrow screen, text zoom) steps down a size, one at a time', async () => {
      const { f } = setup()
      f.seedPost('c1', MEDIUM)
      // Short text wrapping to 8 lines (over 6) steps to medium; the medium post wrapping to 14 lines (over 11) steps to long.
      const restore = layout((el) => (el.textContent === 'A plain thought' ? (el.dataset.tier === 'short' ? 8 : 4) : el.dataset.tier === 'medium' ? 14 : 9))
      try {
        renderApp('/app', f.api)
        await screen.findByText('Market morning')
        await settle()
        await waitFor(() => expect(within(card('A plain thought')).getByTestId('post-caption').dataset.tier).toBe('medium'))
        await waitFor(() => expect(within(card('I got up early')).getByTestId('post-caption').dataset.tier).toBe('long'))
        // Stepped to long but within the fold: no Read more.
        expect(within(card('I got up early')).queryByTestId('caption-more')).toBeNull()
      } finally {
        restore()
      }
    })

    it('on the post page a long text post is whole (never folded) and keeps its size', async () => {
      const { f } = setup()
      const id = f.seedPost('c1', LONG)
      renderApp(`/app/post/${id}`, f.api)
      const c = await screen.findByTestId('post-caption')
      expect(c.dataset.tier).toBe('long')
      expect(c.className).not.toMatch(/\bline-clamp/)
      expect(screen.queryByTestId('caption-more')).toBeNull()
    })
  })

  it('defect 1: a topic chip on a photo or video post in the list sits on the page ground with the readable chip token, never on the immersive dark media ground', async () => {
    const { f } = setup()
    renderApp('/app', f.api)
    await screen.findByText('Market morning')
    await settle()
    for (const t of ['Sunday jollof', 'Market morning']) {
      const tags = await within(card(t)).findByTestId('post-tags')
      expect(tags.closest('[data-testid="immersive-below"]'), t).toBeNull()
      expect(tags.closest('.bg-surface-media'), t).toBeNull()
      for (const chip of within(tags).getAllByTestId('post-tag')) {
        expect(chip.className).toMatch(/\bbg-sp-topic-chip\b/)
        expect(chip.className).toMatch(/\btext-sp-secondary-text\b/)
      }
    }
    expect(screen.queryByTestId('immersive-below')).toBeNull()
    // No stylesheet rule turns the chip tokens into on-media (white on dark) values for a list post any more.
    const lightCss = readFileSync(join(__dirname, 'designV2.css'), 'utf8')
    expect(lightCss).not.toMatch(/immersive/)
    // The readable chip pair: AA in light and dark.
    const darkCss = readFileSync(join(__dirname, 'designV2Dark.css'), 'utf8')
    const darkBlock = darkCss.slice(darkCss.indexOf(":root[data-design='v2'][data-theme='dark'] {"))
    const val = (src: string, n: string, d = 0): string => {
      const v = src.match(new RegExp(`--color-${n}:\\s*([^;]+);`))![1].trim().toLowerCase()
      const ref = v.match(/^var\(--color-([a-z0-9-]+)\)$/)
      return ref && d < 5 ? val(src, ref[1], d + 1) : v
    }
    for (const [mode, src] of [['light', lightCss], ['dark', darkBlock]] as const) {
      expect(refinedContrast(val(src, 'sp-secondary-text'), val(src, 'sp-topic-chip')), `${mode} topic chip`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('defect 2: no media in the list bleeds past the column (no negative-margin or bleed classes), so a 390px phone has no horizontal overflow', async () => {
    const { f } = setup()
    renderApp('/app', f.api)
    await screen.findByText('Market morning')
    await settle()
    for (const t of ['Sunday jollof', 'Market morning']) {
      const article = card(t)
      const media = within(article).queryByTestId('post-photo') ?? within(article).getByTestId('post-video')
      // From the media up to the post's frame, nothing pulls it outside the column.
      for (let el: HTMLElement | null = media; el && el !== article.parentElement!.parentElement; el = el.parentElement) {
        expect(el.className, `${t}: ${el.dataset.testid ?? el.tagName}`).not.toMatch(/(^|\s)(sm:)?-m[xlr]-/)
        expect(el.className, `${t}: ${el.dataset.testid ?? el.tagName}`).not.toMatch(/(^|\s)(w-screen|100vw)/)
      }
      // The media keeps its rounded frame (the bleed variant drops it).
      expect(media.matches('.rounded-media') || media.querySelector('.rounded-media') !== null, t).toBe(true)
    }
  })

  it('React to this: a full-width 44px bold cobalt pill with a 20px plus, directly beneath the action row on text, photo and video posts', async () => {
    const { f, text, photo, video } = setup()
    renderApp('/app', f.api)
    await screen.findByText('Market morning')
    await settle()
    for (const [t, id] of [['A plain thought', text], ['Sunday jollof', photo], ['Market morning', video]] as const) {
      const article = card(t)
      const react = await within(article).findByRole('link', { name: 'React to this' })
      expect(react.getAttribute('data-testid')).toBe('add-take')
      expect(react.getAttribute('href')).toBe(`/app/new?take=${id}`)
      for (const c of ['h-11', 'w-full', 'rounded-full', 'font-bold', 'text-on-accent', 'border-accent-edge', 'bg-accent-fill', 'hover:bg-accent-fill-hover', 'focus-visible:outline-[2.5px]', 'focus-visible:outline-offset-2', 'focus-visible:outline-accent-edge', 'mt-2'])
        expect(react.className.split(/\s+/), `${t}: ${c}`).toContain(c)
      expect(react.className).not.toMatch(/\bh-12\b|on-media/)
      const icon = react.querySelector('svg')!
      expect(icon.getAttribute('aria-hidden')).toBe('true')
      expect(icon.getAttribute('class')).toMatch(/\bsize-5\b/)
      // Directly beneath the row: the next element after Like, Comment, Repost, Share and Save, never inside it.
      const row = within(article).getByTestId('post-actions')
      expect(react.previousElementSibling).toBe(row)
      expect(row.contains(react)).toBe(false)
      expect(react.parentElement).toBe(row.parentElement)
    }
  })

  it('React to this: the pill fill is a token per mode (official cobalt in light, the approved lifted cobalt in dark), AA for its text and 3:1 against the page', () => {
    const indexCss = readFileSync(join(__dirname, '../index.css'), 'utf8')
    const lightCss = readFileSync(join(__dirname, 'designV2.css'), 'utf8')
    const darkCss = readFileSync(join(__dirname, 'designV2Dark.css'), 'utf8')
    const lightBlock = lightCss.slice(lightCss.indexOf(":root[data-design='v2'] {"))
    const darkBlock = darkCss.slice(darkCss.indexOf(":root[data-design='v2'][data-theme='dark'] {"))
    const v = (src: string, n: string) => src.match(new RegExp(`--color-${n}:\\s*(#[0-9a-f]{6});`, 'i'))![1].toLowerCase()
    // Utilities (bg-accent-fill, hover:bg-accent-fill-hover) exist in the token system.
    expect(indexCss).toMatch(/--color-accent-fill:/)
    expect(indexCss).toMatch(/--color-accent-fill-hover:/)
    // SP-PRODUCT-007 Porcelain: cobalt #2447a6 with its pressed #1b3784 in light; a lifted cobalt with the #8fa8ec edge on midnight.
    expect(v(lightBlock, 'accent-fill')).toBe('#2447a6')
    expect(v(lightBlock, 'accent-fill-hover')).toBe('#1b3784')
    expect(v(lightBlock, 'accent-edge')).toBe('#2447a6')
    expect(v(darkBlock, 'accent-fill')).toBe('#4166d0')
    expect(v(darkBlock, 'accent-fill-hover')).toBe('#3a5cc4')
    expect(v(darkBlock, 'accent-edge')).toBe('#8fa8ec')
    for (const [mode, block] of [['light', lightBlock], ['dark', darkBlock]] as const) {
      for (const fill of ['accent-fill', 'accent-fill-hover'])
        expect(refinedContrast('#ffffff', v(block, fill)), `${mode} white on ${fill}`).toBeGreaterThanOrEqual(4.5)
      expect(refinedContrast(v(block, 'accent-edge'), v(block, 'surface-page')), `${mode} pill edge and focus ring on the page`).toBeGreaterThanOrEqual(3)
      expect(refinedContrast(v(block, 'accent-fill'), v(block, 'surface-page')), `${mode} pill on the page`).toBeGreaterThanOrEqual(3)
    }
  })
})

function refinedContrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

// Premium redesign, PR A (design_v3, Dec 24, 2026): the shell, Home, cards and top comments with the switch on; the
// switch off (or absent) leaves the app exactly as before, which every other test in this file keeps checking.
describe('design_v3 (premium redesign, PR A)', () => {
  const settle = () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 60))
    })
  function setup(on: boolean) {
    const f = fakeApi('me', { photos: true, video: true })
    for (const c of ['c1', 'c2', 'c3', 'c4']) {
      f.follows.add(f.key('me', c))
      f.clique.add(f.key('me', c))
    }
    const orig = f.seedPost('c4', 'The bay at dawn', 1)
    f.posts.find((p) => p.id === orig)!.media = {
      kind: 'photo',
      width: 1600,
      height: 1200,
      description: 'The bay',
    }
    const r1 = f.seedPost('c1', 'Reaction one', 2)
    const r2 = f.seedPost('c2', 'Reaction two', 3)
    const photo = f.seedPost('c3', 'Sunday jollof', 4)
    f.posts.find((p) => p.id === photo)!.media = {
      kind: 'photo',
      width: 1600,
      height: 1200,
      description: 'A pot of jollof',
    }
    for (const r of [r1, r2])
      f.posts.find((p) => p.id === r)!.media = {
        kind: 'video',
        width: 720,
        height: 1280,
        description: null,
        durationMs: 24000,
        poster: true,
      }
    const levels = [
      { level: 1, name: 'Member', threshold: 0 },
      { level: 2, name: 'Connector', threshold: 100 },
      { level: 3, name: 'Contributor', threshold: 500 },
    ]
    f.gam.progress = {
      score: 240,
      today: 12,
      level: 2,
      levelName: 'Connector',
      nextLevel: 3,
      nextName: 'Contributor',
      nextThreshold: 500,
      remaining: 260,
      progressPct: 35,
      qualificationTarget: 2500,
      cliqueMultiplier: 5,
      levels,
      thisMonth: 0,
      dailyLimit: 0,
      meetsQualificationTarget: false,
      unifiedEconomy: false,
      unsettled: 0,
      settled: 0,
      onHold: 0,
      qualified: false,
      qualificationState: null,
      eligibilityPaused: false,
      settledLockedCents: 0,
      settledUnlockedCents: 0,
      onHoldCents: 0,
    }
    const features = f.api.features.bind(f.api)
    f.api.features = async () => ({
      ...(await features())!,
      designV2: on,
      designV3: on,
      photos: true,
      videoPosts: true,
      reactions: true,
      reactionsAvailable: true,
    })
    const author = { id: 'c4', username: 'creator4', displayName: 'Creator 4' }
    const original = {
      id: orig,
      author,
      body: 'The bay at dawn',
      createdAt: new Date().toISOString(),
      media: {
        kind: 'photo' as const,
        width: 1600,
        height: 1200,
        description: 'The bay',
      },
    }
    f.api.postReactions = async (ids: string[]) =>
      Object.fromEntries(
        ids.map((i) => [
          i,
          {
            takes: i === orig ? 2 : 0,
            takeAllowed: true,
            reaction:
              i === r1 || i === r2
                ? {
                    state: 'available' as const,
                    originalCreator: author,
                    original,
                  }
                : null,
          },
        ]),
      )
    return { f, orig, r1, r2, photo }
  }

  it('off: no tab bar of the new design, no Today, no capsule or rail; the header and Home are as before', async () => {
    const { f } = setup(false)
    renderApp('/app', f.api)
    await screen.findByText('Sunday jollof')
    await settle()
    expect(document.documentElement.hasAttribute('data-design-v3')).toBe(false)
    expect(screen.getByTestId('member-header').dataset.design).toBeUndefined()
    expect(screen.getByTestId('member-bar').dataset.design).toBeUndefined()
    expect(screen.getByRole('heading', { level: 1, name: 'Home' }).className).toContain('sr-only')
    for (const id of ['today-title', 'clique-capsule', 'clique-card', 'reactions-rail', 'v3-media-card', 'split-shape']) expect(screen.queryByTestId(id), id).toBeNull()
    // Both reactions are still their own cards.
    expect(screen.getByText('Reaction one')).toBeTruthy()
    expect(screen.getByText('Reaction two')).toBeTruthy()
  })

  it('on: the white header (wordmark, quiet points, bell), no Today (v8), Your Clique, the floating tab bar with the split + Create', async () => {
    const { f } = setup(true)
    renderApp('/app', f.api)
    await screen.findByText('Sunday jollof')
    await settle()
    expect(document.documentElement.getAttribute('data-design-v3')).toBe('on')
    const header = screen.getByTestId('member-header')
    expect(header.dataset.design).toBe('v3')
    expect(within(header).getByRole('link', { name: 'Splitpost home' }).textContent).toContain('splitpost')
    const points = await within(header).findByTestId('header-points')
    expect(points.dataset.design).toBe('v3')
    expect(points.getAttribute('href')).toBe('/app/split')
    expect(points.getAttribute('aria-label')).toBeTruthy()
    expect(within(header).getByTestId('header-actions').dataset.design).toBe('v3')
    // v8 (Dec 25, H1): no Today title; Home's one heading is "Home" for screen readers; the compact title in the header
    // stays decorative (and hidden by the v8 styles).
    expect(screen.queryByRole('heading', { level: 1, name: 'Today' })).toBeNull()
    expect(screen.queryByTestId('today-title')).toBeNull()
    expect(screen.getByRole('heading', { level: 1, name: 'Home' }).className).toContain('sr-only')
    expect(screen.getByTestId('header-compact-title').getAttribute('aria-hidden')).toBe('true')
    expect(header.dataset.compact).toBe('false')
    // Your Clique (v8): the section open at the top (it folds into the capsule on scroll, v8/home.test.tsx), its row
    // and Add or Manage last; the old capsule is gone.
    const card = await screen.findByTestId('clique-card')
    expect(card.dataset.design).toBe('v8')
    expect(card.dataset.folded).toBe('false')
    expect(within(card).getByRole('heading', { level: 2, name: 'Your Clique' })).toBeTruthy()
    expect(within(card).getByTestId('clique-row')).toBeTruthy()
    expect(within(card).getByTestId('clique-manage')).toBeTruthy()
    expect(screen.queryByTestId('clique-capsule')).toBeNull()
    // The tab bar: five destinations, Create is the split.
    const bar = screen.getByTestId('member-bar')
    expect(bar.dataset.design).toBe('v3')
    expect(
      within(bar)
        .getAllByRole('link')
        .map((a) => a.textContent?.trim() || a.getAttribute('title')),
    ).toEqual(['Home', 'Discover', 'Create', 'My Split', 'Profile'])
    expect(within(within(bar).getByRole('link', { name: 'Create' })).getByTestId('split-shape')).toBeTruthy()
    // No cobalt band under the header on Home.
    expect(screen.queryByTestId('header-lead')).toBeNull()
  })

  it('on: reactions from the Clique whose original is on Home fold under it as faces (no old rail, nothing repeated); a photo post keeps its actions', async () => {
    const { f, r1, r2, photo } = setup(true)
    renderApp('/app', f.api)
    await screen.findByText('Sunday jollof')
    await waitFor(() => expect(screen.getByTestId('home-feed').dataset.loaded).toBe('true'))
    await settle()
    // The original once, whoever reacted as faces under it (each opens their reaction), not repeated as cards.
    expect(screen.queryByTestId('reactions-rail')).toBeNull()
    await waitFor(() => expect(screen.getAllByTestId('post').filter((p) => p.dataset.postId === r1 || p.dataset.postId === r2)).toHaveLength(0))
    const faces = await screen.findByTestId('v8-reaction-faces')
    await waitFor(() => expect(faces.dataset.folded).toBe('2'))
    expect(
      within(faces)
        .getAllByTestId('v8-reaction-face')
        .map((a) => a.getAttribute('href'))
        .sort(),
    ).toEqual([r1, r2].map((r) => `/app/post/${r}`).sort())
    expect(within(faces).getByTestId('v8-reaction-line').textContent).toBe('Creator and Creator reacted')
    const card = screen.getAllByTestId('post').find((p) => p.dataset.postId === photo)!
    expect(card.dataset.variant).toBe('v8')
    const acts = within(card).getByTestId('post-actions')
    expect(within(acts).getByRole('button', { name: /like/i })).toBeTruthy()
    expect(within(acts).getByTestId('share-action')).toBeTruthy()
  })

  it('on: only the bell beside the points at the top, on phones too (44px); Insights and Settings are on your own profile, not on anyone else’s', async () => {
    const { f } = setup(true)
    const features = f.api.features.bind(f.api)
    f.api.features = async () => ({ ...(await features())!, activityCentre: true, activityCentreAvailable: true })
    renderApp('/app', f.api)
    await screen.findByText('Sunday jollof')
    await settle()
    const header = screen.getByTestId('member-header')
    const end = within(header).getByTestId('header-end')
    await within(end).findByTestId('header-points')
    await within(end).findByTestId('header-activity')
    expect([...end.querySelectorAll('a,button')].map((el) => el.getAttribute('data-testid'))).toEqual(['header-points', 'header-activity'])
    const bell = within(end).getByTestId('header-activity')
    expect(bell.getAttribute('href')).toMatch(/^\/app\/activity/)
    expect(bell.getAttribute('aria-label')).toBeTruthy()
    expect(bell.className).not.toMatch(/max-tab:hidden|(^|\s)hidden(\s|$)/)
    expect(bell.className.split(/\s+/)).toContain('size-11')
    cleanup()
    renderApp('/app/u/mia', f.api)
    expect((await screen.findByTestId('header-settings')).getAttribute('href')).toBe('/app/settings')
    expect(screen.getByTestId('header-settings').getAttribute('aria-label')).toBe('Settings')
    expect(screen.getByRole('link', { name: 'Insights' }).getAttribute('href')).toBe('/app/insights')
    cleanup()
    renderApp('/app/u/creator_1', f.api)
    await screen.findByRole('heading', { level: 1, name: /Creator 1/ })
    await settle()
    expect(screen.queryByTestId('header-settings')).toBeNull()
    expect(screen.queryByRole('link', { name: 'Insights' })).toBeNull()
  })

  it('on (v8): scrolled, the header lifts (is-compact) with the wordmark kept and no Today; back at the top it settles', async () => {
    const { f } = setup(true)
    renderApp('/app', f.api)
    await screen.findByText('Sunday jollof')
    await settle()
    const header = screen.getByTestId('member-header')
    expect(header.className.split(/\s+/)).toEqual(expect.arrayContaining(['sp3-header']))
    expect(header.className.split(/\s+/)).not.toContain('is-compact')
    expect(header.dataset.compact).toBe('false')
    const wordmark = within(header).getByTestId('member-wordmark')
    expect(wordmark.className).toBe('sp3-wordmark')
    expect(wordmark.textContent).toBe('splitpost')
    // The compact title is still in the header (decorative); v8 hides it, so the wordmark is the one title.
    const title = within(within(header).getByTestId('header-lead-v3')).getByTestId('header-compact-title')
    expect(title.getAttribute('aria-hidden')).toBe('true')
    const scrollTo = (y: number) =>
      act(() => {
        Object.defineProperty(window, 'scrollY', { value: y, configurable: true })
        window.dispatchEvent(new Event('scroll'))
      })
    try {
      scrollTo(400)
      await waitFor(() => expect(header.dataset.compact).toBe('true'))
      expect(header.className.split(/\s+/)).toEqual(expect.arrayContaining(['sp3-header', 'is-compact']))
      expect(within(header).getByTestId('member-wordmark').textContent).toBe('splitpost')
      scrollTo(0)
      await waitFor(() => expect(header.dataset.compact).toBe('false'))
      expect(header.className.split(/\s+/)).not.toContain('is-compact')
    } finally {
      Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
    }
  })

  it('My Split’s tab keeps the shell’s icon under design_v3 and with it off; the header has no v3 classes off', async () => {
    const { f } = setup(true)
    renderApp('/app', f.api)
    await screen.findByText('Sunday jollof')
    await settle()
    const on = within(screen.getByTestId('member-bar')).getByRole('link', { name: 'My Split' })
    expect(on.querySelector('[data-testid="tab-split-ring"]')).toBeNull()
    expect(on.querySelector('rect')).toBeTruthy()
    cleanup()
    const off = setup(false)
    renderApp('/app', off.f.api)
    await screen.findByText('Sunday jollof')
    await settle()
    const bar = screen.getByTestId('member-bar')
    expect(bar.querySelector('[data-testid="tab-split-ring"]')).toBeNull()
    const link = [...bar.querySelectorAll('a')].find((a) => a.getAttribute('href') === '/app/split')!
    expect(link.querySelector('rect')).toBeTruthy()
    const header = screen.getByTestId('member-header')
    expect(header.className).not.toMatch(/sp3-/)
    expect(header.dataset.compact).toBeUndefined()
    expect(screen.queryByTestId('member-wordmark')).toBeNull()
    expect(screen.queryByTestId('header-compact-title')).toBeNull()
  })

  it('on: a single reaction is never lost (a card, or a face under its original when the original is on Home)', async () => {
    const { f, r1, r2 } = setup(true)
    f.posts.splice(
      f.posts.findIndex((p) => p.id === r2),
      1,
    )
    renderApp('/app', f.api)
    await screen.findByText('Sunday jollof')
    await waitFor(() => expect(screen.getByTestId('home-feed').dataset.loaded).toBe('true'))
    await settle()
    expect(screen.queryByTestId('reactions-rail')).toBeNull()
    // Its original is on Home, so it is one face under it, opening the reaction's own page.
    const faces = await screen.findByTestId('v8-reaction-faces')
    await waitFor(() => expect(faces.dataset.folded).toBe('1'))
    expect(within(faces).getAllByTestId('v8-reaction-face').map((a) => a.getAttribute('data-post-id'))).toEqual([r1])
    fireEvent.click(within(faces).getByTestId('v8-reaction-face'))
    await waitFor(() => expect(screen.getAllByTestId('post').some((p) => p.dataset.postId === r1)).toBe(true))
    expect(screen.getAllByText('Reaction one').length).toBeGreaterThan(0)
  })

  // PR B (design_v3): Create, My Split and the written reaction.
  const journey = (f: ReturnType<typeof setup>['f']) => {
    const features = f.api.features.bind(f.api)
    f.api.features = async () => ({ ...(await features())!, splitJourney: true, composerV2: true })
  }

  it('PR B on: Create leads with the media (no card around it, no repeated name), the caption and topics after; Publish unchanged', async () => {
    const { f } = setup(true)
    journey(f)
    renderApp('/app/new', f.api)
    await waitFor(() => expect(screen.getByTestId('post-composer').dataset.design).toBe('v3'))
    const form = screen.getByTestId('post-composer')
    const modes = screen.queryByTestId('create-modes')
    const text = within(form).getByRole('textbox')
    if (modes) expect(modes.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(form).getByTestId('composer-publish')).toBeTruthy()
  })

  it('PR B off: Create exactly as before (no design_v3 mark)', async () => {
    const { f } = setup(false)
    journey(f)
    renderApp('/app/new', f.api)
    await screen.findByTestId('post-composer')
    await settle()
    await settle()
    expect(screen.getByTestId('post-composer').dataset.variant).toBe('simple')
    expect(screen.getByTestId('post-composer').dataset.design).toBeUndefined()
  })

  it('PR B on: My Split leads with the ring (no tick): the points that qualify inside it, the balance beneath; one History and rules row says simulated, no cash value', async () => {
    const { f } = setup(true)
    f.gam.progress = { ...f.gam.progress!, unifiedEconomy: true }
    journey(f)
    renderApp('/app/split', f.api)
    const hero = await screen.findByTestId('v3-split-hero')
    expect(within(hero).getByTestId('v3-split-ring-svg')).toBeTruthy()
    expect(hero.querySelector('.lucide-check, [data-lucide="check"]')).toBeNull()
    // The points that count toward qualifying, against their target, in the ring; the balance on its own line beneath.
    const ring = within(hero).getByTestId('v3-split-ring')
    await waitFor(() => expect(within(ring).getByTestId('v3-split-hero-status').textContent).toBe('of 2,500 to qualify'))
    expect(within(ring).queryByTestId('v3-split-balance')).toBeNull()
    expect(within(hero).getByTestId('v3-split-balance').closest('p')!.textContent).toBe('240 points in total')
    expect(within(hero).getByRole('heading', { level: 2 }).textContent).toContain('Connection Points')
    // No new claim: nothing about money, cash or earning more in the hero.
    expect(hero.textContent).not.toMatch(/\$|cash|earn|guarantee|payout|paid/i)
    // Everything else is behind one row, which says the points are simulated even while it is closed.
    const more = screen.getByTestId('v3-split-more')
    const row = within(more).getByRole('button', { name: /^History and rules/ })
    expect(row.getAttribute('aria-expanded')).toBe('false')
    expect(within(row).getByTestId('v3-split-disclaimer-simulated').textContent).toBe('Simulated points. No cash value.')
    const body = document.getElementById(row.getAttribute('aria-controls')!)!
    expect(body.hidden).toBe(true)
    fireEvent.click(row)
    expect(row.getAttribute('aria-expanded')).toBe('true')
    expect(body.hidden).toBe(false)
    expect(within(body).getByTestId('split-snapshot')).toBeTruthy()
  })

  it('PR B on: with nothing to qualify for, the ring holds the balance and what comes next is beneath it', async () => {
    const { f } = setup(true)
    journey(f)
    renderApp('/app/split', f.api)
    const hero = await screen.findByTestId('v3-split-hero')
    const ring = within(hero).getByTestId('v3-split-ring')
    await waitFor(() => expect(within(ring).getByTestId('v3-split-balance').textContent).toBe('240'))
    expect(ring.textContent).toBe('240 points in total')
    expect(hero.textContent).not.toMatch(/qualify/)
    expect(within(hero).getByTestId('v3-split-hero-status').textContent).toContain('Contributor')
  })

  it('PR B off: My Split as before, no ring hero', async () => {
    const { f } = setup(false)
    journey(f)
    renderApp('/app/split', f.api)
    await screen.findByTestId('split-journey')
    expect(screen.queryByTestId('v3-split-hero')).toBeNull()
    expect(screen.queryByTestId('split-v3')).toBeNull()
    expect(document.querySelector('.sp3-split-page')).toBeNull()
  })

  it('PR B follow-up on: every section below the ring sits in the redesign (sp3-split-page), its words as gated today', async () => {
    const { f } = setup(true)
    journey(f)
    renderApp('/app/split', f.api)
    await screen.findByTestId('v3-split-hero')
    const page = await screen.findByTestId('split-v3')
    expect(page.className).toBe('sp3-split-page')
    // The lower sections (the snapshot, Earn more points, the journey and the pilot note) are all inside it.
    for (const id of ['split-journey', 'split-snapshot']) expect(page.contains(screen.getByTestId(id)), id).toBe(true)
    const lower = ['split-earn-more', 'split-disclosure'].map((id) => screen.queryByTestId(id)).filter(Boolean) as HTMLElement[]
    expect(lower.length).toBeGreaterThan(0)
    for (const el of lower) expect(page.contains(el)).toBe(true)
    expect(screen.getByTestId('v3-split-disclaimer-simulated').textContent).toBe('Simulated points. No cash value.')
    expect(within(screen.getByTestId('split-snapshot')).getByText(/No cash value/)).toBeTruthy()
  })
})
