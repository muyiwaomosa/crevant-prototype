import type { SupabaseClient } from '@supabase/supabase-js'
import { notePolicyRefusal } from './policyRefusal'
import { forgetRegistrationCode, storedRegistrationCode } from './registration'
import { isMissingFunction } from './missingFunction'
import { isAdAddress, type TestAdCopy, type VideoAdCopy } from './testAds'
import { parseApplicationAnswers, parseRecruitment, parseWaves, type WaitlistApplicationAnswers, type WaitlistRecruitment } from './waitlistRecruitment'
import { toFounderIntelligence, type FounderIntelligence, type IntelligencePeriod } from './founderIntelligenceModel'
import { toFounderGlance, type FounderGlance } from './founderGlanceModel'
export type { FounderIntelligence, IntelligencePeriod }
// Re-exported where the member app's modules import it from; src/app/missingFunction.ts is small enough for public pages.
export { isMissingFunction }
import { createLoyaltyApi, type LoyaltyAward, type LoyaltySummary, type PointsActivityEntry, type PointsBalance } from './api/loyalty'
import { createMemberPreferencesApi, type MemberPreferencesApi } from './api/memberPreferences'
import { createUx13TopicsApi, type Ux13TopicsApi } from './api/ux13Topics'
import { createReadingApi, type ReadingInterval, type ReadingStart, type ReadingState } from './api/reading'
import {
  clearDiscoverRankingSettings,
  fetchDiscoverForYou,
  fetchDiscoverRankingSettings,
  setDiscoverRankingSettings,
  type DiscoverForYou,
  type DiscoverRankingSettings,
} from './api/discoverRanking'
import { followSourceMinimum, suppressFollowSources } from './privacyThresholds'
export * from './api/foundations'
// SP-MVP-EXT-001 stream C (LR-03 foundations): reading session calls live in their own module.
export * from './api/reading'
// SP-MVP-EXT-001 B2: creator correction proposals live in their own module.
export * from './api/labelProposals'
// SP-MVP-EXT-001 FR-01: the intentional Discover ranking's types (For you while goal_discover is on).
export type { DiscoverExplanation, DiscoverExplanationKind, DiscoverForYou, DiscoverPerspective, DiscoverRankingSettings, RankedDiscoverPost } from './api/discoverRanking'

/**
 * The members area's data layer (Release 1: the social core).
 *
 * Everything goes through the public.app_* database functions
 * (supabase/migrations/20261117000000_social_core.sql), which check who is
 * calling and enforce the rules (no self-follows, a Clique only of creators
 * you follow (no limit since 20261201000000), only your own posts and comments can be
 * deleted).
 *
 * Members see two relationships: Following (everyone they follow, unlimited)
 * and My Clique (the ones they choose; stored in social.clique_members,
 * supabase/migrations/20261120000000_inner_clique.sql). Removing someone from
 * the Clique never unfollows them; unfollowing removes them from both. The browser never reads the social tables directly. The one
 * exception is the member's own profile row, which the Phase 1A own-row
 * policies already allow.
 *
 * Pages use the AppApi interface, so tests can pass an in-memory version.
 */

export interface MemberSummary {
  id: string
  username: string
  displayName: string
}

export interface Post {
  id: string
  author: MemberSummary
  body: string
  createdAt: string
  likeCount: number
  commentCount: number
  likedByMe: boolean
  authorInMyClique: boolean
  isMine: boolean
  /** Photo and video posts (20261127000000, 20261213000000): the media's shape and description; null or absent for text posts. */
  media?: PostMedia | null
  /** Home with reposts (20261202000000): when this item reached the feed (the repost time for a repost). */
  activityAt?: string
  /** Who reposted it to this member, when it reached Home as a repost. */
  repostedBy?: MemberSummary | null
  /**
   * Home (20261231700000): up to two people the member follows who repost it,
   * earliest first, and how many of them do (the card reads "A reposted",
   * "A and B reposted" or "A and 2 others reposted").
   */
  reposters?: MemberSummary[]
  reposterCount?: number
  /** Discovery (20261203000000): why this post was suggested. */
  reason?: string
  /** Discovery and search (20261203000000): the post's topic slug, where the server gives it. */
  topic?: string
  /**
   * SP-UX-002 v1.3 S5 (20270126600000, ux13_home_suggestions): set only on a labelled Home suggestion (tier 4), never
   * on a post from someone the member follows. Its label says why; topic is what "Show fewer posts like this" snoozes
   * (null: no menu item); divider is the line above the first cold-start suggestion.
   */
  suggestion?: HomeSuggestion
}

/** Why Home suggested a post (SP-UX-002 v1.3 S5). */
export interface HomeSuggestion {
  reason: 'interest' | 'popular'
  label: string
  topic: string | null
  divider: string | null
}

/** SP-UX-002 v1.3 S5: the founder's Home recommendations status (app_founder_home_recommendations), numbers only. */
export interface HomeRecommendationsStatus {
  switchOn: boolean
  suspended: boolean
  suspension: { kind: string | null; reason: string; at: string } | null
  coverage: { status: 'ok' | 'displacement_detected'; displacements: number; measureHealthy: boolean; lastMeasured: string | null }
  lastCheck: { at: string; measureHealthy: boolean; failsafeActed: boolean; reachState: string } | null
  reach: Array<{ day: string; state: 'insufficient_data' | 'normal' | 'warning' | 'confirmed_deterioration'; activeMembers: number; decline: number | null; short: Array<{ name: string; have: number | null; need: number | null }> }>
  alerts: Array<{ kind: string; reason: string; at: string; suspended: boolean }>
  beforeAfter: { activatedAt: string | null; members: number; lower: number; higher: number }
  /** The SP-UX-002 v1.3 measures (AC-10-2), counts only; absent before they were added. */
  measures?: HomeMeasures | null
}

/**
 * SP-UX-002 v1.3 measures on the founder dashboard (AC-10-2), counts over the last `days` days, sample, synthetic,
 * test and official activity left out (AC-10-3): suggestion share of the all view of Home, topic pages opened from a
 * topic or from a post's tag, follows by source and topics per post (0 to 3).
 */
export interface HomeMeasures {
  days: number
  suggestionShare: { pages: number; relationship: number; interest: number; popular: number; share: number | null }
  topicTaps: { topic: number; tag: number }
  followsBySource: Record<string, number>
  topicsPerPost: Record<string, number>
}

/** SP-UX-002 v1.3 coverage (app_founder_home_measurement): per day and creator cohort, numbers only. */
export interface HomeMeasurementRow {
  postedOn: string
  cohort: 'new' | 'established'
  posts: number
  creators: number
  eligible: number
  served: number
  viewed: number
}

/** Connection Points (20261205000000). All values are SIMULATED during the pilot: never money. */
export interface MyPoints {
  /** Recognized contribution: counts toward recognition, never redeemable. */
  recognized: number
  /** Qualified referrals waiting for review (redeemable once approved). */
  redeemablePending: number
  /** Approved redeemable points not yet settled. */
  redeemableApproved: number
  /** Points already allocated in a simulated month close. */
  settled: number
  /** Simulated value of one approved redeemable point, in cents. */
  simulatedPointValueCents: number
  /** Simulated value of the member's approved redeemable points, in cents. */
  simulatedValueCents: number
}
export type PointsEntry = {
  id: number
  action: string
  points: number
  redeemable: boolean
  status: string
  createdAt: string
  creator: { username: string; displayName: string } | null
  postId: string | null
}
/**
 * Unified Connection and Rewards Progression (SP-GAM-002). One Connection
 * Score, six levels and one points schedule, all read from the server. Points
 * are recognition only: never money, and no value per point is shown.
 */
export type ConnectionLevel = { level: number; name: string; threshold: number }
export type ConnectionProgress = {
  score: number
  /** Points the server recorded today. */
  today: number
  level: number
  levelName: string
  /** Null at the top level. */
  nextLevel: number | null
  nextName: string | null
  nextThreshold: number | null
  remaining: number | null
  progressPct: number
  qualificationTarget: number
  cliqueMultiplier: number
  /** How long someone is in the member's Clique before the multiplier applies, when the server says (not yet a member field). */
  cliqueMinAgeHours?: number | null
  levels: ConnectionLevel[]
  /** SP-GAM-003 (20261230000000). Absent fields read as 0, false or null. */
  thisMonth: number
  /** The most Connection Points a member can earn in a day (200). 0 when unknown. */
  dailyLimit: number
  meetsQualificationTarget: boolean
  /** The one-currency economy (founder setting; off in member Production). */
  unifiedEconomy: boolean
  /** Connection Points not yet settled, settled, and on hold. */
  unsettled: number
  settled: number
  onHold: number
  qualified: boolean
  qualificationState: QualificationState | null
  eligibilityPaused: boolean
  /** Simulated settled rewards, in cents. */
  settledLockedCents: number
  settledUnlockedCents: number
  onHoldCents: number
}
export type QualificationState = 'not_eligible' | 'eligible_awaiting_review' | 'qualified' | 'not_approved'
export type AwardAction = 'like' | 'save' | 'meaningful_comment' | 'repost' | 'external_share' | 'video_completion'
export type PointsScheduleItem = { action: string; label: string; general: number; clique: number | null; dailyLimit: number | null }
export type LatestAward = { status: 'recognized' | 'pending_review' | 'held' | 'limit_reached' | 'none'; points: number; clique: boolean }
/** A qualified video completion session (docs/VIDEO-COMPLETION.md). */
export type VideoSession =
  | { eligible: true; session: string; durationMs: number; requiredMs: number; minSeconds: number }
  | { eligible: false; reason: string }
export type VideoReportStatus = 'recorded' | 'recognized' | 'pending_review' | 'limit_reached' | 'not_qualified' | 'artificial' | 'expired'
export type VideoReport = { status: VideoReportStatus; coveragePct: number; points: number; clique: boolean }
/** Another member's public progression: score and level only, never earnings or eligibility. */
export type MemberConnection = { score: number; level: number; levelName: string; nextThreshold: number | null; progressPct: number }
export type ReferralJourney = {
  registered: number
  emailVerified: number
  pendingQualification: number
  qualifiedPendingReview: number
  pointsAwarded: number
  rejected: number
}

/**
 * SP-ACT-001 R2.9 (20270123000000): who joined through the member's own referral link (display names of members the
 * member may see, newest first) and the places left on it today. Overall limits only as the state and one boolean.
 */
export type ReferralVisibility = {
  hasLink: boolean
  state: 'open' | 'paused' | 'closed' | 'full' | 'referrer_limit' | 'no_link'
  /** 0 unless open; null without a link. */
  placesLeftToday: number | null
  perLinkDaily: number
  /** Fewer places are left across Splitpost today than on the link. */
  sharedLimit: boolean
  joined: string[]
  joinedCount: number
}
const REFERRAL_VISIBILITY_STATES: ReadonlyArray<ReferralVisibility['state']> = ['open', 'paused', 'closed', 'full', 'referrer_limit', 'no_link']
export function toReferralVisibility(data: unknown): ReferralVisibility | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  const r = data as Record<string, unknown>
  const state = REFERRAL_VISIBILITY_STATES.find((s) => s === r.state)
  if (!state) return null
  const left = r.places_left_today
  return {
    hasLink: r.has_link === true,
    state,
    placesLeftToday: left === null || left === undefined ? null : Math.max(0, Number(left) || 0),
    perLinkDaily: Math.max(0, Number(r.per_link_daily ?? 0) || 0),
    sharedLimit: r.shared_limit === true,
    joined: Array.isArray(r.joined) ? r.joined.filter((n): n is string => typeof n === 'string' && n.trim() !== '') : [],
    joinedCount: Math.max(0, Number(r.joined_count ?? 0) || 0),
  }
}

export type ReferralReview = {
  awardId: number
  referrer: string | null
  referred: string | null
  firstFollow: string | null
  createdAt: string
  /** Why the automatic confirmation kept it for the founder (20270124300000); null before that migration or when it never looked. */
  reviewReasons?: string[] | null
  /** The referrer or the person who joined is the founder (founder decision D1); false before that migration. */
  founderRelated?: boolean
}
export type RewardsOverview = {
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
}

/** Card details (20261202000000), fetched for many posts at once. */
export interface PostMeta {
  topic: string | null
  topicLabel: string | null
  editedAt: string | null
  savedByMe: boolean
  repostCount: number
  repostedByMe: boolean
}
export type PostEdit = { previousBody: string; previousTopic: string | null; editedAt: string }

export type PhotoMedia = { kind: 'photo'; width: number; height: number; description: string | null }
/** Video posts (20261213000000): checked by the server, at most 1280 x 720 and five minutes; poster: whether a poster image exists. */
export type VideoMedia = { kind: 'video'; width: number; height: number; description: string | null; durationMs: number; poster: boolean }
export type PostMedia = PhotoMedia | VideoMedia
/** Short-lived signed links (30 minutes) to a video and its poster (null when it has none). */
export type VideoLinks = { src: string; poster: string | null }
/** SP-PRODUCT-004 (20270128400000): one piece of a reported sequenced take, as the report kept it. */
export type ReportTakePiece = { piece: number; placement: string; atMs: number | null; durationMs: number | null; body: string | null; video: VideoLinks | null }
/** SP-PRODUCT-004 3.3: where a piece of a sequenced take plays around the original. */
export type PiecePlacement = 'before' | 'after' | 'alongside' | 'pause'
/** A piece as published: a stored clip of the member's own, or a line of text. */
export type SequencePieceInput = { placement: PiecePlacement; at_ms?: number; upload_id?: string; text?: string }
/** A piece as read back. */
export type TakePiece = { position: number; placement: PiecePlacement; atMs: number | null; text: string | null; clip: boolean; durationMs: number | null }
/** Whether the member can post videos, may run device tests, and the limits with what they have used. */
export type VideoStatus = {
  enabled: boolean
  canTest: boolean
  maxSeconds: number
  maxBytes: number
  maxSourceBytes: number
  dailyLimit: number
  postedToday: number
  memberCapBytes: number
  memberUsedBytes: number
}
export type VideoPurpose = 'post' | 'device_test'
/** The Edge Function's answer to beginning an upload: the database's path and Storage's signed upload token for it. */
export type VideoUploadTicket = { uploadId: string; bucket: string; path: string; token: string; chunkBytes: number }
export type VideoVerified = { width: number; height: number; durationMs: number; bytes: number }
export type DeviceKind = 'iphone_safari' | 'android_chrome' | 'desktop'
export type DeviceTestResult = { device: DeviceKind; passed: boolean; notes: string | null; at: string }
export type FounderVideoStatus = {
  /** New video uploads and publishing (the video_posts switch). */
  enabled: boolean
  /** Playback of published videos, a separate switch. */
  playbackEnabled: boolean
  /** Playback links issued and the bytes behind them: an upper-bound delivery estimate. */
  delivery7d: { links: number; videoBytes: number }
  delivery30d: { links: number; videoBytes: number }
  ready: boolean
  capBytes: number | null
  usedBytes: number
  videoPosts: number
  testUploads24h: number
  latest: Partial<Record<DeviceKind, DeviceTestResult>>
  recent: DeviceTestResult[]
}
/** Signed links (valid for an hour) to a post's photo: the 800 px feed copy and the full 1600 px one. */
export type PhotoLinks = { feed: string; full: string }
/** Photo storage at a glance (moderators). */
export interface MediaStatus {
  photosEnabled: boolean
  capBytes: number | null
  usedBytes: number
  photoPosts: number
  queued: number
  oldestQueuedAt: string | null
  failing: number
  gaveUp: number
  held: number
  heldOpenOver30Days: number
  lastScheduledAt: string | null
  lastRunAt: string | null
  lastRunFailed: boolean
  egressReviewGb: number | null
  egressPauseGb: number | null
  checks: Array<{ ok: boolean; ms: number; at: string }>
}

export interface Comment {
  id: string
  postId: string
  author: MemberSummary
  body: string
  createdAt: string
  isMine: boolean
}

export interface Member extends MemberSummary {
  postCount: number
  followerCount: number
  followingCount: number
  followedByMe: boolean
  inMyClique: boolean
  isMe: boolean
  /** Relationships (20261201000000). Absent on a database without it. */
  cliqueCount?: number
  activeSupporterCount?: number
  iAmActiveSupporter?: boolean
  mutedByMe?: boolean
}

/** Where a follow started: a journey source, never a relationship stage. */
/** Where a follow started. 'suggestion': the Follow on a Home suggestion (SP-UX-002 v1.3 S5, 20270126600000). */
export type FollowSource = 'profile' | 'discover' | 'post' | 'catch_up' | 'comment' | 'search' | 'other' | 'suggestion'
/** When the Clique's creators last posted something the app shows (cliqueLatest). */
export type CliqueLatest = { at: Record<string, string> }

/**
 * A non-binding Support Intent: what a member says they would be willing to support each month. Never a payment.
 * usd_<n>: n whole dollars a month. Before Package A (20270126900000) only $3, $5 and $10; with it, any whole-dollar
 * amount from 1 to MEMBERSHIP_MAX_DOLLARS (the database's own check), offered while membership_interest is on.
 */
export type SupportChoice = 'not_sure' | `usd_${number}`
/** The wording a member agrees to when allowing public previews (recorded with their choice). */
/** The wording members see in Settings (v2: on by default, BL-006, 20261222000000). */
export const PREVIEW_WORDING_VERSION = 'previews-v3'
export const SUPPORT_CHOICES: Array<{ value: SupportChoice; label: string }> = [
  { value: 'usd_3', label: '$3 a month' },
  { value: 'usd_5', label: '$5 a month' },
  { value: 'usd_10', label: '$10 a month' },
  { value: 'not_sure', label: 'Not sure yet' },
]
/** Package A (membership_interest on): the preset monthly amounts in the Support dialog, besides a custom amount. */
export const MEMBERSHIP_PRESETS = [5, 10, 15, 25] as const
/** The highest custom whole-dollar amount (intent.support_amount, 20270126900000). */
export const MEMBERSHIP_MAX_DOLLARS = 500
/** The whole-dollar monthly amount of a choice (usd_<n>, 1 to 500), else null. */
export function supportAmount(choice: unknown): number | null {
  if (typeof choice !== 'string') return null
  const m = /^usd_([1-9][0-9]{0,2})$/.exec(choice)
  const n = m ? Number(m[1]) : NaN
  return Number.isInteger(n) && n >= 1 && n <= MEMBERSHIP_MAX_DOLLARS ? n : null
}
/** The member-facing label of a choice: "$15 a month" or "Not sure yet". */
export function supportLabel(choice: SupportChoice): string {
  const n = supportAmount(choice)
  return n === null ? 'Not sure yet' : `$${n} a month`
}

/** Someone the member follows, with the relationship stage (Following, Clique Connection, Active Supporter). */
export interface Relationship extends FollowedCreator {
  activeSupporter: boolean
  muted: boolean
  supportChoice: SupportChoice | null
  latestPostAt: string | null
}

/** The member's own audience as a creator. Aggregates only, never who. */
export interface Audience {
  followerCount: number
  cliqueCount: number
  activeSupporterCount: number
  newFollowers7d: number
  newFollowersPrev7d: number
  /** Follows in the last 28 days by where they started; never a count below followSourceMinimum. */
  followSources: Record<string, number>
  /**
   * The provisional minimum the counts were suppressed with: the database's
   * (ops.privacy_thresholds, 20270115000000) where it has one, else the app's
   * (privacyThresholds.ts).
   */
  followSourceMinimum?: number
  supportIntentCount: number
  supportByChoice: Partial<Record<SupportChoice, number>>
  posts28d: number
}

export interface DiscoverMember extends MemberSummary {
  postCount: number
  followerCount: number
  followedByMe: boolean
  inMyClique: boolean
  /** Profile details (20261123000000). Absent on a database without them. */
  details?: ProfileDetails
  /** How many of the signed-in member's interests they share. */
  sharedTopics?: number
}

/**
 * A topic Discover offers (SP-UX-003 D7, 20270118100000): a subject of the
 * active taxonomy (source 'taxonomy', id like 'int.food') or, before it or
 * while creator_profiles is off, one of the 17 legacy topics (source
 * 'legacy', id = slug). legacySlug is null for a subject with no legacy topic.
 */
export interface DiscoverTopic {
  id: string
  label: string
  legacySlug: string | null
  source: 'taxonomy' | 'legacy'
}

/** Why a person is suggested, decided on the server (never a popularity signal). */
export type PeopleReason = 'matches_interests' | 'shares_interests' | 'new_to_explore'
export const PEOPLE_REASON_TEXT: Record<PeopleReason, string> = {
  matches_interests: 'Matches your interests',
  shares_interests: 'Shares topics you’re interested in',
  new_to_explore: 'Something new to explore',
}

/**
 * A People card (20270118100000): no follower count. postingTopics are what
 * the person posts about (never their personal interests); statement is
 * their "why follow me", else their bio, else nothing.
 */
export interface DiscoverPersonCard extends MemberSummary {
  statement: string | null
  statementSource: 'follow_reason' | 'bio' | null
  postingTopics: Array<{ id: string; label: string; legacySlug: string | null }>
  reason: PeopleReason
  followedByMe: boolean
  inMyClique: boolean
}

/**
 * How a member expects to use Splitpost. DESCRIPTIVE ONLY: it grants and
 * restricts nothing (membership comes only from ops.member_access, and every
 * member can post, follow and build a Clique whatever they choose).
 */
export type Identity = 'creator' | 'fan' | 'both'
export const IDENTITIES: Identity[] = ['creator', 'fan', 'both']

/** One interest a member can choose, from the database's topic list. */
export interface Topic {
  slug: string
  label: string
}

/** Optional profile details (20261123000000_profile_details). Each may be empty. */
export interface ProfileDetails {
  identity: Identity | null
  bio: string | null
  followReason: string | null
  /** Topic slugs, at most 5, in the topic list's order. */
  topics: string[]
}

/** The member's own details, and whether they've finished first-time setup. */
export interface MyDetails extends ProfileDetails {
  onboarded: boolean
}

export interface FollowedCreator extends MemberSummary {
  followedAt: string
  inMyClique: boolean
  cliqueAddedAt: string | null
}

export interface Me {
  id: string
  username: string | null
  displayName: string | null
  complete: boolean
  followingCount: number
  followerCount: number
  cliqueCount: number
  postCount: number
}

/** A followed creator with posts the member hasn't seen (the Unseen-first strip). */
export interface UnseenCreator extends MemberSummary {
  inMyClique: boolean
  /** Capped at 10 by the server: 10 means "more than 9" (shown as 9+). */
  unseenCount: number
  latestUnseenAt: string
}

/** How a view was observed: text and images 50% visible for 2 s; video 3 s of playback or completion. */
export type ViewBasis = 'visible' | 'played'

/**
 * The signed-in account's own pilot membership (20261122000000_member_access).
 * Only 'active' may use the member app; the database enforces it for every
 * member function, so this is for explaining, not for protecting.
 */
export type AccessStatus = 'active' | 'none' | 'revoked' | 'expired' | 'attestation_required'
/**
 * preGate: true only when the database has no membership gate yet (before
 * 20261122000000 is applied), so every signed-in account is a member exactly
 * as before. Never set for any other reason.
 */
/**
 * registration (foundation v2, 20261130000000) explains a 'none' state after
 * the automatic claim through a registration link: why the account has no
 * membership yet. 'retry' means the claim itself failed; the next load tries again.
 */
export type RegistrationOutcome =
  | 'link_required'
  | 'not_confirmed'
  | 'invalid'
  | 'paused'
  | 'closed'
  | 'full'
  | 'referrer_limit'
  /** The claim was refused because documents became required after sign-up (policies_not_accepted): finish joining accepts them (20270119000000). */
  | 'policies_required'
  | 'retry'
export type AccessState = { status: AccessStatus; expiresAt: string | null; preGate?: true; registration?: RegistrationOutcome }

/** The wording version of the 18+ confirmation shown in the app and at registration. */
export const ADULT_WORDING_VERSION = 'adult-v2'

/** Where a page of posts ends: the next page starts strictly after it (20261130000000 pages on both). */
export type PostCursor = { createdAt: string; id: string }
/**
 * Home faces: everyone followed and your own posts ('all', the Clique first;
 * 'following', the same posts in time order only), or only My Clique. Before
 * 20261231700000 the server knows only 'all' and 'clique'.
 */
export type FeedFilter = 'all' | 'following' | 'clique'

/** The member's own profile row (Phase 1A own-row read), used to decide whether setup is needed. */
export type OwnProfile = { id: string; createdAt: string; username: string | null; displayName: string | null }

/**
 * Reporting and moderation (20261124000000_moderation). Reports never hide
 * anything by themselves, and no member function returns who reported.
 */
export type ReportTarget = 'post' | 'profile' | 'comment'
export type ReportReason = 'spam' | 'harassment' | 'hate' | 'sexual' | 'violence' | 'self_harm' | 'impersonation' | 'other'
export const REPORT_REASONS: Array<{ value: ReportReason; label: string }> = [
  { value: 'spam', label: 'Spam or scam' },
  { value: 'harassment', label: 'Harassment or bullying' },
  { value: 'hate', label: 'Hate or discrimination' },
  { value: 'sexual', label: 'Nudity or sexual content' },
  { value: 'violence', label: 'Violence or threats' },
  { value: 'self_harm', label: 'Self-harm' },
  { value: 'impersonation', label: 'Impersonation' },
  { value: 'other', label: 'Something else' },
]
/** Threats and self-harm are reviewed first (never around the clock). */
export const PRIORITY_REASONS: ReportReason[] = ['violence', 'self_harm']
export const reasonLabel = (r: string) => REPORT_REASONS.find((x) => x.value === r)?.label ?? r

/** Whether reporting exists on this database, and whether the member moderates. */
export type ModerationAccess = { available: boolean; moderator: boolean }
export type ReportStatus = 'open' | 'hidden' | 'dismissed' | 'restored'

export interface ModQueueItem {
  id: string
  targetType: ReportTarget
  targetId: string
  reason: ReportReason
  priority: boolean
  hasDetails: boolean
  excerpt: string
  targetUsername: string | null
  openReportsForTarget: number
  status: ReportStatus
  createdAt: string
  resolvedAt: string | null
}

export interface ModReport extends Omit<ModQueueItem, 'excerpt' | 'targetUsername' | 'hasDetails'> {
  details: string | null
  /** What was reported, as it was then (erased 90 days after resolution unless held). */
  snapshot: Record<string, string | null> | null
  dataPurged: boolean
  targetState: 'live' | 'hidden' | 'deleted_by_author' | 'gone'
  currentBody: string | null
  /** Whose content it is (governance, 20261206000000); null before it or if the account is gone. */
  targetOwnerId: string | null
}

/** Advertising (20261208000000). */
export type AdSurface = 'content' | 'feed'
export type AdMatch = 'preference' | 'context' | 'general'
export interface Ad {
  impressionId: string
  advertiser: string
  headline: string
  body: string
  ctaLabel: string
  landingUrl: string
  /** Why this ad: a commercial preference the member chose, the non-sensitive topic of the post, or not personalized. */
  match: AdMatch
  matched: string | null
  placement: AdSurface
  /** Text, image or simple video (20261209000000), served from Splitpost's own storage. */
  creativeKind: 'text' | 'image' | 'video'
  mediaUrl: string | null
  mediaAlt: string | null
  /** For a content ad: the display name of the creator whose post it is shown with. */
  shownWith: string | null
}
export type AdEventKind = 'view' | 'click' | 'play' | 'complete' | 'relevant' | 'not_relevant' | 'hidden' | 'hidden_advertiser' | 'reported'
export interface AdCategory {
  slug: string
  label: string
  chosen: boolean
  excluded: boolean
}
export interface AdExclusion {
  kind: 'campaign' | 'advertiser'
  target: string
  label: string | null
  createdAt: string
}
export interface Advertiser {
  id: string
  name: string
  website: string
  offering: string
  problem_solved: string
  desired_outcome: string
  customer_needs: string
  objective: 'awareness' | 'traffic' | 'sign_ups' | 'sales'
  conversion_action: string
  eligibility_notes: string | null
  categories: string[]
  /** The member who asked to advertise from their own account (20261211000000), if any. */
  requested_by_username?: string | null
  status: 'pending' | 'approved' | 'declined'
  review_note: string | null
}
export interface Campaign {
  id: string
  advertiser_id: string
  advertiser: string
  name: string
  status: 'draft' | 'active' | 'paused' | 'completed'
  placement: 'content' | 'feed' | 'both'
  categories: string[]
  context_topics: string[]
  allow_general: boolean
  starts_on: string
  ends_on: string
  daily_cap: number
  price_cents: number
  headline: string
  body: string
  cta_label: string
  landing_url: string
  creative_kind?: 'text' | 'image' | 'video'
  media_path?: string | null
  media_alt?: string | null
  /** Optional total number of served ads; serving stops once reached (20261231920000). */
  delivery_limit?: number | null
}
/** A campaign's delivery and status history (20261231920000), founder only. */
export interface CampaignLifecycle {
  campaign_id: string
  delivery_limit: number | null
  served: number
  events: Array<{ from: Campaign['status'] | null; to: Campaign['status']; reason: string; by: string; at: string }>
}
export interface AdsAdmin {
  advertisers: Advertiser[]
  campaigns: Campaign[]
  categories: Array<{ slug: string; label: string }>
  topics: Array<{ slug: string; label: string }>
  /** Files uploaded to the ad-creatives bucket (managed in the Supabase dashboard). */
  creatives?: Array<{ path: string; type: string | null; bytes: number | null }>
}
/** A campaign report: actual observations, aggregate only; counts under 10 come back as null. */
export interface CampaignReport {
  eligibleAudience: number | null
  served: number
  impressions: number
  clicks: number
  ctr: number | null
  reach: number | null
  relevant: number
  notRelevant: number
  hidden: number
  reported: number
  byMatch: Record<AdMatch, { impressions: number; clicks: number }>
  /** The campaign's commercial categories, in the order chosen (20261226000000). */
  categories?: Array<{ slug: string; label: string }>
  /**
   * Preference delivery split by the one category each served ad matched (20261226000000).
   * Each served ad belongs to one category, so these add up to byMatch.preference.
   * In the advertiser's own view, figures under 10 come back as null.
   */
  byCategory?: Array<{ slug: string; label: string; impressions: number | null; clicks: number | null }>
  contentImpressions: number
  feedImpressions: number
  creativeKind: 'text' | 'image' | 'video'
  videoPlays: number
  videoCompletions: number
  verifiedConversions: number
  /** Reported by the advertiser but not verified by Splitpost; null when none recorded. */
  selfReportedConversions: number | null
  advertiserSatisfaction: number | null
  simulatedRevenueCents: number
  /** The advertiser's own view withholds feedback counts under 10 (20261211000000). */
  feedbackWithheld?: boolean
  /** The advertiser's own view: which counts are withheld because they are under 10 (20261214000000), e.g. 'clicks' or 'by_match.preference.impressions'. */
  withheld?: string[]
}

/** Intelligence (20261210000000). Aggregates only; every figure says whether it is actual or simulated. */
export interface CreatorInsights {
  days: number
  /**
   * Since 20270124100000 the server suppresses small counts of people as the app shows them: reached, returning and
   * the connections are null from 1 to people_minimum - 1 ("Fewer than 5"); absent before that migration.
   */
  people_minimum?: number
  /** Since 20270124100000: the minimum the server folded sources with (ops.follow_source_minimum). */
  follow_source_minimum?: number
  attention: {
    followers: number
    new_followers: number
    new_followers_before: number
    sources: Record<string, number>
    reached: number | null
    posts: number
    top_posts: Array<{ id: string; excerpt: string; topic: string | null; views: number; comments: number; saves: number; reposts: number; shares: number }>
  }
  retention: {
    followers: number
    active_supporters: number
    clique: number
    returning: number | null
    connections_this_week: number | null
    connections_last_week: number | null
  }
  money: {
    actual_income_cents: number
    simulated_by_month: Array<{ month: string; creator_cents: number }>
    ads_with_your_posts: Array<{ advertiser: string; campaign: string; impressions: number; clicks: number; posts: number }>
  }
}
export interface ContributionInsights {
  connections_this_week: number
  connections_last_week: number
  referrals: { joined: number; waiting_review: number; approved: number; not_approved: number }
  opportunities: Array<{ post_id: string; creator: string; username: string; excerpt: string }>
}
export type MetricKind = 'actual' | 'simulated' | 'test' | 'hypothesis'

/** Unified onboarding (20261211000000). */
export type CreatorSetup = { postingTopics: string[]; posts: number; followers: number; joinedThroughMyLink: number }
/**
 * Creator post labels (Wave 2, 20270117000000): a post's subject (one of the
 * 22 taxonomy subjects), up to two more specific topics beneath it and what
 * the post mainly does. Optional, set only by the author, never a guess.
 */
export type PostLabels = { subject: string | null; topics: string[]; purpose: string | null }
export type LabelSubject = { id: string; label: string; legacySlug: string | null; sensitivity: string | null }
export type LabelTopic = { id: string; label: string; subject: string; sensitivity: string | null }
export type LabelPurpose = { id: string; label: string; description: string | null }
/** What a creator can choose from; `suggested` comes only from their own registration choices and is never preselected. */
export type PostLabelOptions = {
  subjects: LabelSubject[]
  topics: LabelTopic[]
  purposes: LabelPurpose[]
  suggested: { subjects: string[]; topics: string[]; purposes: string[] }
}
export const NO_LABELS: PostLabels = { subject: null, topics: [], purpose: null }
/** The most topics a post can carry: 3 while ux13_three_topics is on (SP-UX-002 v1.3 S4), else 2 as before. */
export const MAX_POST_TOPICS = 3
export const LEGACY_MAX_POST_TOPICS = 2
export function postTopicLimit(threeTopics: boolean | undefined): number {
  return threeTopics === true ? MAX_POST_TOPICS : LEGACY_MAX_POST_TOPICS
}
export type Inviter = { id: string; username: string; displayName: string; following: boolean; postingTopics: string[] }
export type InvitationLink = {
  code: string
  creatorUsername: string | null
  cohort: string
  uses: number
  maxUses: number | null
  expiresAt: string | null
  revokedAt: string | null
  createdAt: string
  registered: number
}
export type RegistrationSettings = {
  paused: boolean
  totalCap: number
  dailyCap: number
  perReferrerDailyCap: number
  registeredTotal: number
  registeredToday: number
  externalAccessApproved: boolean
  updatedAt: string | null
}
export type AdObjective = 'awareness' | 'traffic' | 'sign_ups' | 'sales'
export type AdvertisingRequest = {
  name: string
  website: string
  offering: string
  problemSolved: string
  desiredOutcome: string
  customerNeeds: string
  objective: AdObjective
  conversionAction: string
  eligibilityNotes?: string
  categories: string[]
}
export type MyAdvertising = {
  requests: Array<{
    id: string
    name: string
    status: 'pending' | 'approved' | 'declined'
    reviewNote: string | null
    objective: string
    requestedAt: string | null
  }>
  campaigns: Array<{ id: string; name: string; advertiser: string; status: string; startsOn: string; endsOn: string; placement: string }>
}
/** Privacy requests and switches (20261212000000). */
/** Progression (20261217000000): goals and SIMULATED earnings by state. */
export type GoalAudience = 'creator' | 'consumer'
export type GoalStep = { metric: string; value: number; target: number | null }
/** Simulated amounts, each in exactly one state; accumulated is their sum. */
export type EarningsByState = { accumulatedCents: number; lockedCents: number; pausedCents: number; eligibleCents: number; settledCents: number }
/**
 * 'retired' is the device's own state, never the server's: with rewards_consolidated on, the supporter journey is
 * retired prospectively (founder decision, Dec 5), so no supporter goal, Locked state or qualify prompt is shown.
 */
export type QualificationStatus = 'in_progress' | 'under_review' | 'qualified' | 'eligibility_paused' | 'revoked' | 'retired'
export type ProgressJourney = { status: QualificationStatus; qualifiedAt: string | null; goalsSince: string | null; steps: GoalStep[] }
export type ProgressNotice = { kind: 'hold' | 'revoked'; message: string; since: string; scope: string | null; audience: GoalAudience | null }
export type MyProgress =
  | { enabled: false }
  | {
      enabled: true
      goodStanding: boolean
      creator: ProgressJourney
      consumer: ProgressJourney
      notices: ProgressNotice[]
      earnings: { creator: EarningsByState; consumer: EarningsByState }
    }
export type FounderGoals = {
  catalogue: Record<GoalAudience, string[]>
  versions: Array<{ id: number; audience: GoalAudience; targets: Record<string, number>; reason: string; setAt: string }>
  qualified: Record<GoalAudience, number>
}
/** Progression rules (20261218000000): the founder's review queue and scorecard. */
export type ProgressionQueue = {
  members: Array<{
    memberId: string
    username: string | null
    audience: GoalAudience
    goalsMetAt: string
    status: QualificationStatus
    /** Triage (20261219000000): every routine check passed, or the plain reasons it is flagged. */
    routine?: boolean
    concerns?: string[]
    pendingReason?: string | null
    waitingHours?: number | null
  }>
  holds: Array<{ id: number; username: string | null; scope: string; revenueEntryId: number | null; settlementId: number | null; reason: string; placedAt: string }>
  decisions: Array<{ username: string | null; audience: GoalAudience; decision: string; reason: string; evidenceRef: string | null; decidedAt: string }>
  metrics?: Record<string, number | null>
}
/** Activation by the SP-PRG-001 definitions (20261219000000). */
export type ActivationMetric = { definition: string; denominatorDefinition: string; denominator: number; activated: number }
export type Activation = {
  effectiveFrom: string
  transitionUntil: string
  creator: ActivationMetric
  consumer: ActivationMetric
  consumerPrevious: ActivationMetric
  advertiser: ActivationMetric
  comparability: string
}
export type DeletionConsequences = { recognitionPoints: number; eligiblePoints: number; openSimulatedCents: number }
export type ProgressionReport = {
  definitions: Record<string, string>
  creator: { denominator: number; milestones: Record<string, number> }
  consumer: { denominator: number; milestones: Record<string, number> }
  statuses: Record<GoalAudience, Record<string, number>>
  referrals: { qualifiedReferrals: number; membersWithTarget: number; theoreticalMaxQualifyingConsumers: number; note: string }
  integrity: Record<string, number>
  money: { heldCreatorCents: number; openPoolCents: number }
}
/** The earning rules in force (app_earning_rules, 20270126900000). Every value is the engine's own; no money figure. */
export interface EarningRules {
  rewardsPaused: boolean
  cliqueLoyalty: boolean
  loyalty: {
    version: string
    basePoints: number
    /** The loyalty engine's points day time zone (sim.day_start); absent from older answers. SP-PRODUCT-007G. */
    timeZone?: string | null
    periodicBonusIntro: number | null
    periodicBonusBoosted: number | null
    memberBonusBudget: number | null
    bonusPeriodDays: number
    consistencyPeriodDays: number
    consistencyShare: number
    consistencyMinLatestPosts: number
    newContentWindowHours: number | null
    requirePostAfterCliqueJoin: boolean
    maxEarningCreators: number | null
    replacementCooldownHours: number | null
    reviewHoldDays: number | null
  } | null
  reading: {
    version: string
    textWordsPerSecond: number
    textFloorMs: number
    textCapMs: number
    photoMs: number
    photoCaptionTime: boolean
    videoRequiredShare: number
    videoMinMs: number
    videoCapMs: number
    visibleShare: number
    videoMaxRate: number | null
  } | null
  referralPoints: number
  contentAdSplit: { creatorPct: number; poolPct: number; splitpostPct: number }
}
export type SupportInterestStep = 'opened' | 'amount_selected' | 'confirmed' | 'cancelled'
/** The founder's membership interest counts (app_founder_membership_interest). Interest only, never revenue. */
export interface MembershipInterestReport {
  label: string
  switchOn: boolean
  confirmedInterest: number
  notSure: number
  uniqueMembers: number
  uniqueCreators: number
  hypotheticalMonthlyDollars: number
  byAmount: Array<{ amount: number; count: number }>
  customAmounts: number
  funnel28d: Record<string, { events: number; members: number }>
}
/**
 * SP-PRODUCT-003 v3.1 Package B: the founder's shadow economy report (app_founder_shadow_report). Simulation only:
 * never a member balance, never paid. Money values are research figures in cents at the configured valuation.
 */
export interface ShadowReport {
  label: string
  switchOn: boolean
  config: {
    version: string
    centsPer1000: number
    minRedemption: number
    levels: Array<{ name: string; startWeek: number; points: number }>
    creatorShare: number
    reactionOriginalShare: number
    referralCap: number
    graceWeeks: number
  }
  lastRun: { at: string; views: number; referralMilestones: number; qualified: number; more: boolean } | null
  issued: { total: number; period: number; members: number; creators: number; perMember: number; perCreator: number; perInteraction: number; genuine: number; byKind: Record<string, number> }
  levels: Array<{ level: number; name: string; points: number; pairs: number }>
  qualification: { qualified: number; membersWithPoints: number; medianDaysToThreshold: number | null }
  redemption: { count: number; points: number; members: number }
  money: { issuedCents: number; outstandingCents: number; redeemableOutstandingCents: number; revenueRequiredCents: number; revenueRecordedCents: number }
  live: { loyaltyPoints: number; validAwards: number }
  reconciliation: { ok: boolean; backlog: number; problems: Array<[string, number]> }
  integrity: { days: number; reciprocalPairs: number; coordinatedSignals: number; invalidReferrals: number; top5Share: number; sampleAssistedPoints: number }
}
export type ShadowRunResult = { views: number; referralMilestones: number; qualified: number; more: boolean }
export type Features = {
  ads: boolean
  sharing: boolean
  videoPosts: boolean
  videoPlayback: boolean
  photos: boolean
  rewards: boolean
  /** 20261231700000: other members may see a member's Reposts tab (off until the notice covers it; absent means off). */
  profileReposts?: boolean
  /** 20261231700000 (UX-44): other members' Followers / Following lists (off until the notice covers it; absent means off). */
  followListsPublic?: boolean
  /**
   * 20261231700000 (UX-44): the database has the Followers / Following lists at all
   * (app_features names follow_lists_public). Absent before that migration, so a
   * database without app_member_follow_list never shows links to a list it can't load.
   */
  followLists?: boolean
  /**
   * 20270106000000 (SP-MVP-EXT-001 LR-03 foundations): server-issued reading sessions may be
   * reported (switch reading_sessions, created off; absent means off, so the tracker stays inert).
   */
  readingSessions?: boolean
  /**
   * 20270110000000 (SP-MVP-EXT-001 C2 foundations): the Clique loyalty engine may be shown
   * (switch clique_loyalty, created off; absent means off, so nothing about it appears).
   */
  cliqueLoyalty?: boolean
  /**
   * 20270116000000 (the legacy handover): legacy gam2-v1 content awards were retired the first time clique_loyalty was
   * enabled and stay retired with the switch off again. Absent means not retired (member Production today).
   */
  legacyContentRetired?: boolean
  /**
   * The rewards consolidation (migration 20270117000000): one cumulative Connection Points figure, the levels gone,
   * supporter qualification retired (creators unchanged), referrals at 10 points with no volume limit. Absent means
   * not applied (member Production today): the surfaces keep today's behaviour, without the levels.
   */
  rewardsConsolidated?: boolean
  /**
   * SP-MVP-EXT-001 round 2 switches (integration 2; each created off, absent means off): member preferences and the
   * P18 opt-in (20270108000000), creator label proposals and classified outcomes (20270109000000), and the intentional
   * Discover ranking (20270111000000). goal_discover turns on For you ranked by app_discover_for_you (discover.tsx).
   */
  memberPreferences?: boolean
  observedSummaryConsent?: boolean
  /**
   * The focus store and the creator profile store (20270104100000, 20270104200000; created off, absent means off).
   * With member_preferences they turn on the 08 onboarding flow and settings (src/app/memberSetup.tsx).
   */
  focusAreas?: boolean
  creatorProfiles?: boolean
  labelProposals?: boolean
  classificationOutcomes?: boolean
  goalDiscover?: boolean
  /**
   * SP-UX-002 v1.3 (S3; created off, absent means off): ux13_navigation turns on Back that goes back in the app,
   * Discover and profile state in the address, kept scroll positions and the short-lived list cache; ux13_layout the
   * header (Help Shape Splitpost and Create), the owner area on your own profile, the compact Clique strip and the
   * larger cover and picture (src/app/navigation.tsx, src/app/ux13Layout.tsx).
   */
  ux13Navigation?: boolean
  ux13Layout?: boolean
  /**
   * SP-UX-002 v1.3 S2 (switch ux13_post_layout; created off, absent means off): the post layout of the approved
   * baseline: media, then caption, then public topic tags, with the eye on the media's bottom-left corner.
   * Off: every post renders exactly as before.
   */
  ux13PostLayout?: boolean
  /**
   * SP-UX-002 v1.3 S4 (created off, absent means off): ux13_three_topics lets a post carry up to 3 topics from any
   * categories (the composer); ux13_my_interests turns on the one My Interests screen (/app/interests) in place of
   * Tune For you; ux13_discover the Discover sections, See All, the one search and the topic pages
   * (src/app/myInterests.tsx, src/app/discover13.tsx).
   */
  ux13ThreeTopics?: boolean
  ux13MyInterests?: boolean
  ux13Discover?: boolean
  /**
   * SP-UX-002 v1.3 S6 (switches created off, absent means off). ux13_feedback: Help Shape Splitpost becomes Quick
   * Feedback (four types), My feedback lists the member's own items and statuses, and the founder's inbox gains the
   * new statuses and the duplicate link. feedback_recognition (economic, Rewards Rules 1.5-interim): the founder can
   * recognise a verified submission with non-redeemable points, shown under Recognized; the recognition notes show.
   */
  ux13Feedback?: boolean
  feedbackRecognition?: boolean
  /**
   * SP-UX-002 v1.3 S7 (switch community_champions; created off, absent means off): Community Champions in My Split
   * (src/app/champions.tsx). Release 4: off until the policy texts are separately authorized.
   */
  communityChampions?: boolean
  /**
   * SP-PRODUCT-003 v3.1 Package A (20270126900000; switches created off, absent means off, each independent):
   * my_split_tabs shows My Split as Overview, How to Earn and History, explained from app_earning_rules;
   * membership_interest offers $5, $10, $15, $25 or a custom amount in the Support dialog, with a confirmation step;
   * repost_mutes adds "Mute reposts" to a member's profile menu. Off: everything as before.
   */
  mySplitTabs?: boolean
  membershipInterest?: boolean
  repostMutes?: boolean
  /**
   * SP-PRODUCT-003 v3.1 Package C (20270127100000; created off, absent means off): "React to this" (formerly "Add your take") in the repost menu,
   * Create with the original embedded, and the Takes list. Takes already made always show their original (or say it is
   * gone), whatever the switch says.
   */
  reactions?: boolean
  /** The server has Package C (app_features names reactions): cards may read takes. */
  reactionsAvailable?: boolean
  /**
   * SP-PRODUCT-003 v3.1 Package D (20270127200000; created off, absent means off): threaded conversations on the post
   * page (replies, follow and mute, unread replies, pins, creator moderation, sharing a comment as a take).
   */
  conversations?: boolean
  /** The server has Package D (app_features names conversations): take cards may read the comment they quote. */
  conversationsAvailable?: boolean
  /** SP-PRODUCT-003 v3.1 Package E (20270127300000; created off, absent means off): the Activity Centre and its bell. */
  activityCentre?: boolean
  /** The server has Package E (app_features names activity_centre). */
  activityCentreAvailable?: boolean
  /** SP-PRODUCT-003 v3.1 Package F (20270127400000; created off, absent means off): the pilot view of My Split. */
  pilotSplit?: boolean
  /** The server has Package F (app_features names pilot_split). */
  pilotSplitAvailable?: boolean
  /** SP-PRODUCT-004 v1.1 (home_own_posts): Home's own list holds the member's own posts. */
  homeOwnPosts?: boolean
  /** SP-PRODUCT-004 v1.1 (profile_grid, 20270127800000): a profile's Posts and Reposts as a grid of tiles. */
  profileGrid?: boolean
  /** SP-PRODUCT-004 v1.1 (composer_v2, 20270127800000): the simplified composer on Create. */
  composerV2?: boolean
  /** SP-PRODUCT-004 v1.1 B1 (mentions, 20270127900000): recorded @mentions in Notifications and suggestions while writing @. */
  mentions?: boolean
  /** SP-PRODUCT-004 v1.1 Phase 2 (design_v2, 20270128000000): the new visual system (tokens first, screens after). */
  designV2?: boolean
  /** SP-PRODUCT-004 v1.1 Phase 3 (take_v2, 20270128100000): the stronger take screen. */
  takeV2?: boolean
  /** SP-PRODUCT-004 v1.1 Phase 3 (take_capture, 20270128100000): record a take's photo or video with the camera. */
  takeCapture?: boolean
  /** SP-PRODUCT-004 v1.1 2.7 (creator_styling, 20270128200000): creators style their text posts (Aa). */
  creatorStyling?: boolean
  /** SP-PRODUCT-004 v1.1 3.3 (take_sequencing, 20270128300000): takes with pieces before, after, alongside or at pauses. */
  takeSequencing?: boolean
  /**
   * SP-PRODUCT-004 (live_camera, 20270128500000): the live camera's rollback switch (created on, for Staging). Off or
   * absent (member Production): no Camera button and no recording on the take screen; Library always stays.
   */
  liveCamera?: boolean
  /**
   * SP-PRODUCT-004 (video_autoplay, 20270128600000): videos play muted while on screen and pause when scrolled away.
   * Autoplay never counts: only playback after the member engages opens a session (src/app/videoAutoplay.ts).
   */
  videoAutoplay?: boolean
  /** SP-PRODUCT-005 (reaction_identity, 20270129000000): the Splitpost reaction icon and "X reacted to Y" identity. */
  reactionIdentity?: boolean
  /** SP-PRODUCT-005 (profile_reactions, 20270129000000): a profile's Posts and Reactions tabs list originals and reactions separately. */
  profileReactions?: boolean
  /** SP-PRODUCT-005 (activity_feed, 20270129000000): one chronological Activity feed with unread items and Mark all as read. */
  activityFeed?: boolean
  /**
   * SP-PRODUCT-005I (live_points, 20270129200000; created off, absent means off): the approved Connection Points rules
   * (progression, creator-side allocation, 50/50 reaction attribution). Off: today's live rules. The guide explains whichever is active.
   * Until it is on, creators and reaction authors earn nothing, so nothing in the app may imply a 50/50 split.
   */
  livePoints?: boolean
  /**
   * True only while the app is still finding out whether the live engine is installed on this database (loadFeatures,
   * livePointsInstalled). Meanwhile livePoints is false; what states the rules waits instead of naming the wrong ones.
   */
  livePointsPending?: boolean
  /** SP-PRODUCT-005C (reaction_permanence, 20270129200000): reactions survive a voluntary deletion of the original. */
  reactionPermanence?: boolean
  /**
   * SP-PRODUCT-005D (split_journey, 20270129200000; absent means off): the redesigned My Split journey (src/app/splitJourney.tsx):
   * the progress ring, the level journey, personalised next actions, points by source, milestones and the Champions
   * preview. Off: My Split exactly as today.
   */
  splitJourney?: boolean
  /**
   * SP-PRODUCT-005D (champions_periods, 20270129200000; absent means off): the Champions board's Weekly, Monthly, All-time and My
   * Clique views with position movement and rising members (app_champions_period). Off: the board exactly as today.
   */
  championsPeriods?: boolean
  /**
   * SP-PRODUCT-005E (guide_v2, 20270129200000; created off, absent means off): one short interactive tour, the replayable
   * Splitpost guide, once-only first-use tips, personalized earning suggestions and milestone celebrations (src/app/guideV2.tsx).
   */
  guideV2?: boolean
  /** SP-PRODUCT-005H (founder_intelligence, 20270129200000): the founder dashboard. */
  founderIntelligence?: boolean
  /** SP-PRODUCT-005 B3.5 (sequenced_mentions, 20270129800000): @mentions in the lines of text of sequenced reactions. */
  sequencedMentions?: boolean
  /**
   * SP-PRODUCT-007 (visual_first, 20270130500000): new original posts need a photo or video. Absent where the migration
   * isn't applied (Production today), which reads as off: members post exactly as before.
   */
  visualFirst?: boolean
  /**
   * Splitpost v8.3 photos in comments (comment_photos, 20270131980000; created off, absent means off): the photo button
   * in the comment bar and replies. Photos already in comments show whatever the switch (they are read separately).
   */
  commentPhotos?: boolean
  /** Phone notifications (push_notifications, 20270131990000; created off, absent means off). pushState then says whether this member can have them. */
  pushNotifications?: boolean
  /** Test ads in the feed (ad_test, 20270201000000; created off, absent means off). adTest then says whether this member is shown them. */
  adTest?: boolean
  /** Video measurement (video_measurement, 20270202000000; created off, absent means off): videoMeasure.ts reports each play. */
  videoMeasurement?: boolean
  /** Test ads in videos (ad_test_video, 20270205000000; created off, absent means off): v8/videoAds.tsx. */
  adTestVideo?: boolean
  /** Your path in My Split (creator_path, 20270207000000; created off; the server answers true for the founder while it is off). */
  creatorPath?: boolean
  /** Active points counting now (active_points, 20270207000000; created off; the server also needs the documents that describe it). */
  activePoints?: boolean
  /** The database has active points at all, so points earned before they were switched off still show. */
  activePointsAvailable?: boolean
  /**
   * Premium redesign, PR A (design_v3, 20270131100000; created off, absent means off): Inter and the logo's palette on the
   * app shell (header, floating tab bar with the split + Create), Home (Today, Your Clique capsule, reactions rail) and
   * the cards. It builds on the design_v2 visual system, so the app reads design_v2 as on whenever design_v3 is on.
   */
  designV3?: boolean
}

/** SP-PRODUCT-003 v3.1 Package D: following, muted or none (app_conversation). */
export type ConversationState = 'following' | 'muted' | 'none'
/** One comment in a conversation (app_conversation). A reply names its parent, its thread's first comment and who it answers. */
export type ConversationComment = {
  id: string
  parentId: string | null
  rootId: string | null
  author: MemberSummary
  replyTo: MemberSummary | null
  body: string
  createdAt: string
  isMine: boolean
  /** Hidden by the post's creator (seen only by the creator, and by the author of the comment that was hidden). */
  hidden: boolean
  /**
   * Splitpost v8.3 (20270131980000): the comment's photo (its shape and description; links come from commentPhotoLinks),
   * or null. Absent before the migration, read as none. A photo-only comment has an empty body.
   */
  media?: PhotoMedia | null
}
export type Conversation = {
  postId: string
  /** The switch: writing (replies, follow, pins, hiding) works only while it is on. */
  enabled: boolean
  isCreator: boolean
  state: ConversationState
  /** When the member last read it (null: never). */
  readAt: string | null
  unread: number
  pinnedId: string | null
  comments: ConversationComment[]
}
/** A conversation the member follows (app_my_conversations), for the Activity Centre. */
export type MyConversation = {
  postId: string
  author: MemberSummary
  excerpt: string
  lastActivity: string | null
  unread: number
  /**
   * SP-PRODUCT-007H (conversations v2, additive fields of app_my_conversations): each absent (undefined) where the
   * server does not send it (member Production today), and the row then shows what it always did.
   *   replyCount: every visible comment in the conversation; media: the post's photo or video for a thumbnail;
   *   latestReplies: the newest one or two visible comments, newest first; newestUnreadId: the newest comment the member
   *   has not read, where a row opens (null when nothing is unread).
   */
  replyCount?: number
  media?: PostMedia | null
  latestReplies?: Array<{ id: string; author: MemberSummary; body: string; createdAt: string }>
  newestUnreadId?: string | null
}
/** SP-PRODUCT-003 v3.1 Package E: what someone else did that concerns the member (app_activity). */
export type ActivityKind = 'like' | 'comment' | 'reply' | 'mention' | 'take' | 'follow' | 'repost'
export type ActivityItem = {
  kind: ActivityKind
  at: string
  actor: MemberSummary
  /** The post it is about (null for a follow). For a take, the take itself. */
  postId: string | null
  commentId: string | null
  excerpt: string | null
  /** After the member last opened Notifications. */
  isNew: boolean
}
export type ActivityPage = { seenAt: string | null; items: ActivityItem[] }
/** SP-PRODUCT-005 (activity_feed): one item of the unified Activity feed (app_activity_feed). */
export type ActivityFeedItem = Omit<ActivityItem, 'isNew'> & {
  /** Stable key, used to mark this item read. */
  key: string
  /** Not opened, and after the member's last Mark all as read. */
  unread: boolean
  /** The post's media (as on posts), for a thumbnail; null when there is no post or no media. */
  media: PostMedia | null
}
export type ActivityFeedPage = { readThrough: string | null; items: ActivityFeedItem[] }
/** Premium redesign v8 (20270131300000): an Activity "New posts" item, in the app_activity_feed item shape. */
export type NewPostActivityItem = Omit<ActivityFeedItem, 'kind'> & { kind: 'post' }
export type NewPostsActivityPage = { readThrough: string | null; items: NewPostActivityItem[] }
/** Premium redesign v8 (20270131300000): the member's own Insights totals (counts of others' actions on their posts). */
export type InsightsCounts = { likes: number; comments: number; saves: number; reactions: number; reposts: number }
export type InsightsTotals = {
  /** 7, 28 or 30; null for all time. */
  days: number | null
  totals: InsightsCounts
  /** The period before (null for all time). */
  previous: InsightsCounts | null
  /** Reactions received per day (America/Toronto days), oldest first, zero days included. */
  dailyReactions: { day: string; count: number }[]
}
export type InsightsPeriod = 7 | 28 | 30 | null
/** Premium redesign v8 (20270131300000): the first takes of several posts, by post id. */
export type PostTakesBatch = Record<string, Post[]>
/**
 * Premium redesign v8 (20270131200000): a reaction's own media, for its card. Links are never in the row: sign them
 * by the reaction's id with photoLinks or videoLinks (source 'post'), or videoSegmentLinks (source 'sequence', a
 * sequenced take whose clips are its video).
 */
export type ReactionMediaInfo = {
  kind: 'photo' | 'video'
  source: 'post' | 'sequence'
  width: number | null
  height: number | null
  hasPoster: boolean
  /** Whole seconds from the stored video (a sequence: its clips' total); null for photos or when unknown. */
  durationSeconds: number | null
}
/**
 * Premium redesign v8 (20270131200000): one reaction in Home's Reactions rail (app_reactions_feed) or Top reactions
 * (app_top_reactions). Pictures come from avatarLinks by member id; the original's media from photoLinks or
 * videoLinks by originalPostId.
 */
export type ReactionItem = {
  id: string
  createdAt: string
  /** The reaction's caption or quote ('' when none). */
  body: string
  /** Null when the reaction's media could not be read (show the card without a picture). */
  media: ReactionMediaInfo | null
  reactor: MemberSummary
  original: { id: string; creator: MemberSummary; media: PostMedia | null }
  /** The original creator's handle for "50/50 with @handle". */
  splitWithUsername: string
  /** Every like the reaction has (as cards show). */
  likeCount: number
  likedByMe: boolean
}
/** Top reactions: the rank (1 to 20) and the counted likes received in the window. */
export type TopReactionItem = ReactionItem & { rank: number; windowLikeCount: number }
/** today: the last 24 hours; week: the last 7 days; all: all time. */
export type TopReactionsWindow = 'today' | 'week' | 'all'
export type ReactionCursor = { createdAt: string; id: string }
/** SP-PRODUCT-005 (profile_reactions): what a profile's tabs can count (app_member_post_counts). */
export type MemberPostCounts = { originals: number; reactions: number; reposts: number }
/** SP-PRODUCT-004 v1.1 B1: a member offered while writing @ (app_mention_suggestions). */
export type MentionSuggestion = { id: string; username: string; displayName: string; connected: boolean }

/** The bell's counts (app_activity_summary). */
export type ActivitySummary = {
  fresh: number
  unreadReplies: number
  /**
   * SP-PRODUCT-005D (20270129400000): every unread comment in the conversations the member follows, as Conversations
   * shows them (the message icon's count; reading a conversation clears its part, opening Activity does not). Absent
   * where the server does not send it (before that migration): the icon then falls back to unreadReplies.
   */
  conversationsUnread?: number
  /**
   * SP-PRODUCT-007H (conversations v2): unread comments in followed conversations that no notification since Activity
   * was last opened lists, so the one bell can add them without counting anything twice. Absent before that migration.
   */
  conversationsBeyond?: number
}
/** One thing the member did (app_my_activity), on the post it was on. */
export type MyActivityKind = 'comment' | 'take' | 'repost' | 'like' | 'save'
export type MyActivityItem = {
  kind: MyActivityKind
  at: string
  postId: string
  commentId: string | null
  excerpt: string | null
  author: MemberSummary
  postExcerpt: string
}
/** The comment a take quotes (app_take_comments): available, removed (deleted) or unavailable (hidden or blocked; nothing shown). */
export type TakeComment = {
  state: 'available' | 'removed' | 'unavailable'
  author: MemberSummary | null
  comment: { id: string; postId: string; body: string; createdAt: string } | null
}

/**
 * SP-PRODUCT-003 v3.1 Package C (app_post_reactions): what a card needs. For a take, its original, embedded by
 * reference: available (live and visible), removed (deleted or hidden) or unavailable (its creator is blocked or
 * suspended; nothing of it is shown). The original creator stays attributed while they are a visible member.
 */
export type ReactionOriginal = {
  id: string
  author: MemberSummary
  body: string
  createdAt: string
  media: PostMedia | null
  /** SP-PRODUCT-005C: true when this is the original as kept by a permanent take after its creator deleted it. */
  retained?: boolean
}
/**
 * SP-PRODUCT-005C (20270129580000): the original's state, from the same source as the live engine's 50/50 attribution
 * (app_post_reactions reaction.original_state, sent while reaction_permanence or live_points is on). Voluntary
 * deletion (deleted_by_creator: 0 / 100), account deletion (account_deleted: 0 / 100), moderation
 * (removed_by_moderation: the original creator's 50 withheld), a privacy request (removed_on_request: 0 / 100), and a
 * reversed moderation removal (removal_reversed: 50 / 50, like active).
 */
export type ReactionOriginalState = 'active' | 'deleted_by_creator' | 'account_deleted' | 'removed_by_moderation' | 'removed_on_request' | 'removal_reversed'
export const REACTION_ORIGINAL_STATES: readonly ReactionOriginalState[] = ['active', 'deleted_by_creator', 'account_deleted', 'removed_by_moderation', 'removed_on_request', 'removal_reversed']
/** SP-PRODUCT-005C: a retained original whose creator deleted their account: the snapshot, with no author. */
export type FormerOriginal = { id: string; body: string; createdAt: string; media: PostMedia | null }
export type PostReaction = {
  state: 'available' | 'removed' | 'unavailable'
  originalCreator: MemberSummary | null
  original: ReactionOriginal | null
  /** SP-PRODUCT-005C: present only when the server sends it (reaction_permanence or live_points on). */
  originalState?: ReactionOriginalState
  /** SP-PRODUCT-005C: present only while reaction_permanence is on. */
  permanent?: boolean
  /** SP-PRODUCT-005C: the kept original once its creator's account is deleted (original is then null). */
  formerOriginal?: FormerOriginal
}
export type PostReactionInfo = {
  /** Live takes on this post by visible members. */
  takes: number
  /** Whether the member may add a take on it now (switch on, allowed by its creator, not their own, not a take, none yet). */
  takeAllowed: boolean
  /** Set when this post is itself a take. */
  reaction: PostReaction | null
  /** SP-PRODUCT-005C: a take published now may be permanent (present only while reaction_permanence is on). */
  permanenceOffered?: boolean
}
/** SP-PRODUCT-005C: "Keep reactions if you delete a post" (app_reaction_persistence). */
export type ReactionPersistence = { available: boolean; keep: boolean; noticeVersion: string }
/** Who may add their take on a member's posts (app_reaction_setting). */
export type ReactionSetting = 'everyone' | 'followers' | 'nobody'

/**
 * SP-UX-002 v1.3 S2: one public topic tag on a post (app_post_topics). Topics only, never the purpose or any private
 * creator field; in the creator's display order, at most 3.
 */
export type PostTopicTag = { id: string; label: string; interest: string; interestLabel: string }

/**
 * SP-UX-002 v1.3 S7: Community Champions (app_champions). Only display name, position and counted points for each
 * row; `me` is the caller's own position over the rows they may see, null while they are not shown. Since
 * 20270129550000 (founder decisions, Dec 18, 2026) every other member's points arrive rounded to the nearest 10 and the
 * member's own exact (positions from the exact points); the board is empty until the member, and each listed member,
 * accepted a privacy notice version the founder approved for the leaderboard.
 */
export type ChampionsPeriod = 'week' | 'month' | 'all'
export type ChampionRow = {
  position: number
  displayName: string
  points: number
  /**
   * Premium redesign v8 (20270131400000, founder decisions Dec 25, 2026): the member's id, only to sign their public
   * profile photo (avatarLinks), and their public interest label, for members who opted in under the current wording.
   * Absent otherwise (earlier opt-ins, a moderator-hidden profile, member Production): show initials then.
   */
  memberId?: string
  interest?: string
}
/**
 * Premium redesign v8 (20270131400000): the opt-in wording, from app_champions_opt_in. optInWording is the current
 * approved wording version the server reports ('2026-12-25' for the new text); myOptInWording is the wording the
 * member accepted when they turned it on (null for the earlier wording or when not shown).
 */
export type ChampionsWording = { optInWording?: string | null; myOptInWording?: string | null }
export type ChampionsOptIn = ChampionsWording & { showInChampions: boolean }
export type ChampionsBoard = {
  period: ChampionsPeriod
  showInChampions: boolean
  me: { position: number; points: number } | null
  rows: ChampionRow[]
}

/**
 * SP-PRODUCT-005 005D (champions_periods): the Champions board in four views. 'clique' ranks the member among the
 * opted-in creators in their own Clique only, never other members who share them (20270129400000; founder decision of
 * Dec 18, 2026). Other members' points rounded to the nearest 10, the member's own exact, and the same approved privacy
 * notice gate as app_champions (20270129550000). Founder, sample and test accounts are excluded server-side; participation stays voluntary (show_in_champions) and prize-free; never a money figure.
 */
export type ChampionsScope = ChampionsPeriod | 'clique'
/**
 * SP-PRODUCT-005D leaderboard categories (20270130100000; founder decision of Dec 18, 2026): Top Creators ranks members by
 * the points they earn when members engage with their posts and reactions, Top Supporters by the points they earn
 * engaging with creators in their Clique. Overall (combined) stays app_champions_period. A member can appear on both;
 * nobody chooses a role. Referral points count on no board. Weekly, Monthly and All-time only (My Clique is Overall).
 */
export type ChampionsCategory = 'creators' | 'supporters'
/** movement: places gained since the previous period (positive up, negative down); null when new or unknown. */
export type ChampionPeriodRow = ChampionRow & { movement: number | null; rising: boolean }
export type ChampionsPeriodBoard = {
  scope: ChampionsScope
  showInChampions: boolean
  me: { position: number; points: number; movement: number | null } | null
  rows: ChampionPeriodRow[]
  /** Members recognised as rising this period (display name and places gained only). */
  rising: Array<{ displayName: string; gained: number }>
}

/**
 * SP-PRODUCT-005 005D: the member's Connection Points by source (app_my_points_by_source). side says whether a source
 * is the member's audience activity (reading, progression, boosts), their creator side (views of their posts, the
 * reaction attribution) or neither (referrals, recognition, earlier rules). Points only, never money.
 */
export type PointsSourceSide = 'audience' | 'creator' | 'other'
export type PointsBySource = {
  total: number
  audience: number
  creator: number
  other: number
  sources: Array<{ key: string; label: string | null; side: PointsSourceSide; points: number }>
}

/**
 * SP-PRODUCT-005 005D: one achievement or milestone of the member (app_my_achievements; app_my_milestones already
 * names the welcome and tour milestones of onboarding, so it is not reused). Recognition only.
 */
export type MyMilestone = { key: string; title: string; kind: string; achievedAt: string | null; points: number | null }

/**
 * SP-PRODUCT-005I revised (20270130000000): one relationship tier (New connection, Growing, Connected, Loyal, Deep
 * connection by default) and the active months it starts at, and the member's relationship with each creator in their
 * Clique (app_my_connections). Points only, never money; inForce is false while the revised engine is off (the
 * multipliers then describe the rules to come, not today's earning).
 */
export type ConnectionTier = { tier: number; name: string; startMonths: number; multiplier: number }
export type MyConnection = {
  creatorId: string
  username: string | null
  displayName: string | null
  name: string
  tier: number
  multiplier: number
  activeMonths: number
  creditedMonths: number
  earnPerEngagement: number
  period: { startedAt: string | null; endsAt: string | null; activeDays: number; daysNeeded: number }
  next: { name: string; multiplier: number; monthsToNext: number } | null
}
export type MyConnections = {
  inForce: boolean
  periodBasis: string
  periodDays: number
  activeDayMinimum: number
  basePoints: number
  tiers: ConnectionTier[]
  relationships: MyConnection[]
}

/**
 * SP-PRODUCT-005I revised (20270130000000): the member's progress toward the provisional qualification threshold
 * (app_my_qualification). Points are exact (thousandths). Never redeemable, no valuation.
 */
export type MyQualification = {
  threshold: number
  provisional: boolean
  points: number
  remaining: number
  progress: number
  reachedAt: string | null
  window: { days: number; start: string | null; end: string | null; daysLeft: number; points: number; withinWindowOnly: boolean }
  activeDays: { have: number; need: number; inDays: number }
  accountAgeDays: number
  checks: Record<string, boolean>
  qualified: boolean
  inForce: boolean
}

/** UX-44 (20261231700000): one person in a member's Followers or Following list. Pictures come from avatarLinks by id. */
export type FollowListKind = 'followers' | 'following'
export type FollowListEntry = MemberSummary & { followedAt: string; followedByMe: boolean }
export type SwitchFeature =
  | 'ads'
  | 'sharing'
  | 'video_posts'
  | 'video_playback'
  | 'progression'
  | 'profile_covers'
  | 'profile_reposts'
  | 'post_viewer_counts'
  | 'follow_lists_public'
  /** SP-ACT-001 R1.8 (20270119000000): registration funnel steps are kept (created off). */
  | 'registration_funnel'
  /** 20270124300000: legitimate qualified referrals are confirmed automatically (created off; the founder's economic activation). */
  | 'referral_auto_confirm'
  /** SP-PRODUCT-003 v3.1 Package A (20270126900000; each created off, independent). */
  | 'my_split_tabs'
  | 'membership_interest'
  | 'repost_mutes'
  /** SP-PRODUCT-003 v3.1 Package B (20270127000000): the founder's shadow engine (founder only; never member-facing). */
  | 'shadow_engine'
  /** SP-PRODUCT-003 v3.1 Package C (20270127100000): reactions ("React to this", formerly "Add your take"; created off). */
  | 'reactions'
  /** SP-PRODUCT-003 v3.1 Package D (20270127200000): threaded conversations (created off). */
  | 'conversations'
  | 'activity_centre'
  /** SP-PRODUCT-003 v3.1 Package F (20270127400000): the member's pilot view of My Split, points only (created off). */
  | 'pilot_split'
  /** SP-PRODUCT-004 v1.1 (20270127700000): the member's own posts in their Home feed (created off). */
  | 'home_own_posts'
  /** SP-PRODUCT-004 v1.1 (20270127800000): profile Posts and Reposts as a grid; the simplified composer (both created off). */
  | 'profile_grid'
  | 'composer_v2'
  /** SP-PRODUCT-004 v1.1 B1 (20270127900000): recorded @mentions and suggestions while writing @ (created off). */
  | 'mentions'
  /** SP-PRODUCT-004 v1.1 Phase 2 (20270128000000): the new visual system (created off). */
  | 'design_v2'
  /** SP-PRODUCT-004 v1.1 Phase 3 (20270128100000): the stronger take screen (created off). */
  | 'take_v2'
  /** SP-PRODUCT-004 v1.1 Phase 3 (20270128100000): camera capture for takes (created off). */
  | 'take_capture'
  /** SP-PRODUCT-004 v1.1 2.7 (20270128200000): creator styling for text posts (created off). */
  | 'creator_styling'
  | 'take_sequencing'
  /** SP-PRODUCT-004 (20270128500000): the live camera's rollback switch (created on). */
  | 'live_camera'
  /** SP-PRODUCT-004 (20270128600000): muted autoplay of videos on screen (created off). */
  | 'video_autoplay'
  /** SP-PRODUCT-005 (20270129000000): reaction identity, profile Reactions tab, unified Activity feed (each created off). */
  | 'reaction_identity'
  | 'profile_reactions'
  | 'activity_feed'
  /** SP-PRODUCT-005H (20270129200000, read by 20270129600000): the founder intelligence dashboard (created off). */
  | 'founder_intelligence'
  /** SP-PRODUCT-005 B3.5 (20270129800000): @mentions in the lines of text of sequenced reactions (created off). */
  | 'sequenced_mentions'
  /** SP-PRODUCT-007 (20270130500000): new original posts need a photo or video; standalone text posts leave shared lists (created off). */
  | 'visual_first'
  /** Premium redesign, PR A (20270131100000): the new look for the shell, Home and cards (created off). */
  | 'design_v3'
  /** Splitpost v8.3 (20270131980000): one photo in a comment or reply (created off; on only after privacy notice 1.6). */
  | 'comment_photos'
  | 'push_notifications'
  /** Test ads in the feed (20270201000000): made up ads, counted (created off; on only after privacy notice 1.8). */
  | 'ad_test'
  /** Watch time and delivery of videos, in totals (20270202000000; created off). */
  | 'video_measurement'
  | 'long_videos'
  /** Test ads in videos (20270205000000; created off; shown only to members on privacy notice 1.9). */
  | 'ad_test_video'
  /** Your path in My Split (20270207000000; created off; the founder sees it while it is off). */
  | 'creator_path'
  /** Points for views, Clique additions, comments and coming back (20270207000000; created off; needs Rewards Rules 1.6 and Privacy Notice 1.11). */
  | 'active_points'
export type ActivePointsKind = 'view' | 'clique' | 'comment' | 'return'
export const ACTIVE_POINTS_KINDS: readonly ActivePointsKind[] = ['view', 'clique', 'comment', 'return']
/** One way to earn: what each is worth, how many count in a day, and this member's own totals. */
export type ActivePointsLine = { each: number; aDay: number; points: number; times: number; today: number; timesToday: number }
/** The member's own active points (app_active_points): simulated, totals only. `earning` false: nothing new counts, what was earned stays. */
export type ActivePoints = { earning: boolean; total: number; today: number; kinds: Record<ActivePointsKind, ActivePointsLine> }
/** The member's own path (app_my_creator_path): totals only. `regulars` is null while fewer than `few`. */
export type CreatorPath = {
  few: number
  postsThisWeek: number
  hasPosted: boolean
  weeks: number
  weeksGoal: number
  regulars: number | null
  regularsGoal: number
  supportersGoal: number
  followers: number
  newFollowers: number
  clique: number
  waiting: number
  waitingPost: string | null
}
/** One play of a video so far (videoMeasure.ts): reported again as it goes on, each time with the whole play. */
export type VideoPlayReport = { id: string; post: string; /** A reaction's clip at this place, else the post's video. */ piece: number | null; chosen: boolean; watchedMs: number; loadedMs: number; /** Bit m: it played through minute m. */ passed: number }
/** Totals of one video length. By the ad rules (20270205000000): 1 under 3 minutes, 2 from 3, 3 from 8, 4 from 15. Before it: from 0, 1, 5 and 10 minutes. */
export type VideoLabBand = {
  band: 1 | 2 | 3 | 4
  plays: number
  chosen: number
  /** Seconds, all plays and chosen ones. */
  watched: number
  watchedChosen: number
  /** Estimated delivery. */
  bytes: number
  /** Places a video ad could have gone: before the video, and at breaks in it. */
  beforeAds: number
  breakAds: number
  /** The published videos of this length. */
  videos: number
  fileBytes: number
  fileSeconds: number
}
export type VideoLabSettings = { cpmCents: number; fill: number; creator: number; watch: number; usdPerGb: number; cadPerUsd: number; rateDate: string }
export type LongVideoPilot = { on: boolean; members: Array<{ username: string; displayName: string; videos: number; usedBytes: number }> }
/** Test ads in videos (20270205000000): where in the video, in whole minutes, and the ads that take turns there. */
export type VideoAdPlan = { spots: number[]; ads: VideoAdCopy[] }
export type VideoAdSettings = { /** Ads in 1 of this many videos that can carry them. */ oneIn: number; /** At most this many during a video. */ breaks: number }
export type VideoAdCounts = { started: number; finished: number; skipped: number; clicks: number; members: number }
/** Founder: test ads in videos in totals, genuine members only; each place and ad from 10 members. */
export type VideoAdReport = VideoAdCounts & {
  on: boolean
  settings: VideoAdSettings
  /** Campaigns that are on and have their video. */
  ready: number
  since: string | null
  shown: number
  viewed: number
  /** After how many seconds, on average. */
  skippedAt: number
  hidden: number
  failed: number
  /** Over 30 minutes old, and of those the ones where the member left before it played, while it played, or right after it. */
  settled: number
  leftBefore: number
  leftDuring: number
  leftAfter: number
  /** Estimated delivery of the ads themselves. */
  bytes: number
  /** 0: before the video. 1: during it. */
  bySpot: Array<VideoAdCounts & { spot: 0 | 1 }>
  byAd: Array<VideoAdCounts & { ad: string }>
}
export type VideoLabReport = { on: boolean; /** Lengths and chances by the rules of 20270205000000. */ tiers?: boolean; since: string | null; bands: VideoLabBand[]; team: { plays: number; watched: number; bytes: number }; settings: VideoLabSettings }
/** The test ads for one member: whether they are shown any (the ad free group isn't), after how many posts, and the ones they hid. */
export type AdTestState = {
  show: boolean
  every: number
  hidden: string[]
  /** The founder's campaigns this member may be shown (20270204000000); absent on a database without them. */
  ads?: TestAdCopy[]
  /** Whether they also show on Discover. */
  discover?: boolean
}
/** Test advertisers and campaigns (20270204000000), for the founder. */
export type AdAdvertiser = { id: string; name: string; madeUp: boolean; permission: string | null; permissionAt: string | null }
export type AdCampaignDraft = {
  /** What it is counted by; null for a new one. */
  ad: string | null
  advertiser: string
  headline: string
  body: string
  cta: string
  url: string
  image: string
  imageAlt: string
  video: string
  enabled: boolean
}
export type AdCampaign = Omit<AdCampaignDraft, 'ad'> & { ad: string; madeUp: boolean; name: string; imageReady: boolean; videoReady: boolean; /** As a member gets it. */ copy: TestAdCopy }
export type AdPlaceResult = { ad: string; place: 'home' | 'discover'; shown: number; viewed: number; clicks: number; hidden: number; members: number }
export type AdCampaigns = {
  discover: boolean
  advertisers: AdAdvertiser[]
  campaigns: AdCampaign[]
  /** In the ad-creatives bucket. */
  files: Array<{ path: string; type: string | null }>
  /** Genuine members only, each ad and place from 10 members. */
  results: AdPlaceResult[]
}
/** What the founder sets: how often, the ad free group, and the assumptions of the simulation (money in cents, shares in percent). */
export type AdTestSettings = { every: number; control: number; cpmCents: number; cpcCents: number; creator: number; fanPool: number }
export type AdTestGroup = {
  members: number
  visits: number
  seconds: number
  /** Likes, comments, reposts and saves. */
  actions: number
  views: number
  day1Due: number
  day1Back: number
  day7Due: number
  day7Back: number
}
/** Test ads in the feed, in totals (genuine members only; per ad and per group only from 10 members). */
export type AdTestReport = {
  on: boolean
  since: string | null
  /** Members who had at least one in view. */
  members: number
  /** Impressions: some of it came on screen. */
  shown: number
  /** Viewable impressions: half of it on screen for a second. */
  viewed: number
  clicks: number
  passed: number
  hidden: number
  /** Viewable ones over 30 minutes old, and those after which nothing more happened. */
  settled: number
  abandoned: number
  /** First views of posts during visits counted here: everyone's, and those of members who are shown ads. */
  contentViews: number
  contentViewsAds: number
  byAd: Array<{ ad: string; shown: number; viewed: number; clicks: number; hidden: number }> | null
  groups: { ads: AdTestGroup; control: AdTestGroup } | null
  settings: AdTestSettings
  everySince: string | null
  controlSince: string | null
}
export type FounderSwitches = {
  switches: Array<{ feature: SwitchFeature; enabled: boolean; updatedAt: string }>
  registrationPaused: boolean
  externalAccessApproved: boolean
  rewardsPaused: boolean
  photosEnabled: boolean
  recent: Array<{ feature: string; enabled: boolean; reason: string; changedAt: string }>
}
export type MemberRequestKind = 'access' | 'correction' | 'deletion'
export type MemberRequest = {
  id: number
  kind: MemberRequestKind
  status: 'open' | 'completed' | 'declined' | 'withdrawn'
  createdAt: string
  resolvedAt: string | null
}
export type FounderMemberRequest = MemberRequest & { details: string | null; username: string | null; displayName: string | null }
export interface FounderOverview {
  generated_at: string
  week_start: string
  north_star: { kind: 'actual'; definition: string; weeks: Array<{ week_start: string; connections: number; founder_dependent: number; test: number }> }
  members: Record<string, number | boolean | string | null> & { kind: MetricKind }
  discovery: Record<string, number | string> & { kind: MetricKind }
  content: Record<string, number | string> & { kind: MetricKind }
  rewards: Record<string, number | string> & { kind: MetricKind }
  advertising: Record<string, number | string> & { kind: MetricKind }
  governance: Record<string, number | string | null> & { kind: MetricKind }
  operations: Record<string, number | string | boolean> & { kind: MetricKind }
}
/** Early access apart from the formal pilot (20261228000000): acquisition cohorts and reporting periods. */
export type AcquisitionCohort = 'early_access' | 'pilot'
export interface ProgramCohortFigures {
  active_members: number
  registrations: number
  by_referral: number
  activation_eligible: number
  activated: number
}
export interface ProgramPeriod {
  from: string | null
  to: string
  connections: { kind: 'actual'; definition: string; total: number; founder_dependent: number; early_access_consumers: number; pilot_consumers: number; test: number }
  registrations: number
  posts: number
  meaningful_comments: number
  follows: number
  recognized_points: { kind: 'simulated'; points: number }
}
export interface FounderProgram {
  generated_at: string
  pilot_starts_at: string | null
  pilot_started: boolean
  joining_now: AcquisitionCohort
  cohorts: Record<AcquisitionCohort, ProgramCohortFigures>
  periods: { early_access: ProgramPeriod; pilot: ProgramPeriod | null }
  pilot_weeks: Array<{ week_start: string; from: string; connections: number; founder_dependent: number; early_access_consumers: number; pilot_consumers: number; test: number }>
}

/** Governance (20261206000000). */
export type EnforcementLevel = 'warning' | 'restriction' | 'suspension'
export type Standing = { standing: 'restricted' | 'suspended'; endsAt: string | null }
/** cover_removed: a moderator removed the member's profile cover (app_mod_cover_remove, 20261231500000). */
export type NoticeKind = 'content_hidden' | 'content_restored' | EnforcementLevel | 'enforcement_lifted' | 'appeal_upheld' | 'appeal_reversed' | 'cover_removed'
export interface MemberNotice {
  id: number
  kind: NoticeKind
  targetType: ReportTarget | null
  targetId: string | null
  reason: string | null
  excerpt: string | null
  endsAt: string | null
  createdAt: string
  read: boolean
  appealStatus: 'open' | 'upheld' | 'reversed' | null
  canAppeal: boolean
  /** The appeal was reviewed by the moderator who made the original decision (no other was available). */
  sameModerator: boolean
}
export interface BlockedMember {
  id: string
  username: string
  displayName: string
  blockedAt: string
}
export interface MemberRecord {
  username: string
  displayName: string
  standing: 'restricted' | 'suspended' | null
  hiddenContent: number
  enforcements: Array<{
    id: number
    level: EnforcementLevel
    reason: string
    startsAt: string
    endsAt: string | null
    liftedAt: string | null
    liftedVia: string | null
    active: boolean
  }>
}
export interface ModAppeal {
  id: string
  memberId: string
  memberUsername: string | null
  kind: NoticeKind
  targetType: ReportTarget | null
  targetId: string | null
  reason: string | null
  excerpt: string | null
  body: string
  status: 'open' | 'upheld' | 'reversed'
  createdAt: string
  decidedAt: string | null
  decisionNote: string | null
  /** The caller took the original action (another moderator decides when one exists). */
  decidedOriginal: boolean
  /** Another eligible moderator exists, so the caller may not decide an appeal on their own action. */
  anotherModeratorAvailable: boolean
  /** Decided under the sole-moderator exception (conflict of interest disclosed). */
  sameModerator: boolean
}

/** A member's current picture: a signed link (valid for an hour) and when it changed. */
export type AvatarLink = { url: string; updatedAt: string | null }
/** A storage cleanup dry run (moderators only), valid for 15 minutes. */
export type StoragePlan = { planId: string; fileCount: number; totalBytes: number; confirmPhrase: string; expiresAt: string }

/** Feedback (20261126000000); feature, experience, bug and general are SP-UX-002 v1.3 Quick Feedback (ux13_feedback). */
export type FeedbackCategory = 'problem' | 'improvement' | 'praise' | QuickFeedbackType
export type QuickFeedbackType = 'feature' | 'experience' | 'bug' | 'general'
/** Where the member was when they opened the form: a fixed list, never a URL or an id. */
export type FeedbackFeature = 'home' | 'discover' | 'profile' | 'clique' | 'post' | 'create' | 'catch_up' | 'other'
export type FeedbackStatus = 'new' | 'reviewing' | 'planned' | 'resolved' | 'closed' | Ux13FeedbackStatus
/** SP-UX-002 v1.3 statuses (20270126000000, only while ux13_feedback is on); linked is set by the duplicate link. */
export type Ux13FeedbackStatus = 'accepted' | 'building' | 'verified' | 'recognised' | 'linked'
/** One of the member's own submissions (app_my_feedback): old types and statuses come back under their new names. */
export interface MyFeedbackItem {
  id: string
  type: QuickFeedbackType
  feature: FeedbackFeature
  body: string
  status: 'new' | 'closed' | Ux13FeedbackStatus
  createdAt: string
  updatedAt: string
}
/** The member's own feedback recognition that stands (app_my_feedback_recognition): part of Recognized, never reward-eligible. */
export type MyFeedbackRecognition = { points: number; awards: number }
export type Cohort = 'founder' | 'creator' | 'fan' | 'tester'
/** Whether feedback exists on this database, and whether the member is the founder (sees the inbox). */
export type FeedbackAccess = { available: boolean; founder: boolean }
export interface FeedbackItem {
  id: string
  category: FeedbackCategory
  feature: FeedbackFeature
  body: string
  status: FeedbackStatus
  cohort: Cohort | null
  submitterUsername: string | null
  submitterName: string | null
  noteCount: number
  createdAt: string
  updatedAt: string
}
export interface FeedbackEntry extends Omit<FeedbackItem, 'noteCount'> {
  notes: Array<{ body: string; author: string; createdAt: string }>
  history: Array<{ action: 'status_changed' | 'note_added'; from: FeedbackStatus | null; to: FeedbackStatus | null; by: string; at: string }>
}
export type FeedbackFilters = { category?: FeedbackCategory; status?: FeedbackStatus; cohort?: Cohort }

/**
 * BL-009: a waitlist applicant under the founder's review (a temporary copy). SP-PRODUCT-005A (20270129100000) adds
 * the application answers (WaitlistApplicationAnswers) and the deferral.
 */
export interface WaitlistApplicant extends Partial<WaitlistApplicationAnswers> {
  waitlistId: string
  email: string
  joinedAt: string
  verifiedAt: string
  groups: string[]
  intent: string | null
  platform: string | null
  audienceBand: string | null
  introducedByCreator: boolean | null
  source: string | null
  fromCreatorLink: boolean
  decision: 'pending' | 'approved' | 'deferred' | 'declined'
  cohort: 'creator' | 'fan' | 'tester' | null
  expiresAt: string
}
export interface WaitlistInvitationCounts {
  /** Accepted by the email provider: not proof of delivery. */
  providerAccepted: number
  /** Confirmed by the provider's delivery event. */
  delivered: number
  awaitingConfirmation: number
  sending: number
  failed: number
  bounced: number
  complained: number
  replaced: number
  accepted: number
  onboarded: number
  expired: number
  open: number
  fromCreatorLinks: number
}
export interface WaitlistOverview {
  applicants: WaitlistApplicant[]
  invitations: WaitlistInvitationCounts
  recent: Array<{ id: string; email: string; cohort: string | null; createdAt: string; status: string; replaceable: boolean; error: string | null }>
  maySend: boolean
  lastImportAt: string | null
  pendingDeletions: number
  /** "Invited" outcomes the waitlist has not recorded yet (carried on the next import or send). */
  pendingOutcomes: number
  /** SP-PRODUCT-005A recruitment aggregates; null before 20270129100000. */
  recruitment?: WaitlistRecruitment | null
}
/** What an import or a send did (counts and a fixed status only). */
export type WaitlistBridgeResult = Record<string, number | string>

/** SP-PRODUCT-005A (20270129700000): one controlled invitation wave and its progress (counts; ids only while under review). */
export interface WaitlistWave {
  id: string
  number: number
  status: 'draft' | 'confirmed' | 'cancelled'
  sizeLimit: number
  createdAt: string
  confirmedAt: string | null
  cancelledAt: string | null
  /** The members still under review (their copies are listed in the overview); counts below cover every member. */
  memberIds: string[]
  progress: {
    members: number
    creators: number
    emerging: number
    established: number
    membersCohort: number
    testers: number
    notInvited: number
    invited: number
    delivered: number
    failed: number
    expired: number
    accepted: number
  }
}
export interface WaitlistWaveEvent {
  number: number
  action: 'created' | 'members_added' | 'members_removed' | 'limit_changed' | 'confirmed' | 'cancelled'
  at: string
  changed: number
  members: number
  sizeLimit: number
}
export interface WaitlistWaves {
  /** The most one wave may hold (the database's hard maximum). */
  hardMax: number
  maySend: boolean
  waves: WaitlistWave[]
  history: WaitlistWaveEvent[]
}
export type WaitlistWaveAction = 'create' | 'add' | 'remove' | 'limit' | 'confirm' | 'cancel'

/**
 * An active Splitpost-managed sample creator (SP-ACT-001 R2.2, 20270121000000):
 * a fictional account run by Splitpost, badged wherever it appears (R2.5).
 */
export interface SampleCreator {
  id: string
  /** Its primary topic (an int.* subject id). */
  topic: string
}

/** The official Splitpost account (20261225000000). */
export interface OfficialAccount {
  id: string
  username: string
  displayName: string
}
/** An official item in the member's own "From Splitpost" slot on Home. */
export type OfficialItem = Post & { officialKind: 'welcome' | 'announcement'; deliveredAt: string; editedAt: string | null }
export type OfficialCohort = 'founder' | 'creator' | 'fan' | 'tester'
/** The approved, non-sensitive audience criteria only (the server refuses anything else). */
export interface OfficialAudience {
  cohorts?: OfficialCohort[]
  minMemberDays?: number
  maxMemberDays?: number
  onboarding?: 'complete' | 'incomplete'
}
export interface FounderOfficialPost {
  id: string
  kind: 'welcome' | 'announcement'
  body: string
  mediaKind: 'photo' | 'video' | null
  audience: OfficialAudience
  publishedAt: string
  editedAt: string | null
  withdrawnAt: string | null
  /** Counts only: never who. */
  recipients: number
  dismissed: number
  hidden: boolean
}
export interface FounderOfficial {
  setUp: boolean
  account: (OfficialAccount & { followers: number; automaticFollows: number; setUpAt: string }) | null
  eligible: number
  posts: FounderOfficialPost[]
  actions: Array<{ id: number; occurredAt: string; action: string; postId: string | null; kind: string | null; mediaKind: string | null; recipients: number | null }>
}

/** The audience as the server spells it. */
export function officialAudienceJson(a: OfficialAudience): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (a.cohorts && a.cohorts.length > 0) out.cohorts = a.cohorts
  if (a.minMemberDays !== undefined) out.min_member_days = a.minMemberDays
  if (a.maxMemberDays !== undefined) out.max_member_days = a.maxMemberDays
  if (a.onboarding) out.onboarding = a.onboarding
  return out
}
function officialAudienceFrom(j: unknown): OfficialAudience {
  const o = (j ?? {}) as Record<string, unknown>
  return {
    ...(Array.isArray(o.cohorts) ? { cohorts: o.cohorts as OfficialCohort[] } : {}),
    ...(o.min_member_days !== undefined ? { minMemberDays: Number(o.min_member_days) } : {}),
    ...(o.max_member_days !== undefined ? { maxMemberDays: Number(o.max_member_days) } : {}),
    ...(o.onboarding === 'complete' || o.onboarding === 'incomplete' ? { onboarding: o.onboarding } : {}),
  }
}

/** Reads as "splitpost" once look-alike characters are mapped (same rule as the server, 20261225000000). */
export function impersonatesOfficial(name: string): boolean {
  const map: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', $: 's', '@': 'a', '!': 'i', '|': 'i' }
  const s = [...name.toLowerCase()].map((c) => map[c] ?? c).join('').replace(/[^a-z]/g, '')
  return s.includes('splitpost')
}

/** Phone notifications: what a member hears about, and how. */
export type PushChoices = { reactions: boolean; comments: boolean; mentions: boolean; likes: boolean; follows: boolean; posts: boolean; quietHours: boolean; showWords: boolean }
export type PushState = { publicKey: string; thisDevice: boolean; choices: PushChoices }

export interface AppApi {
  /** The signed-in account's own pilot membership state (needs no membership itself). */
  accessState(): Promise<AccessState>
  /** Confirms the signed-in member is at least 18 and has reached the age of majority where they live (once; needs active membership). */
  attestAdult(): Promise<void>
  /** The member's personal referral link code (created on first request), or null before 20261130000000. */
  myReferralCode(): Promise<string | null>
  ownProfile(): Promise<OwnProfile | null>
  saveProfile(input: { username: string; displayName: string }): Promise<void>
  me(): Promise<Me>
  feed(before?: PostCursor, filter?: FeedFilter): Promise<Post[]>
  /**
   * Home (20261231700000): one entry per original post, newest first, paged on
   * (activity, id). Followed posts at their own time, never moved by reposts;
   * posts by people the member doesn't follow at the first repost by someone
   * they follow, with the reposters' names and count. Never the member's own
   * posts, and their own reposts never add or move anything here (UX-43; they
   * still reach their followers). Null before the migration (use feed and
   * feedResurfaced).
   */
  homeFeed(before?: PostCursor, filter?: FeedFilter): Promise<Post[] | null>
  /**
   * When each creator in the member's Clique last posted something the app shows (a video, photo or reaction), from the
   * newest 50 posts of the Clique feed: author id to time (someone missing posted before all of those, or never).
   * Null where the read is unavailable.
   */
  cliqueLatest?(): Promise<CliqueLatest | null>
  /**
   * UX-44 (20261231700000): a member's Followers or Following, newest follow first, 30 a page (before: the
   * last row's followedAt), optionally searched by name or username. Your own always; another member's only
   * while follow_lists_public is on (otherwise not_found). Null before the migration.
   */
  followList(memberId: string, kind: FollowListKind, query?: string, before?: string): Promise<FollowListEntry[] | null>
  member(username: string): Promise<Member | null>
  memberPosts(memberId: string, before?: PostCursor): Promise<Post[]>
  post(id: string): Promise<Post | null>
  comments(postId: string): Promise<Comment[]>
  /** Other members by name and (when the database has profile details) one interest, shared interests first. */
  discover(query?: string, topic?: string): Promise<DiscoverMember[]>
  /**
   * Profile details (20261123000000). Each returns null (or an empty list)
   * when the database doesn't have them yet, so the app works unchanged
   * before that migration is applied.
   */
  topics(): Promise<Topic[] | null>
  myDetails(): Promise<MyDetails | null>
  /** Saves all of the member's details at once and marks first-time setup done. */
  saveDetails(details: ProfileDetails): Promise<void>
  memberDetails(memberId: string): Promise<ProfileDetails | null>
  /**
   * Link in bio (BL-002, 20261221000000): one optional http(s) address. Null
   * reads (and not_available on save) on a database without it.
   */
  myWebsite(): Promise<string | null>
  /** Sets or removes (empty) the member's own link; returns the stored address. */
  setMyWebsite(url: string): Promise<string | null>
  memberWebsite(memberId: string): Promise<string | null>
  /** People the member doesn't follow yet, shared interests first. */
  suggested(): Promise<DiscoverMember[]>
  /** Moderation (20261124000000): unavailable (and never a moderator) on a database without it. */
  moderationAccess(): Promise<ModerationAccess>
  report(target: ReportTarget, targetId: string, reason: ReportReason, details?: string): Promise<void>
  modQueue(status: 'open' | 'resolved'): Promise<ModQueueItem[]>
  modReport(id: string): Promise<ModReport | null>
  modHide(id: string, note?: string): Promise<void>
  modRestore(id: string, note?: string): Promise<void>
  modDismiss(id: string, note?: string): Promise<void>
  /**
   * Profile pictures (20261125000000 and the avatar Edge Function). The
   * browser sends only the cropped 512 x 512 JPEG; the server chooses the
   * path, checks everything and re-encodes it. Links for members without a
   * picture (or not visible) are simply absent; with no function, all are.
   */
  avatarLinks(memberIds: string[]): Promise<Record<string, AvatarLink>>
  uploadAvatar(jpeg: Blob): Promise<void>
  removeAvatar(): Promise<void>
  modStoragePreview(): Promise<StoragePlan>
  modStorageCleanup(planId: string, confirm: string): Promise<{ deleted: number; confirmed: number }>
  /**
   * Feedback (20261126000000). Sending needs pilot membership; the inbox
   * needs the founder cohort. Both are enforced by the database.
   */
  feedbackAccess(): Promise<FeedbackAccess>
  /** requestId: the form's id for this message, reused on retry, so it's stored once. */
  sendFeedback(input: { category: FeedbackCategory; feature: FeedbackFeature; body: string }, requestId: string): Promise<string>
  feedbackInbox(filters: FeedbackFilters, before?: { createdAt: string; id: string }): Promise<FeedbackItem[]>
  feedbackEntry(id: string): Promise<FeedbackEntry | null>
  setFeedbackStatus(id: string, status: FeedbackStatus): Promise<void>
  addFeedbackNote(id: string, note: string): Promise<void>
  /**
   * SP-UX-002 v1.3 S6 (20270126000000 and 20270126400000, held from member Production). null while the switch is
   * off or before the function exists. The member's own submissions and statuses (ux13_feedback), and their own
   * feedback recognition (feedback_recognition).
   */
  myFeedback?(): Promise<MyFeedbackItem[] | null>
  myFeedbackRecognition?(): Promise<MyFeedbackRecognition | null>
  /** Founder: links a later submission to the earlier one it duplicates (status linked). */
  founderLinkFeedback?(id: string, earlierId: string): Promise<void>
  /** Founder: recognises a verified, first submission (feedback_recognition), with a reason; or reverses it. */
  founderRecogniseFeedback?(id: string, reason: string): Promise<void>
  founderReverseFeedbackRecognition?(id: string, reason: string): Promise<void>
  /**
   * SP-PRODUCT-003 v3.1 Package A (20270126900000). The earning rules in force, from the engine's own rows; null when
   * the function is missing (member Production) or unavailable. Read-only.
   */
  earningRules?(): Promise<EarningRules | null>
  /** One step of the membership interest dialog (opened, amount_selected, confirmed, cancelled); never throws. */
  recordSupportInterestStep?(creatorId: string, step: SupportInterestStep): Promise<void>
  /** Founder: non-binding membership interest counts; null when missing. Interest, never revenue. */
  founderMembershipInterest?(): Promise<MembershipInterestReport | null>
  /** Founder: the shadow (proposed v3.1) economy beside the live one; null when missing. Simulation only. */
  founderShadowReport?(): Promise<ShadowReport | null>
  /** Founder: runs the shadow engine once (shadow_engine on); idempotent. */
  founderShadowRun?(): Promise<ShadowRunResult>
  /**
   * SP-PRODUCT-005H (founder_intelligence, 20270129600000): the founder dashboard for the last 7, 28, 90 or 365 days
   * (app_founder_intelligence; founder only, aggregates only, never cached). 'off' while founder_intelligence is off
   * (not_available); null on a database without the function (member Production).
   */
  founderIntelligence?(days: IntelligencePeriod): Promise<FounderIntelligence | 'off' | null>
  /**
   * SP-PRODUCT-005H dashboard glance (founder_intelligence, 20270130300000): the four verdicts and the overview figures
   * for the last 7, 28, 90 or 365 days (app_founder_glance; founder only, aggregates only, never cached), genuine
   * members only, with Connection Points marked simulated. 'off' while founder_intelligence is off (not_available); null on a database
   * without the function (member Production, and Staging before 20270130300000).
   */
  founderGlance?(days: IntelligencePeriod): Promise<FounderGlance | 'off' | null>
  /** Mutes or unmutes another member's reposts on Home (repost_mutes); whether they are muted (null when missing). */
  muteReposts?(memberId: string): Promise<void>
  unmuteReposts?(memberId: string): Promise<void>
  repostsMuted?(memberId: string): Promise<boolean | null>
  /**
   * SP-PRODUCT-003 v3.1 Package C (reactions). postReactions: by post id, for real post ids only ({} when missing).
   * createReaction: the member's take (text, or a photo or video as Create publishes them) on another member's post.
   * postTakes: the takes on a post, newest first, 20 a page (null when missing). The creator's setting: null when missing.
   */
  postReactions?(postIds: string[]): Promise<Record<string, PostReactionInfo>>
  /**
   * SP-PRODUCT-004 2.7 (creator_styling). postStyles: the stored description by post id, unchecked here (textStyle.ts
   * checks it against the text), {} when missing or off. setPostStyle: the author's own live text post; null clears it.
   */
  postStyles?(postIds: string[]): Promise<Record<string, unknown>>
  setPostStyle?(postId: string, style: object | null): Promise<void>
  /**
   * Splitpost v8.1 (20270131600000): a post's colour skin and long-form story. postExtras: by post id, for live, visible
   * posts that have either ({} when none has); null when the function is missing (the migration is not applied: Create
   * then offers neither and every card is Auto). An empty list only asks whether the read exists ({} or null).
   * setPostExtras: the author's own live original post; a null skin is Auto, a null or blank story removes it.
   */
  postExtras?(postIds: string[]): Promise<Record<string, PostExtras> | null>
  setPostExtras?(postId: string, skin: string | null, story: string | null): Promise<void>
  /**
   * SP-PRODUCT-004 3.3 (take_sequencing). createSequencedReaction: a take with its pieces, in one step, once per request
   * id. takeSegments: the pieces of live, visible takes by take id ({} when missing or off). takeClipLinks: signed links
   * for their clips, keyed "takeId:position" ({} when missing, off or playback is stopped).
   */
  createSequencedReaction?(originalId: string, body: string, requestId: string, pieces: SequencePieceInput[]): Promise<string>
  takeSegments?(takeIds: string[]): Promise<Record<string, TakePiece[]>>
  takeClipLinks?(takeIds: string[]): Promise<Record<string, VideoLinks>>
  createReaction?(originalId: string, body: string, requestId: string, media?: { uploadId: string; description?: string } | null): Promise<string>
  postTakes?(postId: string, before?: { at: string; id: string } | null): Promise<Post[] | null>
  reactionSetting?(): Promise<ReactionSetting | null>
  setReactionSetting?(allow: ReactionSetting): Promise<void>
  /**
   * SP-PRODUCT-005C (reaction_permanence). reactionPersistence: the creator's "Keep reactions if you delete a post"
   * (null when missing). setReactionPersistence: on only while the switch is on (not_available when missing).
   * acceptReactionPermanence: the author accepts for the take about to be published with this request id
   * (not_available when missing; permanence_not_offered when the creator did not opt in).
   */
  reactionPersistence?(): Promise<ReactionPersistence | null>
  setReactionPersistence?(keep: boolean): Promise<void>
  acceptReactionPermanence?(originalId: string, requestId: string): Promise<void>
  /**
   * SP-PRODUCT-003 v3.1 Package D (conversations). conversation: null when missing or the post can't be seen.
   * myConversations: null when missing. takeComments: by take id ({} when missing). The writes need the switch.
   */
  conversation?(postId: string): Promise<Conversation | null>
  addConversationComment?(postId: string, body: string, requestId: string, parentId?: string | null): Promise<string>
  /**
   * Splitpost v8.3 photos in comments (20270131980000; behind comment_photos). uploadCommentPhoto: the prepared JPEG
   * through post-media/comment-photo (the database is asked first; then the post photo steps); signal cancels it.
   * addCommentPhoto: the comment (or reply) with that upload, words optional, through app_add_comment_photo.
   * commentPhotoLinks: signed links by comment id ({} on any failure, so the photo shows "couldn't load" with a retry).
   */
  uploadCommentPhoto?(jpeg: Blob, signal?: AbortSignal): Promise<{ uploadId: string; width: number; height: number }>
  addCommentPhoto?(postId: string, body: string, requestId: string, uploadId: string, parentId?: string | null, description?: string | null): Promise<string>
  commentPhotoLinks?(commentIds: string[]): Promise<Record<string, PhotoLinks>>
  setConversationState?(postId: string, state: ConversationState): Promise<void>
  markConversationRead?(postId: string): Promise<void>
  pinComment?(commentId: string, pinned: boolean): Promise<void>
  hideComment?(commentId: string, hidden: boolean): Promise<void>
  myConversations?(limit?: number): Promise<MyConversation[] | null>
  createCommentReaction?(commentId: string, body: string, requestId: string, media?: { uploadId: string; description?: string } | null): Promise<string>
  takeComments?(postIds: string[]): Promise<Record<string, TakeComment>>
  /**
   * SP-PRODUCT-003 v3.1 Package E (activity_centre): Notifications (pages before a time), the bell's counts, marking
   * Notifications seen, and the member's own history. Each answers null (markActivitySeen: nothing) when missing.
   */
  activity?(before?: string | null, limit?: number): Promise<ActivityPage | null>
  activitySummary?(): Promise<ActivitySummary | null>
  markActivitySeen?(): Promise<void>
  myActivity?(before?: string | null, limit?: number): Promise<MyActivityItem[] | null>
  /**
   * SP-PRODUCT-005 (activity_feed, 20270129000000): the unified Activity feed, marking items read, and Mark all as
   * read. activityFeed answers null when the database doesn't have it; the marks do nothing then.
   */
  activityFeed?(before?: string | null, limit?: number): Promise<ActivityFeedPage | null>
  markActivityRead?(keys: string[]): Promise<void>
  markAllActivityRead?(): Promise<void>
  /**
   * Phone notifications (20270131990000, awaiting its own member Production release). pushState: null when the database
   * doesn't have them, the switch is off, or this member can't have them yet; the caller's choices otherwise, and whether
   * the given browser address is registered to them. The others throw not_available when missing.
   */
  pushState?(endpoint: string | null): Promise<PushState | null>
  savePush?(choices: Partial<PushChoices>): Promise<void>
  addPushDevice?(device: { endpoint: string; p256dh: string; auth: string }, timeZone: string | null): Promise<void>
  removePushDevice?(endpoint: string): Promise<void>
  /**
   * Test ads in the feed (20270201000000, awaiting its own member Production release). adTest: null when the database
   * doesn't have them, the switch is off or this member hasn't accepted a notice that covers them; what they are shown
   * otherwise. Recording one never throws: a count that is lost is lost, Home is not disturbed.
   */
  adTest?(): Promise<AdTestState | null>
  /** `place`: only for the founder's campaigns, on a database that has them. */
  adTestShown?(id: string, ad: string, slot: number, place?: 'home' | 'discover'): Promise<void>
  adTestMark?(id: string, what: 'view' | 'click' | 'pass' | 'stay' | 'hide'): Promise<void>
  /** Splitpost is open: how many seconds of this visit so far. */
  adTestVisit?(id: string, seconds: number): Promise<void>
  /** Founder: what happened to the test ads, in totals. Null when the database doesn't have them. */
  founderAdTest?(days: number): Promise<AdTestReport | null>
  founderAdTestSave?(s: AdTestSettings): Promise<void>
  /** Founder: test advertisers and campaigns (20270204000000, awaiting its own member Production release). Null when the database doesn't have them. */
  founderAdCampaigns?(days: number): Promise<AdCampaigns | null>
  founderAdAdvertiserSave?(a: { id: string | null; name: string; madeUp: boolean; permission: string }): Promise<string>
  founderAdCampaignSave?(c: AdCampaignDraft): Promise<string>
  /** Puts a picture or video in the ad-creatives bucket through post-media/ad-file; its path there. */
  founderAdFile?(file: File): Promise<string>
  founderAdDiscover?(on: boolean): Promise<void>
  /** Video measurement (20270202000000, awaiting its own member Production release). Never throws: a lost report is lost. */
  videoPlay?(r: VideoPlayReport): Promise<void>
  /** Founder: the Monetization Lab's totals and assumptions. Null when the database doesn't have them. */
  founderVideoLab?(days: number): Promise<VideoLabReport | null>
  founderVideoLabSave?(s: VideoLabSettings): Promise<void>
  /** Active points and Your path (20270207000000, awaiting their own member Production release): null when the database doesn't have them or they are off. */
  activePoints?(): Promise<ActivePoints | null>
  creatorPath?(): Promise<CreatorPath | null>
  /**
   * Test ads in videos (20270205000000, awaiting its own member Production release). adVideo: null when the database doesn't have
   * them; `preview` answers the founder only, and is never counted. Recording one never throws.
   */
  adVideo?(post: string, preview: boolean): Promise<VideoAdPlan | null>
  adVideoShown?(id: string, post: string, ad: string, spot: number): Promise<void>
  adVideoMark?(id: string, what: 'start' | 'view' | 'finish' | 'skip' | 'click' | 'hide' | 'went_on' | 'fail', seconds?: number): Promise<void>
  /** Founder: null when the database doesn't have them. */
  founderAdVideo?(days: number): Promise<VideoAdReport | null>
  founderAdVideoSave?(s: VideoAdSettings): Promise<void>
  /** Longer videos pilot (20270203000000), founder only: who may post up to 20 minutes; null on a database without it. */
  founderLongVideos?(): Promise<LongVideoPilot | null>
  founderLongVideoMember?(username: string, allowed: boolean): Promise<void>
  /**
   * SP-PRODUCT-005 (profile_reactions, 20270129000000): a member's originals or reactions only (so the tabs never
   * repeat a post), and what the tabs can count. Null when the database doesn't have them.
   */
  memberPostsOfKind?(memberId: string, kind: 'originals' | 'reactions', before?: PostCursor): Promise<Post[] | null>
  memberPostCounts?(memberId: string): Promise<MemberPostCounts | null>
  /**
   * Premium redesign v8 (20270131200000, held from member Production): Home's Reactions rail, newest first, 20 a page
   * (pass the last item's cursor for the next). [] means nothing qualifies (or design_v3 or reactions is off: read
   * app_features to tell); null means the database doesn't have the read (member Production): hide the rail; any
   * other failure throws AppApiError.
   */
  reactionsFeed?(before?: ReactionCursor | null, limit?: number): Promise<ReactionItem[] | null>
  /** Premium redesign v8: Top reactions for a window, at most 20, best first. [], null and errors as reactionsFeed. */
  topReactions?(window: TopReactionsWindow, limit?: number): Promise<TopReactionItem[] | null>
  /**
   * Premium redesign v8 small reads (20270131300000, held from member Production). Each answers null when the database
   * doesn't have it (member Production) or when design_v3 (and, for new posts, the Activity switches) is off; any
   * other failure throws AppApiError.
   * memberSince: the first day (UTC, ISO timestamp) of the month the member joined; null when not visible or unavailable.
   */
  memberSince?(memberId: string): Promise<string | null>
  /** The member's own Insights totals for 7, 28 or 30 days or all time (null), with the previous period and daily reactions. */
  insightsTotals?(days: InsightsPeriod): Promise<InsightsTotals | null>
  /** Activity's "New posts" (originals by people the member follows or has in their Clique), newest first; mark them with markActivityRead. */
  activityNewPosts?(before?: string | null, limit?: number): Promise<NewPostsActivityPage | null>
  /** The first takes (at most perPost, 1 to 20) of up to 50 posts in one call, by post id; posts without takes are absent. */
  postsTakes?(postIds: string[], perPost?: number): Promise<PostTakesBatch | null>
  /** SP-PRODUCT-003 v3.1 Package F (pilot_split): the member's pilot view of My Split, in points only; null when missing. */
  myPilotSplit?(): Promise<PilotSplit | null>
  /**
   * SP-PRODUCT-004 v1.1 B1 (mentions): up to 8 members to offer while writing @ (connected people first). Empty while
   * the switch is off; null when the database doesn't have it.
   */
  mentionSuggestions?(query: string): Promise<MentionSuggestion[] | null>
  /**
   * Photo posts (20261127000000 and the post-media Edge Function). The browser
   * sends only its resized JPEG; the server checks it, makes both stored
   * copies and stores them. Off (false) until the founder turns photos on,
   * and on a database without them.
   */
  photoStatus(): Promise<boolean>
  uploadPhoto(jpeg: Blob): Promise<{ uploadId: string; width: number; height: number }>
  /** Publishes a post with a stored photo (caption optional). requestId as for createPost. */
  createPhotoPost(body: string, requestId: string, uploadId: string, description?: string): Promise<string>
  photoLinks(postIds: string[]): Promise<Record<string, PhotoLinks>>
  /** After deleting a photo post: asks the server to work through the deletion queue now (the schedule guarantees it anyway). */
  requestPhotoCleanup(): Promise<void>
  modReportPhoto(reportId: string): Promise<(PhotoLinks & { description: string | null }) | null>
  mediaStatus(): Promise<MediaStatus>
  modMediaDrain(): Promise<{ deleted: number; failed: number }>
  /** The founder's hosted processing check (one of six). */
  runPhotoCheck(seed: number): Promise<{ ms: number; ok: boolean }>
  /**
   * Video posts (20261213000000 and the post-media Edge Function). The browser
   * checks and, where needed, converts the video to 720p H.264 first; the
   * server checks the stored file again before it can be published. Null (or
   * off) on a database without them.
   */
  videoStatus(): Promise<VideoStatus | null>
  /** Authorises one upload of this size and duration; returns the path and a signed upload token. */
  beginVideoUpload(bytes: number, durationMs: number, purpose: VideoPurpose): Promise<VideoUploadTicket>
  /** Uploads the file with the resumable protocol (6 MB chunks), resuming after a lost connection. */
  uploadVideoFile(ticket: VideoUploadTicket, file: Blob, onProgress: (fraction: number) => void, signal?: AbortSignal): Promise<void>
  /** Asks the server to check the stored file (codec, size, duration); it is refused and removed if it doesn't pass. */
  verifyVideo(uploadId: string): Promise<VideoVerified>
  /** The poster frame (a JPEG), through the same checks as a photo. */
  uploadVideoPoster(uploadId: string, jpeg: Blob): Promise<void>
  /** Publishes a post with a checked video (caption optional). requestId as for createPost. */
  createVideoPost(body: string, requestId: string, uploadId: string): Promise<string>
  videoLinks(postIds: string[]): Promise<Record<string, VideoLinks>>
  /**
   * SP-PRODUCT-007 (20270130600000): at most three of the signed-in member's own live video posts without a poster,
   * newest first, for their own profile to add the posters. Empty where the migration isn't applied or playback is off.
   */
  myVideosWithoutPoster?(): Promise<Array<{ postId: string; uploadId: string }>>
  /** A link to the member's own device-test upload. */
  videoTestLink(uploadId: string): Promise<VideoLinks>
  /** Moderators: the reported video, while the report keeps it. */
  modReportVideo(reportId: string): Promise<VideoLinks | null>
  /** Moderators (20270128400000): a reported sequenced take's pieces, in order, while the report keeps them. */
  modReportTakePieces?(reportId: string): Promise<ReportTakePiece[]>
  founderVideoStatus(): Promise<FounderVideoStatus | null>
  founderRecordDeviceTest(device: DeviceKind, passed: boolean, notes: string): Promise<void>
  founderSetVideoCap(gigabytes: number): Promise<void>
  /** Founder: new video uploads and video playback off together, with a recorded reason. */
  founderVideoEmergencyStop(reason: string): Promise<void>
  following(): Promise<FollowedCreator[]>
  /** requestId: the browser's id for this post, reused on retry, so it's stored once (issue #48). */
  createPost(body: string, requestId?: string): Promise<string>
  deletePost(id: string): Promise<void>
  follow(memberId: string, source?: FollowSource): Promise<void>
  unfollow(memberId: string): Promise<void>
  cliqueAdd(memberId: string): Promise<void>
  cliqueRemove(memberId: string): Promise<void>
  /** Swaps one Clique creator for another followed creator in one step; on failure nothing changes. */
  cliqueReplace(removeId: string, addId: string): Promise<void>
  /**
   * SP-PRODUCT-004 (20270128700000): the most creators My Clique holds (25). null before the migration (member
   * Production today), where the Clique has no limit. Following has no limit either way.
   */
  cliqueLimit?(): Promise<number | null>
  /** Relationships (20261201000000). A muted creator leaves the member's Home; nothing else changes. */
  mute(memberId: string): Promise<void>
  unmute(memberId: string): Promise<void>
  /** Clique first: unseen recent posts from the member's Clique, newest first. Empty before 20261201000000. */
  homePriority(): Promise<Post[]>
  /** Everyone followed, with stage, mute and Support Intent; null before 20261201000000 (use following()). */
  relationships(): Promise<Relationship[] | null>
  /** The member's own audience insight; null before 20261201000000. */
  audience(): Promise<Audience | null>
  /** The member's own current Support Intent for a creator (null: none). undefined before 20261201000000. */
  supportIntent(creatorId: string): Promise<SupportChoice | null | undefined>
  recordSupportIntent(creatorId: string, choice: SupportChoice | 'withdrawn'): Promise<void>
  /** Content (20261202000000). Card details for posts; null before the migration. */
  postMeta(postIds: string[]): Promise<Record<string, PostMeta> | null>
  /** Gives a just-published post its topic (once). */
  setPostTopic(postId: string, topic: string): Promise<void>
  /** The subjects, topics and purposes a creator can label a post with; null before 20270117000000 or while unavailable. */
  postLabelOptions(): Promise<PostLabelOptions | null>
  /** The creator labels of the member's own post; null for anyone else's, or before 20270117000000. */
  /** maxTopics: 3 while ux13_three_topics is on (postTopicLimit), else 2 as before. */
  postCreatorLabels(postId: string, maxTopics?: number): Promise<PostLabels | null>
  /** Sets the creator labels of the member's own post (all of them: an empty choice clears them). Throws not_available before 20270117000000. */
  setPostLabels(postId: string, labels: PostLabels, maxTopics?: number): Promise<PostLabels>
  editPost(postId: string, body: string, topic: string | null): Promise<void>
  postEdits(postId: string): Promise<PostEdit[]>
  save(postId: string): Promise<void>
  unsave(postId: string): Promise<void>
  /** Saved posts, most recently saved first; null before the migration. */
  savedPosts(before?: PostCursor): Promise<Post[] | null>
  repost(postId: string): Promise<void>
  unrepost(postId: string): Promise<void>
  /** Discovery (20261203000000): posts in the member's interests (or one topic) from people they don't follow; null before it. */
  discoverPosts(topic?: string): Promise<Post[] | null>
  /** Posts matching words or a topic name; null before the migration. Nothing about a search is stored. */
  searchPosts(query: string): Promise<Post[] | null>
  /** Records a share (copy link or share sheet). Best effort: sharing still works if this fails. */
  recordShare(postId: string, channel: 'copy_link' | 'share_sheet'): Promise<void>
  /** Search measurement (20261204000000): daily counts only, never the words or the member. Best effort. */
  noteSearch(surface: 'search' | 'focus', hadResults: boolean, topic?: string): Promise<void>
  noteSearchSelection(surface: 'search' | 'focus', topic?: string): Promise<void>
  /** Whether the member has opted in to public previews of their posts (off until they choose); null before 20261204000000. */
  publicPreviewsAllowed(): Promise<boolean | null>
  setPublicPreviews(allowed: boolean): Promise<void>
  /** Rewards (20261205000000), all simulated; null before the migration. */
  myPoints(): Promise<MyPoints | null>
  myPointsHistory(before?: number): Promise<PointsEntry[]>
  /** SP-GAM-002: null wherever the function is not deployed yet (nothing new is shown). */
  connectionProgress(): Promise<ConnectionProgress | null>
  pointsSchedule(): Promise<PointsScheduleItem[] | null>
  /** The server's award for the member's latest action on a post; null before the function exists. */
  latestAward(postId: string, action: AwardAction): Promise<LatestAward | null>
  /** Null when profile scores are switched off, for anyone not authorized, or before the function exists. */
  memberConnection(memberId: string): Promise<MemberConnection | null>
  myReferralJourney(): Promise<ReferralJourney | null>
  /** SP-ACT-001 R2.9 (20270123000000): who joined through my link and places left today; null before the migration. */
  myReferralVisibility?(): Promise<ReferralVisibility | null>
  /** 20261231200000: the member document versions required now, and which the member hasn't accepted (null before the migration). */
  myPolicyStatus(): Promise<PolicyStatus | null>
  /** 20261231200000: accepts exactly the required versions the member was shown. */
  acceptCurrentPolicies(wording: string, versions: Record<string, string>): Promise<PolicyStatus>
  /** SP-ACT-001 R1.6 (20270119000000): what finishing joining asks; null before the migration (the no-access screen stays as it was). */
  joiningStatus(): Promise<JoiningStatus | null>
  /** R1.6: records the 18+ confirmation and the current documents as given now, and claims membership through the link. */
  finishJoining(input: FinishJoiningInput): Promise<FinishJoiningOutcome>
  /** SP-UX-001 (20261231400000). Works before setup (profile may be incomplete). Null before the migration. */
  myMilestones(): Promise<MemberMilestones | null>
  /** Records a milestone the first time only (a replay never moves it); returns all of them. */
  markMilestone(kind: MilestoneKind): Promise<MemberMilestones>
  /**
   * A member's reposts, newest first (activityAt is the repost time); null before the migration. Your own list
   * always; another member's only while profile_reposts is on (20261231700000), otherwise not_found.
   */
  memberShares(memberId: string, before?: PostCursor): Promise<Post[] | null>
  /** Posts resurfaced on Home by followed members' shares (each once), newest resurfacing first; null before the migration. Never for "My Clique". */
  feedResurfaced(): Promise<ResurfacedPost[] | null>
  /** Progressive For you: tier 1, then (fewer than 6) tier 2; null before the migration (use discoverPosts). */
  discoverFeed(topic?: string): Promise<TieredPost[] | null>
  /** Why For you is empty or outside the member's interests only; null when there's nothing to explain or before the migration. */
  discoverEmptyReason(): Promise<DiscoverEmptyReason | null>
  /** SP-UX-002 M6 (20261231900000): the member's own Discover choices and what Discover has learned; null before the migration. */
  discoverSettings(): Promise<DiscoverSettings | null>
  /** Turns the use of the member's saves, comments and reposts in Discover on or off (on again also resets what was learned). */
  setDiscoverPersonalised(on: boolean): Promise<DiscoverSettings>
  /** Makes Discover ignore the member's earlier saves, comments and reposts and start learning again. */
  resetDiscoverLearning(): Promise<DiscoverSettings>
  /** The author's aggregate insights for one of their posts; null before the migration. */
  postInsights(postId: string): Promise<AudienceInsights | null>
  /**
   * The eye on every card (UX-23, decision F3; 20261231500000): unique viewers
   * of the posts the member may see, only where a post has 5 or more (other
   * posts are absent, never 0). Viewers, not views. Null before the migration.
   */
  postViewerCounts(postIds: string[]): Promise<Record<string, number> | null>
  /** The author's aggregate insights across their posts of the last `days` (default 30); null before the migration. */
  myAudienceSummary(days?: number): Promise<AudienceSummary | null>
  /**
   * SP-UX-001 refinement (20261231500000). Every method answers null where the
   * migration (or, for covers, the avatar function's cover routes) isn't
   * deployed yet, so screens fall back as they do today.
   *
   * Profile covers (UX-19): status, links, upload, repositioning and removal.
   * The browser sends only the cropped 1500 x 600 JPEG; the server chooses the
   * path, checks everything and re-encodes it. Links are absent for members
   * without a cover, not visible, or while covers are switched off.
   */
  coverStatus(): Promise<CoverStatus | null>
  coverLinks(memberIds: string[]): Promise<Record<string, CoverLink> | null>
  uploadCover(jpeg: Blob): Promise<void>
  /** Moves the focal point (0 to 1 each way) of the member's own cover; no new upload. */
  setCoverFocus(focalX: number, focalY: number): Promise<CoverStatus | null>
  /** Removes the member's own cover (the server deletes the file); true if there was one. */
  removeCover(): Promise<boolean | null>
  /** Moderators: removes a member's cover with a reason (the member is notified). */
  modRemoveCover(memberId: string, reason: string): Promise<boolean | null>
  /** Boost your score (UX-22): every rule of the version in force, the member's limits left today and progress. Read only. */
  boostOverview(): Promise<BoostOverview | null>
  /** Post Insights (UX-24 Phase 1): Overview, Audience and Attention for one of the author's posts; figures not measured are null. */
  postInsightsDetail(postId: string): Promise<PostInsightsDetail | null>
  /**
   * Post Connection Score (UX-45, 20261231910000) of the given posts: {post id: score}, only where the server
   * returns one (the post_connection_scores switch is on, and 5 or more contributors, or the author's own post at
   * 5 or more viewers). Null before the migration.
   */
  postConnectionScores(postIds: string[]): Promise<Record<string, number> | null>
  /** The author's Post Connection Score section of Post Insights; null before the migration or while switched off. */
  postConnectionScoreDetail(postId: string): Promise<PostConnectionScoreDetail | null>
  /** The creator's top posts of the last `days` (default 30), only those at or above the viewer threshold. */
  myTopPosts(days?: number): Promise<TopPosts | null>
  /** Interactive tour progress (UX-21), for resuming on any device. */
  myTourProgress(): Promise<TourProgress | null>
  /** Records the tour step reached (the same step again changes nothing). Null before the migration: keep it on the device. */
  markTourStep(version: string, step: string): Promise<TourProgress | null>
  /** SP-GAM-003: null wherever the function is not deployed yet. */
  videoSessionStart(postId: string): Promise<VideoSession | null>
  videoSessionReport(session: string, intervals: Array<[number, number] | [number, number, number]>, final: boolean): Promise<VideoReport | null>
  /** The member's share token for a post (records the share; the click itself earns nothing). Null before the function exists. */
  shareLink(postId: string, channel: 'copy_link' | 'share_sheet'): Promise<string | null>
  /** A signed-in member opened someone's shared link. Null before the function exists. */
  openShared(token: string): Promise<{ post: string | null } | null>
  mySimulatedEarnings(): Promise<Array<{ month: string; creatorCents: number }> | null>
  founderReferralQueue(): Promise<ReferralReview[]>
  founderReviewReferral(awardId: number, approve: boolean): Promise<void>
  founderRewardsOverview(): Promise<RewardsOverview | null>
  /** Founder: records SIMULATED net ad revenue for a month (content ads need the creator). Until IP-7 records it from campaigns. */
  founderRecordSimRevenue(month: string, kind: 'content_ad' | 'feed_ad', creatorId: string | null, netCents: number, note: string): Promise<void>
  /** Founder: the SIMULATED close of a finished month; refuses unless it reconciles to the cent. */
  founderCloseMonth(month: string): Promise<{ poolCents: number; points: number; members: number; allocatedCents: number }>
  /** Advertising (20261208000000). One ad for a surface, or null (no match, a cap, or before the migration). */
  adFor(surface: AdSurface, postId?: string): Promise<Ad | null>
  adEvent(impressionId: string, kind: AdEventKind): Promise<void>
  /** The commercial categories with the member's choices; null before the migration. */
  adCategories(): Promise<AdCategory[] | null>
  setAdPreference(category: string, state: 'chosen' | 'excluded' | 'none'): Promise<void>
  clearAdPreferences(): Promise<void>
  myAdExclusions(): Promise<AdExclusion[]>
  removeAdExclusion(kind: AdExclusion['kind'], target: string): Promise<void>
  /** Founder: managed advertising. */
  founderAds(): Promise<AdsAdmin | null>
  founderSaveAdvertiser(a: Partial<Advertiser>): Promise<string>
  founderReviewAdvertiser(id: string, approve: boolean, note?: string): Promise<void>
  founderSaveCampaign(c: Partial<Campaign>): Promise<string>
  /** Publish, pause, resume or end, with the reason recorded (20261231920000; the reason is dropped before it). */
  founderSetCampaignStatus(id: string, status: Campaign['status'], reason?: string): Promise<void>
  /** Delivery against the limit and the status history per campaign; null before 20261231920000. */
  founderAdsLifecycle(): Promise<CampaignLifecycle[] | null>
  /** The public address of a file in the ad-creatives bucket (for the founder's preview); null when it can't be built. */
  adCreativeUrl(path: string): string | null
  founderCampaignReport(id: string): Promise<CampaignReport>
  founderRecordConversions(id: string, month: string, verified: number, note: string, selfReported?: number | null): Promise<void>
  /** Intelligence (20261210000000). Null before the migration. */
  creatorInsights(days: number): Promise<CreatorInsights | null>
  myContributionInsights(): Promise<ContributionInsights | null>
  founderOverview(): Promise<FounderOverview | null>
  /** Early access and the pilot (20261228000000). Null before the migration. */
  founderProgram(): Promise<FounderProgram | null>
  /** Records that the member opened someone else's post (qualifying consumption). Best effort. */
  noteOpen(postId: string): Promise<void>
  founderAttributeCampaignRevenue(id: string, month: string, netCents: number): Promise<{ contentCents: number; feedCents: number }>
  founderAdDemand(): Promise<Array<{ category: string; label: string; members: number | null }>>
  /** Unified onboarding (20261211000000). Null or empty before the migration. */
  myCreatorSetup(): Promise<CreatorSetup | null>
  setCreatorTopics(topics: string[]): Promise<string[]>
  memberCreatorTopics(memberId: string): Promise<string[]>
  myInviter(): Promise<Inviter | null>
  founderRegistration(): Promise<RegistrationSettings | null>
  founderSetRegistration(s: { paused: boolean; totalCap: number; dailyCap: number; perReferrerDailyCap: number }, reason: string): Promise<void>
  founderCreateInvitationLink(maxUses: number | null, days: number, creatorUsername?: string): Promise<string>
  founderInvitationLinks(): Promise<InvitationLink[]>
  founderRevokeInvitationLink(code: string): Promise<void>
  /** Waitlist review and invitations (BL-009, 20261224000000 and the waitlist-bridge function). */
  founderWaitlist(): Promise<WaitlistOverview | null>
  founderWaitlistDecide(ids: string[], decision: 'approved' | 'deferred' | 'declined' | 'pending', cohort?: 'creator' | 'fan' | 'tester'): Promise<number>
  /** SP-PRODUCT-005A: reads the answers of review copies without them and the waitlist-wide counts (waitlist-bridge/recruitment). */
  founderWaitlistRecruitment(): Promise<WaitlistBridgeResult>
  founderWaitlistForget(waitlistId: string): Promise<void>
  founderWaitlistImport(): Promise<WaitlistBridgeResult>
  founderWaitlistSend(): Promise<WaitlistBridgeResult>
  /** SP-PRODUCT-005A invitation waves; null before 20270129700000 (the panel then keeps its single send). */
  founderWaitlistWaves(): Promise<WaitlistWaves | null>
  /** A founder action on a wave: create (value: size limit), add or remove (ids), limit (value), confirm (value: the count seen), cancel. */
  founderWaitlistWave(action: WaitlistWaveAction, waveId: string | null, ids?: string[] | null, value?: number | null): Promise<WaitlistBridgeResult>
  /** A deletion request received by email: removed here and on the waitlist. */
  founderWaitlistForgetEmail(email: string): Promise<WaitlistBridgeResult>
  /** A replacement for an invitation that expired, failed or bounced (after a fresh waitlist check). */
  founderWaitlistReplace(invitationId: string): Promise<WaitlistBridgeResult>
  /** The official account (20261225000000): null before it is set up or before the migration. */
  officialAccount(): Promise<OfficialAccount | null>
  /**
   * The active Splitpost-managed sample creators (app_sample_creators, 20270121000000), for their badge.
   * Null on a database without the function (member Production before the migration): no badge.
   */
  sampleCreators(): Promise<SampleCreator[] | null>
  /** The member's own official items (welcome first, then newest delivery); [] before the migration. */
  officialFeed(): Promise<OfficialItem[]>
  dismissOfficial(postId: string): Promise<void>
  /** Founder only. Null before the migration. */
  founderOfficial(): Promise<FounderOfficial | null>
  founderOfficialAudienceCount(audience: OfficialAudience): Promise<number>
  founderOfficialPublish(p: { body: string; requestId: string; audience: OfficialAudience; mediaId?: string; mediaDescription?: string; welcome?: boolean }): Promise<{ postId: string; recipients: number }>
  founderOfficialEdit(postId: string, body: string): Promise<void>
  founderOfficialWithdraw(postId: string, reason: string): Promise<void>
  requestAdvertising(r: AdvertisingRequest): Promise<string>
  myAdvertising(): Promise<MyAdvertising | null>
  myCampaignReport(campaignId: string): Promise<CampaignReport>
  /** Privacy requests and switches (20261212000000). livePoints is the switch alone: loadFeatures checks the engine too. */
  features(): Promise<Features | null>
  /**
   * Whether the live points engine is installed on this database, whatever its switch says. Its migrations are held
   * back from member Production, where the switch exists (and can be on) while nothing that awards points reads it.
   * Rejects when it can't be told (offline, a server failure).
   */
  livePointsInstalled?(): Promise<boolean>
  /**
   * SP-UX-002 v1.3 S2: the public topic tags of the posts on screen (app_post_topics), read in one call per page of
   * cards, keyed by post id. A post without tags is absent. {} while ux13_post_layout is off or before the function
   * exists. Optional, so an API without it shows no tags.
   */
  postTopics?(postIds: string[]): Promise<Record<string, PostTopicTag[]>>
  /**
   * SP-UX-002 v1.3 S7: the Community Champions ranking for a period (app_champions), read fresh on every call (the
   * server applies opt-outs and blocks on each read and marks the answer Cache-Control: no-store). null while
   * community_champions is off or before 20270126500000. Optional: an API without it shows no Champions.
   */
  champions?(period: ChampionsPeriod): Promise<ChampionsBoard | null>
  /** SP-UX-002 v1.3 S7: the member's own choice to appear in Community Champions (app_champions_set_show). */
  /**
   * The member's own choice to appear. With wording (premium redesign v8, 20270131400000), turning it on records the
   * opt-in wording the member accepted (app_champions_set_show(p_show, p_wording)); without, the earlier call.
   */
  setShowInChampions?(show: boolean, wording?: string): Promise<boolean>
  /**
   * Premium redesign v8 (20270131400000): the current opt-in wording and the member's own. Null where the database
   * doesn't have it (member Production) or Champions is off: keep today's text then.
   */
  championsOptIn?(): Promise<ChampionsOptIn | null>
  /**
   * SP-PRODUCT-005 005D (champions_periods): one view of the Champions board with movement and rising members
   * (app_champions_period, migration 20270129400000_sp005_split_journey.sql), read fresh on every call. Expected JSON:
   *   { "scope": "week" | "month" | "all" | "clique", "show_in_champions": boolean,
   *     "me": { "position": int, "points": number, "movement": int | null } | null,
   *     "rows": [{ "position": int, "display_name": text, "points": number, "movement": int | null, "rising": boolean }],
   *     "rising": [{ "display_name": text, "gained": int }] }
   * movement = previous position minus current position (positive moved up). Founder, sample and test accounts are
   * excluded server-side, opt-outs and blocks applied on every read. null where the function is missing (the board
   * then falls back to app_champions) or while champions_periods is off (not_available).
   */
  championsPeriod?(scope: ChampionsScope): Promise<ChampionsPeriodBoard | null>
  /**
   * SP-PRODUCT-005D leaderboard categories: Top Creators or Top Supporters for one period (app_champions_category,
   * migration 20270130100000_sp005_leaderboard_categories.sql), read fresh on every call, in exactly the shape of
   * app_champions_period (other members' points rounded to the nearest 10, the member's own exact; the same approved
   * privacy notice gate, opt-in, exclusions and blocks; Top Creators empty below 5 other visible members). null where
   * the function is missing (the board then offers Overall only) or while champions_periods is off (not_available).
   */
  championsCategory?(period: ChampionsPeriod, category: ChampionsCategory): Promise<ChampionsPeriodBoard | null>
  /**
   * SP-PRODUCT-005 005D: the member's Connection Points by source (app_my_points_by_source, migration
   * 20270129400000_sp005_split_journey.sql). Expected JSON:
   *   { "sources": [{ "key": text, "label": text | null, "side": "audience" | "creator" | "other", "points": number }] }
   * Keys the app names: clique_views, progression, boost, creator_views, reaction_attribution, qualified_referral,
   * feedback_recognition, legacy. Confirmed points only (pending, reversed and held excluded). null where the function
   * is missing or not_available: My Split then shows no source breakdown.
   */
  myPointsBySource?(): Promise<PointsBySource | null>
  /**
   * SP-PRODUCT-005 005D: the member's recent achievements and milestones (app_my_achievements, migration
   * 20270129400000_sp005_split_journey.sql). Expected JSON (an array, or { "items": [...] }):
   *   [{ "key": text, "title": text, "kind": "level" | "qualification" | "relationship" | "referral" | "creator" | text,
   *      "achieved_at": timestamptz | null, "points": number | null }]
   * achieved_at null = still ahead. Recognition only, never worth points by itself. (Not app_my_milestones: that name
   * already holds onboarding's welcome and tour milestones, myMilestones.) null where the function is
   * missing or not_available: My Split then shows no milestones.
   */
  myAchievements?(): Promise<MyMilestone[] | null>
  /**
   * SP-PRODUCT-005I revised: the member's relationships with the creators in their Clique (app_my_connections,
   * migration 20270130000000_sp005_revised_engine.sql). Expected JSON:
   *   { "in_force": bool, "period_basis": "rolling_30_days" | "calendar_month", "period_days": int, "active_day_minimum": int,
   *     "base_points": int, "tiers": [{ "tier": int, "name": text, "start_months": int, "multiplier": number }],
   *     "relationships": [{ "creator_id": uuid, "username": text, "display_name": text, "name": text, "tier": int,
   *       "multiplier": number, "multiplier_milli": int, "active_months": int, "credited_months": int,
   *       "earn_per_engagement": number, "period": { "started_at", "ends_at", "active_days": int, "days_needed": int },
   *       "next": { "name": text, "multiplier": number, "months_to_next": int } | null }], "redeemable": false }
   * null where the function is missing or not_available (split_journey off): My Split then shows no relationships.
   */
  myConnections?(): Promise<MyConnections | null>
  /**
   * SP-PRODUCT-005I revised: the member's qualification progress (app_my_qualification, migration
   * 20270130000000_sp005_revised_engine.sql). Expected JSON:
   *   { "threshold": int, "provisional": true, "points": number, "points_milli": int, "remaining": number, "progress": number (0..1),
   *     "reached_at": timestamptz | null, "window": { "days", "start", "end", "days_left", "points", "within_window_only" },
   *     "active_days": { "have", "need", "in_days" }, "account_age_days": int,
   *     "checks": { "points", "account_age", "active_days", "verified", "policies", "good_standing", "integrity": bool },
   *     "qualified": bool, "in_force": bool, "redeemable": false, "valuation": "none" }
   * null where the function is missing or not_available (split_journey off): My Split then shows no qualification.
   */
  myQualification?(): Promise<MyQualification | null>
  /**
   * SP-UX-002 v1.3 S5 (20270126600000): "Show fewer posts like this" on a Home suggestion: that topic is not suggested
   * to the member for 30 days. false where the function is missing (member Production before that release; Home then
   * has no suggestions to act on). Optional.
   */
  homeShowFewer?(topic: string): Promise<boolean>
  /** SP-UX-002 v1.3 S5: the founder's Home recommendations status; null where the function is missing. Optional. */
  founderHomeRecommendations?(): Promise<HomeRecommendationsStatus | null>
  /**
   * SP-UX-002 v1.3 coverage (20270126100000): the founder's Home delivery and reach per day and creator cohort over
   * the last `days` days; null where the function is missing. Optional.
   */
  founderHomeMeasurement?(days?: number): Promise<HomeMeasurementRow[] | null>
  /**
   * SP-MVP-EXT-001 (C2, round 3): the member's own Clique loyalty account (app_loyalty_summary): each Clique
   * creator's Boost status. null while clique_loyalty is off or before 20270110000000 (member Production today).
   * Optional: a data layer without it shows the levels as before.
   */
  loyaltySummary?(): Promise<LoyaltySummary | null>
  /**
   * The loyalty member experience (L2, L3): the server's award for a post whose reading session qualified
   * (app_loyalty_award), the one Connection Points balance (app_points_balance) and its activity
   * (app_points_activity). Each answers null while clique_loyalty is off or the function is missing (member
   * Production today), so nothing about loyalty appears. Optional: a data layer without them shows nothing new.
   */
  loyaltyAward?(postId: string): Promise<LoyaltyAward | null>
  pointsBalance?(): Promise<PointsBalance | null>
  pointsActivity?(before?: string | null, limit?: number): Promise<PointsActivityEntry[] | null>
  /**
   * Reading sessions (L1, 20270106000000, switch reading_sessions): null while the switch is off or the functions
   * are missing, which keeps the reading tracker inert. Writes: the tour sandboxes them.
   */
  readingSessionStart?(postId: string, requestId: string): Promise<ReadingStart | null>
  readingSessionReport?(session: string, requestId: string, intervals: ReadingInterval[]): Promise<ReadingState | null>
  readingSessionEnd?(session: string, requestId: string, intervals: ReadingInterval[]): Promise<ReadingState | null>
  /**
   * SP-MVP-EXT-001: the member's own preferences (focus areas, introduction, creator profile, P18 decisions) for the
   * 08 onboarding and settings screens, shown only while their switches are on. Optional: a data layer without it
   * keeps the BL-005 setup.
   */
  memberPreferences?: MemberPreferencesApi
  /**
   * SP-UX-002 v1.3 S4 (20270126300000): My Interests, the topic catalog, topic pages, Popular Posts and the one search,
   * called only while ux13_my_interests or ux13_discover is on. Reads answer null before the migration. Optional: a
   * data layer without it keeps today's screens.
   */
  ux13Topics?: Ux13TopicsApi
  /**
   * SP-MVP-EXT-001 FR-01 (20270111000000, switch goal_discover): For you as the intentional ranking, with the server's
   * explanation for each post, and the member's own ranking choices. Called only while goal_discover is on. The reads
   * answer null when the functions are missing; For you answers available: false while the switch is off, so
   * Discover stays as it is. Optional: a data layer without them keeps today's For you.
   */
  discoverForYou?(limit?: number): Promise<DiscoverForYou | null>
  /**
   * SP-UX-003 D7 (20270118100000). Optional: a data layer without them uses discoverTopicsOf, discoverTopicPostsOf
   * and discoverPeopleCardsOf below. Each degrades on a database without the migration: the 17 legacy topics, the
   * legacy topic's posts (null for a subject with no legacy topic), and People cards made from app_discover_people
   * (no posting topics, as personal interests are never shown as such).
   */
  discoverTopics?(): Promise<DiscoverTopic[] | null>
  discoverTopicPosts?(topic: DiscoverTopic): Promise<Post[] | null>
  discoverPeopleCards?(query?: string, topic?: string): Promise<DiscoverPersonCard[]>
  discoverRankingSettings?(): Promise<DiscoverRankingSettings | null>
  setDiscoverRankingSettings?(choice: { behavioural: boolean; perspectives: string[] }): Promise<DiscoverRankingSettings>
  clearDiscoverRankingSettings?(): Promise<DiscoverRankingSettings | null>
  founderSwitches(): Promise<FounderSwitches | null>
  founderSetSwitch(feature: SwitchFeature, enabled: boolean, reason: string): Promise<void>
  /** Progression (20261217000000); null where it is not applied. */
  myProgress(): Promise<MyProgress | null>
  founderGoals(): Promise<FounderGoals | null>
  founderSetGoals(audience: GoalAudience, targets: Record<string, number>, reason: string): Promise<number>
  founderSettleEligible(reason: string): Promise<{ creatorEntries: number; consumerAllocations: number }>
  /** Progression rules (20261218000000); null where they are not applied. */
  founderProgressionQueue(): Promise<ProgressionQueue | null>
  founderProgressionReport(): Promise<ProgressionReport | null>
  founderDecideQualification(d: { memberId: string; audience: GoalAudience; decision: 'approved' | 'revoked' | 'restored'; reason: string; evidenceRef?: string; memberMessage?: string }): Promise<void>
  founderPlaceHold(h: { memberId: string; scope: 'account' | 'creator_entry' | 'consumer_allocation'; revenueEntryId?: number; settlementId?: number; reason: string; evidenceRef?: string; justification?: string; memberMessage: string }): Promise<number>
  founderReleaseHold(id: number, reason: string): Promise<void>
  /** Pilot closure and activation (20261219000000); null where not applied. */
  myDeletionConsequences(): Promise<DeletionConsequences | null>
  founderActivation(): Promise<Activation | null>
  founderCorrectRevenue(c: { entryId: number; deltaCents: number; kind: 'refund' | 'invalid_activity' | 'correction' | 'restoration'; reason: string; evidenceRef?: string }): Promise<number>
  founderCorrectAllocation(c: { settlementId: number; memberId: string; deltaCents: number; kind: 'invalid_activity' | 'correction' | 'restoration'; reason: string; evidenceRef?: string }): Promise<number>
  submitMemberRequest(kind: MemberRequestKind, details: string): Promise<number>
  myMemberRequests(): Promise<MemberRequest[] | null>
  withdrawMemberRequest(id: number): Promise<void>
  founderMemberRequests(): Promise<FounderMemberRequest[]>
  founderResolveMemberRequest(id: number, completed: boolean, note: string): Promise<void>
  founderDeleteMember(requestId: number, confirmUsername: string): Promise<{ postsRemoved: number; awardsForfeited: number }>
  /** Governance (20261206000000). Blocks: two way, never shown to the blocked member. */
  block(memberId: string): Promise<void>
  unblock(memberId: string): Promise<void>
  /** The members the caller blocked; null before the migration. */
  myBlocks(): Promise<BlockedMember[] | null>
  /** The caller's own restriction or suspension (null: none, or before the migration). */
  myStanding(): Promise<Standing | null>
  /** The caller's moderation notices, newest first; null before the migration. */
  myNotices(): Promise<MemberNotice[] | null>
  markNoticesRead(): Promise<void>
  appeal(noticeId: number, body: string): Promise<void>
  /** immediate: a serious violation acted on at once (skipping the ladder), with the justification in note. */
  modEnforce(
    memberId: string,
    level: EnforcementLevel,
    reason: ReportReason,
    reportId?: string | null,
    days?: number | null,
    note?: string,
    immediate?: boolean,
  ): Promise<void>
  modLift(enforcementId: number, note?: string): Promise<void>
  modMemberRecord(memberId: string): Promise<MemberRecord | null>
  modAppeals(status: 'open' | 'decided'): Promise<ModAppeal[] | null>
  modDecideAppeal(appealId: string, reverse: boolean, note?: string): Promise<void>
  like(postId: string): Promise<void>
  unlike(postId: string): Promise<void>
  /** requestId: as for createPost. */
  addComment(postId: string, body: string, requestId?: string): Promise<string>
  deleteComment(id: string): Promise<void>
  /** Unseen-first strip: followed creators with unseen posts, My Clique first. */
  unseenCreators(): Promise<UnseenCreator[]>
  /** Up to 20 of a creator's most recent unseen posts, oldest first. `before` pages to older ones. */
  catchUp(creatorId: string, before?: { createdAt: string; id: string }): Promise<Post[]>
  /** Records posts the member has viewed (at most 50 per call). A UX signal only, never a reward. */
  markViewed(postIds: string[], basis: ViewBasis): Promise<number>
}

/** Limits that match the database, so people hear about problems before sending. */
export const LIMITS = {
  feedbackMin: 10,
  feedbackMax: 1000,
  feedbackNote: 1000,
  post: 2000,
  comment: 1000,
  username: { min: 3, max: 30 },
  displayName: 50,
  bio: 160,
  followReason: 140,
  topics: 5,
  reportDetails: 500,
  moderationNote: 500,
} as const

/** Same reserved names as the profiles table (supabase/migrations/20261107000000_profiles_and_ops.sql). */
const RESERVED_USERNAMES = new Set([
  'admin',
  'administrator',
  'crevant',
  'support',
  'help',
  'staff',
  'moderator',
  'official',
  'root',
  'system',
  'api',
  'app',
  'auth',
  'tour',
  'sign_in',
  'settings',
  'null',
])

export function usernameProblem(raw: string): string | null {
  const u = raw.trim()
  if (!u) return 'Choose a username.'
  if (u.length < LIMITS.username.min || u.length > LIMITS.username.max) return 'Usernames are 3 to 30 characters.'
  if (!/^[a-z0-9_]+$/.test(u)) return 'Use lowercase letters, numbers and underscores only.'
  if (RESERVED_USERNAMES.has(u) || impersonatesOfficial(u)) return 'That username is reserved. Please choose another.'
  return null
}

export function displayNameProblem(raw: string): string | null {
  const d = raw.trim()
  if (!d) return 'Add the name people will see.'
  if ([...d].length > LIMITS.displayName) return 'Display names are at most 50 characters.'
  if (impersonatesOfficial(d)) return 'That name is reserved for Splitpost. Please choose another.'
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001F\u007F-\u009F]/.test(d)) return 'Remove any special control characters.'
  return null
}

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001F\u007F-\u009F]/

/** A bio or follow statement: optional, one paragraph, within its limit. */
export function shortTextProblem(raw: string, max: number, what: string): string | null {
  const t = raw.trim()
  if (!t) return null
  if ([...t].length > max) return `Keep ${what} to ${max} characters.`
  if (CONTROL.test(t)) return 'Use a single paragraph, without line breaks or special characters.'
  return null
}

/** An error the database (or the app) explains with a known code. */
export class AppApiError extends Error {
  /** The database's SQLSTATE for an otherwise unknown error (diagnostics only; never shown as text). */
  sqlstate?: string
  /** For video_too_long and video_too_large: this member's limit, when it is longer than five minutes. */
  videoMaxSeconds?: number
  constructor(public code: string) {
    super(code)
    this.name = 'AppApiError'
  }
}

const MESSAGES: Record<string, string> = {
  policies_not_accepted: 'Please accept the updated Splitpost terms and policies to continue.',
  versions_changed: "Splitpost's documents were just updated. Reload the page to see the current versions.",
  not_required: 'There is nothing to accept right now.',
  // SP-PRODUCT-005C (20270129580000): the creator did not turn on Keep reactions (wording pending founder approval).
  permanence_not_offered: "This post's creator doesn't let reactions keep their post. You can still publish your reaction.",
  // v8.3 (20270131970000): a new reaction needs a video of the member's own (written, photo and shared-comment reactions refused).
  reaction_video_required: 'Reactions are videos now. Add a comment instead.',
  not_signed_in: 'Please sign in again.',
  profile_incomplete: 'Choose a username and display name first.',
  empty: 'Write something first.',
  too_long: "That's longer than allowed. Please shorten it.",
  posts_body_valid: 'Remove any special control characters and try again.',
  // SP-PRODUCT-007 (visual_first, 20270130500000): a new original post needs a photo or video.
  media_required: 'Add a photo or video to post. The caption is optional.',
  comments_body_valid: 'Remove any special control characters and try again.',
  cannot_follow_self: "You can't follow yourself.",
  cannot_add_self: "You can't add yourself to your Clique.",
  not_following: 'Follow this creator first. Your Clique only includes people you follow.',
  clique_full: 'Your Clique is full for now. Replace or remove someone in it, then try again.',
  not_in_clique: 'That creator is no longer in your Clique. Nothing was changed.',
  already_in_clique: 'That creator is already in your Clique. Nothing was changed.',
  cannot_repost_own: "You can't repost your own post.",
  month_not_over: 'That month is not over yet.',
  already_closed: 'That month is already closed.',
  does_not_reconcile: "The month didn't add up, so nothing was closed. Please tell the team.",
  invalid_query: 'Type at least two letters to search.',
  rate_limited: "You're going a little fast. Please wait a moment and try again.",
  too_many: 'Something went wrong. Please try again.',
  invalid_request: 'Something went wrong. Please try again.',
  request_reused: 'Something changed while sending. Please try again.',
  not_found: "That's no longer available.",
  founder_conflict: 'This referral involves you and was kept for review, so you can decline it here but not approve it. Approving it needs the owner approval with a written justification.',
  no_pilot_access: "Your pilot access isn't active, so this isn't available.",
  username_taken: 'That username is taken. Please choose another.',
  username_reserved: 'That username is reserved for Splitpost. Please choose another.',
  display_name_reserved: 'That name is reserved for Splitpost. Please choose another.',
  official_not_a_creator: "Splitpost's official account can't be added to a Clique or supported.",
  official_not_set_up: "The official account isn't set up yet.",
  invalid_audience: 'Choose the audience by cohort, membership age or onboarding only.',
  welcome_exists: 'There is already a welcome post. Edit it, or withdraw it first.',
  official_limit: 'That is the most official posts for today.',
  username_invalid: 'Use 3 to 30 lowercase letters, numbers or underscores, and not a reserved name.',
  display_name_invalid: 'Display names are 1 to 50 characters, with no special control characters.',
  // IR-1 (20270126700000): app_set_profile refuses a new display name that looks like a password.
  display_name_password_like: 'That looks like a password, not a name. Choose the name people will see.',
  invalid_identity: 'Choose creator, fan or both.',
  bio_too_long: 'Keep your bio to 160 characters.',
  website_invalid: 'Use a web address such as https://example.com (http or https, up to 200 characters).',
  follow_reason_too_long: 'Keep this to 140 characters.',
  invalid_text: 'Use a single paragraph, without line breaks or special characters.',
  too_many_topics: 'Choose up to 5 interests.',
  // SP-MVP-EXT-001 preferences (src/app/api/foundationsCommon.ts keeps these codes).
  focus_unavailable: "This isn't available right now. Nothing was changed.",
  invalid_focus: "One of those choices isn't available any more. Please choose again.",
  consent_required: 'Tick the consent box for that area first, or leave its choices out.',
  creator_profile_unavailable: "This isn't available right now. Nothing was changed.",
  invalid_creator_profile: "One of those choices isn't available any more. Please choose again.",
  description_invalid: 'Use one paragraph of up to 200 characters, without special characters.',
  description_claims_verification: "Splitpost doesn't verify anyone, so please describe it in your own words without saying it's verified.",
  not_displayable: 'That stays private for now and can’t be shown on your profile.',
  observed_summary_unavailable: "This isn't available right now. Nothing was changed.",
  unknown_topic: "One of those interests isn't available any more. Please choose again.",
  not_available: "This isn't available yet. Please try again later.",
  post_labels_unavailable: "Topics and tags aren't available right now. Nothing else was changed.",
  post_labels_not_allowed: "Topics can't be added to this post right now.",
  too_many_post_topics: 'Choose up to 2 tags.',
  // SP-UX-002 v1.3 S4 (AC-4.1-3): the same refusal while ux13_three_topics is on.
  too_many_post_topics_3: 'Choose up to 3 topics.',
  invalid_interest: 'One of those interests isn’t available any more. Please choose again.',
  too_many_interests: 'Choose up to 100 interests.',
  invalid_label: "One of those choices isn't available any more. Please choose again.",
  topic_not_in_subject: 'Choose tags under the topic you picked.',
  label_rejected: "That topic was taken off this post during review, so it can't be added again.",
  subject_mismatch: "That topic doesn't match the one already on this post. Edit the post to change its topic first.",
  already_reported: "You've already reported this. We'll review it.",
  cannot_report_self: "You can't report yourself.",
  invalid_reason: 'Choose a reason from the list.',
  not_moderator: 'Only moderators can do this.',
  not_live: 'This is already hidden or was deleted by its author. Nothing was changed.',
  not_hidden: "This isn't hidden by a moderator, so there's nothing to restore.",
  not_open: 'This report was already resolved. Nothing was changed.',
  not_jpeg: "That photo couldn't be used. Please choose another one.",
  wrong_size: "That photo couldn't be used. Please choose another one.",
  not_decodable: "That photo couldn't be read. Please choose another one.",
  photo_too_large: 'That photo is too large. Please choose one under 15 MB.',
  photo_type: 'Please choose a photo (JPEG, PNG, WebP or HEIC).',
  storage_unavailable: "We couldn't save your picture right now. Please try again.",
  avatar_limit: 'You can change your picture 10 times a day. Please try again tomorrow.',
  plan_expired: 'That check is more than 15 minutes old. Run it again.',
  confirmation_mismatch: 'Type the confirmation exactly as shown.',
  photos_unavailable: "Photo posts aren't available right now. You can still post text.",
  photo_limit: 'You can post 10 photos a day. Please try again tomorrow.',
  storage_full: "Photo storage is full for now. You can still post text, and we're on it.",
  upload_not_ready: 'Something went wrong with that photo. Please add it again.',
  upload_expired: 'That photo took too long to post. Please add it again.',
  covers_unavailable: "Profile covers aren't available yet. Your profile shows the Splitpost cover.",
  cover_limit: 'You can change your cover 10 times a day. Please try again tomorrow.',
  invalid_description: 'Keep the photo description to 250 characters on one line.',
  // Splitpost v8.3 photos in comments (20270131980000).
  comment_photo_limit: 'You can add 20 photos to comments a day. Try again tomorrow, or send just your words.',
  cancelled: 'Sending was cancelled. Your words are still here.',
  photo_not_usable: "That photo couldn't be used. Please choose another one.",
  photo_original_too_large: 'That photo is too large. Please choose one under 25 MB.',
  photo_upload_failed: "We couldn't upload your photo right now. Please try again.",
  feedback_too_short: 'Please write at least 10 characters.',
  not_verified: 'Only a verified submission can be recognised. Set its status to Verified first.',
  duplicate: 'This submission is linked to an earlier one. Recognition goes to the first verified submission.',
  already_recognised: 'This idea has already been recognised.',
  already_reversed: 'This recognition was already reversed.',
  monthly_limit: 'This member was already recognised this month.',
  pilot_limit: 'This member has reached the recognition limit for the pilot.',
  not_eligible: "This account can't receive recognition.",
  rewards_paused: 'Rewards are paused, so nothing can be awarded right now.',
  invalid_category: 'Choose what kind of feedback this is.',
  invalid_status: 'Choose a status from the list.',
  note_required: 'Write a note first.',
  not_founder: 'Only the founder can see this.',
  cannot_block_self: "You can't block yourself.",
  invalid_ad_category: 'Choose commercial categories from the list.',
  sensitive_ad_category: 'Sensitive or prohibited categories are never used for ads.',
  invalid_topic: 'Faith and health content is never used for ads.',
  advertiser_not_approved: 'Approve the advertiser before activating a campaign.',
  already_attributed: 'That campaign month already has its revenue recorded.',
  no_impressions: 'This campaign had no valid impressions that month.',
  creative_missing: 'Upload the image or video to the ad-creatives bucket first (JPEG, PNG or WebP image, or MP4 video up to 8 MB).',
  campaign_live: 'Pause the campaign before editing it.',
  campaign_ended: "An ended campaign can't be changed or restarted.",
  invalid_transition: "That status change isn't allowed. Drafts are published, live campaigns paused, paused ones resumed, and any can be ended.",
  campaign_dates_passed: 'The end date has passed. Change the dates first.',
  delivery_limit_reached: 'This campaign has reached its delivery limit. Raise the limit to resume it.',
  restricted: "You can't post, comment or repost while a restriction is in place. Your notices say when it ends.",
  suspended: 'Your account is suspended. You can still read your notices and appeal.',
  ladder_step_required:
    'Take the earlier step first: a warning before a restriction, a restriction before a suspension (threats, self-harm and hate excepted).',
  cannot_enforce_self: "You can't take action on your own account.",
  not_active: 'This has already ended. Nothing was changed.',
  not_appealable: "This notice can't be appealed.",
  appeal_window_closed: 'Appeals can be made within 30 days, and this one is older.',
  already_appealed: "You've already appealed this. We'll let you know the decision.",
  needs_another_moderator: 'Another moderator decides appeals on your own actions.',
  cannot_decide_own_appeal: "You can't decide your own appeal.",
  too_many_posting_topics: 'Choose up to 3 topics you post about.',
  invalid_posting_topic: 'Choose topics from the list.',
  unknown_member: 'No member has that username.',
  invalid_expiry: 'Choose how many days the link lasts (1 to 366).',
  invalid_max_uses: 'Choose how many people can join with it (1 to 10,000), or leave it empty.',
  request_pending: "You already have a request waiting for review. We'll let you know.",
  request_open: 'You already have a request like this open.',
  sharing_paused: 'Sharing is paused for a moment. Please try again later.',
  reason_required: 'Write a short reason first.',
  every_goal_needs_a_value: 'Give every goal a whole number of 1 or more.',
  unknown_goal: 'That goal is not in the list.',
  goals_not_met: 'This member has not met every goal yet.',
  decision_not_allowed: 'That decision does not follow from the current status.',
  evidence_required: 'A revocation needs an evidence reference and a message to the member.',
  justification_required: 'An account-wide hold needs a documented justification (10 characters or more).',
  correction_too_large: 'That correction would take the amount below zero.',
  pool_too_small: 'The open fan pool is too small for that restoration.',
  on_hold: 'That amount is on hold.',
  video_not_ready: 'Set the video storage cap first (Video posts, below). New video uploads can be switched on once it is set.',
  videos_unavailable: "Video posts aren't available right now. You can still post text.",
  waitlist_bridge_failed: "The waitlist couldn't be reached just now. Nothing was sent. Please try again in a minute.",
  invalid_cohort: 'Choose a cohort for the applicants you approve.',
  replace_still_open: 'That invitation is still open and its email has not failed, so it cannot be replaced yet.',
  replace_already_accepted: 'That person already accepted an invitation.',
  replace_already_replaced: 'That invitation was already replaced.',
  replace_invitations_closed: 'Invitations are closed, so nothing can be sent.',
  replace_not_found: "That invitation wasn't found.",
  invalid_selection: 'Select at least one applicant first.',
  // SP-PRODUCT-005A invitation waves (20270129700000).
  invalid_size: 'Choose a wave size from 1 to 50.',
  draft_exists: 'A wave is already being assembled. Invite or cancel it first.',
  not_shortlisted: 'Only shortlisted applicants who have not been invited can join a wave.',
  already_in_wave: 'One of those applicants is already in another wave.',
  wave_full: "That would go over the wave's size limit. Raise the limit or choose fewer people.",
  below_members: 'The limit cannot be below the number of people already in the wave.',
  wave_empty: 'Add at least one shortlisted applicant to the wave first.',
  wave_changed: 'The wave changed since you looked at it. Check it again, then confirm.',
  wave_not_draft: 'That wave was already invited or cancelled, so it cannot change.',
  wave_not_found: "That wave wasn't found.",
  invitations_closed: 'Invitations are closed, so nothing can be sent.',
  // Client only (founder decision, Dec 27): a photo chosen for a reaction, which is a video.
  reaction_video_only: "Reactions are videos. Choose a video; photos can't be a reaction. To share a few words, add a comment.",
  media_unsupported: "That file isn't a photo or a video Splitpost can use. Choose a photo (JPEG, PNG, HEIC) or a video (MP4 or MOV).",
  not_tester: 'Only the founder and testers can run the video device test.',
  // v8.3: the app now fits every video of up to 5 minutes under the limit as it gets it ready, so this is only seen when
  // even that couldn't (never for a normal phone video). The words say what the member can do; no file sizes.
  ad_name_taken: 'There is already an advertiser with that name.',
  ad_address: 'A real business needs its web address. A made up one has none.',
  ad_permission_needed: "Record the business's permission first. Its ads can't be turned on without it.",
  ad_file_missing: "The ad's picture isn't there yet, or isn't a JPEG, PNG or WebP. Add it first.",
  video_too_large: "That video is too large to post, even after we made it smaller. Videos can be up to 5 minutes. Please trim it or choose another one.",
  // v8.3: Storage refused a file the database allowed (its project-wide upload limit is lower), even after the app made
  // it fit under 50 MB. The code lets the founder find it.
  video_storage_limit: "That video is too large for Splitpost to take right now, even after we made it smaller. Please try a shorter video. If it keeps happening, tell us (code VIDEO-SIZE-LIMIT).",
  video_too_long: 'That video is longer than five minutes. Please trim it and try again.',
  video_limit: 'You can post 5 videos a day. Please try again tomorrow.',
  // SP-PRODUCT-004 3.3 (sequenced takes).
  invalid_segments: "Something in your sequence isn't right. Check each piece and try again.",
  segment_text_invalid: 'Each line of text needs words, up to 280 characters.',
  segment_point_outside: 'A moment you chose is past the end of the original.',
  pauses_too_close: 'Leave at least a second between pauses.',
  segments_too_long: 'Your clips together can run up to 5 minutes.',
  pilot_full: 'The pilot is full: up to 10 members. Remove someone first.',
  member_not_found: "There is no active member with that username.",
  video_quota: "You've used all your space for videos. Delete an older video post to add a new one.",
  video_codec: "That video couldn't be used. Please choose another one.",
  video_dimensions: "That video couldn't be used. Please choose another one.",
  video_size: 'Something went wrong with that video. Please add it again.',
  video_missing: "That file has no picture we can use. Please choose a video.",
  not_mp4: "That video couldn't be used. Please choose another one.",
  upload_missing: "The upload didn't finish. Please add the video again.",
  video_upload_failed: "We couldn't upload your video right now. Please try again.",
  video_source_too_large: 'That video is too large to prepare here. Please choose a smaller one: up to 5 minutes, under 2 GB; longer ones, under 6 GB.',
  video_not_supported: "This browser can't prepare videos. Please update it, or try Chrome or Safari.",
  video_hevc: "This phone saved the video in a format (HEVC) this browser can't convert. In your camera settings choose Most Compatible (iPhone) or turn off HEVC (Android), record again, and try once more.",
  video_not_readable: "We couldn't read that video. Please choose another one.",
  video_canceled: 'Stopped. Your video was not uploaded.',
  use_delete_account: 'Complete a deletion request by deleting the account.',
  cannot_delete_founder: "A founder account can't be deleted here.",
  escalate_to_founder: 'Action against a moderator or the founder is decided by the founder. Hide the content if it is urgent, then let the founder know.',
  network: "We couldn't reach Splitpost. Check your connection and try again.",
  media_unreachable: "Splitpost's photo and video service didn't answer, so nothing was saved. Your connection is fine, and text posts still work. Please try again in a moment; if it keeps happening, tell us (code MEDIA-UNREACHABLE).",
  unknown: 'Something went wrong. Please try again.',
}

export function messageFor(error: unknown): string {
  const code = error instanceof AppApiError ? error.code : 'unknown'
  const minutes = error instanceof AppApiError && error.videoMaxSeconds ? Math.floor(error.videoMaxSeconds / 60) : 0
  if (minutes > 5 && code === 'video_too_long') return `That video is longer than ${minutes} minutes. Please trim it and try again.`
  if (minutes > 5 && code === 'video_too_large') return MESSAGES.video_too_large.replace('up to 5 minutes', `up to ${minutes} minutes`)
  return MESSAGES[code] ?? MESSAGES.unknown
}

type PgError = { message?: string; code?: string; details?: string } | null

/** Turns a Supabase error into a known code (never shows raw database text to people). */
export function toAppError(err: PgError): AppApiError {
  if (!err) return new AppApiError('unknown')
  const msg = err.message ?? ''
  const text = `${msg} ${err.details ?? ''}`
  if (err.code === '23505' && /username/.test(text)) return new AppApiError('username_taken')
  // The app functions raise their code as the whole message.
  // A document became required while the app was open: PolicyGate asks again and shows it (policyRefusal.ts).
  if (msg === 'policies_not_accepted') notePolicyRefusal()
  if (Object.prototype.hasOwnProperty.call(MESSAGES, msg)) return new AppApiError(msg)
  // Table rules report the constraint's name.
  if (/posts_body_valid/.test(text)) return new AppApiError('posts_body_valid')
  if (/comments_body_valid/.test(text)) return new AppApiError('comments_body_valid')
  if (/profiles_username_(format|not_reserved)/.test(text)) return new AppApiError('username_invalid')
  if (/profiles_display_name_valid/.test(text)) return new AppApiError('display_name_invalid')
  if (/fetch|network/i.test(msg)) return new AppApiError('network')
  const unknown = new AppApiError('unknown')
  if (err.code && /^[0-9A-Z]{5}$/.test(err.code)) unknown.sqlstate = err.code
  return unknown
}

type PostRow = {
  id: string
  author_id: string
  author_username: string
  author_display_name: string
  body: string
  created_at: string
  like_count: number | string
  comment_count: number | string
  liked_by_me: boolean
  author_in_my_clique: boolean
  is_mine: boolean
  media?: unknown
  activity_at?: string
  reason?: string | null
  topic?: string | null
  reposted_by_id?: string | null
  reposted_by_username?: string | null
  reposted_by_display_name?: string | null
  reposters?: unknown
  reposter_count?: number | string | null
  // SP-UX-002 v1.3 S5 (20270126600000): Home suggestions (null with ux13_home_suggestions off).
  is_suggestion?: boolean | null
  suggestion_reason?: string | null
  suggestion_topic?: string | null
  suggestion_label?: string | null
  divider?: string | null
}

const num = (v: number | string | null | undefined) => Number(v ?? 0)

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** app_post_reactions (20270127100000) as the app reads it. Anything unexpected is left out, never guessed. */
export function toPostReactions(data: unknown): Record<string, PostReactionInfo> {
  const out: Record<string, PostReactionInfo> = {}
  if (!data || typeof data !== 'object' || Array.isArray(data)) return out
  const member = (v: unknown): MemberSummary | null => {
    const m = (v ?? null) as Record<string, unknown> | null
    return m && typeof m.id === 'string' && typeof m.username === 'string' && typeof m.display_name === 'string'
      ? { id: m.id, username: m.username, displayName: m.display_name }
      : null
  }
  for (const [id, raw] of Object.entries(data as Record<string, unknown>)) {
    if (!UUID_RE.test(id) || !raw || typeof raw !== 'object') continue
    const x = raw as Record<string, unknown>
    let reaction: PostReaction | null = null
    const rx = (x.reaction ?? null) as Record<string, unknown> | null
    if (rx && typeof rx === 'object') {
      const state = rx.state === 'available' || rx.state === 'removed' ? rx.state : 'unavailable'
      const o = (rx.original ?? null) as Record<string, unknown> | null
      const author = o ? member({ id: o.author_id, username: o.author_username, display_name: o.author_display_name }) : null
      const original: ReactionOriginal | null =
        state === 'available' && o && typeof o.id === 'string' && author
          ? { id: o.id, author, body: typeof o.body === 'string' ? o.body : '', createdAt: String(o.created_at ?? ''), media: toMedia(o.media) }
          : null
      reaction = { state: original ? 'available' : state === 'available' ? 'unavailable' : state, originalCreator: member(rx.original_creator), original }
      // SP-PRODUCT-005C (20270129580000): only what the server sends, never guessed.
      if (original && o?.retained === true) original.retained = true
      if (REACTION_ORIGINAL_STATES.includes(rx.original_state as ReactionOriginalState)) reaction.originalState = rx.original_state as ReactionOriginalState
      if (typeof rx.permanent === 'boolean') reaction.permanent = rx.permanent
      if (!original && state === 'available' && rx.original_state === 'account_deleted' && o && o.retained === true && typeof o.id === 'string' && o.author_id == null) {
        reaction.formerOriginal = { id: o.id, body: typeof o.body === 'string' ? o.body : '', createdAt: String(o.created_at ?? ''), media: toMedia(o.media) }
        reaction.state = 'removed'
      }
    }
    out[id] = { takes: num(x.takes as number), takeAllowed: x.take_allowed === true, reaction }
    if (typeof x.permanence_offered === 'boolean') out[id].permanenceOffered = x.permanence_offered
  }
  return out
}

function toMemberSummary(v: unknown): MemberSummary | null {
  const m = (v ?? null) as Record<string, unknown> | null
  return m && typeof m === 'object' && typeof m.id === 'string' && typeof m.username === 'string' && typeof m.display_name === 'string'
    ? { id: m.id, username: m.username, displayName: m.display_name }
    : null
}

/** A comment's photo (app_conversation's media, 20270131980000): a photo with a usable shape, else null. */
export function toCommentPhoto(v: unknown): PhotoMedia | null {
  const m = toMedia(v)
  return m && m.kind === 'photo' ? m : null
}

/** app_conversation (20270127200000) as the app reads it. A comment without its author is left out, never guessed. */
export function toConversation(data: unknown): Conversation | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  const r = data as Record<string, unknown>
  if (typeof r.post_id !== 'string') return null
  const comments: ConversationComment[] = []
  for (const raw of Array.isArray(r.comments) ? r.comments : []) {
    const c = (raw ?? {}) as Record<string, unknown>
    const author = toMemberSummary(c.author)
    if (typeof c.id !== 'string' || !author) continue
    comments.push({
      id: c.id,
      parentId: typeof c.parent_id === 'string' ? c.parent_id : null,
      rootId: typeof c.root_id === 'string' ? c.root_id : null,
      author,
      replyTo: toMemberSummary(c.reply_to),
      body: typeof c.body === 'string' ? c.body : '',
      createdAt: String(c.created_at ?? ''),
      isMine: c.is_mine === true,
      hidden: c.hidden === true,
      // Splitpost v8.3 (20270131980000): only a photo with a usable shape; anything else reads as none.
      media: toCommentPhoto(c.media),
    })
  }
  return {
    postId: r.post_id,
    enabled: r.enabled === true,
    isCreator: r.is_creator === true,
    state: r.state === 'following' || r.state === 'muted' ? r.state : 'none',
    readAt: typeof r.read_at === 'string' ? r.read_at : null,
    unread: num(r.unread as number),
    pinnedId: typeof r.pinned_id === 'string' ? r.pinned_id : null,
    comments,
  }
}

const ACTIVITY_KINDS = new Set<ActivityKind>(['like', 'comment', 'reply', 'mention', 'take', 'follow', 'repost'])
const MY_ACTIVITY_KINDS = new Set<MyActivityKind>(['comment', 'take', 'repost', 'like', 'save'])

/** app_activity (20270127300000) as the app reads it. An item without its actor or of an unknown kind is left out. */
export function toActivityPage(data: unknown): ActivityPage | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  const r = data as Record<string, unknown>
  const items: ActivityItem[] = []
  for (const raw of Array.isArray(r.items) ? r.items : []) {
    const x = (raw ?? {}) as Record<string, unknown>
    const actor = toMemberSummary(x.actor)
    if (!actor || !ACTIVITY_KINDS.has(x.kind as ActivityKind) || typeof x.at !== 'string') continue
    items.push({
      kind: x.kind as ActivityKind,
      at: x.at,
      actor,
      postId: typeof x.post_id === 'string' ? x.post_id : null,
      commentId: typeof x.comment_id === 'string' ? x.comment_id : null,
      excerpt: typeof x.excerpt === 'string' ? x.excerpt : null,
      isNew: x.new === true,
    })
  }
  return { seenAt: typeof r.seen_at === 'string' ? r.seen_at : null, items }
}

/** app_activity_new_posts (premium redesign v8, 20270131300000) as the app reads it. */
export function toNewPostsActivityPage(data: unknown): NewPostsActivityPage | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  const r = data as Record<string, unknown>
  const items: NewPostActivityItem[] = []
  for (const raw of Array.isArray(r.items) ? r.items : []) {
    const x = (raw ?? {}) as Record<string, unknown>
    const actor = toMemberSummary(x.actor)
    if (!actor || x.kind !== 'post' || typeof x.at !== 'string' || typeof x.key !== 'string' || typeof x.post_id !== 'string') continue
    items.push({
      key: x.key,
      kind: 'post',
      at: x.at,
      actor,
      postId: x.post_id,
      commentId: null,
      excerpt: typeof x.excerpt === 'string' ? x.excerpt : null,
      unread: x.unread === true,
      media: toMedia(x.media),
    })
  }
  return { readThrough: typeof r.read_through === 'string' ? r.read_through : null, items }
}

function toInsightsCounts(data: unknown): InsightsCounts | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  const r = data as Record<string, unknown>
  return { likes: num(r.likes as number), comments: num(r.comments as number), saves: num(r.saves as number), reactions: num(r.reactions as number), reposts: num(r.reposts as number) }
}

/** app_insights_totals (premium redesign v8, 20270131300000) as the app reads it. */
export function toInsightsTotals(data: unknown): InsightsTotals | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  const r = data as Record<string, unknown>
  const totals = toInsightsCounts(r.totals)
  if (!totals) return null
  return {
    days: typeof r.days === 'number' ? r.days : null,
    totals,
    previous: toInsightsCounts(r.previous),
    dailyReactions: (Array.isArray(r.daily_reactions) ? r.daily_reactions : [])
      .map((d) => (d ?? {}) as Record<string, unknown>)
      .filter((d) => typeof d.day === 'string')
      .map((d) => ({ day: d.day as string, count: num(d.count as number) })),
  }
}

/** app_activity_feed (SP-PRODUCT-005, 20270129000000) as the app reads it. */
export function toActivityFeedPage(data: unknown): ActivityFeedPage | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  const r = data as Record<string, unknown>
  const items: ActivityFeedItem[] = []
  for (const raw of Array.isArray(r.items) ? r.items : []) {
    const x = (raw ?? {}) as Record<string, unknown>
    const actor = toMemberSummary(x.actor)
    if (!actor || !ACTIVITY_KINDS.has(x.kind as ActivityKind) || typeof x.at !== 'string' || typeof x.key !== 'string') continue
    items.push({
      key: x.key,
      kind: x.kind as ActivityKind,
      at: x.at,
      actor,
      postId: typeof x.post_id === 'string' ? x.post_id : null,
      commentId: typeof x.comment_id === 'string' ? x.comment_id : null,
      excerpt: typeof x.excerpt === 'string' ? x.excerpt : null,
      unread: x.unread === true,
      media: toMedia(x.media),
    })
  }
  return { readThrough: typeof r.read_through === 'string' ? r.read_through : null, items }
}

/**
 * app_my_conversations as the app reads it: the fields every version sends, and SP-PRODUCT-007H's additive ones only
 * where present (left undefined otherwise, so an older server's rows draw exactly as before).
 */
export function toMyConversations(data: unknown): MyConversation[] {
  const out: MyConversation[] = []
  for (const raw of Array.isArray(data) ? data : []) {
    const x = (raw ?? {}) as Record<string, unknown>
    const author = toMemberSummary(x.author)
    if (typeof x.post_id !== 'string' || !author) continue
    const c: MyConversation = {
      postId: x.post_id,
      author,
      excerpt: typeof x.excerpt === 'string' ? x.excerpt : '',
      lastActivity: typeof x.last_activity === 'string' ? x.last_activity : null,
      unread: num(x.unread as number),
    }
    if (typeof x.reply_count === 'number' && Number.isFinite(x.reply_count)) c.replyCount = Math.max(0, x.reply_count)
    if ('media' in x) c.media = toMedia(x.media)
    if (Array.isArray(x.latest_replies)) {
      c.latestReplies = []
      for (const r of x.latest_replies as Array<Record<string, unknown> | null>) {
        const a = toMemberSummary(r?.author)
        if (!r || !a || typeof r.id !== 'string' || typeof r.body !== 'string' || typeof r.created_at !== 'string') continue
        c.latestReplies.push({ id: r.id, author: a, body: r.body, createdAt: r.created_at })
      }
      c.latestReplies = c.latestReplies.slice(0, 2)
    }
    if ('newest_unread_id' in x) c.newestUnreadId = typeof x.newest_unread_id === 'string' ? x.newest_unread_id : null
    out.push(c)
  }
  return out
}

/** app_my_activity (20270127300000) as the app reads it. */
export function toMyActivity(data: unknown): MyActivityItem[] {
  const out: MyActivityItem[] = []
  for (const raw of Array.isArray(data) ? data : []) {
    const x = (raw ?? {}) as Record<string, unknown>
    const author = toMemberSummary(x.author)
    if (!author || !MY_ACTIVITY_KINDS.has(x.kind as MyActivityKind) || typeof x.at !== 'string' || typeof x.post_id !== 'string') continue
    out.push({
      kind: x.kind as MyActivityKind,
      at: x.at,
      postId: x.post_id,
      commentId: typeof x.comment_id === 'string' ? x.comment_id : null,
      excerpt: typeof x.excerpt === 'string' ? x.excerpt : null,
      author,
      postExcerpt: typeof x.post_excerpt === 'string' ? x.post_excerpt : '',
    })
  }
  return out
}

/** The qualification checks of the pilot (Package B's sim.shadow_eligibility), in the order the app lists them. */
export const PILOT_CHECKS = ['points', 'account_age', 'active_days', 'verified', 'policies', 'good_standing'] as const
export type PilotCheck = (typeof PILOT_CHECKS)[number]
/**
 * SP-PRODUCT-003 v3.1 Package F: the member's view of the pilot (shadow) economy, in points only. There is no money
 * value anywhere in it: the research valuation stays in the founder's report.
 */
export type PilotSplit = {
  configVersion: string
  points: { lifetime: number; available: number; pending: number; simulatedRedeemed: number }
  progress: { target: number; available: number; remaining: number }
  qualification: {
    checks: Array<{ key: PilotCheck; met: boolean }>
    eligible: boolean
    qualified: boolean
    activeDays: number
    requiredActiveDays: number
    windowDays: number
    accountAgeDays: number
    minPoints: number
  }
  levels: Array<{ level: number; name: string; fromWeek: number; points: number }>
  relationships: Array<{
    creator: MemberSummary
    level: number
    levelName: string
    pointsPerRead: number
    weeks: number
    nextLevelName: string | null
    nextPointsPerRead: number | null
    weeksToNext: number | null
  }>
  readersByLevel: Array<{ level: number; name: string; readers: number }>
  posts: Array<{ postId: string; excerpt: string; createdAt: string; points: number; reads: number; reactionPoints: number }>
  /** Recognition only: worked out from lifetime points when read, never recorded, never worth a point. */
  milestones: Array<{ points: number; name: string; reached: boolean }>
}

/** app_my_pilot_split (20270127400000) as the app reads it; null when the answer has no shape the app can use. */
export function toPilotSplit(data: unknown): PilotSplit | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  const r = data as Record<string, unknown>
  const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
  const list = (v: unknown) => (Array.isArray(v) ? v.map(obj) : [])
  const n = (v: unknown) => {
    const x = Number(v ?? 0)
    return Number.isFinite(x) ? x : 0
  }
  const nOrNull = (v: unknown) => (v === null || v === undefined ? null : n(v))
  const pts = obj(r.points)
  const prog = obj(r.progress)
  const q = obj(r.qualification)
  const checks = obj(q.checks)
  if (typeof r.config_version !== 'string' || !('lifetime' in pts) || !('target' in prog)) return null
  const relationships: PilotSplit['relationships'] = []
  for (const x of list(r.relationships)) {
    const creator = toMemberSummary(x.creator)
    if (!creator || typeof x.level_name !== 'string') continue
    relationships.push({
      creator,
      level: n(x.level),
      levelName: x.level_name,
      pointsPerRead: n(x.points_per_read),
      weeks: n(x.weeks),
      nextLevelName: typeof x.next_level_name === 'string' ? x.next_level_name : null,
      nextPointsPerRead: nOrNull(x.next_points_per_read),
      weeksToNext: nOrNull(x.weeks_to_next),
    })
  }
  return {
    configVersion: r.config_version,
    points: { lifetime: n(pts.lifetime), available: n(pts.available), pending: n(pts.pending), simulatedRedeemed: n(pts.simulated_redeemed) },
    progress: { target: n(prog.target), available: n(prog.available), remaining: n(prog.remaining) },
    qualification: {
      checks: PILOT_CHECKS.filter((k) => k in checks).map((k) => ({ key: k, met: checks[k] === true })),
      eligible: q.eligible === true,
      qualified: q.qualified === true,
      activeDays: n(q.active_days),
      requiredActiveDays: n(q.required_active_days),
      windowDays: n(q.window_days),
      accountAgeDays: n(q.account_age_days),
      minPoints: n(q.min_points),
    },
    levels: list(r.levels)
      .filter((x) => typeof x.name === 'string')
      .map((x) => ({ level: n(x.level), name: x.name as string, fromWeek: n(x.from_week), points: n(x.points) })),
    relationships,
    readersByLevel: list(r.readers_by_level)
      .filter((x) => typeof x.name === 'string')
      .map((x) => ({ level: n(x.level), name: x.name as string, readers: n(x.readers) })),
    posts: list(r.posts)
      .filter((x) => typeof x.post_id === 'string' && UUID_RE.test(x.post_id))
      .map((x) => ({
        postId: x.post_id as string,
        excerpt: typeof x.excerpt === 'string' ? x.excerpt : '',
        createdAt: typeof x.created_at === 'string' ? x.created_at : '',
        points: n(x.points),
        reads: n(x.reads),
        reactionPoints: n(x.reaction_points),
      })),
    milestones: list(r.milestones)
      .filter((x) => typeof x.name === 'string')
      .map((x) => ({ points: n(x.points), name: x.name as string, reached: x.reached === true })),
  }
}

/** Splitpost v8.1 (20270131600000): a post's colour skin (a curated id, or null for Auto) and long-form story. */
export type PostExtras = { skin: string | null; story: string | null }

/** app_post_extras as the app reads it: unknown skins read as Auto, an empty story as none; entries with neither are left out. */
export function toPostExtras(data: unknown): Record<string, PostExtras> {
  const out: Record<string, PostExtras> = {}
  if (!data || typeof data !== 'object' || Array.isArray(data)) return out
  for (const [id, raw] of Object.entries(data as Record<string, unknown>)) {
    if (!UUID_RE.test(id) || !raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const x = raw as Record<string, unknown>
    const skin = typeof x.skin === 'string' && /^[a-z]{1,20}$/.test(x.skin) ? x.skin : null
    const story = typeof x.story === 'string' && x.story.trim() !== '' ? x.story : null
    if (skin || story) out[id] = { skin, story }
  }
  return out
}

/** app_take_comments (20270127200000) as the app reads it. */
export function toTakeComments(data: unknown): Record<string, TakeComment> {
  const out: Record<string, TakeComment> = {}
  if (!data || typeof data !== 'object' || Array.isArray(data)) return out
  for (const [id, raw] of Object.entries(data as Record<string, unknown>)) {
    if (!UUID_RE.test(id) || !raw || typeof raw !== 'object') continue
    const x = raw as Record<string, unknown>
    const c = (x.comment ?? null) as Record<string, unknown> | null
    const comment =
      x.state === 'available' && c && typeof c.id === 'string' && typeof c.post_id === 'string'
        ? { id: c.id, postId: c.post_id, body: typeof c.body === 'string' ? c.body : '', createdAt: String(c.created_at ?? '') }
        : null
    out[id] = { state: comment ? 'available' : x.state === 'removed' ? 'removed' : 'unavailable', author: toMemberSummary(x.author), comment }
  }
  return out
}

export function toPost(r: PostRow): Post {
  return {
    id: r.id,
    author: { id: r.author_id, username: r.author_username, displayName: r.author_display_name },
    body: r.body,
    createdAt: r.created_at,
    likeCount: num(r.like_count),
    commentCount: num(r.comment_count),
    likedByMe: r.liked_by_me,
    authorInMyClique: r.author_in_my_clique,
    isMine: r.is_mine,
    media: toMedia(r.media),
    ...(r.activity_at ? { activityAt: r.activity_at } : {}),
    ...(r.reason ? { reason: r.reason } : {}),
    ...(r.topic ? { topic: r.topic } : {}),
    // A reposter the server doesn't name (not a visible member) is never shown as "null".
    ...(r.reposted_by_id && r.reposted_by_username && r.reposted_by_display_name
      ? { repostedBy: { id: r.reposted_by_id, username: r.reposted_by_username, displayName: r.reposted_by_display_name } }
      : {}),
    ...(r.reposters !== undefined ? toReposters(r.reposters, r.reposter_count) : {}),
    ...(r.is_suggestion === true && typeof r.suggestion_label === 'string' && r.suggestion_label !== ''
      ? {
          suggestion: {
            reason: r.suggestion_reason === 'popular' ? ('popular' as const) : ('interest' as const),
            label: r.suggestion_label,
            topic: r.suggestion_topic ?? null,
            divider: r.divider ?? null,
          },
        }
      : {}),
  }
}

/** Premium redesign v8 (20270131200000): a reaction's media as app_reactions_feed and app_top_reactions return it. */
export function toReactionMedia(x: unknown): ReactionMediaInfo | null {
  if (!x || typeof x !== 'object') return null
  const r = x as Record<string, unknown>
  if (r.kind !== 'photo' && r.kind !== 'video') return null
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  return {
    kind: r.kind,
    source: r.source === 'sequence' ? 'sequence' : 'post',
    width: n(r.width),
    height: n(r.height),
    hasPoster: r.has_poster === true,
    durationSeconds: n(r.duration_seconds),
  }
}

/** Premium redesign v8: rows of app_reactions_feed as the app reads them; rows it can't read are left out. */
export function toReactionItems(data: unknown): ReactionItem[] {
  if (!Array.isArray(data)) return []
  const out: ReactionItem[] = []
  for (const x of data) {
    if (!x || typeof x !== 'object') continue
    const r = x as Record<string, unknown>
    const str = (v: unknown) => (typeof v === 'string' ? v : null)
    const id = str(r.reaction_id)
    const reactorId = str(r.reactor_id)
    const originalId = str(r.original_post_id)
    const creatorId = str(r.original_creator_id)
    const createdAt = str(r.created_at)
    if (!id || !reactorId || !originalId || !creatorId || !createdAt) continue
    out.push({
      id,
      createdAt,
      body: str(r.body) ?? '',
      media: toReactionMedia(r.reaction_media),
      reactor: { id: reactorId, username: str(r.reactor_username) ?? '', displayName: str(r.reactor_display_name) ?? '' },
      original: {
        id: originalId,
        creator: { id: creatorId, username: str(r.original_creator_username) ?? '', displayName: str(r.original_creator_display_name) ?? '' },
        media: toMedia(r.original_media),
      },
      splitWithUsername: str(r.split_with_username) ?? str(r.original_creator_username) ?? '',
      likeCount: num(r.like_count as number),
      likedByMe: r.liked_by_me === true,
    })
  }
  return out
}

/** Premium redesign v8: rows of app_top_reactions, in rank order. */
export function toTopReactionItems(data: unknown): TopReactionItem[] {
  if (!Array.isArray(data)) return []
  const items = toReactionItems(data)
  const byId = new Map(data.filter((x) => x && typeof x === 'object').map((x) => [(x as Record<string, unknown>).reaction_id, x as Record<string, unknown>]))
  return items
    .map((it) => ({ ...it, rank: num(byId.get(it.id)?.rank as number), windowLikeCount: num(byId.get(it.id)?.window_like_count as number) }))
    .filter((it) => it.rank > 0)
    .sort((a, b) => a.rank - b.rank)
}

/** The founder's Home recommendations status (app_founder_home_recommendations), numbers only. */
export function toHomeRecommendationsStatus(x: unknown): HomeRecommendationsStatus {
  const r = objOf(x)
  const cov = objOf(r.coverage)
  const last = r.last_check ? objOf(r.last_check) : null
  const susp = r.suspension ? objOf(r.suspension) : null
  const ba = objOf(r.before_after)
  const members = (Array.isArray(ba.members) ? ba.members : []).map((m) => objOf(m))
  const STATES = ['insufficient_data', 'normal', 'warning', 'confirmed_deterioration'] as const
  return {
    switchOn: r.switch_on === true,
    suspended: r.suspended === true,
    suspension: susp ? { kind: typeof susp.kind === 'string' ? susp.kind : null, reason: String(susp.reason ?? ''), at: String(susp.at ?? '') } : null,
    coverage: {
      status: cov.status === 'displacement_detected' ? 'displacement_detected' : 'ok',
      displacements: Number(cov.displacements ?? 0) || 0,
      measureHealthy: cov.measure_healthy === true,
      lastMeasured: typeof cov.last_measured === 'string' ? cov.last_measured : null,
    },
    lastCheck: last
      ? { at: String(last.at ?? ''), measureHealthy: last.measure_healthy === true, failsafeActed: last.failsafe_acted === true, reachState: String(last.reach_state ?? '') }
      : null,
    reach: (Array.isArray(r.reach) ? r.reach : [])
      .map((e) => objOf(e))
      .filter((e) => STATES.includes(e.state as (typeof STATES)[number]))
      .map((e) => ({
        day: String(e.day ?? ''),
        state: e.state as (typeof STATES)[number],
        activeMembers: Number(e.active_members ?? 0) || 0,
        decline: e.decline === null || e.decline === undefined ? null : Number(e.decline),
        short: Object.entries(objOf(e.short)).map(([name, v]) => {
          const o = objOf(v)
          const num = (x: unknown) => (x === null || x === undefined || x === '' || Number.isNaN(Number(x)) ? null : Number(x))
          return { name, have: num(o.have), need: num(o.need) }
        }),
      })),
    alerts: (Array.isArray(r.alerts) ? r.alerts : [])
      .map((e) => objOf(e))
      .map((e) => ({ kind: String(e.kind ?? ''), reason: String(e.reason ?? ''), at: String(e.at ?? ''), suspended: e.suspended === true })),
    beforeAfter: {
      activatedAt: typeof ba.activated_at === 'string' ? ba.activated_at : null,
      members: members.length,
      lower: members.filter((m) => m.baseline_reach != null && m.since_reach != null && Number(m.since_reach) < Number(m.baseline_reach)).length,
      higher: members.filter((m) => m.baseline_reach != null && m.since_reach != null && Number(m.since_reach) > Number(m.baseline_reach)).length,
    },
    measures: r.measures && typeof r.measures === 'object' ? toHomeMeasures(r.measures) : null,
  }
}

const measureCount = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
}
const measureCounts = (v: unknown): Record<string, number> =>
  Object.fromEntries(Object.entries(objOf(v)).filter(([k]) => /^[a-z0-9_]{1,40}$/.test(k)).map(([k, n]) => [k, measureCount(n)]))

/** The founder's measures (ops.home_measures_report), counts only. */
export function toHomeMeasures(x: unknown): HomeMeasures {
  const r = objOf(x)
  const share = objOf(r.suggestion_share)
  const taps = objOf(r.topic_taps)
  const s = share.share === null || share.share === undefined || Number.isNaN(Number(share.share)) ? null : Number(share.share)
  return {
    days: measureCount(r.days) || 28,
    suggestionShare: { pages: measureCount(share.pages), relationship: measureCount(share.relationship), interest: measureCount(share.interest), popular: measureCount(share.popular), share: s },
    topicTaps: { topic: measureCount(taps.topic), tag: measureCount(taps.tag) },
    followsBySource: measureCounts(r.follows_by_source),
    topicsPerPost: measureCounts(r.topics_per_post),
  }
}

/** Coverage rows (app_founder_home_measurement), numbers only. */
export function toHomeMeasurementRows(x: unknown): HomeMeasurementRow[] {
  return (Array.isArray(x) ? x : [])
    .map((e) => objOf(e))
    .filter((e) => e.cohort === 'new' || e.cohort === 'established')
    .map((e) => ({
      postedOn: String(e.posted_on ?? ''),
      cohort: e.cohort as 'new' | 'established',
      posts: measureCount(e.posts),
      creators: measureCount(e.creators),
      eligible: measureCount(e.eligible),
      served: measureCount(e.served),
      viewed: measureCount(e.viewed),
    }))
}

/** The reposters a Home row names (20261231700000): only complete names, never more than the count says. */
function toReposters(raw: unknown, count: number | string | null | undefined): { reposters: MemberSummary[]; reposterCount: number } {
  const list = (Array.isArray(raw) ? raw : [])
    .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
    .filter((x) => typeof x.id === 'string' && typeof x.username === 'string' && typeof x.display_name === 'string')
    .map((x) => ({ id: x.id as string, username: x.username as string, displayName: x.display_name as string }))
    .slice(0, 2)
  return { reposters: list, reposterCount: Math.max(num(count), list.length) }
}

/** Where the next page of a list starts: after the last item's activity (a repost's time), then its id. */
export function cursorOf(p: Post): PostCursor {
  return { createdAt: p.activityAt ?? p.createdAt, id: p.id }
}

/** The real data layer, backed by the signed-in member's Supabase session. */
/**
 * True only when the database definitively doesn't have the request id
 * version of `fn`: PostgREST's "function not found" (PGRST202), naming
 * exactly public.<fn>, with p_request_id among the parameters it looked for.
 * That answer means the call never ran, so retrying with the original
 * version can't make a second post. Anything else (a network failure, a
 * timeout, a server error, or PGRST202 about another function) may mean the
 * first call ran, so it is never retried.
 */
export function isMissingRequestIdVersion(error: { code?: string; message?: string } | null | undefined, fn: string): boolean {
  if (!error || error.code !== 'PGRST202') return false
  const m = /Could not find the function public\.([a-z_]+)\(([^)]*)\)/.exec(error.message ?? '')
  if (!m || m[1] !== fn) return false
  return m[2]
    .split(',')
    .map((p) => p.trim())
    .includes('p_request_id')
}

/**
 * True only when PostgREST answers that this exact public function does not
 * exist (PGRST202, "Could not find the function public.<fn>..."), which is
 * what a database without the pilot membership migration returns. Any other
 * answer (an authorization error, a database failure, a timeout, a different
 * function, a malformed reply) is false, so it can never be mistaken for
 * "the gate isn't there".
 */
/** Reads app_my_progress (20261217000000). Amounts are SIMULATED cents. */
/** The member documents (20261231200000): the required versions, and the ones this member still has to accept. */
export type PolicyStatus = { required: Record<string, string> | null; outstanding: string[] }
/** SP-ACT-001 R1.6 (20270119000000): an account without membership finishing an interrupted registration. */
export type JoiningStatus = { required: Record<string, string> | null; adultAttested: boolean; member: boolean }
export type FinishJoiningInput = { code: string | null; adult: boolean; policyWording: string; versions: Record<string, string> | null }
/** The claim's answers (RegistrationOutcome), 'active', the end of an earlier membership, or no 18+ confirmation. */
export type FinishJoiningOutcome = RegistrationOutcome | 'active' | 'revoked' | 'expired' | 'adult_required'
const FINISH_JOINING_OUTCOMES: FinishJoiningOutcome[] = ['active', 'revoked', 'expired', 'adult_required', 'link_required', 'not_confirmed', 'invalid', 'paused', 'closed', 'full', 'referrer_limit']
export function toJoiningStatus(x: unknown): JoiningStatus {
  const r = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>
  const req = r.required && typeof r.required === 'object' && !Array.isArray(r.required) ? (r.required as Record<string, unknown>) : null
  const required = req ? Object.fromEntries(Object.entries(req).filter((e): e is [string, string] => typeof e[1] === 'string')) : null
  return { required, adultAttested: r.adult_attested === true, member: r.member === true }
}

export function toPolicyStatus(x: unknown): PolicyStatus {
  const r = (x ?? {}) as Record<string, unknown>
  const req = r.required && typeof r.required === 'object' ? (r.required as Record<string, unknown>) : null
  return {
    required: req ? Object.fromEntries(Object.entries(req).map(([k, v]) => [k, String(v)])) : null,
    outstanding: Array.isArray(r.outstanding) ? r.outstanding.map(String) : [],
  }
}

/** SP-UX-001 (20261231400000): the account's welcome and tour milestones, each recorded the first time only. */
export type MilestoneKind = 'welcome_completed' | 'tour_completed' | 'tour_dismissed'
export type MemberMilestones = { welcomeCompletedAt: string | null; tourCompletedAt: string | null; tourDismissedAt: string | null }

export function toMilestones(x: unknown): MemberMilestones {
  const r = (x ?? {}) as Record<string, unknown>
  const at = (v: unknown) => (typeof v === 'string' ? v : null)
  return { welcomeCompletedAt: at(r.welcome_completed_at), tourCompletedAt: at(r.tour_completed_at), tourDismissedAt: at(r.tour_dismissed_at) }
}

/**
 * Share resurfacing on Home (UX-04): the original post (same card), resurfacing
 * at the first share by someone the member follows, with that sharer and the
 * number of other followed members who shared it. activityAt is the resurfacing time.
 */
export type ResurfacedPost = Post & { resurfacedAt: string; sharedBy: MemberSummary; otherSharers: number }

/** Progressive Discovery (UX-11): tier 1 in the member's interests, tier 2 outside them (labelled). */
export type DiscoverTier = 1 | 2
export type TieredPost = Post & { tier: DiscoverTier }
/** Why For you is empty (or outside the member's interests only), from the server's real counts. */
export type DiscoverEmptyReason = 'follows_everyone' | 'no_recent_posts' | 'no_topics' | 'outside_interests_only'

/**
 * The member's own Discover choices (SP-UX-002 M6, 20261231900000).
 * `available` is whether Discover may use activity at all (the
 * discover_affinity switch); while it is false the choices are kept but
 * change nothing, and `learnedTopics` is empty.
 */
export interface DiscoverSettings {
  available: boolean
  personalised: boolean
  learningResetAt: string | null
  /** Topic labels, at most 3, never health, faith or family. */
  learnedTopics: string[]
}

export function toDiscoverSettings(raw: unknown): DiscoverSettings {
  const r = (raw ?? {}) as Record<string, unknown>
  return {
    available: r.available === true,
    personalised: r.personalised !== false,
    learningResetAt: typeof r.learning_reset_at === 'string' ? r.learning_reset_at : null,
    learnedTopics: Array.isArray(r.learned_topics) ? r.learned_topics.filter((t): t is string => typeof t === 'string') : [],
  }
}

/**
 * Aggregate post insights (UX-06): counts only, never who. Every figure is
 * null (suppressed) below the threshold of unique viewers.
 */
export type AudienceInsights = {
  suppressed: boolean
  threshold: number
  uniqueViewers: number | null
  engagedViewers: number | null
  passiveViewers: number | null
  /** Engaged / unique, 0 to 1. */
  engagementRate: number | null
  followerViewers: number | null
  nonFollowerViewers: number | null
  cliqueViewers: number | null
  generalViewers: number | null
}
export type AudienceSummary = AudienceInsights & { days: number; posts: number }

export function toAudienceInsights(x: unknown): AudienceInsights {
  const r = (x ?? {}) as Record<string, unknown>
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v))
  return {
    suppressed: r.suppressed !== false,
    threshold: Number(r.threshold ?? 5),
    uniqueViewers: n(r.unique_viewers),
    engagedViewers: n(r.engaged_viewers),
    passiveViewers: n(r.passive_viewers),
    engagementRate: n(r.engagement_rate),
    followerViewers: n(r.follower_viewers),
    nonFollowerViewers: n(r.non_follower_viewers),
    cliqueViewers: n(r.clique_viewers),
    generalViewers: n(r.general_viewers),
  }
}

export function toAudienceSummary(x: unknown): AudienceSummary {
  const r = (x ?? {}) as Record<string, unknown>
  return { ...toAudienceInsights(x), days: Number(r.days ?? 0), posts: Number(r.posts ?? 0) }
}

// ---------------------------------------------------------------------------
// SP-UX-001 refinement (20261231500000)

const nullableNumber = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null)
const objOf = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {})
const focalPoint = (v: unknown): number => {
  const n = Number(v)
  return v !== null && v !== undefined && Number.isFinite(n) && n >= 0 && n <= 1 ? n : 0.5
}

/** Profile covers (UX-19): whether they're on, the member's own cover, and changes left today. */
export type CoverStatus = {
  enabled: boolean
  width: number
  height: number
  maxBytes: number
  cover: { focalX: number; focalY: number; updatedAt: string | null } | null
  changesLeftToday: number
}
/** A signed, short-lived link to a member's cover, with its focal point (0 to 1 each way) for object-position. */
export type CoverLink = { url: string; focalX: number; focalY: number; updatedAt: string | null }

export function toCoverStatus(x: unknown): CoverStatus {
  const r = objOf(x)
  const c = r.cover && typeof r.cover === 'object' ? (r.cover as Record<string, unknown>) : null
  return {
    enabled: r.enabled === true,
    width: Number(r.width ?? 1500),
    height: Number(r.height ?? 600),
    maxBytes: Number(r.max_bytes ?? 307200),
    cover: c ? { focalX: focalPoint(c.focal_x), focalY: focalPoint(c.focal_y), updatedAt: strOrNull(c.updated_at) } : null,
    changesLeftToday: Number(r.changes_left_today ?? 0),
  }
}

/** One action of the points schedule in force. Zero-point actions (Like, Original post) have earns = false and no limits. */
export type BoostAction = {
  action: string
  label: string
  earns: boolean
  general: number
  clique: number | null
  dailyLimit: number | null
  usedToday: number | null
  leftToday: number | null
}
export type BoostContribution = {
  action: string
  points: number
  clique: boolean
  status: string
  createdAt: string
  creator: { username: string; displayName: string } | null
  postId: string | null
}
/** Boost your score (UX-22): everything comes from the server's rule version; nothing is hard-coded in the app. */
export type BoostOverview = {
  ruleVersion: string | null
  rewardsPaused: boolean
  timeZone: string | null
  actions: BoostAction[]
  dailyIssuance: { limit: number; usedToday: number; leftToday: number }
  creatorDailyLimit: number | null
  /** ready / waiting: the member's Clique memberships the multiplier applies to now, and those still within the wait (counts only). */
  clique: { multiplier: number; minAgeHours: number; ready: number; waiting: number }
  video: { minSeconds: number; requiredShare: number }
  shareRequiresVerification: boolean
  duplicateWindowDays: number | null
  commentMinChars: number | null
  progress: {
    score: number
    qualifyingScore: number
    qualificationTarget: number
    meetsQualificationTarget: boolean
    level: number | null
    levelName: string | null
    nextLevel: number | null
    nextName: string | null
    nextThreshold: number | null
    remaining: number | null
    progressPct: number | null
    today: number
    thisMonth: number
  }
  levels: Array<{ level: number; name: string; threshold: number }>
  recent: BoostContribution[]
}

export function toBoostOverview(x: unknown): BoostOverview {
  const r = objOf(x)
  const di = objOf(r.daily_issuance)
  const cl = objOf(r.clique)
  const vi = objOf(r.video)
  const pr = objOf(r.progress)
  return {
    ruleVersion: strOrNull(r.rule_version),
    rewardsPaused: r.rewards_paused === true,
    timeZone: strOrNull(r.time_zone),
    actions: ((r.actions as Array<Record<string, unknown>>) ?? []).map((a) => ({
      action: String(a.action),
      label: String(a.label ?? a.action),
      earns: a.earns === true,
      general: Number(a.general ?? 0),
      clique: nullableNumber(a.clique),
      dailyLimit: nullableNumber(a.daily_limit),
      usedToday: nullableNumber(a.used_today),
      leftToday: nullableNumber(a.left_today),
    })),
    dailyIssuance: { limit: Number(di.limit ?? 0), usedToday: Number(di.used_today ?? 0), leftToday: Number(di.left_today ?? 0) },
    creatorDailyLimit: nullableNumber(r.creator_daily_limit),
    clique: { multiplier: Number(cl.multiplier ?? 1), minAgeHours: Number(cl.min_age_hours ?? 0), ready: Number(cl.ready ?? 0), waiting: Number(cl.waiting ?? 0) },
    video: { minSeconds: Number(vi.min_seconds ?? 0), requiredShare: Number(vi.required_share ?? 0) },
    shareRequiresVerification: r.share_requires_verification === true,
    duplicateWindowDays: nullableNumber(r.duplicate_window_days),
    commentMinChars: nullableNumber(r.comment_min_chars),
    progress: {
      score: Number(pr.score ?? 0),
      qualifyingScore: Number(pr.qualifying_score ?? 0),
      qualificationTarget: Number(pr.qualification_target ?? 0),
      meetsQualificationTarget: pr.meets_qualification_target === true,
      level: nullableNumber(pr.level),
      levelName: strOrNull(pr.level_name),
      nextLevel: nullableNumber(pr.next_level),
      nextName: strOrNull(pr.next_name),
      nextThreshold: nullableNumber(pr.next_threshold),
      remaining: nullableNumber(pr.remaining),
      progressPct: nullableNumber(pr.progress_pct),
      today: Number(pr.today ?? 0),
      thisMonth: Number(pr.this_month ?? 0),
    },
    levels: ((r.levels as Array<Record<string, unknown>>) ?? []).map((l) => ({ level: Number(l.level), name: String(l.name), threshold: Number(l.threshold) })),
    recent: ((r.recent as Array<Record<string, unknown>>) ?? []).map((c) => ({
      action: String(c.action),
      points: Number(c.points ?? 0),
      clique: c.clique === true,
      status: String(c.status ?? ''),
      createdAt: String(c.created_at),
      creator: typeof c.creator_username === 'string' ? { username: c.creator_username, displayName: String(c.creator_display_name ?? c.creator_username) } : null,
      postId: strOrNull(c.post_id),
    })),
  }
}

/** Video first-watch figures (UX-24): estimates from eligible first watches only, withheld below 5 sessions. */
export type VideoAttention = {
  estimate: true
  suppressed: boolean
  threshold: number
  sessions: number | null
  averageWatchMs: number | null
  totalWatchMs: number | null
  completionRate: number | null
  averagePctWatched: number | null
  /** 20 points: the share of sessions that played each 5% of the video. */
  retention: number[] | null
}
/**
 * Post Insights (UX-24 Phase 1). Every figure is null below the viewer
 * threshold, and null (never 0) where it isn't measured: show "Not measured yet".
 * shareTaps are taps on Share outside Splitpost, not completed shares.
 */
export type PostInsightsDetail = {
  suppressed: boolean
  threshold: number
  mediaKind: string | null
  overview: {
    uniqueViewers: number | null
    engagedViewers: number | null
    passiveViewers: number | null
    engagementRate: number | null
    likes: number | null
    comments: number | null
    saves: number | null
    reposts: number | null
    shareTaps: number | null
    sharers: number | null
    verifiedShares: number | null
    shareLinkVisitors: number | null
    shareLinkVisitorsEngaged: number | null
    totalViews: number | null
  }
  audience: {
    existingConnectionViewers: number | null
    discoveryViewers: number | null
    cliqueViewers: number | null
    generalViewers: number | null
    newViewers: number | null
    returningViewers: number | null
  }
  attention: { video: VideoAttention | null; viewingTimeMs: number | null }
  notMeasured: string[]
}

/** The author's Post Connection Score (UX-45): counts only, never an identity. */
export type PostConnectionScoreType = 'meaningful_comment' | 'save' | 'repost' | 'verified_share' | 'video_watch'
export type PostConnectionScoreDetail = {
  suppressed: boolean
  threshold: number
  score: number | null
  contributors: number | null
  scorePerContributor: number | null
  breakdown: Array<{ type: PostConnectionScoreType; count: number; weight: number; points: number }>
}

const SCORE_TYPES: readonly PostConnectionScoreType[] = ['meaningful_comment', 'save', 'repost', 'verified_share', 'video_watch']

export function toPostConnectionScoreDetail(x: unknown): PostConnectionScoreDetail | null {
  if (x === null || x === undefined || typeof x !== 'object') return null
  const r = objOf(x)
  const rows = Array.isArray(r.breakdown) ? (r.breakdown as unknown[]) : []
  return {
    suppressed: r.suppressed !== false,
    threshold: Number(r.threshold ?? 5),
    score: nullableNumber(r.score),
    contributors: nullableNumber(r.contributors),
    scorePerContributor: nullableNumber(r.score_per_contributor),
    breakdown: rows
      .map((e) => objOf(e))
      .filter((e) => SCORE_TYPES.includes(e.type as PostConnectionScoreType))
      .map((e) => ({ type: e.type as PostConnectionScoreType, count: Number(e.count) || 0, weight: Number(e.weight) || 0, points: Number(e.points) || 0 })),
  }
}

export function toPostInsightsDetail(x: unknown): PostInsightsDetail {
  const r = objOf(x)
  const ov = objOf(r.overview)
  const au = objOf(r.audience)
  const at = objOf(r.attention)
  const v = at.video && typeof at.video === 'object' ? (at.video as Record<string, unknown>) : null
  return {
    suppressed: r.suppressed !== false,
    threshold: Number(r.threshold ?? 5),
    mediaKind: strOrNull(r.media_kind),
    overview: {
      uniqueViewers: nullableNumber(ov.unique_viewers),
      engagedViewers: nullableNumber(ov.engaged_viewers),
      passiveViewers: nullableNumber(ov.passive_viewers),
      engagementRate: nullableNumber(ov.engagement_rate),
      likes: nullableNumber(ov.likes),
      comments: nullableNumber(ov.comments),
      saves: nullableNumber(ov.saves),
      reposts: nullableNumber(ov.reposts),
      shareTaps: nullableNumber(ov.share_taps),
      sharers: nullableNumber(ov.sharers),
      verifiedShares: nullableNumber(ov.verified_shares),
      shareLinkVisitors: nullableNumber(ov.share_link_visitors),
      shareLinkVisitorsEngaged: nullableNumber(ov.share_link_visitors_engaged),
      totalViews: nullableNumber(ov.total_views),
    },
    audience: {
      existingConnectionViewers: nullableNumber(au.existing_connection_viewers),
      discoveryViewers: nullableNumber(au.discovery_viewers),
      cliqueViewers: nullableNumber(au.clique_viewers),
      generalViewers: nullableNumber(au.general_viewers),
      newViewers: nullableNumber(au.new_viewers),
      returningViewers: nullableNumber(au.returning_viewers),
    },
    attention: {
      video: v
        ? {
            estimate: true,
            suppressed: v.suppressed !== false,
            threshold: Number(v.threshold ?? 5),
            sessions: nullableNumber(v.sessions),
            averageWatchMs: nullableNumber(v.average_watch_ms),
            totalWatchMs: nullableNumber(v.total_watch_ms),
            completionRate: nullableNumber(v.completion_rate),
            averagePctWatched: nullableNumber(v.average_pct_watched),
            retention: Array.isArray(v.retention) ? (v.retention as unknown[]).map((n) => Number(n)) : null,
          }
        : null,
      viewingTimeMs: nullableNumber(at.viewing_time),
    },
    notMeasured: Array.isArray(r.not_measured) ? (r.not_measured as unknown[]).map(String) : [],
  }
}

/** The creator's top posts (UX-24): only posts at or above the viewer threshold; the rest are only counted. */
export type TopPost = {
  id: string
  excerpt: string
  topic: string | null
  createdAt: string
  uniqueViewers: number
  engagedViewers: number
  engagementRate: number
  likes: number
  comments: number
  saves: number
  reposts: number
  shareTaps: number
}
export type TopPosts = { days: number; threshold: number; posts: TopPost[]; belowThreshold: number }

export function toTopPosts(x: unknown): TopPosts {
  const r = objOf(x)
  return {
    days: Number(r.days ?? 30),
    threshold: Number(r.threshold ?? 5),
    posts: ((r.posts as Array<Record<string, unknown>>) ?? []).map((p) => ({
      id: String(p.id),
      excerpt: String(p.excerpt ?? ''),
      topic: strOrNull(p.topic),
      createdAt: String(p.created_at),
      uniqueViewers: Number(p.unique_viewers ?? 0),
      engagedViewers: Number(p.engaged_viewers ?? 0),
      engagementRate: Number(p.engagement_rate ?? 0),
      likes: Number(p.likes ?? 0),
      comments: Number(p.comments ?? 0),
      saves: Number(p.saves ?? 0),
      reposts: Number(p.reposts ?? 0),
      shareTaps: Number(p.share_taps ?? 0),
    })),
    belowThreshold: Number(r.below_threshold ?? 0),
  }
}

/** Interactive tour progress (UX-21). Completion and dismissal stay milestones (app_mark_milestone). */
export type TourProgress = {
  tourVersion: string | null
  tourStep: string | null
  tourStepAt: string | null
  tourCompletedAt: string | null
  tourDismissedAt: string | null
}

export function toTourProgress(x: unknown): TourProgress {
  const r = objOf(x)
  return {
    tourVersion: strOrNull(r.tour_version),
    tourStep: strOrNull(r.tour_step),
    tourStepAt: strOrNull(r.tour_step_at),
    tourCompletedAt: strOrNull(r.tour_completed_at),
    tourDismissedAt: strOrNull(r.tour_dismissed_at),
  }
}

/**
 * app_creator_insights' top posts carried raw per-post view counts without the
 * viewer threshold (20261214000000). Until the hub reads myTopPosts, a post
 * with fewer views than the threshold is left out, so no figure below it ever
 * reaches a screen. Since 20270124100000 the server leaves them out itself
 * with the same threshold; this stays for a server without that migration.
 */
export const VIEWER_THRESHOLD = 5

/** Most tags a post shows (SP-UX-002 v1.3: up to three topics). */
export const POST_TOPIC_LIMIT = 3

/**
 * app_post_topics' answer ({ [postId]: [{ id, label, interest, interest_label }] }) as tags. Anything malformed is
 * dropped rather than shown; at most POST_TOPIC_LIMIT per post, in the server's order, each topic once.
 */
/** A Champions row's extras (20270131400000): a well-formed member id and an interest label, else nothing. */
function championExtras(x: Record<string, unknown>): { memberId?: string; interest?: string } {
  const out: { memberId?: string; interest?: string } = {}
  if (typeof x.member_id === 'string' && UUID_RE.test(x.member_id)) out.memberId = x.member_id
  if (typeof x.interest === 'string' && x.interest.trim() !== '') out.interest = x.interest
  return out
}
/** The Champions answer, keeping only display name, position and points of each row, and their approved extras (memberId, interest); anything else is dropped. */
export function toChampionsBoard(data: unknown, period: ChampionsPeriod): ChampionsBoard {
  const r = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : {}
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v))
  const rows: ChampionRow[] = []
  for (const x of Array.isArray(r.rows) ? (r.rows as Array<Record<string, unknown> | null>) : []) {
    if (!x || typeof x !== 'object') continue
    const position = num(x.position)
    const points = num(x.points)
    if (!Number.isInteger(position) || position < 1 || !Number.isFinite(points) || typeof x.display_name !== 'string') continue
    rows.push({ position, displayName: x.display_name, points, ...championExtras(x) })
  }
  rows.sort((a, b) => a.position - b.position)
  const m = r.me && typeof r.me === 'object' ? (r.me as Record<string, unknown>) : null
  const me = m && Number.isInteger(num(m.position)) && Number.isFinite(num(m.points)) ? { position: num(m.position), points: num(m.points) } : null
  return { period, showInChampions: r.show_in_champions === true, me, rows }
}

const finiteNum = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const x = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(x) ? x : null
}
const record = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)

/**
 * app_champions_period's answer (SP-PRODUCT-005 005D), keeping only display name, position, points, movement and the
 * rising mark of each row (anything else, such as a username or an id, is dropped). Null when it has no usable shape.
 */
export function toChampionsPeriodBoard(data: unknown, scope: ChampionsScope): ChampionsPeriodBoard | null {
  const r = record(data)
  if (!r || !Array.isArray(r.rows)) return null
  const rows: ChampionPeriodRow[] = []
  for (const raw of r.rows) {
    const x = record(raw)
    if (!x) continue
    const position = finiteNum(x.position)
    const points = finiteNum(x.points)
    if (position === null || !Number.isInteger(position) || position < 1 || points === null || typeof x.display_name !== 'string') continue
    const movement = finiteNum(x.movement)
    rows.push({
      position,
      displayName: x.display_name,
      points,
      movement: movement !== null && Number.isInteger(movement) ? movement : null,
      rising: x.rising === true,
      ...championExtras(x),
    })
  }
  rows.sort((a, b) => a.position - b.position)
  const m = record(r.me)
  const mePos = m ? finiteNum(m.position) : null
  const mePts = m ? finiteNum(m.points) : null
  const meMove = m ? finiteNum(m.movement) : null
  const me =
    m && mePos !== null && Number.isInteger(mePos) && mePos >= 1 && mePts !== null
      ? { position: mePos, points: mePts, movement: meMove !== null && Number.isInteger(meMove) ? meMove : null }
      : null
  const rising: ChampionsPeriodBoard['rising'] = []
  for (const raw of Array.isArray(r.rising) ? r.rising : []) {
    const x = record(raw)
    const gained = x ? finiteNum(x.gained) : null
    if (x && typeof x.display_name === 'string' && gained !== null && Number.isInteger(gained) && gained > 0) rising.push({ displayName: x.display_name, gained })
  }
  return { scope, showInChampions: r.show_in_champions === true, me, rows, rising: rising.slice(0, 3) }
}

const POINTS_SIDES: ReadonlySet<string> = new Set(['audience', 'creator', 'other'])
/** app_my_points_by_source's answer (SP-PRODUCT-005 005D). Null when it has no usable shape. */
export function toPointsBySource(data: unknown): PointsBySource | null {
  const r = record(data)
  if (!r || !Array.isArray(r.sources)) return null
  const sources: PointsBySource['sources'] = []
  for (const raw of r.sources) {
    const x = record(raw)
    const points = x ? finiteNum(x.points) : null
    if (!x || typeof x.key !== 'string' || x.key === '' || points === null || points < 0) continue
    const side = typeof x.side === 'string' && POINTS_SIDES.has(x.side) ? (x.side as PointsSourceSide) : 'other'
    sources.push({ key: x.key, label: typeof x.label === 'string' && x.label.trim() !== '' ? x.label : null, side, points })
  }
  const sum = (side: PointsSourceSide) => sources.filter((x) => x.side === side).reduce((n, x) => n + x.points, 0)
  const audience = sum('audience')
  const creator = sum('creator')
  const other = sum('other')
  return { total: audience + creator + other, audience, creator, other, sources: sources.sort((a, b) => b.points - a.points) }
}

/** app_my_achievements' answer (SP-PRODUCT-005 005D): achieved first, newest first, then the ones still ahead. */
export function toMyMilestones(data: unknown): MyMilestone[] | null {
  const list = Array.isArray(data) ? data : Array.isArray(record(data)?.items) ? (record(data)!.items as unknown[]) : null
  if (!list) return null
  const out: MyMilestone[] = []
  for (const raw of list) {
    const x = record(raw)
    if (!x || typeof x.key !== 'string' || typeof x.title !== 'string' || x.title.trim() === '') continue
    const at = typeof x.achieved_at === 'string' && Number.isFinite(Date.parse(x.achieved_at)) ? x.achieved_at : null
    out.push({ key: x.key, title: x.title, kind: typeof x.kind === 'string' ? x.kind : 'other', achievedAt: at, points: finiteNum(x.points) })
  }
  const achieved = out.filter((m) => m.achievedAt).sort((a, b) => Date.parse(b.achievedAt!) - Date.parse(a.achievedAt!))
  const ahead = out.filter((m) => !m.achievedAt)
  return [...achieved, ...ahead]
}

const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)
const intOr = (v: unknown, d: number): number => {
  const x = finiteNum(v)
  return x !== null && Number.isInteger(x) ? x : d
}

/** app_my_connections' answer (SP-PRODUCT-005I revised). Null when it has no usable shape; unusable rows are dropped. */
export function toMyConnections(data: unknown): MyConnections | null {
  const r = record(data)
  if (!r || !Array.isArray(r.relationships) || !Array.isArray(r.tiers)) return null
  const tiers: ConnectionTier[] = []
  for (const raw of r.tiers) {
    const x = record(raw)
    const multiplier = x ? finiteNum(x.multiplier) : null
    if (!x || typeof x.name !== 'string' || multiplier === null || multiplier < 1) continue
    tiers.push({ tier: intOr(x.tier, tiers.length + 1), name: x.name, startMonths: intOr(x.start_months, 1), multiplier })
  }
  const relationships: MyConnection[] = []
  for (const raw of r.relationships) {
    const x = record(raw)
    const multiplier = x ? finiteNum(x.multiplier) : null
    if (!x || typeof x.creator_id !== 'string' || typeof x.name !== 'string' || multiplier === null || multiplier < 1) continue
    const p = record(x.period) ?? {}
    const n = record(x.next)
    const nextMultiplier = n ? finiteNum(n.multiplier) : null
    relationships.push({
      creatorId: x.creator_id,
      username: str(x.username),
      displayName: str(x.display_name),
      name: x.name,
      tier: intOr(x.tier, 1),
      multiplier,
      activeMonths: intOr(x.active_months, 1),
      creditedMonths: intOr(x.credited_months, 0),
      earnPerEngagement: finiteNum(x.earn_per_engagement) ?? multiplier,
      period: { startedAt: str(p.started_at), endsAt: str(p.ends_at), activeDays: intOr(p.active_days, 0), daysNeeded: intOr(p.days_needed, 0) },
      next: n && typeof n.name === 'string' && nextMultiplier !== null ? { name: n.name, multiplier: nextMultiplier, monthsToNext: intOr(n.months_to_next, 0) } : null,
    })
  }
  return {
    inForce: r.in_force === true,
    periodBasis: typeof r.period_basis === 'string' ? r.period_basis : 'rolling_30_days',
    periodDays: intOr(r.period_days, 30),
    activeDayMinimum: intOr(r.active_day_minimum, 3),
    basePoints: intOr(r.base_points, 1),
    tiers: tiers.sort((a, b) => a.tier - b.tier),
    relationships,
  }
}

/** app_my_qualification's answer (SP-PRODUCT-005I revised). Null without a threshold and points. */
export function toMyQualification(data: unknown): MyQualification | null {
  const r = record(data)
  const threshold = r ? finiteNum(r.threshold) : null
  const points = r ? finiteNum(r.points) : null
  if (!r || threshold === null || threshold <= 0 || points === null) return null
  const w = record(r.window) ?? {}
  const a = record(r.active_days) ?? {}
  const checks: Record<string, boolean> = {}
  for (const [k, v] of Object.entries(record(r.checks) ?? {})) if (typeof v === 'boolean') checks[k] = v
  const progress = finiteNum(r.progress) ?? Math.min(1, points / threshold)
  return {
    threshold,
    provisional: r.provisional !== false,
    points,
    remaining: finiteNum(r.remaining) ?? Math.max(0, threshold - points),
    progress: Math.max(0, Math.min(1, progress)),
    reachedAt: typeof r.reached_at === 'string' && Number.isFinite(Date.parse(r.reached_at)) ? r.reached_at : null,
    window: {
      days: intOr(w.days, 60),
      start: str(w.start),
      end: str(w.end),
      daysLeft: intOr(w.days_left, 0),
      points: finiteNum(w.points) ?? 0,
      withinWindowOnly: w.within_window_only === true,
    },
    activeDays: { have: intOr(a.have, 0), need: intOr(a.need, 0), inDays: intOr(a.in_days, 30) },
    accountAgeDays: intOr(r.account_age_days, 0),
    checks,
    qualified: r.qualified === true,
    inForce: r.in_force === true,
  }
}

export function toPostTopics(data: unknown): Record<string, PostTopicTag[]> {
  const out: Record<string, PostTopicTag[]> = {}
  if (!data || typeof data !== 'object' || Array.isArray(data)) return out
  for (const [postId, list] of Object.entries(data as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue
    const tags: PostTopicTag[] = []
    for (const t of list as Array<Record<string, unknown> | null>) {
      if (!t || typeof t !== 'object') continue
      const { id, label, interest, interest_label } = t
      if (typeof id !== 'string' || typeof label !== 'string' || id === '' || label.trim() === '') continue
      if (tags.some((x) => x.id === id)) continue
      tags.push({ id, label, interest: typeof interest === 'string' ? interest : '', interestLabel: typeof interest_label === 'string' ? interest_label : '' })
      if (tags.length === POST_TOPIC_LIMIT) break
    }
    if (tags.length > 0) out[postId] = tags
  }
  return out
}
export function withThresholdedTopPosts(i: CreatorInsights): CreatorInsights {
  const top = i?.attention?.top_posts
  if (!Array.isArray(top)) return i
  return { ...i, attention: { ...i.attention, top_posts: top.filter((p) => Number(p.views) >= VIEWER_THRESHOLD) } }
}

export function toMyProgress(r: Record<string, unknown>): MyProgress {
  if (r.enabled !== true) return { enabled: false }
  const steps = (x: unknown): GoalStep[] =>
    ((x as Array<Record<string, unknown>>) ?? []).map((s) => ({
      metric: String(s.metric),
      value: num(s.value as number),
      target: s.target === null || s.target === undefined ? null : num(s.target as number),
    }))
  const journey = (x: unknown): ProgressJourney => {
    const j = (x ?? {}) as Record<string, unknown>
    const st = String(j.status ?? '')
    const status: QualificationStatus = (['in_progress', 'under_review', 'qualified', 'eligibility_paused', 'revoked'] as readonly string[]).includes(st)
      ? (st as QualificationStatus)
      : j.qualified_at
        ? 'qualified'
        : 'in_progress'
    return { status, qualifiedAt: (j.qualified_at as string | null) ?? null, goalsSince: (j.goals_since as string | null) ?? null, steps: steps(j.steps) }
  }
  const money = (x: unknown): EarningsByState => {
    const m = (x ?? {}) as Record<string, unknown>
    return {
      accumulatedCents: num(m.accumulated_cents as number),
      lockedCents: num(m.locked_cents as number),
      pausedCents: num(m.paused_cents as number),
      eligibleCents: num(m.eligible_cents as number),
      settledCents: num(m.settled_cents as number),
    }
  }
  const e = (r.earnings ?? {}) as Record<string, unknown>
  return {
    enabled: true,
    goodStanding: r.good_standing !== false,
    creator: journey(r.creator),
    consumer: journey(r.consumer),
    notices: ((r.notices as Array<Record<string, unknown>>) ?? []).map((n) => ({
      kind: n.kind === 'revoked' ? 'revoked' : 'hold',
      message: String(n.message ?? ''),
      since: String(n.since ?? ''),
      scope: (n.scope as string | null) ?? null,
      audience: n.audience === 'creator' || n.audience === 'consumer' ? n.audience : null,
    })),
    earnings: { creator: money(e.creator), consumer: money(e.consumer) },
  }
}

/** A json object, or the first row of a set-returning function. */
function oneRow(data: unknown): Record<string, unknown> | null {
  const r = Array.isArray(data) ? data[0] : data
  return r && typeof r === 'object' ? (r as Record<string, unknown>) : null
}
const numOrNull = (v: unknown) => (v === null || v === undefined ? null : Number(v))
const RECONCILE_PROBLEMS = ['untraceable_views', 'mispriced_views', 'overpaid_creators', 'negative_balances', 'referrals_over_cap'] as const
/** Maps app_founder_shadow_report (Package B). Exported for its tests. */
export function toShadowReport(r: Record<string, unknown>): ShadowReport {
  const o = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {})
  const c = o(r.config)
  const names = (c.level_names as string[]) ?? []
  const starts = (c.level_start_weeks as number[]) ?? []
  const pts = (c.level_points as Array<number | string>) ?? []
  const run = r.last_run ? o(r.last_run) : null
  const runDetail = o(run?.detail)
  const issued = o(r.issued)
  const q = o(r.qualification)
  const red = o(r.redemption)
  const m = o(r.money)
  const live = o(r.live)
  const rec = o(r.reconciliation)
  const integ = o(r.integrity)
  return {
    label: String(r.label ?? ''),
    switchOn: r.switch_on === true,
    config: {
      version: String(c.version ?? ''),
      centsPer1000: num(c.cents_per_1000 as number),
      minRedemption: num(c.min_redemption as number),
      levels: names.map((name, i) => ({ name, startWeek: num(starts[i]), points: num(pts[i]) })),
      creatorShare: num(c.creator_share as number),
      reactionOriginalShare: num(c.reaction_original_share as number),
      referralCap: num(c.referral_cap as number),
      graceWeeks: num(c.grace_weeks as number),
    },
    lastRun: run
      ? { at: String(run.finished_at ?? run.started_at ?? ''), views: num(runDetail.views as number), referralMilestones: num(runDetail.referral_milestones as number), qualified: num(runDetail.qualified as number), more: runDetail.more === true }
      : null,
    issued: {
      total: num(issued.total as number),
      period: num(issued.period as number),
      members: num(issued.members as number),
      creators: num(issued.creators as number),
      perMember: num(issued.per_member as number),
      perCreator: num(issued.per_creator as number),
      perInteraction: num(issued.per_interaction as number),
      genuine: num(issued.genuine as number),
      byKind: Object.fromEntries(Object.entries(o(issued.by_kind)).map(([k, v]) => [k, num(v as number)])),
    },
    levels: ((r.levels as Array<Record<string, unknown>>) ?? []).map((x) => ({ level: num(x.level as number), name: String(x.name ?? ''), points: num(x.points as number), pairs: num(x.pairs as number) })),
    qualification: { qualified: num(q.qualified as number), membersWithPoints: num(q.members_with_points as number), medianDaysToThreshold: numOrNull(q.median_days_to_threshold) },
    redemption: { count: num(red.count as number), points: num(red.points as number), members: num(red.members as number) },
    money: {
      issuedCents: num(m.issued_cents as number),
      outstandingCents: num(m.outstanding_cents as number),
      redeemableOutstandingCents: num(m.redeemable_outstanding_cents as number),
      revenueRequiredCents: num(m.revenue_required_cents as number),
      revenueRecordedCents: num(m.revenue_recorded_cents as number),
    },
    live: { loyaltyPoints: num(live.loyalty_points as number), validAwards: num(live.loyalty_awards_valid as number) },
    reconciliation: {
      ok: rec.ok === true,
      backlog: num(rec.backlog as number),
      problems: RECONCILE_PROBLEMS.map((k) => [k, num(rec[k] as number)] as [string, number]).filter(([, n]) => n > 0),
    },
    integrity: {
      days: num(integ.days as number),
      reciprocalPairs: num(integ.reciprocal_pairs as number),
      coordinatedSignals: num(integ.coordinated_signals as number),
      invalidReferrals: num(integ.invalid_referrals as number),
      top5Share: num(integ.top5_share as number),
      sampleAssistedPoints: num(integ.sample_assisted_points as number),
    },
  }
}

/** app_earning_rules (20270126900000) as the app reads it. */
export function toEarningRules(r: Record<string, unknown>): EarningRules {
  const l = r.loyalty as Record<string, unknown> | null | undefined
  const g = r.reading as Record<string, unknown> | null | undefined
  const split = (r.content_ad_split ?? {}) as Record<string, unknown>
  return {
    rewardsPaused: r.rewards_paused === true,
    cliqueLoyalty: r.clique_loyalty === true,
    loyalty: l
      ? {
          version: String(l.version ?? ''),
          basePoints: num(l.base_points as number),
          timeZone: typeof l.time_zone === 'string' && l.time_zone ? l.time_zone : null,
          periodicBonusIntro: numOrNull(l.periodic_bonus_intro),
          periodicBonusBoosted: numOrNull(l.periodic_bonus_boosted),
          memberBonusBudget: numOrNull(l.member_bonus_budget),
          bonusPeriodDays: num(l.bonus_period_days as number),
          consistencyPeriodDays: num(l.consistency_period_days as number),
          consistencyShare: num(l.consistency_share as number),
          consistencyMinLatestPosts: num(l.consistency_min_latest_posts as number),
          newContentWindowHours: numOrNull(l.new_content_window_hours),
          requirePostAfterCliqueJoin: l.require_post_after_clique_join === true,
          maxEarningCreators: numOrNull(l.max_earning_creators),
          replacementCooldownHours: numOrNull(l.replacement_cooldown_hours),
          reviewHoldDays: numOrNull(l.review_hold_days),
        }
      : null,
    reading: g
      ? {
          version: String(g.version ?? ''),
          textWordsPerSecond: num(g.text_words_per_second as number),
          textFloorMs: num(g.text_floor_ms as number),
          textCapMs: num(g.text_cap_ms as number),
          photoMs: num(g.photo_ms as number),
          photoCaptionTime: g.photo_caption_time === true,
          videoRequiredShare: num(g.video_required_share as number),
          videoMinMs: num(g.video_min_ms as number),
          videoCapMs: num(g.video_cap_ms as number),
          visibleShare: num(g.visible_share as number),
          videoMaxRate: numOrNull(g.video_max_rate),
        }
      : null,
    referralPoints: num(((r.referral ?? {}) as Record<string, unknown>).points as number),
    contentAdSplit: { creatorPct: num(split.creator_pct as number), poolPct: num(split.pool_pct as number), splitpostPct: num(split.splitpost_pct as number) },
  }
}
const pct = (v: unknown) => Math.max(0, Math.min(100, Number(v ?? 0) || 0))

export function toConnectionProgress(data: unknown): ConnectionProgress | null {
  const r = oneRow(data)
  if (!r) return null
  const levels = (Array.isArray(r.levels) ? (r.levels as Array<Record<string, unknown>>) : [])
    .map((l) => ({ level: num(l.level as number), name: String(l.name ?? ''), threshold: num(l.threshold as number) }))
    .sort((a, b) => a.level - b.level)
  return {
    score: num(r.score as number),
    today: num(r.today as number),
    level: num(r.level as number),
    levelName: String(r.level_name ?? ''),
    nextLevel: numOrNull(r.next_level),
    nextName: (r.next_name as string | null) ?? null,
    nextThreshold: numOrNull(r.next_threshold),
    remaining: numOrNull(r.remaining),
    progressPct: pct(r.progress_pct),
    qualificationTarget: num(r.qualification_target as number),
    cliqueMultiplier: num(r.clique_multiplier as number),
    cliqueMinAgeHours: numOrNull(r.clique_min_age_hours),
    levels,
    thisMonth: num(r.this_month as number),
    dailyLimit: num(r.daily_limit as number),
    meetsQualificationTarget: r.meets_qualification_target === true,
    unifiedEconomy: r.unified_economy === true,
    unsettled: num(r.unsettled as number),
    settled: num(r.settled as number),
    onHold: num(r.on_hold as number),
    qualified: r.qualified === true,
    qualificationState: QUALIFICATION_STATES.includes(r.qualification_state as QualificationState) ? (r.qualification_state as QualificationState) : null,
    eligibilityPaused: r.eligibility_paused === true,
    settledLockedCents: num(r.settled_locked_cents as number),
    settledUnlockedCents: num(r.settled_unlocked_cents as number),
    onHoldCents: num(r.on_hold_cents as number),
  }
}

const QUALIFICATION_STATES: QualificationState[] = ['not_eligible', 'eligible_awaiting_review', 'qualified', 'not_approved']
/** A share token, as app_share_link returns it and as it travels in a shared link (?s=). */
export const SHARE_TOKEN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

const VIDEO_STATUSES: VideoReportStatus[] = ['recorded', 'recognized', 'pending_review', 'limit_reached', 'not_qualified', 'artificial', 'expired']
export function toVideoReport(data: unknown): VideoReport {
  const r = oneRow(data)
  const status = VIDEO_STATUSES.includes(r?.status as VideoReportStatus) ? (r!.status as VideoReportStatus) : 'recorded'
  return { status, coveragePct: pct(r?.coverage_pct), points: num((r?.points as number) ?? 0), clique: r?.clique === true }
}

export function toPointsSchedule(data: unknown): PointsScheduleItem[] {
  return (Array.isArray(data) ? (data as Array<Record<string, unknown>>) : []).map((r) => ({
    action: String(r.action),
    label: String(r.label ?? r.action),
    general: num(r.general as number),
    clique: numOrNull(r.clique),
    dailyLimit: numOrNull(r.daily_limit),
  }))
}

const AWARD_STATUSES: Array<LatestAward['status']> = ['recognized', 'pending_review', 'held', 'limit_reached', 'none']
export function toLatestAward(data: unknown): LatestAward {
  const r = oneRow(data)
  const status = AWARD_STATUSES.includes(r?.status as LatestAward['status']) ? (r!.status as LatestAward['status']) : 'none'
  return { status, points: num((r?.points as number) ?? 0), clique: r?.clique === true }
}

export function toMemberConnection(data: unknown): MemberConnection | null {
  const r = oneRow(data)
  if (!r) return null
  return {
    score: num(r.score as number),
    level: num(r.level as number),
    levelName: String(r.level_name ?? ''),
    nextThreshold: numOrNull(r.next_threshold),
    progressPct: pct(r.progress_pct),
  }
}

const asSupportChoice = (v: unknown): SupportChoice | null => (v === 'not_sure' || supportAmount(v) !== null ? (v as SupportChoice) : null)
const asIdentity = (v: unknown): Identity | null => ((IDENTITIES as unknown[]).includes(v) ? (v as Identity) : null)
const asText = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)
const asTopics = (v: unknown): string[] => (Array.isArray(v) ? v.filter((t): t is string => typeof t === 'string') : [])

/** A creator label answer (20270117000000), read defensively. */
export function toPostLabels(v: unknown, maxTopics: number = LEGACY_MAX_POST_TOPICS): PostLabels {
  const r = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  return { subject: asText(r.subject), topics: asTopics(r.topics).slice(0, Math.min(maxTopics, MAX_POST_TOPICS)), purpose: asText(r.purpose) }
}

/** The label choices (20270117000000); null while the server says they are not available. */
export function toLabelOptions(v: unknown): PostLabelOptions | null {
  const r = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  if (r.available !== true) return null
  const rows = (x: unknown) => (Array.isArray(x) ? (x.filter((y) => y && typeof y === 'object') as Array<Record<string, unknown>>) : [])
  const sug = (r.suggested && typeof r.suggested === 'object' ? r.suggested : {}) as Record<string, unknown>
  const subjects = rows(r.subjects)
    .filter((x) => asText(x.id) && asText(x.label))
    .map((x) => ({ id: String(x.id), label: String(x.label), legacySlug: asText(x.legacy_slug), sensitivity: asText(x.sensitivity) }))
  if (subjects.length === 0) return null
  return {
    subjects,
    topics: rows(r.topics)
      .filter((x) => asText(x.id) && asText(x.label) && asText(x.subject))
      .map((x) => ({ id: String(x.id), label: String(x.label), subject: String(x.subject), sensitivity: asText(x.sensitivity) })),
    purposes: rows(r.purposes)
      .filter((x) => asText(x.id) && asText(x.label))
      .map((x) => ({ id: String(x.id), label: String(x.label), description: asText(x.description) })),
    suggested: { subjects: asTopics(sug.subjects), topics: asTopics(sug.topics), purposes: asTopics(sug.purposes) },
  }
}


/**
 * The app's copy of the server's link rules (BL-002): http or https, a host
 * with a dot, no user name or password, no spaces or angle brackets, at most
 * 200 characters. A bare address gets https://. The server checks again.
 */
export function normalizeWebsite(input: string): { url: string | null } | { error: 'website_invalid' } {
  let url = input.trim()
  if (!url) return { url: null }
  if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) url = `https://${url}`
  const ok =
    url.length <= 200 &&
    /^https?:\/\/[A-Za-z0-9](?:[A-Za-z0-9-]{0,62}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,62}[A-Za-z0-9])?)*\.[A-Za-z]{2,63}(?::[0-9]{1,5})?(?:[/?#][^\s<>"'\\^`{|}]*)?$/.test(url)
  return ok ? { url } : { error: 'website_invalid' }
}

/** How a link in bio is shown: the address without its scheme, a trailing slash or "www.". */
export function websiteLabel(url: string): string {
  return url.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/$/, '')
}

export function toDetails(r: Record<string, unknown> | undefined): ProfileDetails {
  return { identity: asIdentity(r?.identity), bio: asText(r?.bio), followReason: asText(r?.follow_reason), topics: asTopics(r?.topics) }
}

function toDiscoverMember(r: Record<string, unknown>, withDetails: boolean): DiscoverMember {
  return {
    id: String(r.id),
    username: String(r.username),
    displayName: String(r.display_name),
    postCount: num(r.post_count as number),
    followerCount: num(r.follower_count as number),
    followedByMe: Boolean(r.followed_by_me),
    inMyClique: Boolean(r.in_my_clique),
    ...(withDetails ? { details: toDetails(r), sharedTopics: num(r.shared_topics as number) } : {}),
  }
}

// ---------------------------------------------------------------------------
// SP-UX-003 D7 (20270118100000) and its fallbacks.

/** The 17 legacy topics as Discover topics (before 20270118100000); null before app_topics. */
export async function legacyDiscoverTopics(api: Pick<AppApi, 'topics'>): Promise<DiscoverTopic[] | null> {
  const topics = await api.topics()
  return topics ? topics.map((t) => ({ id: t.slug, label: t.label, legacySlug: t.slug, source: 'legacy' as const })) : null
}

/** A People card from app_discover_people: why follow, else bio; no posting topics (personal interests are never shown as such). */
export function personCardFromMember(m: DiscoverMember): DiscoverPersonCard {
  const why = m.details?.followReason?.trim() ? m.details.followReason : null
  const bio = m.details?.bio?.trim() ? m.details.bio : null
  return {
    id: m.id,
    username: m.username,
    displayName: m.displayName,
    statement: why ?? bio,
    statementSource: why ? 'follow_reason' : bio ? 'bio' : null,
    postingTopics: [],
    reason: (m.sharedTopics ?? 0) > 0 ? 'shares_interests' : 'new_to_explore',
    followedByMe: m.followedByMe,
    inMyClique: m.inMyClique,
  }
}

/** Discover's topics, from whichever the data layer has. */
export function discoverTopicsOf(api: AppApi): Promise<DiscoverTopic[] | null> {
  return api.discoverTopics ? api.discoverTopics() : legacyDiscoverTopics(api)
}
/** One topic's posts, whatever the member's interests; null when this database can't show them. */
export function discoverTopicPostsOf(api: AppApi, topic: DiscoverTopic): Promise<Post[] | null> {
  if (api.discoverTopicPosts) return api.discoverTopicPosts(topic)
  return topic.legacySlug ? api.discoverPosts(topic.legacySlug) : Promise.resolve(null)
}
/** People cards, from whichever the data layer has. */
export async function discoverPeopleCardsOf(api: AppApi, query?: string, topic?: string): Promise<DiscoverPersonCard[]> {
  if (api.discoverPeopleCards) return api.discoverPeopleCards(query, topic)
  return (await api.discover(query ?? '', topic)).map(personCardFromMember)
}

const PEOPLE_REASONS: PeopleReason[] = ['matches_interests', 'shares_interests', 'new_to_explore']
export function toPersonCard(r: Record<string, unknown>): DiscoverPersonCard {
  const source = r.statement_source === 'follow_reason' || r.statement_source === 'bio' ? r.statement_source : null
  const topics = Array.isArray(r.posting_topics) ? (r.posting_topics as Array<Record<string, unknown>>) : []
  return {
    id: String(r.id),
    username: String(r.username),
    displayName: String(r.display_name),
    statement: typeof r.statement === 'string' && r.statement.trim() ? r.statement : null,
    statementSource: source,
    postingTopics: topics
      .filter((t) => t && typeof t.id === 'string' && typeof t.label === 'string')
      .map((t) => ({ id: String(t.id), label: String(t.label), legacySlug: typeof t.legacy_slug === 'string' ? t.legacy_slug : null })),
    reason: PEOPLE_REASONS.includes(r.reason as PeopleReason) ? (r.reason as PeopleReason) : 'new_to_explore',
    followedByMe: Boolean(r.followed_by_me),
    inMyClique: Boolean(r.in_my_clique),
  }
}

/**
 * A media function call that never got an answer. "Check your connection" only
 * when the device says it is offline; otherwise the media service itself did
 * not answer (for example it refused this page's address, or failed before
 * replying), which is not the member's connection. The browser console gets
 * the page address and the function, never a token or response body.
 */
function mediaUnreachable(fn: string, error: unknown): AppApiError {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return new AppApiError('network')
  const origin = typeof location !== 'undefined' ? location.origin : 'unknown'
  const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error)
  console.warn(`Splitpost: the ${fn} media function did not answer from ${origin} (${detail.slice(0, 160)})`)
  return new AppApiError('media_unreachable')
}

/**
 * Signed photo links from post-media (links, comment-links): only links into the private post-photos bucket's signed
 * path are kept, made absolute against the project's storage address; anything else is dropped.
 */
export function safePhotoLinks(photos: unknown, base: string): Record<string, PhotoLinks> {
  const out: Record<string, PhotoLinks> = {}
  if (!photos || typeof photos !== 'object') return out
  for (const [id, v] of Object.entries(photos as Record<string, { feed?: unknown; full?: unknown }>)) {
    if (typeof v?.feed === 'string' && typeof v?.full === 'string' && v.feed.startsWith('/object/sign/post-photos/') && v.full.startsWith('/object/sign/post-photos/')) {
      out[id] = { feed: `${base}${v.feed}`, full: `${base}${v.full}` }
    }
  }
  return out
}

/** Reads the avatar function's error code from a failed invoke (never raw text). */
async function functionError(error: unknown): Promise<AppApiError> {
  const ctx = (error as { context?: unknown })?.context
  if (ctx instanceof Response) {
    if (ctx.status === 404) return new AppApiError('not_available')
    try {
      const body = (await ctx.json()) as { error?: unknown }
      if (typeof body.error === 'string') {
        if (body.error === 'too_large') return new AppApiError('photo_too_large')
        if (body.error === 'rate_limited') return new AppApiError('avatar_limit')
        if (body.error === 'unavailable') return new AppApiError('not_available')
        if (Object.prototype.hasOwnProperty.call(MESSAGES, body.error)) return new AppApiError(body.error)
      }
    } catch {
      /* not JSON */
    }
    return new AppApiError(ctx.status >= 500 ? 'storage_unavailable' : 'unknown')
  }
  return mediaUnreachable('avatar', error)
}

/** The post-media function's refusals, in the app's words. */
async function photoFunctionError(error: unknown): Promise<AppApiError> {
  const ctx = (error as { context?: unknown })?.context
  if (ctx instanceof Response) {
    if (ctx.status === 404) return new AppApiError('photos_unavailable')
    try {
      const body = (await ctx.json()) as { error?: unknown }
      if (typeof body.error === 'string') {
        if (['not_jpeg', 'wrong_size', 'not_decodable', 'too_large'].includes(body.error)) return new AppApiError('photo_not_usable')
        if (body.error === 'unavailable') return new AppApiError('photos_unavailable')
        if (body.error === 'storage_unavailable') return new AppApiError('photo_upload_failed')
        if (Object.prototype.hasOwnProperty.call(MESSAGES, body.error)) return new AppApiError(body.error)
      }
    } catch {
      /* not JSON */
    }
    return new AppApiError(ctx.status >= 500 ? 'photo_upload_failed' : 'unknown')
  }
  return mediaUnreachable('post-media photo', error)
}

function toMedia(v: unknown): PostMedia | null {
  if (!v || typeof v !== 'object') return null
  const m = v as Record<string, unknown>
  if ((m.kind !== 'photo' && m.kind !== 'video') || typeof m.width !== 'number' || typeof m.height !== 'number' || m.width < 1 || m.height < 1) return null
  const description = typeof m.description === 'string' ? m.description : null
  if (m.kind === 'video') {
    return { kind: 'video', width: m.width, height: m.height, description, durationMs: typeof m.duration_ms === 'number' ? m.duration_ms : 0, poster: m.poster === true }
  }
  return { kind: 'photo', width: m.width, height: m.height, description }
}

/** The post-media function's video refusals, in the app's words. */
async function videoFunctionError(error: unknown): Promise<AppApiError> {
  const ctx = (error as { context?: unknown })?.context
  if (ctx instanceof Response) {
    if (ctx.status === 404) return new AppApiError('videos_unavailable')
    try {
      const body = (await ctx.json()) as { error?: unknown }
      if (typeof body.error === 'string') {
        if (body.error === 'unavailable') return new AppApiError('videos_unavailable')
        if (body.error === 'storage_unavailable') return new AppApiError('video_upload_failed')
        if (['not_jpeg', 'wrong_size', 'not_decodable', 'too_large'].includes(body.error)) return new AppApiError('photo_not_usable')
        if (Object.prototype.hasOwnProperty.call(MESSAGES, body.error)) return new AppApiError(body.error)
      }
    } catch {
      /* not JSON */
    }
    return new AppApiError(ctx.status >= 500 ? 'video_upload_failed' : 'unknown')
  }
  return mediaUnreachable('post-media video', error)
}

const tusMetadata = (m: Record<string, string>) =>
  Object.entries(m)
    .map(([k, v]) => `${k} ${btoa(unescape(encodeURIComponent(v)))}`)
    .join(',')
const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => (clearTimeout(t), reject(new AppApiError('video_canceled'))), { once: true })
  })

/**
 * Uploads a file to Supabase Storage with the resumable (TUS 1.0) protocol and
 * a signed upload token: no member storage policy. 6 MB chunks; after a lost
 * connection it asks Storage how much arrived and carries on, up to 8 times
 * with growing waits. Exported for tests.
 */
export async function tusUpload(opts: {
  endpoint: string
  token: string
  bucket: string
  path: string
  file: Blob
  chunkBytes: number
  onProgress: (fraction: number) => void
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<void> {
  const f = opts.fetchImpl ?? fetch
  const base = { 'x-signature': opts.token, 'Tus-Resumable': '1.0.0' }
  const size = opts.file.size
  const chunk = Math.max(1, opts.chunkBytes)
  const aborted = () => {
    if (opts.signal?.aborted) throw new AppApiError('video_canceled')
  }
  const create = await f(opts.endpoint, {
    method: 'POST',
    signal: opts.signal,
    headers: {
      ...base,
      'Upload-Length': String(size),
      'Upload-Metadata': tusMetadata({ bucketName: opts.bucket, objectName: opts.path, contentType: 'video/mp4', cacheControl: '3600' }),
    },
  }).catch((e) => {
    aborted()
    throw e instanceof AppApiError ? e : new AppApiError('network')
  })
  // The database already allowed this size, so a 413 here is Storage's own project-wide upload limit (v8.3).
  if (create.status === 413) throw new AppApiError('video_storage_limit')
  if (create.status !== 201) throw new AppApiError('video_upload_failed')
  const raw = create.headers.get('Location')
  if (!raw) throw new AppApiError('video_upload_failed')
  // The upload token only ever goes back to the Storage host it was issued for.
  let location: string
  try {
    const resolved = new URL(raw, opts.endpoint)
    if (resolved.origin !== new URL(opts.endpoint).origin) throw new Error('foreign upload location')
    location = resolved.toString()
  } catch {
    throw new AppApiError('video_upload_failed')
  }
  let offset = 0
  let failures = 0
  opts.onProgress(0)
  while (offset < size) {
    aborted()
    try {
      const res = await f(location, {
        method: 'PATCH',
        signal: opts.signal,
        headers: { ...base, 'Upload-Offset': String(offset), 'Content-Type': 'application/offset+octet-stream' },
        body: opts.file.slice(offset, Math.min(size, offset + chunk)),
      })
      if (res.status === 204 || res.status === 200) {
        const next = Number(res.headers.get('Upload-Offset'))
        if (!Number.isFinite(next) || next <= offset) throw new AppApiError('video_upload_failed')
        offset = next
        failures = 0
        opts.onProgress(offset / size)
        continue
      }
      if (res.status === 413) throw new AppApiError('video_storage_limit')
      if (res.status !== 409 && res.status < 500) throw new AppApiError('video_upload_failed')
      throw new Error('retry')
    } catch (e) {
      aborted()
      if (e instanceof AppApiError) throw e
      // A lost connection or a server hiccup: wait, ask how much arrived, and carry on.
      if (++failures > 8) throw new AppApiError('video_upload_failed')
      await wait(Math.min(30_000, 1000 * 2 ** (failures - 1)), opts.signal)
      try {
        const head = await f(location, { method: 'HEAD', signal: opts.signal, headers: base })
        const at = Number(head.headers.get('Upload-Offset'))
        if (head.ok && Number.isFinite(at) && at >= 0) offset = at
      } catch {
        /* still offline: try again after the next wait */
      }
    }
  }
  opts.onProgress(1)
}

function toFeedbackItem(r: Record<string, unknown>): FeedbackItem {
  return {
    id: String(r.id),
    category: r.category as FeedbackCategory,
    feature: r.feature as FeedbackFeature,
    body: String(r.body ?? ''),
    status: r.status as FeedbackStatus,
    cohort: (r.cohort as Cohort | null) ?? null,
    submitterUsername: (r.submitter_username as string | null) ?? null,
    submitterName: (r.submitter_display_name as string | null) ?? null,
    noteCount: num(r.note_count as number),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }
}

function toCampaignReport(r: Record<string, unknown>): CampaignReport {
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v))
  const m = (r.by_match ?? {}) as Record<string, { impressions: number; clicks: number }>
  const categories = Array.isArray(r.categories) ? (r.categories as Array<{ slug: string; label: string }>) : []
  // In the campaign's own order; a category since removed from the campaign comes last.
  const rank = (slug: string) => {
    const i = categories.findIndex((c) => c.slug === slug)
    return i === -1 ? categories.length : i
  }
  return {
    eligibleAudience: n(r.eligible_audience),
    served: Number(r.served ?? 0),
    impressions: Number(r.impressions ?? 0),
    clicks: Number(r.clicks ?? 0),
    ctr: n(r.ctr),
    reach: n(r.reach),
    relevant: Number(r.relevant ?? 0),
    notRelevant: Number(r.not_relevant ?? 0),
    hidden: Number(r.hidden ?? 0),
    reported: Number(r.reported ?? 0),
    byMatch: {
      preference: m.preference ?? { impressions: 0, clicks: 0 },
      context: m.context ?? { impressions: 0, clicks: 0 },
      general: m.general ?? { impressions: 0, clicks: 0 },
    },
    categories,
    byCategory: Object.entries((r.by_category ?? {}) as Record<string, { label?: string; impressions: unknown; clicks: unknown }>)
      .map(([slug, v]) => ({ slug, label: String(v?.label ?? slug), impressions: n(v?.impressions), clicks: n(v?.clicks) }))
      .sort((x, y) => rank(x.slug) - rank(y.slug)),
    contentImpressions: Number(r.content_impressions ?? 0),
    feedImpressions: Number(r.feed_impressions ?? 0),
    creativeKind: ((r.creative_kind as string | undefined) ?? 'text') as CampaignReport['creativeKind'],
    videoPlays: Number(r.video_plays ?? 0),
    videoCompletions: Number(r.video_completions ?? 0),
    verifiedConversions: Number(r.verified_conversions ?? 0),
    selfReportedConversions: n(r.self_reported_conversions),
    advertiserSatisfaction: n(r.advertiser_satisfaction),
    simulatedRevenueCents: Number(r.simulated_revenue_cents ?? 0),
  }
}

function toMemberRequest(r: Record<string, unknown>): MemberRequest {
  return {
    id: Number(r.id),
    kind: r.kind as MemberRequestKind,
    status: r.status as MemberRequest['status'],
    createdAt: String(r.created_at),
    resolvedAt: r.resolved_at ? String(r.resolved_at) : null,
  }
}

/**
 * Every member, moderator and founder call that deletes or restores an
 * account, post or comment (each is recorded in ops.deletion_register by a
 * trigger, 20261216000000). After any of them succeeds, the app asks
 * post-media to write the register to its log at once.
 */
export const DELETION_REGISTER_RPCS: ReadonlySet<string> = new Set([
  'app_delete_post', 'app_delete_comment', 'app_founder_delete_member',
  'app_mod_hide', 'app_mod_restore', 'app_mod_enforce', 'app_mod_lift', 'app_mod_decide_appeal',
])

type AdCardRow = { ad: string; name: string; made_up: boolean; headline: string; body: string | null; cta: string; url: string | null; image: string; image_alt: string; image_focus: string | null }

export function createSupabaseApi(client: SupabaseClient, userId: string): AppApi {
  // PTS-2: whether this database accepts a playback speed with each video part (false after its first refusal).
  let videoRatesAccepted = true
  /** A campaign as the card shows it: the app's own pictures by their path, the rest from the public ad-creatives bucket. An address that isn't a plain one is never followed. */
  const adCopy = (r: AdCardRow): TestAdCopy => ({
    id: r.ad,
    name: r.name,
    line: r.made_up || !r.body ? r.headline : r.body,
    button: r.cta,
    image: r.image.startsWith('/media/') ? r.image : client.storage.from('ad-creatives').getPublicUrl(r.image).data.publicUrl,
    alt: r.image_alt,
    ...(r.image_focus ? { focus: r.image_focus } : {}),
    ...(!r.made_up && r.url && isAdAddress(r.url) ? { url: r.url } : {}),
  })
  async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
    const { data, error } = await client.rpc(fn, args)
    if (error) throw toAppError(error)
    // The deletion register (docs/RECOVERY.md): report a completed deletion or
    // restore to the function log now. Never awaited and never shown: if it
    // fails, the next successful scheduled drain reports it.
    if (DELETION_REGISTER_RPCS.has(fn)) {
      try {
        void client.functions.invoke('post-media/deletions', { body: {} }).catch(() => undefined)
      } catch {
        // Never let reporting affect the deletion the member just made.
      }
    }
    return data as T
  }
  /**
   * A write with a request id (issue #48). The server's request id is the
   * protection; this only keeps posting working if the page is newer than
   * the database (the request id version not deployed yet, or rolled back):
   * then, and only then, it sends the original call once, without the id.
   */
  async function writeOnce<T>(fn: string, withId: Record<string, unknown>, original: Record<string, unknown>): Promise<T> {
    const { data, error } = await client.rpc(fn, withId)
    if (!error) return data as T
    if (isMissingRequestIdVersion(error, fn)) return rpc<T>(fn, original)
    throw toAppError(error)
  }
  // The methods are assigned to `api` so the D7 fallbacks (20270118100000) can call the reads they fall back to.
  const api: AppApi = {
    async accessState() {
      const { data, error } = await client.rpc('app_access_state')
      if (error) {
        // Before 20261122000000 there is no gate: every signed-in account is a
        // member, as the database itself still treats it. Only a definite
        // "function not found" means that; every other error is a failure.
        if (isMissingFunction(error, 'app_access_state')) return { status: 'active', expiresAt: null, preGate: true }
        throw toAppError(error)
      }
      // An unexpected reply is never treated as access.
      const r = Array.isArray(data) ? (data[0] as { status?: unknown; expires_at?: unknown } | undefined) : undefined
      const status = (['active', 'none', 'revoked', 'expired', 'attestation_required'] as const).find((s) => s === r?.status) ?? 'none'
      const expiresAt = (status === 'active' || status === 'attestation_required') && typeof r?.expires_at === 'string' ? r.expires_at : null
      if (status !== 'none') return { status, expiresAt }
      // Foundation v2 (20261130000000): an account with no membership at all
      // claims it through the registration link it signed up with. The
      // database grants it only with a verified email, a valid link within the
      // limits, and the 18+ confirmation given at sign-up; it never reopens a
      // revoked or expired membership. Idempotent: a failed claim is made again
      // on the next load.
      let meta: { registration_code?: unknown; adult_attested?: unknown } = {}
      try {
        const { data: auth } = await client.auth.getUser()
        meta = (auth?.user?.user_metadata ?? {}) as typeof meta
      } catch {
        // Not readable now: the database falls back to the code stored with the account.
      }
      const code = typeof meta.registration_code === 'string' ? meta.registration_code : storedRegistrationCode()
      const claim = await client.rpc('app_claim_access', {
        p_code: code,
        p_adult_attested: meta.adult_attested === true || meta.adult_attested === 'true',
        p_wording_version: ADULT_WORDING_VERSION,
      })
      if (claim.error) {
        // Before that migration there is nothing to claim: as before.
        if (isMissingFunction(claim.error, 'app_claim_access')) return { status, expiresAt }
        // Documents became required after this account signed up (20261229000000's membership trigger):
        // finishing joining accepts them (20270119000000).
        if (claim.error.message === 'policies_not_accepted') return { status, expiresAt, registration: 'policies_required' }
        return { status, expiresAt, registration: 'retry' }
      }
      if (claim.data === 'active') {
        forgetRegistrationCode()
        return { status: 'active', expiresAt: null }
      }
      if (claim.data === 'revoked' || claim.data === 'expired') return { status: claim.data, expiresAt: null }
      const outcomes: RegistrationOutcome[] = ['link_required', 'not_confirmed', 'invalid', 'paused', 'closed', 'full', 'referrer_limit']
      const outcome = outcomes.find((o) => o === claim.data)
      // An adult_required answer means sign-up skipped the confirmation: ask for a new link.
      return { status, expiresAt, registration: outcome ?? 'link_required' }
    },
    async attestAdult() {
      const { error } = await client.rpc('app_attest_adult', { p_wording_version: ADULT_WORDING_VERSION })
      if (error) throw toAppError(error)
    },
    async myReferralCode() {
      const { data, error } = await client.rpc('app_my_referral_link')
      if (error) {
        if (isMissingFunction(error, 'app_my_referral_link')) return null
        throw toAppError(error)
      }
      return typeof data === 'string' ? data : null
    },
    async ownProfile() {
      const { data, error } = await client.from('profiles').select('id, created_at, username, display_name').eq('id', userId).maybeSingle()
      if (error) throw toAppError(error)
      if (!data) return null
      const row = data as { id: string; created_at: string; username?: string | null; display_name?: string | null }
      return { id: row.id, createdAt: row.created_at, username: row.username ?? null, displayName: row.display_name ?? null }
    },
    async saveProfile({ username, displayName }) {
      const values = { username: username.trim(), displayName: displayName.trim() }
      // Through the database function, which checks pilot membership (members
      // no longer update the profiles table directly).
      const { error } = await client.rpc('app_set_profile', { p_username: values.username, p_display_name: values.displayName })
      if (!error) return
      if (!isMissingFunction(error, 'app_set_profile')) throw toAppError(error)
      // Before 20261122000000 only: the own-row update that database allows.
      // Once the gate exists this path is never taken, and the database
      // refuses direct profile updates anyway.
      const { error: legacy } = await client.from('profiles').update({ username: values.username, display_name: values.displayName }).eq('id', userId)
      if (legacy) throw toAppError(legacy)
    },
    async me() {
      const rows = await rpc<Array<Record<string, unknown>>>('app_me')
      const r = rows[0]
      if (!r) throw new AppApiError('not_signed_in')
      return {
        id: String(r.id),
        username: (r.username as string | null) ?? null,
        displayName: (r.display_name as string | null) ?? null,
        complete: Boolean(r.complete),
        followingCount: num(r.following_count as number),
        followerCount: num(r.follower_count as number),
        cliqueCount: num(r.clique_count as number),
        postCount: num(r.post_count as number),
      }
    },
    async feed(before, requested = 'all') {
      // These functions know only 'all' and 'clique': Following is the same posts.
      const filter = requested === 'clique' ? 'clique' : 'all'
      // Home with reposts (20261202000000), paged on (activity, id); before it, the plain feed.
      const items = await client.rpc('app_feed_items_page', {
        p_before_at: before?.createdAt ?? null,
        p_before_id: before?.id ?? null,
        p_limit: 20,
        p_filter: filter,
      })
      if (!items.error) return ((items.data ?? []) as PostRow[]).map(toPost)
      if (!isMissingFunction(items.error, 'app_feed_items_page')) throw toAppError(items.error)
      // Pages on (created_at, id), so posts with the same time are never skipped (20261130000000).
      const { data, error } = await client.rpc('app_feed_page', {
        p_before_at: before?.createdAt ?? null,
        p_before_id: before?.id ?? null,
        p_limit: 20,
        p_filter: filter,
      })
      if (!error) return ((data ?? []) as PostRow[]).map(toPost)
      if (!isMissingFunction(error, 'app_feed_page')) throw toAppError(error)
      // Before that migration: the earlier time-only paging, filtered here for My Clique.
      const posts = (await rpc<PostRow[]>('app_feed', { p_before: before?.createdAt ?? null, p_limit: 20 })).map(toPost)
      return filter === 'clique' ? posts.filter((p) => p.authorInMyClique) : posts
    },
    async cliqueLatest() {
      // app_home_feed_page, not app_home_page: this only orders the Clique row, so it must not count as Home being served.
      const { data, error } = await client.rpc('app_home_feed_page', { p_filter: 'clique', p_before_at: null, p_before_id: null, p_limit: 50 })
      if (error) {
        if (isMissingFunction(error, 'app_home_feed_page')) return null
        throw toAppError(error)
      }
      const rows = (data ?? []) as Array<{ author_id: string; created_at: string }>
      const at: Record<string, string> = {}
      // Newest first by activity; a post introduced by a repost keeps its own (older) time, so the later one wins.
      for (const r of rows) if (!at[r.author_id] || Date.parse(r.created_at) > Date.parse(at[r.author_id])) at[r.author_id] = r.created_at
      return { at }
    },
    async homeFeed(before, filter = 'all') {
      const args = {
        p_filter: filter,
        p_before_at: before?.createdAt ?? null,
        p_before_id: before?.id ?? null,
        p_limit: 20,
      }
      // SP-UX-002 v1.3 (20270126100000): app_home_page returns exactly app_home_feed_page's rows and records what Home
      // served, for the coverage measurement. Where it is missing (member Production before that release), the
      // earlier function, unchanged.
      const next = await client.rpc('app_home_page', args)
      if (!next.error) return ((next.data ?? []) as PostRow[]).map(toPost)
      if (!isMissingFunction(next.error, 'app_home_page')) throw toAppError(next.error)
      const { data, error } = await client.rpc('app_home_feed_page', args)
      if (error) {
        if (isMissingFunction(error, 'app_home_feed_page')) return null
        throw toAppError(error)
      }
      return ((data ?? []) as PostRow[]).map(toPost)
    },
    async followList(memberId, kind, query, before) {
      const { data, error } = await client.rpc('app_member_follow_list', {
        p_member: memberId,
        p_kind: kind,
        p_query: query?.trim() ? query.trim() : null,
        p_before: before ?? null,
        p_limit: 30,
      })
      if (error) {
        if (isMissingFunction(error, 'app_member_follow_list')) return null
        throw toAppError(error)
      }
      type Row = { id: string; username: string; display_name: string; followed_at: string; followed_by_me: boolean }
      return ((data ?? []) as Row[]).map((r) => ({ id: r.id, username: r.username, displayName: r.display_name, followedAt: r.followed_at, followedByMe: Boolean(r.followed_by_me) }))
    },
    async member(username) {
      const rows = await rpc<Array<Record<string, unknown>>>('app_member', { p_username: username })
      const r = rows[0]
      if (!r) return null
      return {
        id: String(r.id),
        username: String(r.username),
        displayName: String(r.display_name),
        postCount: num(r.post_count as number),
        followerCount: num(r.follower_count as number),
        followingCount: num(r.following_count as number),
        followedByMe: Boolean(r.followed_by_me),
        inMyClique: Boolean(r.in_my_clique),
        isMe: Boolean(r.is_me),
        ...('active_supporter_count' in r
          ? {
              cliqueCount: num(r.clique_count as number),
              activeSupporterCount: num(r.active_supporter_count as number),
              iAmActiveSupporter: Boolean(r.i_am_active_supporter),
              mutedByMe: Boolean(r.muted_by_me),
            }
          : {}),
      }
    },
    async memberPosts(memberId, before) {
      const { data, error } = await client.rpc('app_member_posts_page', {
        p_member: memberId,
        p_before_at: before?.createdAt ?? null,
        p_before_id: before?.id ?? null,
        p_limit: 20,
      })
      if (!error) return ((data ?? []) as PostRow[]).map(toPost)
      if (!isMissingFunction(error, 'app_member_posts_page')) throw toAppError(error)
      return (await rpc<PostRow[]>('app_member_posts', { p_member: memberId, p_before: before?.createdAt ?? null, p_limit: 20 })).map(toPost)
    },
    async post(id) {
      const rows = await rpc<PostRow[]>('app_post', { p_post: id })
      return rows[0] ? toPost(rows[0]) : null
    },
    async comments(postId) {
      const rows = await rpc<Array<Record<string, unknown>>>('app_comments', { p_post: postId })
      return rows.map((r) => ({
        id: String(r.id),
        postId: String(r.post_id),
        author: { id: String(r.author_id), username: String(r.author_username), displayName: String(r.author_display_name) },
        body: String(r.body),
        createdAt: String(r.created_at),
        isMine: Boolean(r.is_mine),
      }))
    },
    async discover(query, topic) {
      const p_query = query?.trim() || null
      const { data, error } = await client.rpc('app_discover_people', { p_query, p_topic: topic || null, p_limit: 30 })
      if (!error) return (data as Array<Record<string, unknown>>).map((r) => toDiscoverMember(r, true))
      // Before 20261123000000 only: the original Discover (no interests).
      if (!isMissingFunction(error, 'app_discover_people')) throw toAppError(error)
      const rows = await rpc<Array<Record<string, unknown>>>('app_discover', { p_query, p_limit: 30 })
      return rows.map((r) => toDiscoverMember(r, false))
    },
    async topics() {
      const { data, error } = await client.rpc('app_topics')
      if (error) {
        if (isMissingFunction(error, 'app_topics')) return null
        throw toAppError(error)
      }
      return (data as Array<Record<string, unknown>>).map((r) => ({ slug: String(r.slug), label: String(r.label) }))
    },
    async myDetails() {
      const { data, error } = await client.rpc('app_my_details')
      if (error) {
        if (isMissingFunction(error, 'app_my_details')) return null
        throw toAppError(error)
      }
      const r = (data as Array<Record<string, unknown>>)[0]
      return { ...toDetails(r), onboarded: Boolean(r?.onboarded) }
    },
    async saveDetails(d) {
      const { error } = await client.rpc('app_set_profile_details', {
        p_identity: d.identity,
        p_bio: d.bio?.trim() || null,
        p_follow_reason: d.followReason?.trim() || null,
        p_topics: d.topics,
      })
      if (!error) return
      if (isMissingFunction(error, 'app_set_profile_details')) throw new AppApiError('not_available')
      throw toAppError(error)
    },
    async myWebsite() {
      const { data, error } = await client.rpc('app_my_website')
      if (error) {
        if (isMissingFunction(error, 'app_my_website')) return null
        throw toAppError(error)
      }
      return typeof data === 'string' && data ? data : null
    },
    async setMyWebsite(url) {
      const { data, error } = await client.rpc('app_set_my_website', { p_url: url })
      if (error) {
        if (isMissingFunction(error, 'app_set_my_website')) throw new AppApiError('not_available')
        throw toAppError(error)
      }
      return typeof data === 'string' && data ? data : null
    },
    async memberWebsite(memberId) {
      const { data, error } = await client.rpc('app_member_website', { p_member: memberId })
      if (error) {
        if (isMissingFunction(error, 'app_member_website')) return null
        throw toAppError(error)
      }
      return typeof data === 'string' && data ? data : null
    },
    async memberDetails(memberId) {
      const { data, error } = await client.rpc('app_member_details', { p_member: memberId })
      if (error) {
        if (isMissingFunction(error, 'app_member_details')) return null
        throw toAppError(error)
      }
      const r = (data as Array<Record<string, unknown>>)[0]
      return r ? toDetails(r) : null
    },
    async moderationAccess() {
      const { data, error } = await client.rpc('app_is_moderator')
      if (error) {
        if (isMissingFunction(error, 'app_is_moderator')) return { available: false, moderator: false }
        throw toAppError(error)
      }
      return { available: true, moderator: data === true }
    },
    async report(target, targetId, reason, details) {
      const { error } = await client.rpc('app_report', { p_target_type: target, p_target_id: targetId, p_reason: reason, p_details: details?.trim() || null })
      if (!error) return
      if (isMissingFunction(error, 'app_report')) throw new AppApiError('not_available')
      throw toAppError(error)
    },
    async feedbackAccess() {
      const { data, error } = await client.rpc('app_is_founder')
      if (error) {
        if (isMissingFunction(error, 'app_is_founder')) return { available: false, founder: false }
        throw toAppError(error)
      }
      return { available: true, founder: data === true }
    },
    async sendFeedback(input, requestId) {
      const { data, error } = await client.rpc('app_feedback_submit', {
        p_category: input.category,
        p_feature: input.feature,
        p_body: input.body,
        p_request_id: requestId,
      })
      if (!error) return String(data)
      if (isMissingFunction(error, 'app_feedback_submit')) throw new AppApiError('not_available')
      throw toAppError(error)
    },
    async feedbackInbox(filters, before) {
      const rows = await rpc<Array<Record<string, unknown>>>('app_founder_feedback_list', {
        p_category: filters.category ?? null,
        p_status: filters.status ?? null,
        p_cohort: filters.cohort ?? null,
        p_before: before?.createdAt ?? null,
        p_before_id: before?.id ?? null,
        p_limit: 50,
      })
      return rows.map(toFeedbackItem)
    },
    async feedbackEntry(id) {
      const rows = await rpc<Array<Record<string, unknown>>>('app_founder_feedback', { p_id: id })
      const r = rows[0]
      if (!r) return null
      const notes = Array.isArray(r.notes) ? (r.notes as Array<Record<string, unknown>>) : []
      const history = Array.isArray(r.history) ? (r.history as Array<Record<string, unknown>>) : []
      const { noteCount: _ignored, ...item } = toFeedbackItem({ ...r, note_count: notes.length })
      return {
        ...item,
        notes: notes.map((n) => ({ body: String(n.body), author: String(n.author), createdAt: String(n.created_at) })),
        history: history.map((h) => ({
          action: h.action as 'status_changed' | 'note_added',
          from: (h.from as FeedbackStatus | null) ?? null,
          to: (h.to as FeedbackStatus | null) ?? null,
          by: String(h.by),
          at: String(h.at),
        })),
      }
    },
    async setFeedbackStatus(id, status) {
      await rpc('app_founder_feedback_set_status', { p_id: id, p_status: status })
    },
    async myFeedback() {
      const { data, error } = await client.rpc('app_my_feedback', { p_limit: 100 })
      if (error) {
        // Before the function exists, or while ux13_feedback is off: no list.
        if (isMissingFunction(error, 'app_my_feedback') || toAppError(error).code === 'not_available') return null
        throw toAppError(error)
      }
      return ((data as Array<Record<string, unknown>> | null) ?? []).map((r) => ({
        id: String(r.id),
        type: r.type as QuickFeedbackType,
        feature: r.feature as FeedbackFeature,
        body: String(r.body ?? ''),
        status: r.status as MyFeedbackItem['status'],
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
      }))
    },
    async myFeedbackRecognition() {
      const { data, error } = await client.rpc('app_my_feedback_recognition')
      if (error) {
        if (isMissingFunction(error, 'app_my_feedback_recognition') || toAppError(error).code === 'not_available') return null
        throw toAppError(error)
      }
      const r = (data ?? {}) as Record<string, unknown>
      return { points: num(r.points as number), awards: num(r.awards as number) }
    },
    async founderLinkFeedback(id, earlierId) {
      const { error } = await client.rpc('app_founder_feedback_link', { p_id: id, p_duplicate_of: earlierId })
      if (error) throw isMissingFunction(error, 'app_founder_feedback_link') ? new AppApiError('not_available') : toAppError(error)
    },
    async founderRecogniseFeedback(id, reason) {
      const { error } = await client.rpc('app_founder_feedback_recognise', { p_id: id, p_reason: reason })
      if (error) throw isMissingFunction(error, 'app_founder_feedback_recognise') ? new AppApiError('not_available') : toAppError(error)
    },
    async founderReverseFeedbackRecognition(id, reason) {
      const { error } = await client.rpc('app_founder_feedback_recognition_reverse', { p_id: id, p_reason: reason })
      if (error) throw isMissingFunction(error, 'app_founder_feedback_recognition_reverse') ? new AppApiError('not_available') : toAppError(error)
    },
    async addFeedbackNote(id, note) {
      await rpc('app_founder_feedback_add_note', { p_id: id, p_note: note })
    },
    async modQueue(status) {
      const rows = await rpc<Array<Record<string, unknown>>>('app_mod_queue', { p_status: status })
      return rows.map((r) => ({
        id: String(r.id),
        targetType: r.target_type as ReportTarget,
        targetId: String(r.target_id),
        reason: r.reason as ReportReason,
        priority: Boolean(r.priority),
        hasDetails: Boolean(r.has_details),
        excerpt: String(r.excerpt ?? ''),
        targetUsername: (r.target_username as string | null) ?? null,
        openReportsForTarget: num(r.open_reports_for_target as number),
        status: r.status as ReportStatus,
        createdAt: String(r.created_at),
        resolvedAt: (r.resolved_at as string | null) ?? null,
      }))
    },
    async modReport(id) {
      const rows = await rpc<Array<Record<string, unknown>>>('app_mod_report', { p_report: id })
      const r = rows[0]
      if (!r) return null
      return {
        id: String(r.id),
        targetType: r.target_type as ReportTarget,
        targetId: String(r.target_id),
        reason: r.reason as ReportReason,
        priority: Boolean(r.priority),
        details: (r.details as string | null) ?? null,
        snapshot: (r.snapshot as Record<string, string | null> | null) ?? null,
        status: r.status as ReportStatus,
        createdAt: String(r.created_at),
        resolvedAt: (r.resolved_at as string | null) ?? null,
        dataPurged: Boolean(r.data_purged),
        targetState: r.target_state as ModReport['targetState'],
        currentBody: (r.current_body as string | null) ?? null,
        openReportsForTarget: num(r.open_reports_for_target as number),
        targetOwnerId: (r.target_owner_id as string | null | undefined) ?? null,
      }
    },
    async avatarLinks(memberIds) {
      const ids = [...new Set(memberIds)].slice(0, 100)
      if (ids.length === 0) return {}
      const { data, error } = await client.functions.invoke('avatar/urls', { body: { ids } })
      // No function yet (or any failure): everyone shows initials.
      if (error && !((error as { context?: unknown }).context instanceof Response)) mediaUnreachable('avatar urls', error)
      if (error || !data || typeof data !== 'object') return {}
      const avatars = (data as { avatars?: Record<string, { url?: unknown; updatedAt?: unknown }> }).avatars ?? {}
      const base = client.storage.from('avatars').getPublicUrl('x').data.publicUrl.split('/object/')[0]
      const out: Record<string, AvatarLink> = {}
      for (const [id, v] of Object.entries(avatars)) {
        if (typeof v?.url === 'string' && v.url.startsWith('/object/sign/avatars/')) {
          out[id] = { url: `${base}${v.url}`, updatedAt: typeof v.updatedAt === 'string' ? v.updatedAt : null }
        }
      }
      return out
    },
    async uploadAvatar(jpeg) {
      const { error } = await client.functions.invoke('avatar/upload', { body: jpeg, headers: { 'Content-Type': 'image/jpeg' } })
      if (error) throw await functionError(error)
    },
    async removeAvatar() {
      const { error } = await client.functions.invoke('avatar/remove', { body: {} })
      if (error) throw await functionError(error)
    },
    async modStoragePreview() {
      const rows = await rpc<Array<Record<string, unknown>>>('app_mod_storage_preview')
      const r = rows[0] ?? {}
      return {
        planId: String(r.plan_id),
        fileCount: num(r.file_count as number),
        totalBytes: num(r.total_bytes as number),
        confirmPhrase: String(r.confirm_phrase),
        expiresAt: String(r.expires_at),
      }
    },
    async modStorageCleanup(planId, confirm) {
      const { data, error } = await client.functions.invoke('avatar/cleanup', { body: { plan: planId, confirm } })
      if (error) throw await functionError(error)
      const d = data as { deleted?: unknown; confirmed?: unknown }
      return { deleted: num(d?.deleted as number), confirmed: num(d?.confirmed as number) }
    },
    modHide: (id, note) => rpc<void>('app_mod_hide', { p_report: id, p_note: note?.trim() || null }),
    modRestore: (id, note) => rpc<void>('app_mod_restore', { p_report: id, p_note: note?.trim() || null }),
    modDismiss: (id, note) => rpc<void>('app_mod_dismiss', { p_report: id, p_note: note?.trim() || null }),
    async suggested() {
      const { data, error } = await client.rpc('app_suggested_creators', { p_limit: 10 })
      if (error) {
        if (isMissingFunction(error, 'app_suggested_creators')) return []
        throw toAppError(error)
      }
      return (data as Array<Record<string, unknown>>).map((r) => toDiscoverMember(r, true))
    },
    async following() {
      const rows = await rpc<Array<Record<string, unknown>>>('app_following')
      return rows.map((r) => ({
        id: String(r.id),
        username: String(r.username),
        displayName: String(r.display_name),
        followedAt: String(r.followed_at),
        inMyClique: Boolean(r.in_my_clique),
        cliqueAddedAt: (r.clique_added_at as string | null) ?? null,
      }))
    },
    createPost: (body, requestId) =>
      requestId
        ? writeOnce<string>('app_create_post', { p_body: body, p_request_id: requestId }, { p_body: body })
        : rpc<string>('app_create_post', { p_body: body }),
    deletePost: (id) => rpc<void>('app_delete_post', { p_post: id }),
    async photoStatus() {
      const { data, error } = await client.rpc('app_photo_status')
      if (error) {
        if (isMissingFunction(error, 'app_photo_status')) return false
        throw toAppError(error)
      }
      return data === true
    },
    async uploadPhoto(jpeg) {
      const { data, error } = await client.functions.invoke('post-media/photo', { body: jpeg, headers: { 'Content-Type': 'image/jpeg' } })
      if (error) throw await photoFunctionError(error)
      const d = (data ?? {}) as { uploadId?: unknown; width?: unknown; height?: unknown }
      if (typeof d.uploadId !== 'string' || typeof d.width !== 'number' || typeof d.height !== 'number') throw new AppApiError('photo_upload_failed')
      return { uploadId: d.uploadId, width: d.width, height: d.height }
    },
    createPhotoPost: (body, requestId, uploadId, description) =>
      rpc<string>('app_create_post', { p_body: body, p_request_id: requestId, p_media: uploadId, p_media_description: description?.trim() || null }),
    async photoLinks(postIds) {
      const ids = [...new Set(postIds)].slice(0, 100)
      if (ids.length === 0) return {}
      const { data, error } = await client.functions.invoke('post-media/links', { body: { ids } })
      // No function yet (or any failure): the post shows "couldn't load" with a retry.
      if (error && !((error as { context?: unknown }).context instanceof Response)) mediaUnreachable('post-media links', error)
      if (error || !data || typeof data !== 'object') return {}
      const photos = (data as { photos?: Record<string, { feed?: unknown; full?: unknown }> }).photos ?? {}
      const base = client.storage.from('post-photos').getPublicUrl('x').data.publicUrl.split('/object/')[0]
      const out: Record<string, PhotoLinks> = {}
      for (const [id, v] of Object.entries(photos)) {
        if (
          typeof v?.feed === 'string' &&
          typeof v?.full === 'string' &&
          v.feed.startsWith('/object/sign/post-photos/') &&
          v.full.startsWith('/object/sign/post-photos/')
        ) {
          out[id] = { feed: `${base}${v.feed}`, full: `${base}${v.full}` }
        }
      }
      return out
    },
    async requestPhotoCleanup() {
      await client.functions.invoke('post-media/cleanup', { body: {} })
    },
    async modReportPhoto(reportId) {
      const { data, error } = await client.functions.invoke('post-media/mod-photo', { body: { report: reportId } })
      if (error) throw await photoFunctionError(error)
      const p = (data as { photo?: { feed?: unknown; full?: unknown; description?: unknown } | null })?.photo
      if (
        !p ||
        typeof p.feed !== 'string' ||
        typeof p.full !== 'string' ||
        !p.feed.startsWith('/object/sign/post-photos/') ||
        !p.full.startsWith('/object/sign/post-photos/')
      )
        return null
      const base = client.storage.from('post-photos').getPublicUrl('x').data.publicUrl.split('/object/')[0]
      return { feed: `${base}${p.feed}`, full: `${base}${p.full}`, description: typeof p.description === 'string' ? p.description : null }
    },
    async mediaStatus() {
      const s = await rpc<Record<string, unknown>>('app_mod_media_status')
      const n = (v: unknown) => (v === null || v === undefined ? null : Number(v))
      return {
        photosEnabled: s.photos_enabled === true,
        capBytes: n(s.cap_bytes),
        usedBytes: Number(s.used_bytes ?? 0),
        photoPosts: Number(s.photo_posts ?? 0),
        queued: Number(s.queued ?? 0),
        oldestQueuedAt: (s.oldest_queued_at as string | null) ?? null,
        failing: Number(s.failing ?? 0),
        gaveUp: Number(s.gave_up ?? 0),
        held: Number(s.held ?? 0),
        heldOpenOver30Days: Number(s.held_open_over_30_days ?? 0),
        lastScheduledAt: (s.last_scheduled_at as string | null) ?? null,
        lastRunAt: (s.last_run_at as string | null) ?? null,
        lastRunFailed: s.last_run_failed === true,
        egressReviewGb: n(s.egress_review_gb),
        egressPauseGb: n(s.egress_pause_gb),
        checks: Array.isArray(s.checks)
          ? (s.checks as Array<Record<string, unknown>>).map((c) => ({ ok: c.ok === true, ms: Number(c.ms ?? 0), at: String(c.at) }))
          : [],
      }
    },
    async modMediaDrain() {
      const { data, error } = await client.functions.invoke('post-media/mod-drain', { body: {} })
      if (error) throw await photoFunctionError(error)
      const d = (data ?? {}) as { deleted?: unknown; failed?: unknown }
      return { deleted: Number(d.deleted ?? 0), failed: Number(d.failed ?? 0) }
    },
    async runPhotoCheck(seed) {
      const { data, error } = await client.functions.invoke('post-media/check', { body: { seed } })
      if (error) throw await photoFunctionError(error)
      const d = (data ?? {}) as { ms?: unknown; ok?: unknown }
      return { ms: Number(d.ms ?? 0), ok: d.ok === true }
    },
    async videoStatus() {
      const { data, error } = await client.rpc('app_video_status')
      if (error) {
        if (isMissingFunction(error, 'app_video_status')) return null
        throw toAppError(error)
      }
      const r = (data ?? {}) as Record<string, unknown>
      return {
        enabled: r.enabled === true,
        canTest: r.can_test === true,
        maxSeconds: Number(r.max_seconds ?? 300),
        maxBytes: Number(r.max_bytes ?? 115343360),
        maxSourceBytes: Number(r.max_source_bytes ?? 2147483648),
        dailyLimit: Number(r.daily_limit ?? 5),
        postedToday: Number(r.posted_today ?? 0),
        memberCapBytes: Number(r.member_cap_bytes ?? 1073741824),
        memberUsedBytes: Number(r.member_used_bytes ?? 0),
      }
    },
    async beginVideoUpload(bytes, durationMs, purpose) {
      const { data, error } = await client.functions.invoke('post-media/video-begin', { body: { bytes, durationMs, purpose } })
      if (error) throw await videoFunctionError(error)
      const d = (data ?? {}) as Record<string, unknown>
      if (typeof d.uploadId !== 'string' || typeof d.path !== 'string' || typeof d.token !== 'string' || d.bucket !== 'post-videos')
        throw new AppApiError('video_upload_failed')
      return { uploadId: d.uploadId, bucket: d.bucket, path: d.path, token: d.token, chunkBytes: Number(d.chunkBytes ?? 6 * 1024 * 1024) }
    },
    async uploadVideoFile(ticket, file, onProgress, signal) {
      const base = client.storage.from('post-videos').getPublicUrl('x').data.publicUrl.split('/object/')[0]
      await tusUpload({ endpoint: `${base}/upload/resumable/sign`, token: ticket.token, bucket: ticket.bucket, path: ticket.path, file, chunkBytes: ticket.chunkBytes, onProgress, signal })
    },
    async verifyVideo(uploadId) {
      const { data, error } = await client.functions.invoke('post-media/video-verify', { body: { uploadId } })
      if (error) throw await videoFunctionError(error)
      const d = (data ?? {}) as Record<string, unknown>
      if (d.stored !== true) throw new AppApiError('video_upload_failed')
      return { width: Number(d.width ?? 0), height: Number(d.height ?? 0), durationMs: Number(d.durationMs ?? 0), bytes: Number(d.bytes ?? 0) }
    },
    async uploadVideoPoster(uploadId, jpeg) {
      const { error } = await client.functions.invoke('post-media/video-poster', { body: jpeg, headers: { 'Content-Type': 'image/jpeg', 'x-upload-id': uploadId } })
      if (error) throw await videoFunctionError(error)
    },
    createVideoPost: (body, requestId, uploadId) => rpc<string>('app_create_post', { p_body: body, p_request_id: requestId, p_media: uploadId, p_media_description: null }),
    async myVideosWithoutPoster() {
      const { data, error } = await client.rpc('app_my_videos_without_poster', { p_limit: 3 })
      if (error) {
        if (isMissingFunction(error, 'app_my_videos_without_poster')) return []
        throw toAppError(error)
      }
      return ((data ?? []) as Array<{ post_id?: unknown; upload_id?: unknown }>)
        .filter((r) => typeof r.post_id === 'string' && typeof r.upload_id === 'string')
        .map((r) => ({ postId: r.post_id as string, uploadId: r.upload_id as string }))
        .slice(0, 3)
    },
    async videoLinks(postIds) {
      const ids = [...new Set(postIds)].slice(0, 100)
      if (ids.length === 0) return {}
      const { data, error } = await client.functions.invoke('post-media/video-links', { body: { ids } })
      if (error || !data || typeof data !== 'object') return {}
      const videos = (data as { videos?: Record<string, { src?: unknown; poster?: unknown }> }).videos ?? {}
      const base = client.storage.from('post-videos').getPublicUrl('x').data.publicUrl.split('/object/')[0]
      const ok = (v: unknown): v is string => typeof v === 'string' && v.startsWith('/object/sign/post-videos/')
      const out: Record<string, VideoLinks> = {}
      for (const [id, v] of Object.entries(videos)) {
        if (ok(v?.src)) out[id] = { src: `${base}${v.src}`, poster: ok(v.poster) ? `${base}${v.poster}` : null }
      }
      return out
    },
    async videoTestLink(uploadId) {
      const { data, error } = await client.functions.invoke('post-media/video-test-link', { body: { uploadId } })
      if (error) throw await videoFunctionError(error)
      const d = (data ?? {}) as { src?: unknown; poster?: unknown }
      const base = client.storage.from('post-videos').getPublicUrl('x').data.publicUrl.split('/object/')[0]
      if (typeof d.src !== 'string' || !d.src.startsWith('/object/sign/post-videos/')) throw new AppApiError('video_upload_failed')
      return { src: `${base}${d.src}`, poster: typeof d.poster === 'string' && d.poster.startsWith('/object/sign/post-videos/') ? `${base}${d.poster}` : null }
    },
    async modReportVideo(reportId) {
      const { data, error } = await client.functions.invoke('post-media/mod-photo', { body: { report: reportId } })
      if (error) throw await photoFunctionError(error)
      const v = (data as { video?: { src?: unknown; poster?: unknown } | null })?.video
      const base = client.storage.from('post-videos').getPublicUrl('x').data.publicUrl.split('/object/')[0]
      if (!v || typeof v.src !== 'string' || !v.src.startsWith('/object/sign/post-videos/')) return null
      return { src: `${base}${v.src}`, poster: typeof v.poster === 'string' && v.poster.startsWith('/object/sign/post-videos/') ? `${base}${v.poster}` : null }
    },
    async modReportTakePieces(reportId) {
      const { data, error } = await client.functions.invoke('post-media/mod-take', { body: { report: reportId } })
      if (error) throw await photoFunctionError(error)
      const rows = (data as { pieces?: unknown } | null)?.pieces
      const base = client.storage.from('post-videos').getPublicUrl('x').data.publicUrl.split('/object/')[0]
      const signed = (u: unknown) => (typeof u === 'string' && u.startsWith('/object/sign/post-videos/') ? `${base}${u}` : null)
      if (!Array.isArray(rows)) return []
      return rows.flatMap((x: Record<string, unknown>) => {
        if (!Number.isInteger(x.piece) || typeof x.placement !== 'string') return []
        const v = x.video as { src?: unknown; poster?: unknown } | null
        const src = v ? signed(v.src) : null
        return [{
          piece: x.piece as number,
          placement: x.placement,
          atMs: typeof x.atMs === 'number' ? x.atMs : null,
          durationMs: typeof x.durationMs === 'number' ? x.durationMs : null,
          body: typeof x.body === 'string' ? x.body : null,
          video: src ? { src, poster: signed(v?.poster) } : null,
        }]
      })
    },
    async founderVideoStatus() {
      const { data, error } = await client.rpc('app_founder_video_status')
      if (error) {
        if (isMissingFunction(error, 'app_founder_video_status')) return null
        throw toAppError(error)
      }
      const r = (data ?? {}) as Record<string, unknown>
      const result = (x: Record<string, unknown>, device?: string): DeviceTestResult => ({
        device: (device ?? x.device) as DeviceKind,
        passed: x.passed === true,
        notes: typeof x.notes === 'string' ? x.notes : null,
        at: String(x.at),
      })
      const delivery = (v: unknown) => {
        const d = (v ?? {}) as Record<string, unknown>
        return { links: Number(d.links ?? 0), videoBytes: Number(d.video_bytes ?? 0) }
      }
      const latest: FounderVideoStatus['latest'] = {}
      for (const [k, v] of Object.entries((r.latest ?? {}) as Record<string, Record<string, unknown>>)) latest[k as DeviceKind] = result(v, k)
      return {
        enabled: r.enabled === true,
        playbackEnabled: r.playback_enabled !== false,
        delivery7d: delivery(r.delivery_7d),
        delivery30d: delivery(r.delivery_30d),
        ready: r.ready === true,
        capBytes: r.cap_bytes === null || r.cap_bytes === undefined ? null : Number(r.cap_bytes),
        usedBytes: Number(r.used_bytes ?? 0),
        videoPosts: Number(r.video_posts ?? 0),
        testUploads24h: Number(r.test_uploads_24h ?? 0),
        latest,
        recent: ((r.recent as Array<Record<string, unknown>>) ?? []).map((x) => result(x)),
      }
    },
    founderRecordDeviceTest: (device, passed, notes) =>
      rpc<void>('app_founder_record_device_test', { p_device: device, p_passed: passed, p_notes: notes.trim() || null }),
    founderSetVideoCap: (gigabytes) => rpc<void>('app_founder_set_video_cap', { p_cap_gb: gigabytes }),
    founderVideoEmergencyStop: (reason) => rpc<void>('app_founder_video_emergency_stop', { p_reason: reason.trim() }),
    async follow(id, source) {
      // The source is recorded since 20261201000000; an older database follows without it.
      const { error } = await client.rpc('app_follow', { p_creator: id, p_source: source ?? null })
      if (!error) return
      if (isMissingFunction(error, 'app_follow')) return rpc<void>('app_follow', { p_creator: id })
      throw toAppError(error)
    },
    mute: (id) => rpc<void>('app_mute', { p_creator: id }),
    unmute: (id) => rpc<void>('app_unmute', { p_creator: id }),
    async homePriority() {
      const { data, error } = await client.rpc('app_home_priority', { p_limit: 10 })
      if (!error) return ((data ?? []) as PostRow[]).map(toPost)
      if (isMissingFunction(error, 'app_home_priority')) return []
      throw toAppError(error)
    },
    async relationships() {
      const { data, error } = await client.rpc('app_my_relationships')
      if (error) {
        if (isMissingFunction(error, 'app_my_relationships')) return null
        throw toAppError(error)
      }
      return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
        id: String(r.id),
        username: String(r.username),
        displayName: String(r.display_name),
        followedAt: String(r.followed_at),
        inMyClique: Boolean(r.in_my_clique),
        cliqueAddedAt: (r.clique_added_at as string | null) ?? null,
        activeSupporter: Boolean(r.active_supporter),
        muted: Boolean(r.muted),
        supportChoice: asSupportChoice(r.support_choice),
        latestPostAt: (r.latest_post_at as string | null) ?? null,
      }))
    },
    async audience() {
      const { data, error } = await client.rpc('app_my_audience')
      if (error) {
        if (isMissingFunction(error, 'app_my_audience')) return null
        throw toAppError(error)
      }
      const r = (Array.isArray(data) ? data[0] : null) as Record<string, unknown> | null
      if (!r) return null
      // The database's minimum (20270115000000) where it returns one; member Production without it uses the app's.
      const minimum = followSourceMinimum(r.follow_source_minimum)
      const counts = (v: unknown) =>
        Object.fromEntries(Object.entries((v && typeof v === 'object' ? v : {}) as Record<string, unknown>).map(([k, n]) => [k, num(n as number)]))
      return {
        followerCount: num(r.follower_count as number),
        cliqueCount: num(r.clique_count as number),
        activeSupporterCount: num(r.active_supporter_count as number),
        newFollowers7d: num(r.new_followers_7d as number),
        newFollowersPrev7d: num(r.new_followers_prev_7d as number),
        // Small per-source counts never reach the screen (privacyThresholds.ts, provisional minimum).
        followSources: suppressFollowSources(counts(r.follow_sources_28d), minimum),
        followSourceMinimum: minimum,
        supportIntentCount: num(r.support_intent_count as number),
        supportByChoice: counts(r.support_by_choice) as Partial<Record<SupportChoice, number>>,
        posts28d: num(r.posts_28d as number),
      }
    },
    async supportIntent(creatorId) {
      const { data, error } = await client.rpc('app_support_intent', { p_creator: creatorId })
      if (error) {
        if (isMissingFunction(error, 'app_support_intent')) return undefined
        throw toAppError(error)
      }
      const r = (Array.isArray(data) ? data[0] : null) as { choice?: unknown } | null
      return asSupportChoice(r?.choice)
    },
    recordSupportIntent: (creatorId, choice) => rpc<void>('app_record_support_intent', { p_creator: creatorId, p_choice: choice }),
    // SP-PRODUCT-003 v3.1 Package A (20270126900000). Each answers null (or nothing) on a database without it.
    async earningRules() {
      const { data, error } = await client.rpc('app_earning_rules')
      if (error) {
        if (isMissingFunction(error, 'app_earning_rules')) return null
        throw toAppError(error)
      }
      return toEarningRules((data ?? {}) as Record<string, unknown>)
    },
    async recordSupportInterestStep(creatorId, step) {
      // Measurement only: never in the member's way.
      try {
        await client.rpc('app_record_support_interest_step', { p_creator: creatorId, p_step: step })
      } catch {
        // ignored
      }
    },
    async founderMembershipInterest() {
      const { data, error } = await client.rpc('app_founder_membership_interest')
      if (error) {
        if (isMissingFunction(error, 'app_founder_membership_interest')) return null
        throw toAppError(error)
      }
      const r = (data ?? {}) as Record<string, unknown>
      const funnel = (r.funnel_28d ?? {}) as Record<string, Record<string, unknown>>
      return {
        label: String(r.label ?? ''),
        switchOn: r.switch_on === true,
        confirmedInterest: num(r.confirmed_interest as number),
        notSure: num(r.not_sure as number),
        uniqueMembers: num(r.unique_members as number),
        uniqueCreators: num(r.unique_creators as number),
        hypotheticalMonthlyDollars: num(r.hypothetical_monthly_dollars as number),
        byAmount: ((r.by_amount as Array<Record<string, unknown>>) ?? []).map((x) => ({ amount: num(x.amount as number), count: num(x.count as number) })),
        customAmounts: num(r.custom_amounts as number),
        funnel28d: Object.fromEntries(Object.entries(funnel).map(([k, v]) => [k, { events: num(v.events as number), members: num(v.members as number) }])),
      }
    },
    async founderShadowReport() {
      const { data, error } = await client.rpc('app_founder_shadow_report')
      if (error) {
        if (isMissingFunction(error, 'app_founder_shadow_report')) return null
        throw toAppError(error)
      }
      return toShadowReport((data ?? {}) as Record<string, unknown>)
    },
    async founderIntelligence(days) {
      // Never from a cache: an rpc is a POST and the server adds Cache-Control: no-store.
      const { data, error } = await client.rpc('app_founder_intelligence', { p_days: days })
      if (error) {
        if (isMissingFunction(error, 'app_founder_intelligence')) return null
        const e = toAppError(error)
        if (e.code === 'not_available') return 'off'
        throw e
      }
      return toFounderIntelligence((data ?? {}) as Record<string, unknown>)
    },
    async founderGlance(days) {
      // Never from a cache: an rpc is a POST and the server adds Cache-Control: no-store.
      const { data, error } = await client.rpc('app_founder_glance', { p_days: days })
      if (error) {
        if (isMissingFunction(error, 'app_founder_glance')) return null
        const e = toAppError(error)
        if (e.code === 'not_available') return 'off'
        throw e
      }
      return toFounderGlance((data ?? {}) as Record<string, unknown>)
    },
    async founderShadowRun() {
      const r = ((await rpc<Record<string, unknown>>('app_founder_shadow_run')) ?? {}) as Record<string, unknown>
      return { views: num(r.views as number), referralMilestones: num(r.referral_milestones as number), qualified: num(r.qualified as number), more: r.more === true }
    },
    async postReactions(postIds) {
      const ids = [...new Set(postIds)].filter((id) => UUID_RE.test(id))
      const out: Record<string, PostReactionInfo> = {}
      for (let i = 0; i < ids.length; i += 100) {
        const { data, error } = await client.rpc('app_post_reactions', { p_posts: ids.slice(i, i + 100) })
        if (error) {
          // Before the function exists, no post is a take and none can be added.
          if (isMissingFunction(error, 'app_post_reactions')) return {}
          throw toAppError(error)
        }
        Object.assign(out, toPostReactions(data))
      }
      return out
    },
    async postStyles(postIds) {
      const ids = [...new Set(postIds)].filter((id) => UUID_RE.test(id))
      const out: Record<string, unknown> = {}
      for (let i = 0; i < ids.length; i += 100) {
        const { data, error } = await client.rpc('app_post_styles', { p_posts: ids.slice(i, i + 100) })
        if (error) {
          // Before the function exists, every post is plain.
          if (isMissingFunction(error, 'app_post_styles')) return {}
          throw toAppError(error)
        }
        if (data && typeof data === 'object' && !Array.isArray(data)) {
          for (const [k, v] of Object.entries(data as Record<string, unknown>)) if (UUID_RE.test(k)) out[k] = v
        }
      }
      return out
    },
    setPostStyle: (postId, style) => rpc<void>('app_set_post_style', { p_post: postId, p_style: style }),
    async postExtras(postIds) {
      const ids = [...new Set(postIds)].filter((id) => UUID_RE.test(id))
      const out: Record<string, PostExtras> = {}
      // Asked with no post: one call, to learn whether the read exists.
      const chunks = ids.length === 0 ? [[]] : Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, i * 100 + 100))
      for (const chunk of chunks) {
        const { data, error } = await client.rpc('app_post_extras', { p_posts: chunk })
        if (error) {
          // Before 20270131600000: no skins and no stories (every post is Auto).
          if (isMissingFunction(error, 'app_post_extras')) return null
          throw toAppError(error)
        }
        Object.assign(out, toPostExtras(data))
      }
      return out
    },
    setPostExtras: (postId, skin, story) => rpc<void>('app_set_post_extras', { p_post: postId, p_skin: skin, p_story: story }),
    createSequencedReaction: (originalId, body, requestId, pieces) =>
      rpc<string>('app_create_sequenced_reaction', { p_original: originalId, p_body: body, p_request_id: requestId, p_segments: pieces }),
    async takeSegments(takeIds) {
      const ids = [...new Set(takeIds)].filter((id) => UUID_RE.test(id))
      const out: Record<string, TakePiece[]> = {}
      for (let i = 0; i < ids.length; i += 100) {
        const { data, error } = await client.rpc('app_take_segments', { p_takes: ids.slice(i, i + 100) })
        if (error) {
          // Before the function exists, every take is an ordinary take.
          if (isMissingFunction(error, 'app_take_segments')) return {}
          throw toAppError(error)
        }
        if (data && typeof data === 'object' && !Array.isArray(data)) {
          for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
            const pieces = Array.isArray(v) ? v.map(toTakePiece).filter((p): p is TakePiece => p !== null) : []
            if (UUID_RE.test(k) && pieces.length > 0) out[k] = pieces
          }
        }
      }
      return out
    },
    async takeClipLinks(takeIds) {
      const ids = [...new Set(takeIds)].filter((id) => UUID_RE.test(id)).slice(0, 100)
      if (ids.length === 0) return {}
      const { data, error } = await client.functions.invoke('post-media/video-segment-links', { body: { ids } })
      if (error || !data || typeof data !== 'object') return {}
      const clips = (data as { clips?: Record<string, { src?: unknown; poster?: unknown }> }).clips ?? {}
      const base = client.storage.from('post-videos').getPublicUrl('x').data.publicUrl.split('/object/')[0]
      const ok = (v: unknown): v is string => typeof v === 'string' && v.startsWith('/object/sign/post-videos/')
      const out: Record<string, VideoLinks> = {}
      for (const [key, v] of Object.entries(clips)) {
        if (/^[0-9a-f-]{36}:([1-9]|10)$/.test(key) && ok(v?.src)) out[key] = { src: `${base}${v.src}`, poster: ok(v.poster) ? `${base}${v.poster}` : null }
      }
      return out
    },
    createReaction: (originalId, body, requestId, media) =>
      rpc<string>('app_create_reaction', {
        p_original: originalId,
        p_body: body,
        p_request_id: requestId,
        p_media: media?.uploadId ?? null,
        p_media_description: media?.description ? media.description : null,
      }),
    async postTakes(postId, before) {
      const { data, error } = await client.rpc('app_post_takes', { p_post: postId, p_before_at: before?.at ?? null, p_before_id: before?.id ?? null })
      if (error) {
        if (isMissingFunction(error, 'app_post_takes')) return null
        throw toAppError(error)
      }
      return ((data ?? []) as PostRow[]).map(toPost)
    },
    async reactionSetting() {
      const { data, error } = await client.rpc('app_reaction_setting')
      if (error) {
        if (isMissingFunction(error, 'app_reaction_setting')) return null
        throw toAppError(error)
      }
      return data === 'followers' || data === 'nobody' ? data : 'everyone'
    },
    setReactionSetting: (allow) => rpc<void>('app_set_reaction_setting', { p_allow: allow }),
    async reactionPersistence() {
      const { data, error } = await client.rpc('app_reaction_persistence')
      if (error) {
        // Before 20270129580000 (member Production): no setting to show.
        if (isMissingFunction(error, 'app_reaction_persistence')) return null
        throw toAppError(error)
      }
      const r = (data ?? {}) as Record<string, unknown>
      return { available: r.available === true, keep: r.keep === true, noticeVersion: typeof r.notice_version === 'string' ? r.notice_version : '' }
    },
    async setReactionPersistence(keep) {
      const { error } = await client.rpc('app_set_reaction_persistence', { p_keep: keep })
      if (error) throw isMissingFunction(error, 'app_set_reaction_persistence') ? new AppApiError('not_available') : toAppError(error)
    },
    async acceptReactionPermanence(originalId, requestId) {
      const { error } = await client.rpc('app_accept_reaction_permanence', { p_original: originalId, p_request_id: requestId })
      if (error) throw isMissingFunction(error, 'app_accept_reaction_permanence') ? new AppApiError('not_available') : toAppError(error)
    },
    async conversation(postId) {
      const { data, error } = await client.rpc('app_conversation', { p_post: postId })
      if (error) {
        if (isMissingFunction(error, 'app_conversation')) return null
        throw toAppError(error)
      }
      return toConversation(data)
    },
    addConversationComment: (postId, body, requestId, parentId) =>
      rpc<string>('app_add_conversation_comment', { p_post: postId, p_body: body, p_request_id: requestId, p_parent: parentId ?? null }),
    async uploadCommentPhoto(jpeg, signal) {
      const { data, error } = await client.functions.invoke('post-media/comment-photo', { body: jpeg, headers: { 'Content-Type': 'image/jpeg' }, signal })
      if (signal?.aborted) throw new AppApiError('cancelled')
      if (error) throw await photoFunctionError(error)
      const d = (data ?? {}) as { uploadId?: unknown; width?: unknown; height?: unknown }
      if (typeof d.uploadId !== 'string' || typeof d.width !== 'number' || typeof d.height !== 'number') throw new AppApiError('photo_upload_failed')
      return { uploadId: d.uploadId, width: d.width, height: d.height }
    },
    addCommentPhoto: (postId, body, requestId, uploadId, parentId, description) =>
      rpc<string>('app_add_comment_photo', {
        p_post: postId, p_body: body, p_request_id: requestId, p_media: uploadId, p_parent: parentId ?? null,
        p_media_description: description?.trim() || null,
      }),
    async commentPhotoLinks(commentIds) {
      const ids = [...new Set(commentIds)].slice(0, 100)
      if (ids.length === 0) return {}
      const { data, error } = await client.functions.invoke('post-media/comment-links', { body: { ids } })
      if (error && !((error as { context?: unknown }).context instanceof Response)) mediaUnreachable('post-media comment links', error)
      if (error || !data || typeof data !== 'object') return {}
      return safePhotoLinks((data as { photos?: unknown }).photos, client.storage.from('post-photos').getPublicUrl('x').data.publicUrl.split('/object/')[0])
    },
    setConversationState: (postId, state) => rpc<void>('app_set_conversation_state', { p_post: postId, p_state: state }),
    markConversationRead: (postId) => rpc<void>('app_mark_conversation_read', { p_post: postId }),
    pinComment: (commentId, pinned) => rpc<void>('app_pin_comment', { p_comment: commentId, p_pinned: pinned }),
    hideComment: (commentId, hidden) => rpc<void>('app_hide_comment', { p_comment: commentId, p_hidden: hidden }),
    async activity(before = null, limit = 30) {
      const { data, error } = await client.rpc('app_activity', { p_before: before, p_limit: limit })
      if (error) {
        if (isMissingFunction(error, 'app_activity')) return null
        throw toAppError(error)
      }
      return toActivityPage(data)
    },
    async activitySummary() {
      const { data, error } = await client.rpc('app_activity_summary')
      if (error) {
        if (isMissingFunction(error, 'app_activity_summary')) return null
        throw toAppError(error)
      }
      const r = (data ?? {}) as Record<string, unknown>
      const summary: ActivitySummary = { fresh: num(r.new as number), unreadReplies: num(r.unread_replies as number) }
      if ('conversations_unread' in r && r.conversations_unread !== null) summary.conversationsUnread = num(r.conversations_unread as number)
      if ('conversations_beyond' in r && r.conversations_beyond !== null) summary.conversationsBeyond = num(r.conversations_beyond as number)
      return summary
    },
    async mentionSuggestions(query) {
      const { data, error } = await client.rpc('app_mention_suggestions', { p_query: query, p_limit: 8 })
      if (error) {
        if (isMissingFunction(error, 'app_mention_suggestions')) return null
        throw toAppError(error)
      }
      return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
        id: String(r.user_id),
        username: String(r.username),
        displayName: String(r.display_name),
        connected: r.connected === true,
      }))
    },
    async markActivitySeen() {
      const { error } = await client.rpc('app_mark_activity_seen')
      if (error && !isMissingFunction(error, 'app_mark_activity_seen')) throw toAppError(error)
    },
    async activityFeed(before = null, limit = 30) {
      const { data, error } = await client.rpc('app_activity_feed', { p_before: before, p_limit: limit })
      if (error) {
        if (isMissingFunction(error, 'app_activity_feed')) return null
        throw toAppError(error)
      }
      return toActivityFeedPage(data)
    },
    async markActivityRead(keys) {
      if (keys.length === 0) return
      const { error } = await client.rpc('app_mark_activity_read', { p_keys: keys.slice(0, 50) })
      if (error && !isMissingFunction(error, 'app_mark_activity_read')) throw toAppError(error)
    },
    async markAllActivityRead() {
      const { error } = await client.rpc('app_mark_all_activity_read')
      if (error && !isMissingFunction(error, 'app_mark_all_activity_read')) throw toAppError(error)
    },
    async memberPostsOfKind(memberId, kind, before) {
      const { data, error } = await client.rpc('app_member_posts_kind_page', {
        p_member: memberId,
        p_kind: kind,
        p_before_at: before?.createdAt ?? null,
        p_before_id: before?.id ?? null,
        p_limit: 20,
      })
      if (error) {
        if (isMissingFunction(error, 'app_member_posts_kind_page')) return null
        throw toAppError(error)
      }
      return ((data ?? []) as PostRow[]).map(toPost)
    },
    async memberPostCounts(memberId) {
      const { data, error } = await client.rpc('app_member_post_counts', { p_member: memberId })
      if (error) {
        if (isMissingFunction(error, 'app_member_post_counts')) return null
        throw toAppError(error)
      }
      const r = (data ?? {}) as Record<string, unknown>
      return { originals: num(r.originals as number), reactions: num(r.reactions as number), reposts: num(r.reposts as number) }
    },
    async reactionsFeed(before = null, limit = 20) {
      const { data, error } = await client.rpc('app_reactions_feed', {
        p_before_at: before?.createdAt ?? null,
        p_before_id: before?.id ?? null,
        p_limit: limit,
      })
      if (error) {
        if (isMissingFunction(error, 'app_reactions_feed')) return null
        throw toAppError(error)
      }
      return toReactionItems(data)
    },
    async topReactions(window, limit = 20) {
      const { data, error } = await client.rpc('app_top_reactions', { p_window: window, p_limit: limit })
      if (error) {
        if (isMissingFunction(error, 'app_top_reactions')) return null
        throw toAppError(error)
      }
      return toTopReactionItems(data)
    },
    async memberSince(memberId) {
      const { data, error } = await client.rpc('app_member_since', { p_member: memberId })
      if (error) {
        if (isMissingFunction(error, 'app_member_since')) return null
        throw toAppError(error)
      }
      return typeof data === 'string' ? data : null
    },
    async insightsTotals(days) {
      const { data, error } = await client.rpc('app_insights_totals', { p_days: days })
      if (error) {
        if (isMissingFunction(error, 'app_insights_totals')) return null
        throw toAppError(error)
      }
      return toInsightsTotals(data)
    },
    async adTest() {
      const { data, error } = await client.rpc('app_ad_test')
      if (error) {
        if (isMissingFunction(error, 'app_ad_test')) return null
        throw toAppError(error)
      }
      const r = (data ?? {}) as { available?: unknown; show?: unknown; every?: unknown; hidden?: unknown; ads?: unknown; discover?: unknown }
      if (r.available !== true) return null
      const every = Number(r.every)
      return { show: r.show === true, every: every >= 3 ? every : 5, hidden: Array.isArray(r.hidden) ? r.hidden.map(String) : [],
        ...(Array.isArray(r.ads) ? { ads: (r.ads as AdCardRow[]).map(adCopy), discover: r.discover === true } : {}) }
    },
    async adTestShown(id, ad, slot, place) {
      if (place) {
        await client.rpc('app_ad_test_placed', { p_id: id, p_ad: ad, p_slot: slot, p_place: place }).then(undefined, () => undefined)
        return
      }
      await client.rpc('app_ad_test_shown', { p_id: id, p_ad: ad, p_slot: slot }).then(undefined, () => undefined)
    },
    async adTestMark(id, what) {
      await client.rpc('app_ad_test_mark', { p_id: id, p_what: what }).then(undefined, () => undefined)
    },
    async adTestVisit(id, seconds) {
      await client.rpc('app_ad_test_visit', { p_id: id, p_seconds: seconds }).then(undefined, () => undefined)
    },
    async activePoints() {
      const { data, error } = await client.rpc('app_active_points')
      if (error) {
        if (isMissingFunction(error, 'app_active_points')) return null
        throw toAppError(error)
      }
      const r = (data ?? {}) as { available?: boolean; earning?: boolean; total?: unknown; today?: unknown; kinds?: Record<string, Record<string, unknown>> }
      if (r.available !== true) return null
      const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0)
      const line = (k: ActivePointsKind): ActivePointsLine => {
        const x = r.kinds?.[k] ?? {}
        return { each: n(x.each), aDay: n(x.a_day), points: n(x.points), times: n(x.times), today: n(x.today), timesToday: n(x.times_today) }
      }
      return { earning: r.earning === true, total: n(r.total), today: n(r.today), kinds: { view: line('view'), clique: line('clique'), comment: line('comment'), return: line('return') } }
    },
    async creatorPath() {
      const { data, error } = await client.rpc('app_my_creator_path')
      if (error) {
        if (isMissingFunction(error, 'app_my_creator_path') || error.message === 'not_available') return null
        throw toAppError(error)
      }
      const r = (data ?? {}) as Record<string, unknown>
      if (r.available !== true) return null
      const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0)
      return {
        few: n(r.few), postsThisWeek: n(r.posts_this_week), hasPosted: r.has_posted === true, weeks: n(r.weeks), weeksGoal: n(r.weeks_goal),
        regulars: r.regulars === null || r.regulars === undefined ? null : n(r.regulars), regularsGoal: n(r.regulars_goal), supportersGoal: n(r.supporters_goal),
        followers: n(r.followers), newFollowers: n(r.new_followers), clique: n(r.clique), waiting: n(r.waiting),
        waitingPost: typeof r.waiting_post === 'string' ? r.waiting_post : null,
      }
    },
    async adVideo(post, preview) {
      const { data, error } = await client.rpc('app_ad_video', { p_post: post, p_preview: preview })
      if (error) {
        if (isMissingFunction(error, 'app_ad_video')) return null
        throw toAppError(error)
      }
      const r = (data ?? {}) as { spots?: unknown; ads?: Array<AdCardRow & { video: string }> }
      return {
        spots: Array.isArray(r.spots) ? r.spots.map(Number) : [],
        ads: (r.ads ?? []).map((a) => ({ ...adCopy(a), video: client.storage.from('ad-creatives').getPublicUrl(a.video).data.publicUrl })),
      }
    },
    async adVideoShown(id, post, ad, spot) {
      await client.rpc('app_ad_video_shown', { p_id: id, p_post: post, p_ad: ad, p_spot: spot }).then(undefined, () => undefined)
    },
    async adVideoMark(id, what, seconds) {
      await client.rpc('app_ad_video_mark', { p_id: id, p_what: what, p_seconds: seconds ?? null }).then(undefined, () => undefined)
    },
    async founderAdVideo(days) {
      const { data, error } = await client.rpc('app_founder_ad_video', { p_days: days })
      if (error) {
        if (isMissingFunction(error, 'app_founder_ad_video')) return null
        throw toAppError(error)
      }
      type Rec = Record<string, unknown>
      const r = (data ?? {}) as Rec
      const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0)
      const counts = (x: Rec) => ({ started: n(x.started), finished: n(x.finished), skipped: n(x.skipped), clicks: n(x.clicks), members: n(x.members) })
      const s = (r.settings ?? {}) as Rec
      return {
        ...counts(r),
        on: r.on === true,
        settings: { oneIn: n(s.one_in), breaks: n(s.breaks) },
        ready: n(r.ready),
        since: typeof r.since === 'string' ? r.since : null,
        shown: n(r.shown),
        viewed: n(r.viewed),
        skippedAt: n(r.skipped_s),
        hidden: n(r.hidden),
        failed: n(r.failed),
        settled: n(r.settled),
        leftBefore: n(r.left_before),
        leftDuring: n(r.left_during),
        leftAfter: n(r.left_after),
        bytes: n(r.bytes),
        bySpot: ((r.by_spot ?? []) as Rec[]).map((x) => ({ ...counts(x), spot: n(x.spot) === 0 ? (0 as const) : (1 as const) })),
        byAd: ((r.by_ad ?? []) as Rec[]).map((x) => ({ ...counts(x), ad: String(x.ad) })),
      }
    },
    async founderAdVideoSave(s) {
      const { error } = await client.rpc('app_founder_ad_video_save', { p_one_in: s.oneIn, p_breaks: s.breaks })
      if (error) throw toAppError(error)
    },
    async videoPlay(r) {
      await client
        .rpc('app_video_play', { p_id: r.id, p_post: r.post, p_chosen: r.chosen, p_watched_ms: r.watchedMs, p_loaded_ms: r.loadedMs, p_passed: r.passed, p_piece: r.piece })
        .then(undefined, () => undefined)
    },
    async founderLongVideos() {
      const { data, error } = await client.rpc('app_founder_long_videos')
      if (error) {
        if (isMissingFunction(error, 'app_founder_long_videos')) return null
        throw toAppError(error)
      }
      const r = (data ?? {}) as { on?: unknown; members?: Array<Record<string, unknown>> }
      return {
        on: r.on === true,
        members: (r.members ?? []).map((m) => ({ username: String(m.username ?? ''), displayName: String(m.display_name ?? ''), videos: Number(m.videos ?? 0), usedBytes: Number(m.used_bytes ?? 0) })),
      }
    },
    async founderLongVideoMember(username, allowed) {
      const { error } = await client.rpc('app_founder_long_video_member', { p_username: username, p_allowed: allowed })
      if (error) throw toAppError(error)
    },
    async founderVideoLabSave(s) {
      const { error } = await client.rpc('app_founder_video_lab_save', {
        p_cpm_cents: s.cpmCents,
        p_fill: s.fill,
        p_creator: s.creator,
        p_watch: s.watch,
        p_usd_per_gb: s.usdPerGb,
        p_cad_per_usd: s.cadPerUsd,
        p_rate_date: s.rateDate,
      })
      if (error) throw toAppError(error)
    },
    async founderVideoLab(days) {
      const { data, error } = await client.rpc('app_founder_video_lab', { p_days: days })
      if (error) {
        if (isMissingFunction(error, 'app_founder_video_lab')) return null
        throw toAppError(error)
      }
      type Rec = Record<string, unknown>
      const r = (data ?? {}) as Rec
      const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0)
      const team = (r.team ?? {}) as Rec
      const s = (r.settings ?? {}) as Rec
      return {
        on: r.on === true,
        ...(r.tiers === true ? { tiers: true } : {}),
        since: typeof r.since === 'string' ? r.since : null,
        bands: ((r.bands ?? []) as Rec[]).map((b) => ({
          band: n(b.band) as VideoLabBand['band'],
          plays: n(b.plays),
          chosen: n(b.chosen),
          watched: n(b.watched),
          watchedChosen: n(b.watched_chosen),
          bytes: n(b.bytes),
          beforeAds: n(b.before_ads),
          breakAds: n(b.break_ads),
          videos: n(b.videos),
          fileBytes: n(b.file_bytes),
          fileSeconds: n(b.file_seconds),
        })),
        team: { plays: n(team.plays), watched: n(team.watched), bytes: n(team.bytes) },
        settings: { cpmCents: n(s.cpm_cents), fill: n(s.fill), creator: n(s.creator), watch: n(s.watch), usdPerGb: n(s.usd_per_gb), cadPerUsd: n(s.cad_per_usd), rateDate: String(s.rate_date ?? '') },
      }
    },
    async founderAdCampaigns(days) {
      const { data, error } = await client.rpc('app_founder_ad_campaigns', { p_days: days })
      if (error) {
        if (isMissingFunction(error, 'app_founder_ad_campaigns')) return null
        throw toAppError(error)
      }
      type Row = Record<string, unknown>
      const r = (data ?? {}) as { discover?: unknown; advertisers?: Row[]; campaigns?: Array<AdCardRow & Row>; files?: Row[]; results?: Row[] }
      const text = (v: unknown) => (typeof v === 'string' ? v : '')
      return {
        discover: r.discover === true,
        advertisers: (r.advertisers ?? []).map((a) => ({ id: String(a.id), name: String(a.name), madeUp: a.made_up === true, permission: (a.permission as string | null) ?? null, permissionAt: (a.permission_at as string | null) ?? null })),
        campaigns: (r.campaigns ?? []).map((c) => ({
          ad: c.ad, advertiser: String(c.advertiser), name: c.name, madeUp: c.made_up, headline: c.headline, body: text(c.body), cta: c.cta, url: text(c.url),
          image: c.image, imageAlt: c.image_alt, video: text(c.video), enabled: c.enabled === true, imageReady: c.image_ready === true, videoReady: c.video_ready === true, copy: adCopy(c),
        })),
        files: (r.files ?? []).map((f) => ({ path: String(f.path), type: (f.type as string | null) ?? null })),
        results: (r.results ?? []).map((x) => ({ ad: String(x.ad), place: x.place === 'discover' ? ('discover' as const) : ('home' as const), shown: Number(x.shown), viewed: Number(x.viewed), clicks: Number(x.clicks), hidden: Number(x.hidden), members: Number(x.members) })),
      }
    },
    founderAdAdvertiserSave: (a) => rpc<string>('app_founder_ad_advertiser_save', { p_id: a.id, p_name: a.name, p_made_up: a.madeUp, p_permission: a.permission }),
    async founderAdFile(file) {
      const { data, error } = await client.functions.invoke('post-media/ad-file', { body: { type: file.type } })
      if (error) throw await functionError(error)
      const { path, token } = (data ?? {}) as { path?: string; token?: string }
      if (!path || !token) throw new AppApiError('storage_unavailable')
      const up = await client.storage.from('ad-creatives').uploadToSignedUrl(path, token, file, { contentType: file.type, cacheControl: '31536000' })
      if (up.error) throw new AppApiError('storage_unavailable')
      return path
    },
    founderAdCampaignSave: (c) =>
      rpc<string>('app_founder_ad_campaign_save', {
        p: { ad: c.ad, advertiser: c.advertiser, headline: c.headline, body: c.body, cta: c.cta, url: c.url, image: c.image, image_alt: c.imageAlt, video: c.video, enabled: c.enabled },
      }),
    founderAdDiscover: (on) => rpc<void>('app_founder_ad_discover', { p_on: on }),
    async founderAdTestSave(s) {
      const { error } = await client.rpc('app_founder_ad_test_save', {
        p_every: s.every,
        p_control: s.control,
        p_cpm_cents: s.cpmCents,
        p_cpc_cents: s.cpcCents,
        p_creator: s.creator,
        p_fan_pool: s.fanPool,
      })
      if (error) throw toAppError(error)
    },
    async founderAdTest(days) {
      const { data, error } = await client.rpc('app_founder_ad_test', { p_days: days })
      if (error) {
        if (isMissingFunction(error, 'app_founder_ad_test')) return null
        throw toAppError(error)
      }
      type Rec = Record<string, unknown>
      const r = (data ?? {}) as Rec
      const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0)
      const groups = r.groups as { ads?: Rec; control?: Rec } | null | undefined
      const set = (r.settings ?? {}) as Rec
      const group = (g: Rec): AdTestGroup => ({
        members: n(g.members),
        visits: n(g.visits),
        seconds: n(g.seconds),
        actions: n(g.actions),
        views: n(g.views),
        day1Due: n(g.day1_due),
        day1Back: n(g.day1_back),
        day7Due: n(g.day7_due),
        day7Back: n(g.day7_back),
      })
      return {
        on: r.on === true,
        since: typeof r.since === 'string' ? r.since : null,
        members: n(r.members),
        shown: n(r.shown),
        viewed: n(r.viewed),
        clicks: n(r.clicks),
        passed: n(r.passed),
        hidden: n(r.hidden),
        settled: n(r.settled),
        abandoned: n(r.abandoned),
        contentViews: n(r.content_views),
        contentViewsAds: n(r.content_views_ads),
        byAd: Array.isArray(r.by_ad) ? (r.by_ad as Rec[]).map((a) => ({ ad: String(a.ad), shown: n(a.shown), viewed: n(a.viewed), clicks: n(a.clicks), hidden: n(a.hidden) })) : null,
        groups: groups?.ads && groups.control ? { ads: group(groups.ads), control: group(groups.control) } : null,
        settings: { every: n(set.every), control: n(set.control), cpmCents: n(set.cpm_cents), cpcCents: n(set.cpc_cents), creator: n(set.creator), fanPool: n(set.fan_pool) },
        everySince: typeof r.every_since === 'string' ? r.every_since : null,
        controlSince: typeof r.control_since === 'string' ? r.control_since : null,
      }
    },
    async pushState(endpoint) {
      const { data, error } = await client.rpc('app_push_state', { p_endpoint: endpoint })
      if (error) {
        if (isMissingFunction(error, 'app_push_state')) return null
        throw toAppError(error)
      }
      const r = (data ?? {}) as Record<string, unknown>
      if (r.available !== true || typeof r.public_key !== 'string') return null
      return {
        publicKey: r.public_key,
        thisDevice: r.this_device === true,
        choices: { reactions: r.reactions === true, comments: r.comments === true, mentions: r.mentions === true, likes: r.likes === true, follows: r.follows === true, posts: r.posts === true, quietHours: r.quiet_hours === true, showWords: r.show_words === true },
      }
    },
    async savePush(c) {
      const { error } = await client.rpc('app_push_save', {
        p_reactions: c.reactions ?? null,
        p_comments: c.comments ?? null,
        p_mentions: c.mentions ?? null,
        p_likes: c.likes ?? null,
        p_follows: c.follows ?? null,
        p_posts: c.posts ?? null,
        p_quiet_hours: c.quietHours ?? null,
        p_show_words: c.showWords ?? null,
      })
      if (error) throw isMissingFunction(error, 'app_push_save') ? new AppApiError('not_available') : toAppError(error)
    },
    async addPushDevice(d, timeZone) {
      const { error } = await client.rpc('app_push_device_add', { p_endpoint: d.endpoint, p_p256dh: d.p256dh, p_auth: d.auth, p_time_zone: timeZone })
      if (error) throw isMissingFunction(error, 'app_push_device_add') ? new AppApiError('not_available') : toAppError(error)
    },
    async removePushDevice(endpoint) {
      const { error } = await client.rpc('app_push_device_remove', { p_endpoint: endpoint })
      if (error) throw isMissingFunction(error, 'app_push_device_remove') ? new AppApiError('not_available') : toAppError(error)
    },
    async activityNewPosts(before = null, limit = 30) {
      const { data, error } = await client.rpc('app_activity_new_posts', { p_before: before, p_limit: limit })
      if (error) {
        if (isMissingFunction(error, 'app_activity_new_posts')) return null
        throw toAppError(error)
      }
      return toNewPostsActivityPage(data)
    },
    async postsTakes(postIds, perPost = 3) {
      const ids = [...new Set(postIds)].slice(0, 50)
      if (ids.length === 0) return {}
      const { data, error } = await client.rpc('app_posts_takes', { p_posts: ids, p_per_post: perPost })
      if (error) {
        if (isMissingFunction(error, 'app_posts_takes')) return null
        throw toAppError(error)
      }
      const out: PostTakesBatch = {}
      for (const row of (data ?? []) as (PostRow & { post_id: string })[]) {
        ;(out[row.post_id] ??= []).push(toPost(row))
      }
      return out
    },
    async myPilotSplit() {
      const { data, error } = await client.rpc('app_my_pilot_split')
      if (error) {
        if (isMissingFunction(error, 'app_my_pilot_split')) return null
        throw toAppError(error)
      }
      return toPilotSplit(data)
    },
    async myActivity(before = null, limit = 30) {
      const { data, error } = await client.rpc('app_my_activity', { p_before: before, p_limit: limit })
      if (error) {
        if (isMissingFunction(error, 'app_my_activity')) return null
        throw toAppError(error)
      }
      return toMyActivity(data)
    },
    async myConversations(limit = 20) {
      const { data, error } = await client.rpc('app_my_conversations', { p_limit: limit })
      if (error) {
        if (isMissingFunction(error, 'app_my_conversations')) return null
        throw toAppError(error)
      }
      return toMyConversations(data)
    },
    createCommentReaction: (commentId, body, requestId, media) =>
      rpc<string>('app_create_comment_reaction', {
        p_comment: commentId,
        p_body: body,
        p_request_id: requestId,
        p_media: media?.uploadId ?? null,
        p_media_description: media?.description ? media.description : null,
      }),
    async takeComments(postIds) {
      const ids = [...new Set(postIds)].filter((id) => UUID_RE.test(id))
      const out: Record<string, TakeComment> = {}
      for (let i = 0; i < ids.length; i += 100) {
        const { data, error } = await client.rpc('app_take_comments', { p_posts: ids.slice(i, i + 100) })
        if (error) {
          if (isMissingFunction(error, 'app_take_comments')) return {}
          throw toAppError(error)
        }
        Object.assign(out, toTakeComments(data))
      }
      return out
    },
    muteReposts: (memberId) => rpc<void>('app_mute_reposts', { p_member: memberId }),
    unmuteReposts: (memberId) => rpc<void>('app_unmute_reposts', { p_member: memberId }),
    async repostsMuted(memberId) {
      const { data, error } = await client.rpc('app_reposts_muted', { p_member: memberId })
      if (error) {
        if (isMissingFunction(error, 'app_reposts_muted')) return null
        throw toAppError(error)
      }
      return data === true
    },
    async postMeta(postIds) {
      const out: Record<string, PostMeta> = {}
      for (let i = 0; i < postIds.length; i += 100) {
        const { data, error } = await client.rpc('app_post_meta', { p_posts: postIds.slice(i, i + 100) })
        if (error) {
          if (isMissingFunction(error, 'app_post_meta')) return null
          throw toAppError(error)
        }
        for (const r of (data ?? []) as Array<Record<string, unknown>>) {
          out[String(r.post_id)] = {
            topic: (r.topic as string | null) ?? null,
            topicLabel: (r.topic_label as string | null) ?? null,
            editedAt: (r.edited_at as string | null) ?? null,
            savedByMe: Boolean(r.saved_by_me),
            repostCount: num(r.repost_count as number),
            repostedByMe: Boolean(r.reposted_by_me),
          }
        }
      }
      return out
    },
    setPostTopic: (postId, topic) => rpc<void>('app_set_post_topic', { p_post: postId, p_topic: topic }),
    async postLabelOptions() {
      const { data, error } = await client.rpc('app_post_label_options')
      if (error) {
        if (isMissingFunction(error, 'app_post_label_options')) return null
        throw toAppError(error)
      }
      return toLabelOptions(data)
    },
    async postCreatorLabels(postId, maxTopics) {
      const { data, error } = await client.rpc('app_post_creator_labels', { p_post: postId })
      if (error) {
        if (isMissingFunction(error, 'app_post_creator_labels')) return null
        throw toAppError(error)
      }
      return data == null ? null : toPostLabels(data, maxTopics)
    },
    async setPostLabels(postId, labels, maxTopics = LEGACY_MAX_POST_TOPICS) {
      const { data, error } = await client.rpc('app_set_post_labels', {
        p_post: postId,
        p_subject: labels.subject,
        p_topics: labels.topics.slice(0, Math.min(maxTopics, MAX_POST_TOPICS)),
        p_purpose: labels.purpose,
      })
      if (error) {
        if (isMissingFunction(error, 'app_set_post_labels')) throw new AppApiError('not_available')
        if (error.message === 'too_many_post_topics' && maxTopics > LEGACY_MAX_POST_TOPICS) throw new AppApiError('too_many_post_topics_3')
        throw toAppError(error)
      }
      return toPostLabels(data, maxTopics)
    },
    editPost: (postId, body, topic) => rpc<void>('app_edit_post', { p_post: postId, p_body: body, p_topic: topic }),
    async postEdits(postId) {
      const rows = await rpc<Array<Record<string, unknown>>>('app_post_edits', { p_post: postId })
      return rows.map((r) => ({
        previousBody: String(r.previous_body),
        previousTopic: (r.previous_topic as string | null) ?? null,
        editedAt: String(r.edited_at),
      }))
    },
    save: (postId) => rpc<void>('app_save', { p_post: postId }),
    unsave: (postId) => rpc<void>('app_unsave', { p_post: postId }),
    async savedPosts(before) {
      const { data, error } = await client.rpc('app_saved_page', { p_before_at: before?.createdAt ?? null, p_before_id: before?.id ?? null, p_limit: 20 })
      if (error) {
        if (isMissingFunction(error, 'app_saved_page')) return null
        throw toAppError(error)
      }
      // Paged on (saved time, id): the cursor carries the saved time.
      return ((data ?? []) as Array<PostRow & { saved_at: string }>).map((r) => ({ ...toPost(r), activityAt: r.saved_at }))
    },
    async discoverPosts(topic) {
      const { data, error } = await client.rpc('app_discover_content', { p_topic: topic ?? null, p_limit: 30 })
      if (error) {
        if (isMissingFunction(error, 'app_discover_content')) return null
        throw toAppError(error)
      }
      return ((data ?? []) as PostRow[]).map(toPost)
    },
    async searchPosts(query) {
      const { data, error } = await client.rpc('app_search_posts', { p_query: query, p_limit: 30 })
      if (error) {
        if (isMissingFunction(error, 'app_search_posts')) return null
        throw toAppError(error)
      }
      return ((data ?? []) as PostRow[]).map(toPost)
    },
    recordShare: (postId, channel) => rpc<void>('app_record_share', { p_post: postId, p_channel: channel }),
    async noteSearch(surface, hadResults, topic) {
      const { error } = await client.rpc('app_note_search', { p_surface: surface, p_had_results: hadResults, p_topic: topic ?? null })
      if (error && !isMissingFunction(error, 'app_note_search')) throw toAppError(error)
    },
    async noteSearchSelection(surface, topic) {
      const { error } = await client.rpc('app_note_search_selection', { p_surface: surface, p_topic: topic ?? null })
      if (error && !isMissingFunction(error, 'app_note_search_selection')) throw toAppError(error)
    },
    async publicPreviewsAllowed() {
      const { data, error } = await client.rpc('app_public_previews_allowed')
      if (error) {
        if (isMissingFunction(error, 'app_public_previews_allowed')) return null
        throw toAppError(error)
      }
      return data === true
    },
    async myPoints() {
      const { data, error } = await client.rpc('app_my_points')
      if (error) {
        if (isMissingFunction(error, 'app_my_points')) return null
        throw toAppError(error)
      }
      const r = (Array.isArray(data) ? data[0] : null) as Record<string, unknown> | null
      if (!r) return null
      return {
        recognized: num(r.recognized as number),
        redeemablePending: num(r.redeemable_pending as number),
        redeemableApproved: num(r.redeemable_approved as number),
        settled: num(r.settled as number),
        simulatedPointValueCents: num(r.simulated_point_value_cents as number),
        simulatedValueCents: num(r.simulated_value_cents as number),
      }
    },
    async connectionProgress() {
      const { data, error } = await client.rpc('app_connection_progress')
      if (error) {
        if (isMissingFunction(error, 'app_connection_progress')) return null
        throw toAppError(error)
      }
      return toConnectionProgress(data)
    },
    async pointsSchedule() {
      const { data, error } = await client.rpc('app_points_schedule')
      if (error) {
        if (isMissingFunction(error, 'app_points_schedule')) return null
        throw toAppError(error)
      }
      return toPointsSchedule(data)
    },
    async videoSessionStart(postId) {
      const { data, error } = await client.rpc('app_video_session_start', { p_post: postId })
      if (error) {
        if (isMissingFunction(error, 'app_video_session_start')) return null
        throw toAppError(error)
      }
      const r = oneRow(data)
      if (r && r.eligible === true && typeof r.session === 'string')
        return { eligible: true, session: r.session, durationMs: num(r.duration_ms as number), requiredMs: num(r.required_ms as number), minSeconds: num(r.min_seconds as number) }
      return { eligible: false, reason: String(r?.reason ?? 'unavailable') }
    },
    async videoSessionReport(session, intervals, final) {
      // PTS-2 (20270126800000): each part may carry its playback speed. A database without that migration (member
      // Production until it is released) refuses the third number as invalid_request, before recording anything:
      // the parts are then sent as [start, end], as before, for the rest of this visit.
      const send = (parts: typeof intervals) =>
        client.rpc('app_video_session_report', { p_session: session, p_intervals: parts, p_final: final })
      const withRates = videoRatesAccepted && intervals.some((i) => i.length === 3)
      let { data, error } = await send(withRates ? intervals : intervals.map((i) => [i[0], i[1]] as [number, number]))
      if (error && withRates && error.message === 'invalid_request') {
        videoRatesAccepted = false
        ;({ data, error } = await send(intervals.map((i) => [i[0], i[1]] as [number, number])))
      }
      if (error) {
        if (isMissingFunction(error, 'app_video_session_report')) return null
        throw toAppError(error)
      }
      return toVideoReport(data)
    },
    async shareLink(postId, channel) {
      const { data, error } = await client.rpc('app_share_link', { p_post: postId, p_channel: channel })
      if (error) {
        if (isMissingFunction(error, 'app_share_link')) return null
        throw toAppError(error)
      }
      return typeof data === 'string' && SHARE_TOKEN.test(data) ? data : null
    },
    async openShared(token) {
      const { data, error } = await client.rpc('app_open_shared', { p_token: token })
      if (error) {
        if (isMissingFunction(error, 'app_open_shared')) return null
        throw toAppError(error)
      }
      const r = oneRow(data)
      return { post: typeof r?.post === 'string' ? r.post : null }
    },
    async latestAward(postId, action) {
      const { data, error } = await client.rpc('app_latest_award', { p_post: postId, p_action: action })
      if (error) {
        if (isMissingFunction(error, 'app_latest_award')) return null
        throw toAppError(error)
      }
      return toLatestAward(data)
    },
    async memberConnection(memberId) {
      const { data, error } = await client.rpc('app_member_connection', { p_member: memberId })
      if (error) {
        if (isMissingFunction(error, 'app_member_connection')) return null
        throw toAppError(error)
      }
      return toMemberConnection(data)
    },
    async myPolicyStatus() {
      const { data, error } = await client.rpc('app_my_policy_status')
      if (error) {
        if (isMissingFunction(error, 'app_my_policy_status')) return null
        throw toAppError(error)
      }
      return toPolicyStatus(data)
    },
    async acceptCurrentPolicies(wording, versions) {
      return toPolicyStatus(await rpc<unknown>('app_accept_current_policies', { p_wording: wording, p_versions: versions }))
    },
    async joiningStatus() {
      const { data, error } = await client.rpc('app_joining_status')
      if (error) {
        if (isMissingFunction(error, 'app_joining_status')) return null
        throw toAppError(error)
      }
      // An answer that isn't the status object (never from the function) reads as "not offered": the screen stays as it was.
      return data && typeof data === 'object' && !Array.isArray(data) ? toJoiningStatus(data) : null
    },
    async finishJoining({ code, adult, policyWording, versions }) {
      const data = await rpc<unknown>('app_finish_joining', {
        p_code: code && code.trim() ? code.trim().toLowerCase() : null,
        p_adult_attested: adult,
        p_adult_wording: ADULT_WORDING_VERSION,
        p_policy_wording: policyWording,
        p_policy_versions: versions,
      })
      const outcome = FINISH_JOINING_OUTCOMES.find((o) => o === data) ?? 'retry'
      if (outcome === 'active') forgetRegistrationCode()
      return outcome
    },
    async myMilestones() {
      const { data, error } = await client.rpc('app_my_milestones')
      if (error) {
        if (isMissingFunction(error, 'app_my_milestones')) return null
        throw toAppError(error)
      }
      return toMilestones(data)
    },
    async markMilestone(kind) {
      return toMilestones(await rpc<unknown>('app_mark_milestone', { p_kind: kind }))
    },
    async memberShares(memberId, before) {
      const { data, error } = await client.rpc('app_member_shares_page', { p_member: memberId, p_before: before?.createdAt ?? null, p_limit: 20 })
      if (error) {
        if (isMissingFunction(error, 'app_member_shares_page')) return null
        throw toAppError(error)
      }
      // Paged on the share time: the cursor carries it.
      return ((data ?? []) as Array<PostRow & { shared_at: string }>).map((r) => ({ ...toPost(r), activityAt: r.shared_at }))
    },
    async feedResurfaced() {
      const { data, error } = await client.rpc('app_feed_resurfaced', { p_limit: 50 })
      if (error) {
        if (isMissingFunction(error, 'app_feed_resurfaced')) return null
        throw toAppError(error)
      }
      type Row = PostRow & { resurfaced_at: string; shared_by_id: string; shared_by_username: string; shared_by_display_name: string; other_sharers: number | string }
      return ((data ?? []) as Row[]).map((r) => ({
        ...toPost(r),
        activityAt: r.resurfaced_at,
        resurfacedAt: r.resurfaced_at,
        sharedBy: { id: r.shared_by_id, username: r.shared_by_username, displayName: r.shared_by_display_name },
        otherSharers: Number(r.other_sharers ?? 0),
      }))
    },
    async discoverFeed(topic) {
      const { data, error } = await client.rpc('app_discover_feed', { p_topic: topic ?? null, p_limit: 30 })
      if (error) {
        if (isMissingFunction(error, 'app_discover_feed')) return null
        throw toAppError(error)
      }
      return ((data ?? []) as Array<PostRow & { tier: number }>).map((r) => ({ ...toPost(r), tier: (Number(r.tier) === 2 ? 2 : 1) as DiscoverTier }))
    },
    async discoverTopics() {
      const { data, error } = await client.rpc('app_discover_topics')
      if (error) {
        // Before 20270118100000: the 17 legacy topics.
        if (isMissingFunction(error, 'app_discover_topics')) return legacyDiscoverTopics(api)
        throw toAppError(error)
      }
      return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
        id: String(r.id),
        label: String(r.label),
        legacySlug: typeof r.legacy_slug === 'string' ? r.legacy_slug : null,
        source: r.source === 'taxonomy' ? ('taxonomy' as const) : ('legacy' as const),
      }))
    },
    async discoverTopicPosts(topic) {
      const { data, error } = await client.rpc('app_discover_topic_posts', { p_topic: topic.id, p_limit: 30 })
      if (error) {
        // Before 20270118100000: the legacy topic's posts; nothing to show for a subject without one.
        if (isMissingFunction(error, 'app_discover_topic_posts')) return topic.legacySlug ? api.discoverPosts(topic.legacySlug) : null
        throw toAppError(error)
      }
      return ((data ?? []) as PostRow[]).map(toPost)
    },
    async discoverPeopleCards(query, topic) {
      const { data, error } = await client.rpc('app_discover_people_cards', { p_query: query?.trim() || null, p_topic: topic || null, p_limit: 30 })
      if (error) {
        // Before 20270118100000: People from app_discover_people, as cards.
        if (isMissingFunction(error, 'app_discover_people_cards')) return (await api.discover(query ?? '', topic)).map(personCardFromMember)
        throw toAppError(error)
      }
      return ((data ?? []) as Array<Record<string, unknown>>).map(toPersonCard)
    },
    async discoverEmptyReason() {
      const { data, error } = await client.rpc('app_discover_empty_reason')
      if (error) {
        if (isMissingFunction(error, 'app_discover_empty_reason')) return null
        throw toAppError(error)
      }
      return typeof data === 'string' ? (data as DiscoverEmptyReason) : null
    },
    async discoverSettings() {
      const { data, error } = await client.rpc('app_discover_settings')
      if (error) {
        if (isMissingFunction(error, 'app_discover_settings')) return null
        throw toAppError(error)
      }
      return toDiscoverSettings(data)
    },
    async setDiscoverPersonalised(on) {
      return toDiscoverSettings(await rpc<unknown>('app_set_discover_personalised', { p_on: on }))
    },
    async resetDiscoverLearning() {
      return toDiscoverSettings(await rpc<unknown>('app_reset_discover_learning'))
    },
    async postInsights(postId) {
      const { data, error } = await client.rpc('app_post_insights', { p_post: postId })
      if (error) {
        if (isMissingFunction(error, 'app_post_insights')) return null
        throw toAppError(error)
      }
      return toAudienceInsights(data)
    },
    async postViewerCounts(postIds) {
      // Only real post ids (the tour's example posts have other ids): one bad id would fail the whole batch.
      const ids = [...new Set(postIds)].filter((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
      if (ids.length === 0) return {}
      const out: Record<string, number> = {}
      for (let i = 0; i < ids.length; i += 100) {
        const { data, error } = await client.rpc('app_post_viewer_counts', { p_posts: ids.slice(i, i + 100) })
        if (error) {
          if (isMissingFunction(error, 'app_post_viewer_counts')) return null
          throw toAppError(error)
        }
        for (const r of (data ?? []) as Array<{ post_id?: unknown; viewers?: unknown }>) {
          const n = Number(r.viewers)
          // The server sends nothing below 5; anything else is ignored rather than shown.
          if (typeof r.post_id === 'string' && Number.isInteger(n) && n >= VIEWER_THRESHOLD) out[r.post_id] = n
        }
      }
      return out
    },
    async homeShowFewer(topic) {
      const { error } = await client.rpc('app_home_show_fewer', { p_topic: topic })
      if (!error) return true
      if (isMissingFunction(error, 'app_home_show_fewer')) return false
      throw toAppError(error)
    },
    async founderHomeRecommendations() {
      const { data, error } = await client.rpc('app_founder_home_recommendations')
      if (!error) return toHomeRecommendationsStatus(data)
      if (isMissingFunction(error, 'app_founder_home_recommendations')) return null
      throw toAppError(error)
    },
    async founderHomeMeasurement(days = 28) {
      const { data, error } = await client.rpc('app_founder_home_measurement', { p_days: days })
      if (!error) return toHomeMeasurementRows(data)
      if (isMissingFunction(error, 'app_founder_home_measurement')) return null
      throw toAppError(error)
    },
    async postTopics(postIds) {
      // Only real post ids (the tour's example posts have other ids): one bad id would fail the whole batch.
      const ids = [...new Set(postIds)].filter((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
      if (ids.length === 0) return {}
      const out: Record<string, PostTopicTag[]> = {}
      for (let i = 0; i < ids.length; i += 100) {
        const { data, error } = await client.rpc('app_post_topics', { p_posts: ids.slice(i, i + 100) })
        if (error) {
          // Before the function exists, posts simply carry no tags.
          if (isMissingFunction(error, 'app_post_topics')) return {}
          throw toAppError(error)
        }
        Object.assign(out, toPostTopics(data))
      }
      return out
    },
    async champions(period) {
      // P1: never from a cache. An rpc is a POST (never stored by a browser); the server adds Cache-Control: no-store.
      const { data, error } = await client.rpc('app_champions', { p_period: period })
      if (error) {
        if (isMissingFunction(error, 'app_champions')) return null
        const e = toAppError(error)
        if (e.code === 'not_available') return null
        throw e
      }
      return toChampionsBoard(data, period)
    },
    async championsOptIn() {
      const { data, error } = await client.rpc('app_champions_opt_in')
      if (error) {
        if (isMissingFunction(error, 'app_champions_opt_in')) return null
        const e = toAppError(error)
        if (e.code === 'not_available') return null
        throw e
      }
      const r = record(data)
      if (!r) return null
      return {
        showInChampions: r.show_in_champions === true,
        optInWording: typeof r.opt_in_wording === 'string' ? r.opt_in_wording : null,
        myOptInWording: typeof r.my_opt_in_wording === 'string' ? r.my_opt_in_wording : null,
      }
    },
    async setShowInChampions(show, wording) {
      const { data, error } = await client.rpc('app_champions_set_show', wording ? { p_show: show, p_wording: wording } : { p_show: show })
      if (error) {
        if (isMissingFunction(error, 'app_champions_set_show')) throw new AppApiError('not_available')
        throw toAppError(error)
      }
      return (data as { show_in_champions?: unknown } | null)?.show_in_champions === true
    },
    async championsPeriod(scope) {
      // Never from a cache, like app_champions: an rpc is a POST and the server adds Cache-Control: no-store.
      const { data, error } = await client.rpc('app_champions_period', { p_period: scope })
      if (error) {
        if (isMissingFunction(error, 'app_champions_period')) return null
        const e = toAppError(error)
        if (e.code === 'not_available') return null
        throw e
      }
      return toChampionsPeriodBoard(data, scope)
    },
    async championsCategory(period, category) {
      // Never from a cache, like app_champions_period: an rpc is a POST and the server adds Cache-Control: no-store.
      const { data, error } = await client.rpc('app_champions_category', { p_period: period, p_category: category })
      if (error) {
        if (isMissingFunction(error, 'app_champions_category')) return null
        const e = toAppError(error)
        if (e.code === 'not_available') return null
        throw e
      }
      return toChampionsPeriodBoard(data, period)
    },
    async myPointsBySource() {
      const { data, error } = await client.rpc('app_my_points_by_source')
      if (error) {
        if (isMissingFunction(error, 'app_my_points_by_source')) return null
        const e = toAppError(error)
        if (e.code === 'not_available') return null
        throw e
      }
      return toPointsBySource(data)
    },
    async myAchievements() {
      const { data, error } = await client.rpc('app_my_achievements')
      if (error) {
        if (isMissingFunction(error, 'app_my_achievements')) return null
        const e = toAppError(error)
        if (e.code === 'not_available') return null
        throw e
      }
      return toMyMilestones(data)
    },
    async myConnections() {
      const { data, error } = await client.rpc('app_my_connections')
      if (error) {
        if (isMissingFunction(error, 'app_my_connections')) return null
        const e = toAppError(error)
        if (e.code === 'not_available') return null
        throw e
      }
      return toMyConnections(data)
    },
    async myQualification() {
      const { data, error } = await client.rpc('app_my_qualification')
      if (error) {
        if (isMissingFunction(error, 'app_my_qualification')) return null
        const e = toAppError(error)
        if (e.code === 'not_available') return null
        throw e
      }
      return toMyQualification(data)
    },
    async postConnectionScores(postIds) {
      // Only real post ids (the tour's example posts have other ids): one bad id would fail the whole batch.
      const ids = [...new Set(postIds)].filter((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
      if (ids.length === 0) return {}
      const out: Record<string, number> = {}
      for (let i = 0; i < ids.length; i += 100) {
        const { data, error } = await client.rpc('app_post_connection_scores', { p_posts: ids.slice(i, i + 100) })
        if (error) {
          if (isMissingFunction(error, 'app_post_connection_scores')) return null
          throw toAppError(error)
        }
        for (const r of (data ?? []) as Array<{ post_id?: unknown; score?: unknown }>) {
          const n = Number(r.score)
          // The server never sends 0; anything that isn't a positive whole number is ignored rather than shown.
          if (typeof r.post_id === 'string' && Number.isInteger(n) && n > 0) out[r.post_id] = n
        }
      }
      return out
    },
    async postConnectionScoreDetail(postId) {
      const { data, error } = await client.rpc('app_post_connection_score_detail', { p_post: postId })
      if (error) {
        if (isMissingFunction(error, 'app_post_connection_score_detail')) return null
        throw toAppError(error)
      }
      return toPostConnectionScoreDetail(data)
    },
    async myAudienceSummary(days) {
      const { data, error } = await client.rpc('app_my_audience_summary', { p_days: days ?? 30 })
      if (error) {
        if (isMissingFunction(error, 'app_my_audience_summary')) return null
        throw toAppError(error)
      }
      return toAudienceSummary(data)
    },
    // SP-UX-001 refinement (20261231500000): null wherever the migration (or the cover routes) isn't deployed.
    async coverStatus() {
      const { data, error } = await client.rpc('app_cover_status')
      if (error) {
        if (isMissingFunction(error, 'app_cover_status')) return null
        throw toAppError(error)
      }
      return toCoverStatus(data)
    },
    async coverLinks(memberIds) {
      const ids = [...new Set(memberIds)].slice(0, 100)
      if (ids.length === 0) return {}
      const { data, error } = await client.functions.invoke('avatar/cover-links', { body: { ids } })
      if (error) {
        const ctx = (error as { context?: unknown }).context
        // An avatar function without the cover routes (or any failure): the default cover shows.
        if (!(ctx instanceof Response)) mediaUnreachable('avatar cover links', error)
        return null
      }
      const covers = (data as { covers?: Record<string, { url?: unknown; focalX?: unknown; focalY?: unknown; updatedAt?: unknown }> } | null)?.covers ?? {}
      const base = client.storage.from('profile-covers').getPublicUrl('x').data.publicUrl.split('/object/')[0]
      const out: Record<string, CoverLink> = {}
      for (const [id, v] of Object.entries(covers)) {
        if (typeof v?.url === 'string' && v.url.startsWith('/object/sign/profile-covers/')) {
          out[id] = { url: `${base}${v.url}`, focalX: focalPoint(v.focalX), focalY: focalPoint(v.focalY), updatedAt: strOrNull(v.updatedAt) }
        }
      }
      return out
    },
    async uploadCover(jpeg) {
      const { error } = await client.functions.invoke('avatar/cover-upload', { body: jpeg, headers: { 'Content-Type': 'image/jpeg' } })
      if (error) {
        const e = await functionError(error)
        // The cover limit and switch, in their own words (functionError speaks of pictures).
        throw e.code === 'avatar_limit' ? new AppApiError('cover_limit') : e.code === 'not_available' ? new AppApiError('covers_unavailable') : e
      }
    },
    async setCoverFocus(focalX, focalY) {
      const { data, error } = await client.rpc('app_cover_set_focus', { p_x: Math.round(focalX * 1000) / 1000, p_y: Math.round(focalY * 1000) / 1000 })
      if (error) {
        if (isMissingFunction(error, 'app_cover_set_focus')) return null
        throw toAppError(error)
      }
      return toCoverStatus(data)
    },
    async removeCover() {
      const { data, error } = await client.rpc('app_cover_remove')
      if (error) {
        if (isMissingFunction(error, 'app_cover_remove')) return null
        throw toAppError(error)
      }
      return data === true
    },
    async modRemoveCover(memberId, reason) {
      const { data, error } = await client.rpc('app_mod_cover_remove', { p_member: memberId, p_reason: reason.trim() })
      if (error) {
        if (isMissingFunction(error, 'app_mod_cover_remove')) return null
        throw toAppError(error)
      }
      return data === true
    },
    async boostOverview() {
      const { data, error } = await client.rpc('app_boost_overview')
      if (error) {
        if (isMissingFunction(error, 'app_boost_overview')) return null
        throw toAppError(error)
      }
      return toBoostOverview(data)
    },
    async postInsightsDetail(postId) {
      const { data, error } = await client.rpc('app_post_insights_detail', { p_post: postId })
      if (error) {
        if (isMissingFunction(error, 'app_post_insights_detail')) return null
        throw toAppError(error)
      }
      return toPostInsightsDetail(data)
    },
    async myTopPosts(days) {
      const { data, error } = await client.rpc('app_my_top_posts', { p_days: days ?? 30 })
      if (error) {
        if (isMissingFunction(error, 'app_my_top_posts')) return null
        throw toAppError(error)
      }
      return toTopPosts(data)
    },
    async myTourProgress() {
      const { data, error } = await client.rpc('app_my_tour_progress')
      if (error) {
        if (isMissingFunction(error, 'app_my_tour_progress')) return null
        throw toAppError(error)
      }
      return toTourProgress(data)
    },
    async markTourStep(version, step) {
      const { data, error } = await client.rpc('app_mark_tour_step', { p_version: version, p_step: step })
      if (error) {
        if (isMissingFunction(error, 'app_mark_tour_step')) return null
        throw toAppError(error)
      }
      return toTourProgress(data)
    },
    async myReferralJourney() {
      const { data, error } = await client.rpc('app_my_referral_journey')
      if (error) {
        if (isMissingFunction(error, 'app_my_referral_journey')) return null
        throw toAppError(error)
      }
      const r = oneRow(data)
      if (!r) return null
      return {
        registered: num(r.registered as number),
        emailVerified: num(r.email_verified as number),
        pendingQualification: num(r.pending_qualification as number),
        qualifiedPendingReview: num(r.qualified_pending_review as number),
        pointsAwarded: num(r.points_awarded as number),
        rejected: num(r.rejected as number),
      }
    },
    async myReferralVisibility() {
      const { data, error } = await client.rpc('app_my_referral_visibility')
      if (error) {
        if (isMissingFunction(error, 'app_my_referral_visibility')) return null
        throw toAppError(error)
      }
      return toReferralVisibility(data)
    },
    async myPointsHistory(before) {
      const rows = await rpc<Array<Record<string, unknown>>>('app_my_points_history', { p_before: before ?? null, p_limit: 30 })
      return rows.map((r) => ({
        id: num(r.id as number),
        action: String(r.action),
        points: num(r.points as number),
        redeemable: Boolean(r.redeemable),
        status: String(r.status),
        createdAt: String(r.created_at),
        creator: r.creator_username ? { username: String(r.creator_username), displayName: String(r.creator_display_name) } : null,
        postId: (r.post_id as string | null) ?? null,
      }))
    },
    async mySimulatedEarnings() {
      const { data, error } = await client.rpc('app_my_simulated_earnings')
      if (error) {
        if (isMissingFunction(error, 'app_my_simulated_earnings')) return null
        throw toAppError(error)
      }
      return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({ month: String(r.month), creatorCents: num(r.creator_cents as number) }))
    },
    async founderReferralQueue() {
      const rows = await rpc<Array<Record<string, unknown>>>('app_founder_referral_queue')
      return rows.map((r) => ({
        awardId: num(r.award_id as number),
        referrer: (r.referrer_username as string | null) ?? null,
        referred: (r.referred_username as string | null) ?? null,
        firstFollow: (r.first_follow_username as string | null) ?? null,
        createdAt: String(r.created_at),
        reviewReasons: Array.isArray(r.review_reasons) ? (r.review_reasons as unknown[]).map(String) : null,
        founderRelated: r.founder_related === true,
      }))
    },
    founderReviewReferral: (awardId, approve) => rpc<void>('app_founder_review_referral', { p_award: awardId, p_approve: approve }),
    async founderRewardsOverview() {
      const { data, error } = await client.rpc('app_founder_rewards_overview')
      if (error) {
        if (isMissingFunction(error, 'app_founder_rewards_overview')) return null
        throw toAppError(error)
      }
      const r = (Array.isArray(data) ? data[0] : null) as Record<string, unknown> | null
      if (!r) return null
      return {
        recognized: num(r.recognized as number),
        redeemablePending: num(r.redeemable_pending as number),
        redeemableApproved: num(r.redeemable_approved as number),
        settled: num(r.settled as number),
        revenueCents: num(r.revenue_cents as number),
        creatorCents: num(r.creator_cents as number),
        poolCents: num(r.pool_cents as number),
        splitpostCents: num(r.splitpost_cents as number),
        openPoolCents: num(r.open_pool_cents as number),
        paused: Boolean(r.paused),
        ruleVersion: String(r.rule_version),
      }
    },
    founderRecordSimRevenue: async (month, kind, creatorId, netCents, note) => {
      await rpc<number>('app_founder_record_sim_revenue', {
        p_month: month,
        p_kind: kind,
        p_creator: creatorId,
        p_post: null,
        p_net_cents: netCents,
        p_note: note.trim(),
      })
    },
    async founderCloseMonth(month) {
      const rows = await rpc<Array<Record<string, unknown>>>('app_founder_close_month', { p_month: month })
      const r = rows[0] ?? {}
      return {
        poolCents: num(r.pool_cents as number),
        points: num(r.points as number),
        members: num(r.members as number),
        allocatedCents: num(r.allocated_cents as number),
      }
    },
    async adFor(surface, postId) {
      const { data, error } = await client.rpc('app_ad_for', { p_surface: surface, p_post: postId ?? null })
      if (error) {
        if (isMissingFunction(error, 'app_ad_for')) return null
        throw toAppError(error)
      }
      const r = (Array.isArray(data) ? data[0] : null) as Record<string, unknown> | null
      if (!r) return null
      return {
        impressionId: String(r.impression_id),
        advertiser: String(r.advertiser),
        headline: String(r.headline),
        body: String(r.body),
        ctaLabel: String(r.cta_label),
        landingUrl: String(r.landing_url),
        match: r.match as AdMatch,
        matched: (r.matched as string | null) ?? null,
        placement: r.placement as AdSurface,
        creativeKind: ((r.creative_kind as string | undefined) ?? 'text') as Ad['creativeKind'],
        mediaUrl: r.media_path ? client.storage.from('ad-creatives').getPublicUrl(String(r.media_path)).data.publicUrl : null,
        mediaAlt: (r.media_alt as string | null | undefined) ?? null,
        shownWith: (r.shown_with as string | null | undefined) ?? null,
      }
    },
    adEvent: (impressionId, kind) => rpc<void>('app_ad_event', { p_impression: impressionId, p_kind: kind }),
    async adCategories() {
      const { data, error } = await client.rpc('app_ad_categories')
      if (error) {
        if (isMissingFunction(error, 'app_ad_categories')) return null
        throw toAppError(error)
      }
      return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
        slug: String(r.slug),
        label: String(r.label),
        chosen: Boolean(r.chosen),
        excluded: Boolean(r.excluded),
      }))
    },
    setAdPreference: (category, state) => rpc<void>('app_set_ad_preference', { p_category: category, p_state: state }),
    clearAdPreferences: () => rpc<void>('app_clear_ad_preferences'),
    async myAdExclusions() {
      const rows = await rpc<Array<Record<string, unknown>>>('app_my_ad_exclusions')
      return rows.map((r) => ({
        kind: r.kind as AdExclusion['kind'],
        target: String(r.target),
        label: (r.label as string | null) ?? null,
        createdAt: String(r.created_at),
      }))
    },
    removeAdExclusion: (kind, target) => rpc<void>('app_remove_ad_exclusion', { p_kind: kind, p_target: target }),
    async founderAds() {
      const { data, error } = await client.rpc('app_founder_ads')
      if (error) {
        if (isMissingFunction(error, 'app_founder_ads')) return null
        throw toAppError(error)
      }
      return data as AdsAdmin
    },
    founderSaveAdvertiser: (a) => rpc<string>('app_founder_save_advertiser', { p: a }),
    founderReviewAdvertiser: (id, approve, note) =>
      rpc<void>('app_founder_review_advertiser', { p_advertiser: id, p_approve: approve, p_note: note?.trim() || null }),
    founderSaveCampaign: (c) => rpc<string>('app_founder_save_campaign', { p: c }),
    async founderSetCampaignStatus(id, status, reason) {
      const why = reason?.trim()
      if (why) {
        const { error } = await client.rpc('app_founder_set_campaign_status', { p_campaign: id, p_status: status, p_reason: why })
        if (!error) return
        if (!isMissingFunction(error, 'app_founder_set_campaign_status')) throw toAppError(error)
      }
      await rpc<void>('app_founder_set_campaign_status', { p_campaign: id, p_status: status })
    },
    async founderAdsLifecycle() {
      const { data, error } = await client.rpc('app_founder_ads_lifecycle')
      if (error) {
        if (isMissingFunction(error, 'app_founder_ads_lifecycle')) return null
        throw toAppError(error)
      }
      return ((data ?? []) as CampaignLifecycle[]).map((l) => ({ ...l, served: num(l.served), delivery_limit: l.delivery_limit ?? null }))
    },
    adCreativeUrl: (path) => (path ? client.storage.from('ad-creatives').getPublicUrl(path).data.publicUrl : null),
    async founderCampaignReport(id) {
      return toCampaignReport(await rpc<Record<string, unknown>>('app_founder_campaign_report', { p_campaign: id }))
    },

    founderRecordConversions: (id, month, verified, note, selfReported) =>
      rpc<void>('app_founder_record_conversions', {
        p_campaign: id,
        p_month: month,
        p_verified: verified,
        p_note: note.trim(),
        ...(selfReported !== undefined && selfReported !== null ? { p_self_reported: selfReported } : {}),
      }),
    async creatorInsights(days) {
      const { data, error } = await client.rpc('app_creator_insights', { p_days: days })
      if (error) {
        if (isMissingFunction(error, 'app_creator_insights')) return null
        throw toAppError(error)
      }
      return withThresholdedTopPosts(data as CreatorInsights)
    },
    async myContributionInsights() {
      const { data, error } = await client.rpc('app_my_contribution_insights')
      if (error) {
        if (isMissingFunction(error, 'app_my_contribution_insights')) return null
        throw toAppError(error)
      }
      return data as ContributionInsights
    },
    async founderOverview() {
      const { data, error } = await client.rpc('app_founder_overview')
      if (error) {
        if (isMissingFunction(error, 'app_founder_overview')) return null
        throw toAppError(error)
      }
      return data as FounderOverview
    },
    async founderProgram() {
      const { data, error } = await client.rpc('app_founder_program')
      if (error) {
        if (isMissingFunction(error, 'app_founder_program')) return null
        throw toAppError(error)
      }
      return data as FounderProgram
    },
    async noteOpen(postId) {
      const { error } = await client.rpc('app_note_open', { p_post: postId })
      if (error && !isMissingFunction(error, 'app_note_open')) throw toAppError(error)
    },
    async founderAttributeCampaignRevenue(id, month, netCents) {
      const r = await rpc<Record<string, unknown>>('app_founder_attribute_campaign_revenue', { p_campaign: id, p_month: month, p_net_cents: netCents })
      return { contentCents: Number(r.content_cents ?? 0), feedCents: Number(r.feed_cents ?? 0) }
    },
    async myCreatorSetup() {
      const { data, error } = await client.rpc('app_my_creator_setup')
      if (error) {
        if (isMissingFunction(error, 'app_my_creator_setup')) return null
        throw toAppError(error)
      }
      const r = (data ?? {}) as Record<string, unknown>
      return {
        postingTopics: Array.isArray(r.posting_topics) ? (r.posting_topics as string[]) : [],
        posts: Number(r.posts ?? 0),
        followers: Number(r.followers ?? 0),
        joinedThroughMyLink: Number(r.joined_through_my_link ?? 0),
      }
    },
    async setCreatorTopics(topics) {
      const r = await rpc<string[] | null>('app_set_creator_topics', { p_topics: topics })
      return r ?? []
    },
    async memberCreatorTopics(memberId) {
      const { data, error } = await client.rpc('app_member_creator_topics', { p_member: memberId })
      if (error) {
        if (isMissingFunction(error, 'app_member_creator_topics')) return []
        throw toAppError(error)
      }
      return (data as string[] | null) ?? []
    },
    async myInviter() {
      const { data, error } = await client.rpc('app_my_inviter')
      if (error) {
        if (isMissingFunction(error, 'app_my_inviter')) return null
        throw toAppError(error)
      }
      const r = (data as Array<Record<string, unknown>> | null)?.[0]
      if (!r) return null
      return {
        id: String(r.id),
        username: String(r.username),
        displayName: String(r.display_name),
        following: !!r.following,
        postingTopics: Array.isArray(r.posting_topics) ? (r.posting_topics as string[]) : [],
      }
    },
    async founderRegistration() {
      const { data, error } = await client.rpc('app_founder_registration')
      if (error) {
        if (isMissingFunction(error, 'app_founder_registration')) return null
        throw toAppError(error)
      }
      const r = (data as Array<Record<string, unknown>> | null)?.[0]
      if (!r) return null
      return {
        paused: !!r.paused,
        totalCap: Number(r.total_cap ?? 0),
        dailyCap: Number(r.daily_cap ?? 0),
        perReferrerDailyCap: Number(r.per_referrer_daily_cap ?? 0),
        registeredTotal: Number(r.registered_total ?? 0),
        registeredToday: Number(r.registered_today ?? 0),
        externalAccessApproved: !!r.external_access_approved,
        updatedAt: r.updated_at ? String(r.updated_at) : null,
      }
    },
    founderSetRegistration: (x, reason) =>
      rpc<void>('app_founder_set_registration', {
        p_paused: x.paused,
        p_total_cap: x.totalCap,
        p_daily_cap: x.dailyCap,
        p_per_referrer_daily_cap: x.perReferrerDailyCap,
        p_reason: reason.trim(),
      }),
    async founderCreateInvitationLink(maxUses, days, creatorUsername) {
      if (creatorUsername && creatorUsername.trim())
        return rpc<string>('app_founder_create_creator_invitation', { p_creator_username: creatorUsername.trim(), p_max_uses: maxUses, p_days: days })
      return rpc<string>('app_founder_create_invitation_link', { p_cohort: 'fan', p_max_uses: maxUses, p_days: days })
    },
    async founderInvitationLinks() {
      const { data, error } = await client.rpc('app_founder_invitation_links')
      if (error) {
        if (isMissingFunction(error, 'app_founder_invitation_links')) return []
        throw toAppError(error)
      }
      return ((data as Array<Record<string, unknown>> | null) ?? []).map((r) => ({
        code: String(r.code),
        creatorUsername: r.creator_username ? String(r.creator_username) : null,
        cohort: String(r.cohort),
        uses: Number(r.uses ?? 0),
        maxUses: r.max_uses === null || r.max_uses === undefined ? null : Number(r.max_uses),
        expiresAt: r.expires_at ? String(r.expires_at) : null,
        revokedAt: r.revoked_at ? String(r.revoked_at) : null,
        createdAt: String(r.created_at),
        registered: Number(r.registered ?? 0),
      }))
    },
    founderRevokeInvitationLink: (code) => rpc<void>('app_founder_revoke_invitation_link', { p_code: code }),
    async founderWaitlist() {
      const { data, error } = await client.rpc('app_founder_waitlist_overview')
      if (error) {
        if (isMissingFunction(error, 'app_founder_waitlist_overview')) return null
        throw toAppError(error)
      }
      const d = (data ?? {}) as Record<string, unknown>
      const n = (v: unknown) => Number(v ?? 0)
      const inv = (d.invitations ?? {}) as Record<string, unknown>
      return {
        applicants: ((d.applicants as Array<Record<string, unknown>> | null) ?? []).map((a) => ({
          waitlistId: String(a.waitlist_id),
          email: String(a.email),
          joinedAt: String(a.joined_at),
          verifiedAt: String(a.verified_at),
          groups: Array.isArray(a.groups) ? a.groups.map(String) : [],
          intent: a.intent ? String(a.intent) : null,
          platform: a.platform ? String(a.platform) : null,
          audienceBand: a.audience_band ? String(a.audience_band) : null,
          introducedByCreator: typeof a.introduced_by_creator === 'boolean' ? a.introduced_by_creator : null,
          source: a.source ? String(a.source) : null,
          fromCreatorLink: a.from_creator_link === true,
          decision: (['approved', 'deferred', 'declined'].includes(String(a.decision)) ? a.decision : 'pending') as WaitlistApplicant['decision'],
          cohort: (['creator', 'fan', 'tester'].includes(String(a.cohort)) ? a.cohort : null) as WaitlistApplicant['cohort'],
          expiresAt: String(a.expires_at),
          ...parseApplicationAnswers(a),
        })),
        invitations: { providerAccepted: n(inv.provider_accepted), delivered: n(inv.delivered), awaitingConfirmation: n(inv.awaiting_confirmation),
          sending: n(inv.sending), failed: n(inv.failed), bounced: n(inv.bounced), complained: n(inv.complained), replaced: n(inv.replaced),
          accepted: n(inv.accepted), onboarded: n(inv.onboarded), expired: n(inv.expired), open: n(inv.open), fromCreatorLinks: n(inv.from_creator_links) },
        recent: ((d.recent as Array<Record<string, unknown>> | null) ?? []).map((r) => ({
          id: String(r.id), email: String(r.email), cohort: r.cohort ? String(r.cohort) : null, createdAt: String(r.created_at), status: String(r.status),
          replaceable: r.replaceable === true, error: r.error ? String(r.error) : null,
        })),
        maySend: d.may_send === true,
        lastImportAt: d.last_import_at ? String(d.last_import_at) : null,
        pendingDeletions: n(d.pending_deletions),
        pendingOutcomes: n(d.pending_outcomes),
        recruitment: parseRecruitment(d.recruitment),
      }
    },
    founderWaitlistDecide: (ids, decision, cohort) => rpc<number>('app_founder_waitlist_decide', { p_ids: ids, p_decision: decision, p_cohort: cohort ?? null }),
    founderWaitlistForget: (waitlistId) => rpc<void>('app_founder_waitlist_forget', { p_waitlist_id: waitlistId }),
    async founderWaitlistImport() {
      const { data, error } = await client.functions.invoke('waitlist-bridge/import', { body: {} })
      if (error) throw new AppApiError('waitlist_bridge_failed')
      return (data ?? {}) as WaitlistBridgeResult
    },
    async founderWaitlistRecruitment() {
      const { data, error } = await client.functions.invoke('waitlist-bridge/recruitment', { body: {} })
      if (error) throw new AppApiError('waitlist_bridge_failed')
      return (data ?? {}) as WaitlistBridgeResult
    },
    async founderWaitlistSend() {
      const { data, error } = await client.functions.invoke('waitlist-bridge/send', { body: {} })
      if (error) throw new AppApiError('waitlist_bridge_failed')
      return (data ?? {}) as WaitlistBridgeResult
    },
    async founderWaitlistWaves() {
      const { data, error } = await client.rpc('app_founder_waitlist_waves')
      if (error) {
        if (isMissingFunction(error, 'app_founder_waitlist_waves')) return null
        throw toAppError(error)
      }
      return parseWaves(data)
    },
    async founderWaitlistWave(action, waveId, ids, value) {
      const { data, error } = await client.rpc('app_founder_waitlist_wave', { p_action: action, p_wave: waveId, p_ids: ids ?? null, p_value: value ?? null })
      if (error) {
        if (isMissingFunction(error, 'app_founder_waitlist_wave')) throw new AppApiError('not_available')
        throw toAppError(error)
      }
      return (data ?? {}) as WaitlistBridgeResult
    },
    async founderWaitlistReplace(invitationId) {
      const { data, error } = await client.functions.invoke('waitlist-bridge/replace', { body: { invitation_id: invitationId } })
      if (error) {
        // A refusal (409) carries a fixed reason in its body.
        const ctx = (error as { context?: Response }).context
        const reason = ctx && typeof ctx.json === 'function' ? await ctx.json().then((b: { error?: unknown }) => b.error, () => null) : null
        throw new AppApiError(typeof reason === 'string' && /^[a-z_]{1,40}$/.test(reason) ? `replace_${reason}` : 'waitlist_bridge_failed')
      }
      return (data ?? {}) as WaitlistBridgeResult
    },
    async officialAccount() {
      const { data, error } = await client.rpc('app_official_account')
      if (error) {
        if (isMissingFunction(error, 'app_official_account')) return null
        throw toAppError(error)
      }
      const r = ((data ?? []) as Array<Record<string, unknown>>)[0]
      return r ? { id: String(r.id), username: String(r.username), displayName: String(r.display_name) } : null
    },
    async sampleCreators() {
      const { data, error } = await client.rpc('app_sample_creators')
      if (error) {
        if (isMissingFunction(error, 'app_sample_creators')) return null
        throw toAppError(error)
      }
      return ((data ?? []) as Array<Record<string, unknown>>)
        .filter((r) => typeof r.user_id === 'string' && r.user_id !== '')
        .map((r) => ({ id: String(r.user_id), topic: typeof r.topic === 'string' ? r.topic : '' }))
    },
    async officialFeed() {
      const { data, error } = await client.rpc('app_official_feed')
      if (error) {
        if (isMissingFunction(error, 'app_official_feed')) return []
        throw toAppError(error)
      }
      return ((data ?? []) as Array<PostRow & { official_kind: string; delivered_at: string; edited_at: string | null }>).map((r) => ({
        ...toPost(r),
        officialKind: r.official_kind === 'welcome' ? 'welcome' : 'announcement',
        deliveredAt: r.delivered_at,
        editedAt: r.edited_at ?? null,
      }))
    },
    dismissOfficial: (postId) => rpc<void>('app_official_dismiss', { p_post: postId }),
    async founderOfficial() {
      const { data, error } = await client.rpc('app_founder_official_status')
      if (error) {
        if (isMissingFunction(error, 'app_founder_official_status')) return null
        throw toAppError(error)
      }
      const d = (data ?? {}) as Record<string, unknown>
      const a = d.account as Record<string, unknown> | null
      return {
        setUp: Boolean(d.set_up),
        account: a
          ? {
              id: String(a.id),
              username: String(a.username),
              displayName: String(a.display_name),
              followers: num(a.followers as number),
              automaticFollows: num(a.automatic_follows as number),
              setUpAt: String(a.set_up_at),
            }
          : null,
        eligible: num(d.eligible as number),
        posts: ((d.posts as Array<Record<string, unknown>> | null) ?? []).map((p) => ({
          id: String(p.id),
          kind: p.kind === 'welcome' ? 'welcome' : 'announcement',
          body: String(p.body ?? ''),
          mediaKind: p.media_kind === 'photo' || p.media_kind === 'video' ? p.media_kind : null,
          audience: officialAudienceFrom(p.audience),
          publishedAt: String(p.published_at),
          editedAt: (p.edited_at as string | null) ?? null,
          withdrawnAt: (p.withdrawn_at as string | null) ?? null,
          recipients: num(p.recipients as number),
          dismissed: num(p.dismissed as number),
          hidden: Boolean(p.hidden),
        })),
        actions: ((d.actions as Array<Record<string, unknown>> | null) ?? []).map((x) => ({
          id: num(x.id as number),
          occurredAt: String(x.occurred_at),
          action: String(x.action),
          postId: (x.post_id as string | null) ?? null,
          kind: (x.kind as string | null) ?? null,
          mediaKind: (x.media_kind as string | null) ?? null,
          recipients: x.recipients === null || x.recipients === undefined ? null : num(x.recipients as number),
        })),
      }
    },
    founderOfficialAudienceCount: async (audience) => num(await rpc<number>('app_founder_official_audience_count', { p_audience: officialAudienceJson(audience) })),
    async founderOfficialPublish(p) {
      const r = await rpc<Record<string, unknown>>('app_founder_official_publish', {
        p_body: p.body,
        p_request_id: p.requestId,
        p_audience: officialAudienceJson(p.audience),
        p_media: p.mediaId ?? null,
        p_media_description: p.mediaDescription ?? null,
        p_welcome: p.welcome ?? false,
      })
      return { postId: String(r.post_id), recipients: num(r.recipients as number) }
    },
    founderOfficialEdit: (postId, body) => rpc<void>('app_founder_official_edit', { p_post: postId, p_body: body }),
    founderOfficialWithdraw: (postId, reason) => rpc<void>('app_founder_official_withdraw', { p_post: postId, p_reason: reason }),
    async founderWaitlistForgetEmail(email) {
      const { data, error } = await client.functions.invoke('waitlist-bridge/forget-email', { body: { email: email.trim() } })
      if (error) throw new AppApiError('waitlist_bridge_failed')
      return (data ?? {}) as WaitlistBridgeResult
    },
    requestAdvertising: (r) =>
      rpc<string>('app_request_advertising', {
        p: {
          name: r.name.trim(),
          website: r.website.trim(),
          offering: r.offering.trim(),
          problem_solved: r.problemSolved.trim(),
          desired_outcome: r.desiredOutcome.trim(),
          customer_needs: r.customerNeeds.trim(),
          objective: r.objective,
          conversion_action: r.conversionAction.trim(),
          eligibility_notes: r.eligibilityNotes?.trim() ?? '',
          categories: r.categories,
        },
      }),
    async myAdvertising() {
      const { data, error } = await client.rpc('app_my_advertising')
      if (error) {
        if (isMissingFunction(error, 'app_my_advertising')) return null
        throw toAppError(error)
      }
      const r = (data ?? {}) as { requests?: Array<Record<string, unknown>>; campaigns?: Array<Record<string, unknown>> }
      return {
        requests: (r.requests ?? []).map((x) => ({
          id: String(x.id),
          name: String(x.name),
          status: x.status as 'pending' | 'approved' | 'declined',
          reviewNote: x.review_note ? String(x.review_note) : null,
          objective: String(x.objective ?? ''),
          requestedAt: x.requested_at ? String(x.requested_at) : null,
        })),
        campaigns: (r.campaigns ?? []).map((x) => ({
          id: String(x.id),
          name: String(x.name),
          advertiser: String(x.advertiser),
          status: String(x.status),
          startsOn: String(x.starts_on),
          endsOn: String(x.ends_on),
          placement: String(x.placement),
        })),
      }
    },
    async myCampaignReport(id) {
      const raw = await rpc<Record<string, unknown>>('app_my_campaign_report', { p_campaign: id })
      const feedbackWithheld = ['relevant', 'not_relevant', 'hidden', 'reported'].some((k) => raw[k] === null)
      const withheld = Object.keys(raw).filter((k) => raw[k] === null)
      const byMatch = (raw.by_match ?? {}) as Record<string, Record<string, unknown>>
      for (const [m, v] of Object.entries(byMatch)) for (const k of ['impressions', 'clicks']) if (v?.[k] === null) withheld.push(`by_match.${m}.${k}`)
      const byCategory = (raw.by_category ?? {}) as Record<string, Record<string, unknown>>
      for (const [c, v] of Object.entries(byCategory)) for (const k of ['impressions', 'clicks']) if (v?.[k] === null) withheld.push(`by_category.${c}.${k}`)
      return { ...toCampaignReport(raw), feedbackWithheld, withheld }
    },
    async livePointsInstalled() {
      // app_my_qualification comes with the engine in force (20270130000000) and with nothing else. not_available is the
      // function itself answering (split_journey off), so it is installed; anything else proves nothing either way.
      const { error } = await client.rpc('app_my_qualification')
      if (!error) return true
      if (isMissingFunction(error, 'app_my_qualification')) return false
      const e = toAppError(error)
      if (e.code === 'not_available') return true
      throw e
    },
    async features() {
      const { data, error } = await client.rpc('app_features')
      if (error) {
        if (isMissingFunction(error, 'app_features')) return null
        throw toAppError(error)
      }
      const r = (data ?? {}) as Record<string, unknown>
      return { ads: r.ads !== false, sharing: r.sharing !== false, videoPosts: r.video_posts === true, videoPlayback: r.video_playback !== false, photos: r.photos === true, rewards: r.rewards !== false, profileReposts: r.profile_reposts === true, followLists: 'follow_lists_public' in r, followListsPublic: r.follow_lists_public === true, readingSessions: r.reading_sessions === true, cliqueLoyalty: r.clique_loyalty === true, legacyContentRetired: r.legacy_content_retired === true, rewardsConsolidated: r.rewards_consolidated === true, memberPreferences: r.member_preferences === true, observedSummaryConsent: r.observed_summary_consent === true, focusAreas: r.focus_areas === true, creatorProfiles: r.creator_profiles === true, labelProposals: r.label_proposals === true, classificationOutcomes: r.classification_outcomes === true, goalDiscover: r.goal_discover === true, ux13Navigation: r.ux13_navigation === true, ux13Layout: r.ux13_layout === true, ux13PostLayout: r.ux13_post_layout === true, ux13ThreeTopics: r.ux13_three_topics === true, ux13MyInterests: r.ux13_my_interests === true, ux13Discover: r.ux13_discover === true, ux13Feedback: r.ux13_feedback === true, feedbackRecognition: r.feedback_recognition === true, communityChampions: r.community_champions === true, mySplitTabs: r.my_split_tabs === true, membershipInterest: r.membership_interest === true, repostMutes: r.repost_mutes === true, reactions: r.reactions === true, reactionsAvailable: 'reactions' in r, conversations: r.conversations === true, conversationsAvailable: 'conversations' in r, activityCentre: r.activity_centre === true, activityCentreAvailable: 'activity_centre' in r, pilotSplit: r.pilot_split === true, pilotSplitAvailable: 'pilot_split' in r, homeOwnPosts: r.home_own_posts === true, profileGrid: r.profile_grid === true, composerV2: r.composer_v2 === true, mentions: r.mentions === true, designV2: r.design_v2 === true || r.design_v3 === true, designV3: r.design_v3 === true, takeV2: r.take_v2 === true, takeCapture: r.take_capture === true, creatorStyling: r.creator_styling === true, takeSequencing: r.take_sequencing === true, liveCamera: r.live_camera === true, videoAutoplay: r.video_autoplay === true, reactionIdentity: r.reaction_identity === true, profileReactions: r.profile_reactions === true, activityFeed: r.activity_feed === true, livePoints: r.live_points === true, reactionPermanence: r.reaction_permanence === true, splitJourney: r.split_journey === true, championsPeriods: r.champions_periods === true, guideV2: r.guide_v2 === true, founderIntelligence: r.founder_intelligence === true, sequencedMentions: r.sequenced_mentions === true, visualFirst: r.visual_first === true, commentPhotos: r.comment_photos === true, pushNotifications: r.push_notifications === true, adTest: r.ad_test === true, videoMeasurement: r.video_measurement === true, adTestVideo: r.ad_test_video === true, creatorPath: r.creator_path === true, activePoints: r.active_points === true, activePointsAvailable: 'active_points' in r }
    },
    // Null when app_loyalty_summary is missing (member Production) or clique_loyalty is off.
    loyaltySummary: () => createLoyaltyApi(client).summary(),
    // The same null answers: missing functions (member Production) or the switch off.
    loyaltyAward: (postId) => createLoyaltyApi(client).award(postId),
    pointsBalance: () => createLoyaltyApi(client).balance(),
    pointsActivity: (before, limit) => createLoyaltyApi(client).activity(before ?? null, limit ?? 50),
    readingSessionStart: (postId, requestId) => createReadingApi(client).start(postId, requestId),
    readingSessionReport: (session, requestId, intervals) => createReadingApi(client).report(session, requestId, intervals),
    readingSessionEnd: (session, requestId, intervals) => createReadingApi(client).end(session, requestId, intervals),
    memberPreferences: createMemberPreferencesApi(client),
    ux13Topics: createUx13TopicsApi(client),
    discoverForYou: (limit) => fetchDiscoverForYou(client, limit ?? 30),
    discoverRankingSettings: () => fetchDiscoverRankingSettings(client),
    setDiscoverRankingSettings: (choice) => setDiscoverRankingSettings(client, choice),
    clearDiscoverRankingSettings: () => clearDiscoverRankingSettings(client),
    async myProgress() {
      const { data, error } = await client.rpc('app_my_progress')
      if (error) {
        if (isMissingFunction(error, 'app_my_progress')) return null
        throw toAppError(error)
      }
      return toMyProgress((data ?? {}) as Record<string, unknown>)
    },
    async founderGoals() {
      const { data, error } = await client.rpc('app_founder_goals')
      if (error) {
        if (isMissingFunction(error, 'app_founder_goals')) return null
        throw toAppError(error)
      }
      const r = (data ?? {}) as Record<string, unknown>
      const cat = (r.catalogue ?? {}) as Record<string, unknown>
      const q = (r.qualified ?? {}) as Record<string, unknown>
      return {
        catalogue: { creator: ((cat.creator as string[]) ?? []).map(String), consumer: ((cat.consumer as string[]) ?? []).map(String) },
        versions: ((r.versions as Array<Record<string, unknown>>) ?? []).map((v) => ({
          id: num(v.id as number),
          audience: v.audience === 'consumer' ? 'consumer' : 'creator',
          targets: Object.fromEntries(Object.entries((v.targets ?? {}) as Record<string, unknown>).map(([k, x]) => [k, num(x as number)])),
          reason: String(v.reason ?? ''),
          setAt: String(v.set_at),
        })),
        qualified: { creator: num(q.creator as number), consumer: num(q.consumer as number) },
      }
    },
    async founderSetGoals(audience, targets, reason) {
      return num(await rpc<number>('app_founder_set_goals', { p_audience: audience, p_targets: targets, p_reason: reason }))
    },
    async founderProgressionQueue() {
      const { data, error } = await client.rpc('app_founder_progression_queue')
      if (error) {
        if (isMissingFunction(error, 'app_founder_progression_queue')) return null
        throw toAppError(error)
      }
      const r = (data ?? {}) as Record<string, unknown>
      const rows = (k: string) => ((r[k] as Array<Record<string, unknown>>) ?? [])
      return {
        members: rows('members').map((m) => ({
          memberId: String(m.member_id),
          username: (m.username as string | null) ?? null,
          audience: m.audience === 'consumer' ? 'consumer' : 'creator',
          goalsMetAt: String(m.goals_met_at),
          status: String(m.status) as QualificationStatus,
          routine: m.routine === undefined ? undefined : m.routine === true,
          concerns: Array.isArray(m.concerns) ? (m.concerns as unknown[]).map(String) : undefined,
          pendingReason: (m.pending_reason as string | null | undefined) ?? null,
          waitingHours: m.waiting_hours == null ? null : num(m.waiting_hours as number),
        })),
        holds: rows('holds').map((h) => ({
          id: num(h.id as number),
          username: (h.username as string | null) ?? null,
          scope: String(h.scope),
          revenueEntryId: h.revenue_entry_id == null ? null : num(h.revenue_entry_id as number),
          settlementId: h.settlement_id == null ? null : num(h.settlement_id as number),
          reason: String(h.reason ?? ''),
          placedAt: String(h.placed_at),
        })),
        decisions: rows('decisions').map((d) => ({
          username: (d.username as string | null) ?? null,
          audience: d.audience === 'consumer' ? 'consumer' : 'creator',
          decision: String(d.decision),
          reason: String(d.reason ?? ''),
          evidenceRef: (d.evidence_ref as string | null) ?? null,
          decidedAt: String(d.decided_at),
        })),
        metrics: r.metrics
          ? Object.fromEntries(Object.entries(r.metrics as Record<string, unknown>).map(([k, v]) => [k, v == null ? null : Number(v)]))
          : undefined,
      }
    },
    async myDeletionConsequences() {
      const { data, error } = await client.rpc('app_my_deletion_consequences')
      if (error) {
        if (isMissingFunction(error, 'app_my_deletion_consequences')) return null
        throw toAppError(error)
      }
      const r = (data ?? {}) as Record<string, unknown>
      return { recognitionPoints: num(r.recognition_points as number), eligiblePoints: num(r.eligible_points as number), openSimulatedCents: num(r.open_simulated_cents as number) }
    },
    async founderActivation() {
      const { data, error } = await client.rpc('app_founder_activation')
      if (error) {
        if (isMissingFunction(error, 'app_founder_activation')) return null
        throw toAppError(error)
      }
      const r = (data ?? {}) as Record<string, unknown>
      const m = (x: unknown): ActivationMetric => {
        const o = (x ?? {}) as Record<string, unknown>
        return {
          definition: String(o.definition ?? ''),
          denominatorDefinition: String(o.denominator_definition ?? ''),
          denominator: num(o.denominator as number),
          activated: num(o.activated as number),
        }
      }
      return {
        effectiveFrom: String(r.effective_from ?? ''),
        transitionUntil: String(r.transition_until ?? ''),
        creator: m(r.creator),
        consumer: m(r.consumer),
        consumerPrevious: m(r.consumer_previous),
        advertiser: m(r.advertiser),
        comparability: String(r.comparability ?? ''),
      }
    },
    async founderProgressionReport() {
      const { data, error } = await client.rpc('app_founder_progression_report')
      if (error) {
        if (isMissingFunction(error, 'app_founder_progression_report')) return null
        throw toAppError(error)
      }
      const r = (data ?? {}) as Record<string, unknown>
      const counts = (x: unknown) => Object.fromEntries(Object.entries((x ?? {}) as Record<string, unknown>).map(([k, v]) => [k, num(v as number)]))
      const part = (x: unknown) => {
        const p = (x ?? {}) as Record<string, unknown>
        return { denominator: num(p.denominator as number), milestones: counts(p.milestones) }
      }
      const st = (r.statuses ?? {}) as Record<string, unknown>
      const ref = (r.referrals ?? {}) as Record<string, unknown>
      const money = (r.money ?? {}) as Record<string, unknown>
      return {
        definitions: Object.fromEntries(Object.entries((r.definitions ?? {}) as Record<string, unknown>).map(([k, v]) => [k, String(v)])),
        creator: part(r.creator),
        consumer: part(r.consumer),
        statuses: { creator: counts(st.creator), consumer: counts(st.consumer) },
        referrals: {
          qualifiedReferrals: num(ref.qualified_referrals as number),
          membersWithTarget: num(ref.members_with_target as number),
          theoreticalMaxQualifyingConsumers: num(ref.theoretical_max_qualifying_consumers as number),
          note: String(ref.note ?? ''),
        },
        integrity: counts(r.integrity),
        money: { heldCreatorCents: num(money.held_creator_cents as number), openPoolCents: num(money.open_pool_cents as number) },
      }
    },
    async founderDecideQualification(d) {
      await rpc('app_founder_decide_qualification', {
        p_member: d.memberId,
        p_audience: d.audience,
        p_decision: d.decision,
        p_reason: d.reason,
        p_evidence_ref: d.evidenceRef ?? null,
        p_member_message: d.memberMessage ?? null,
      })
    },
    async founderPlaceHold(h) {
      return num(
        await rpc<number>('app_founder_place_hold', {
          p_member: h.memberId,
          p_scope: h.scope,
          p_revenue_entry: h.revenueEntryId ?? null,
          p_settlement: h.settlementId ?? null,
          p_reason: h.reason,
          p_evidence_ref: h.evidenceRef ?? null,
          p_justification: h.justification ?? null,
          p_member_message: h.memberMessage,
        }),
      )
    },
    async founderReleaseHold(id, reason) {
      await rpc('app_founder_release_hold', { p_hold: id, p_reason: reason })
    },
    async founderCorrectRevenue(c) {
      return num(
        await rpc<number>('app_founder_correct_revenue', {
          p_entry: c.entryId,
          p_delta_cents: c.deltaCents,
          p_kind: c.kind,
          p_reason: c.reason,
          p_evidence_ref: c.evidenceRef ?? null,
        }),
      )
    },
    async founderCorrectAllocation(c) {
      return num(
        await rpc<number>('app_founder_correct_allocation', {
          p_settlement: c.settlementId,
          p_member: c.memberId,
          p_delta_cents: c.deltaCents,
          p_kind: c.kind,
          p_reason: c.reason,
          p_evidence_ref: c.evidenceRef ?? null,
        }),
      )
    },
    async founderSettleEligible(reason) {
      const r = (await rpc<Record<string, unknown>>('app_founder_settle_eligible', { p_reason: reason })) ?? {}
      return { creatorEntries: num(r.creator_entries as number), consumerAllocations: num(r.consumer_allocations as number) }
    },
    async founderSwitches() {
      const { data, error } = await client.rpc('app_founder_switches')
      if (error) {
        if (isMissingFunction(error, 'app_founder_switches')) return null
        throw toAppError(error)
      }
      const r = (data ?? {}) as Record<string, unknown>
      return {
        switches: ((r.switches as Array<Record<string, unknown>>) ?? []).map((x) => ({
          feature: x.feature as SwitchFeature,
          enabled: !!x.enabled,
          updatedAt: String(x.updated_at),
        })),
        registrationPaused: r.registration_paused !== false,
        externalAccessApproved: r.external_access_approved === true,
        rewardsPaused: r.rewards_paused === true,
        photosEnabled: r.photos_enabled === true,
        recent: ((r.recent as Array<Record<string, unknown>>) ?? []).map((x) => ({
          feature: String(x.feature),
          enabled: !!x.enabled,
          reason: String(x.reason),
          changedAt: String(x.changed_at),
        })),
      }
    },
    founderSetSwitch: (feature, enabled, reason) => rpc<void>('app_founder_set_switch', { p_feature: feature, p_enabled: enabled, p_reason: reason.trim() }),
    submitMemberRequest: (kind, details) => rpc<number>('app_submit_member_request', { p_kind: kind, p_details: details.trim() || null }),
    async myMemberRequests() {
      const { data, error } = await client.rpc('app_my_member_requests')
      if (error) {
        if (isMissingFunction(error, 'app_my_member_requests')) return null
        throw toAppError(error)
      }
      return ((data as Array<Record<string, unknown>> | null) ?? []).map(toMemberRequest)
    },
    withdrawMemberRequest: (id) => rpc<void>('app_withdraw_member_request', { p_id: id }),
    async founderMemberRequests() {
      const rows = await rpc<Array<Record<string, unknown>>>('app_founder_member_requests')
      return (rows ?? []).map((r) => ({
        ...toMemberRequest(r),
        details: r.details ? String(r.details) : null,
        username: r.username ? String(r.username) : null,
        displayName: r.display_name ? String(r.display_name) : null,
      }))
    },
    founderResolveMemberRequest: (id, completed, note) =>
      rpc<void>('app_founder_resolve_member_request', { p_id: id, p_completed: completed, p_note: note.trim() }),
    async founderDeleteMember(id, username) {
      const r = await rpc<Record<string, unknown>>('app_founder_delete_member', { p_request: id, p_confirm_username: username })
      return { postsRemoved: Number(r?.posts_removed ?? 0), awardsForfeited: Number(r?.awards_forfeited ?? 0) }
    },
    async founderAdDemand() {
      const rows = await rpc<Array<Record<string, unknown>>>('app_founder_ad_demand')
      return rows.map((r) => ({ category: String(r.category), label: String(r.label), members: r.members === null ? null : Number(r.members) }))
    },
    block: (id) => rpc<void>('app_block', { p_member: id }),
    unblock: (id) => rpc<void>('app_unblock', { p_member: id }),
    async myBlocks() {
      const { data, error } = await client.rpc('app_my_blocks')
      if (error) {
        if (isMissingFunction(error, 'app_my_blocks')) return null
        throw toAppError(error)
      }
      return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
        id: String(r.id),
        username: String(r.username),
        displayName: String(r.display_name),
        blockedAt: String(r.blocked_at),
      }))
    },
    async myStanding() {
      const { data, error } = await client.rpc('app_my_standing')
      if (error) {
        if (isMissingFunction(error, 'app_my_standing')) return null
        throw toAppError(error)
      }
      const r = (Array.isArray(data) ? data[0] : null) as Record<string, unknown> | null
      if (!r) return null
      return { standing: r.standing as Standing['standing'], endsAt: (r.ends_at as string | null) ?? null }
    },
    async myNotices() {
      const { data, error } = await client.rpc('app_my_notices')
      if (error) {
        if (isMissingFunction(error, 'app_my_notices')) return null
        throw toAppError(error)
      }
      return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
        id: num(r.id as number),
        kind: r.kind as NoticeKind,
        targetType: (r.target_type as ReportTarget | null) ?? null,
        targetId: (r.target_id as string | null) ?? null,
        reason: (r.reason as string | null) ?? null,
        excerpt: (r.excerpt as string | null) ?? null,
        endsAt: (r.ends_at as string | null) ?? null,
        createdAt: String(r.created_at),
        read: Boolean(r.read),
        appealStatus: (r.appeal_status as MemberNotice['appealStatus']) ?? null,
        canAppeal: Boolean(r.can_appeal),
        sameModerator: Boolean(r.same_moderator),
      }))
    },
    markNoticesRead: () => rpc<void>('app_mark_notices_read'),
    appeal: async (noticeId, body) => {
      await rpc<string>('app_appeal', { p_notice: noticeId, p_body: body.trim() })
    },
    modEnforce: async (memberId, level, reason, reportId, days, note, immediate) => {
      await rpc<number>('app_mod_enforce', {
        p_member: memberId,
        p_level: level,
        p_reason: reason,
        p_report: reportId ?? null,
        p_days: days ?? null,
        p_note: note?.trim() || null,
        // Sent only when set, so a database before 20261207000000 still accepts the call.
        ...(immediate ? { p_immediate: true } : {}),
      })
    },
    modLift: (enforcementId, note) => rpc<void>('app_mod_lift', { p_enforcement: enforcementId, p_note: note?.trim() || null }),
    async modMemberRecord(memberId) {
      const r = await rpc<Record<string, unknown> | null>('app_mod_member_record', { p_member: memberId })
      if (!r) return null
      const list = (r.enforcements as Array<Record<string, unknown>> | null) ?? []
      return {
        username: String(r.username),
        displayName: String(r.display_name),
        standing: (r.standing as MemberRecord['standing']) ?? null,
        hiddenContent: num(r.hidden_content as number),
        enforcements: list.map((e) => ({
          id: num(e.id as number),
          level: e.level as EnforcementLevel,
          reason: String(e.reason),
          startsAt: String(e.starts_at),
          endsAt: (e.ends_at as string | null) ?? null,
          liftedAt: (e.lifted_at as string | null) ?? null,
          liftedVia: (e.lifted_via as string | null) ?? null,
          active: Boolean(e.active),
        })),
      }
    },
    async modAppeals(status) {
      const { data, error } = await client.rpc('app_mod_appeals', { p_status: status })
      if (error) {
        if (isMissingFunction(error, 'app_mod_appeals')) return null
        throw toAppError(error)
      }
      return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
        id: String(r.id),
        memberId: String(r.member_id),
        memberUsername: (r.member_username as string | null) ?? null,
        kind: r.kind as NoticeKind,
        targetType: (r.target_type as ReportTarget | null) ?? null,
        targetId: (r.target_id as string | null) ?? null,
        reason: (r.reason as string | null) ?? null,
        excerpt: (r.excerpt as string | null) ?? null,
        body: String(r.body),
        status: r.status as ModAppeal['status'],
        createdAt: String(r.created_at),
        decidedAt: (r.decided_at as string | null) ?? null,
        decisionNote: (r.decision_note as string | null) ?? null,
        decidedOriginal: Boolean(r.decided_original),
        // Before 20261207000000 the database refused only when another moderator existed at all.
        anotherModeratorAvailable: r.another_moderator_available === undefined ? Boolean(r.decided_original) : Boolean(r.another_moderator_available),
        sameModerator: Boolean(r.same_moderator),
      }))
    },
    modDecideAppeal: (appealId, reverse, note) => rpc<void>('app_mod_decide_appeal', { p_appeal: appealId, p_reverse: reverse, p_note: note?.trim() || null }),
    setPublicPreviews: (allowed) => rpc<void>('app_set_public_previews', { p_allowed: allowed, p_wording_version: PREVIEW_WORDING_VERSION }),
    repost: (postId) => rpc<void>('app_repost', { p_post: postId }),
    unrepost: (postId) => rpc<void>('app_unrepost', { p_post: postId }),
    unfollow: (id) => rpc<void>('app_unfollow', { p_creator: id }),
    cliqueAdd: (id) => rpc<void>('app_clique_add', { p_creator: id }),
    cliqueRemove: (id) => rpc<void>('app_clique_remove', { p_creator: id }),
    cliqueReplace: (removeId, addId) => rpc<void>('app_clique_replace', { p_remove: removeId, p_add: addId }),
    async cliqueLimit() {
      const { data, error } = await client.rpc('app_clique_limit')
      if (error) {
        if (isMissingFunction(error, 'app_clique_limit')) return null
        throw toAppError(error)
      }
      return typeof data === 'number' && data > 0 ? data : null
    },
    like: (id) => rpc<void>('app_like', { p_post: id }),
    unlike: (id) => rpc<void>('app_unlike', { p_post: id }),
    addComment: (postId, body, requestId) =>
      requestId
        ? writeOnce<string>('app_add_comment', { p_post: postId, p_body: body, p_request_id: requestId }, { p_post: postId, p_body: body })
        : rpc<string>('app_add_comment', { p_post: postId, p_body: body }),
    deleteComment: (id) => rpc<void>('app_delete_comment', { p_comment: id }),
    async unseenCreators() {
      const rows = await rpc<Array<Record<string, unknown>>>('app_unseen_creators')
      return rows.map((r) => ({
        id: String(r.id),
        username: String(r.username),
        displayName: String(r.display_name),
        inMyClique: Boolean(r.in_my_clique),
        unseenCount: num(r.unseen_count as number),
        latestUnseenAt: String(r.latest_unseen_at),
      }))
    },
    async catchUp(creatorId, before) {
      const rows = await rpc<PostRow[]>('app_catch_up', {
        p_creator: creatorId,
        p_before_at: before?.createdAt ?? null,
        p_before_id: before?.id ?? null,
      })
      return rows.map(toPost)
    },
    markViewed: (postIds, basis) => rpc<number>('app_mark_viewed', { p_posts: postIds, p_basis: basis }),
  }
  return api
}

/** A steady colour for a member's initials, from their id. */
export function hueFor(id: string): number {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return h % 360
}

/**
 * A new request id for a post or comment. The browser makes it once per text
 * and reuses it when the person retries, so the server stores the post once
 * even if an earlier attempt succeeded but its answer was lost.
 */
export function newRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

/** One piece of a sequenced take as the server returns it, or null if it isn't one. */
function toTakePiece(raw: unknown): TakePiece | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const placement = r.placement
  if (placement !== 'before' && placement !== 'after' && placement !== 'alongside' && placement !== 'pause') return null
  const position = Number(r.position)
  if (!Number.isInteger(position) || position < 1 || position > 10) return null
  const clip = r.clip === true
  const text = typeof r.text === 'string' && r.text.trim() !== '' ? r.text : null
  if (clip === (text !== null)) return null
  const atMs = typeof r.at_ms === 'number' && Number.isFinite(r.at_ms) && r.at_ms >= 0 ? r.at_ms : null
  if ((placement === 'alongside' || placement === 'pause') !== (atMs !== null)) return null
  const durationMs = typeof r.duration_ms === 'number' && r.duration_ms > 0 ? r.duration_ms : null
  if (clip && durationMs === null) return null
  return { position, placement, atMs, text, clip, durationMs }
}
