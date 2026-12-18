// SP-PRODUCT-005A: the founder's pilot recruitment view (founder decisions of Dec 18, 2026;
// docs/sp-product-005/WAITLIST-DESIGN.md). Parsing of what the database returns and the aggregates Control Center
// shows, kept free of React so they can be tested on their own. Nothing here decides anything: every selection is
// the founder's, one applicant at a time or by manual multi-select, and nobody is ever rejected automatically.
//
// Two sources, never mixed up:
//   waitlist-wide counts  read through the bridge from the waitlist project (counts only: no address, id or free text),
//                         stored with the time they were read; covers every applicant, verified or not
//   applicants under review  the temporary review copies (verified, consenting, at most 30 days), with their answers
import type { WaitlistApplicant, WaitlistWave, WaitlistWaveEvent, WaitlistWaves } from './api'

/** Answers the SP-PRODUCT-005A application adds to a review copy. All empty for an entry made before it. */
export interface WaitlistApplicationAnswers {
  country: string | null
  participation: 'creating' | 'supporting' | 'both' | 'exploring' | null
  contentInterests: string[]
  motivation: string | null
  feedbackWilling: 'yes' | 'maybe' | 'no' | null
  audienceSize: string | null
  publishingFrequency: string | null
  creatorProfileUrl: string | null
  heardVia: string | null
  /** When the answers arrived from the waitlist; null: not read yet (Read answers and counts), or a legacy entry. */
  detailsAt: string | null
}

export type Counts = Record<string, number>

/** The waitlist-wide counts (ops.waitlist_recruitment_summary), as last read. */
export interface WaitlistWideCounts {
  total: number
  pendingVerification: number
  verified: number
  verifiedApplications: number
  verifiedLegacy: number
  awaitingReview: number
  handedOff: number
  invited: number
  declined: number
  fromCreatorLinks: number
  participation: Counts
  audienceSize: Counts
  publishingFrequency: Counts
  platform: Counts
  country: Counts
  contentInterests: Counts
  feedbackWilling: Counts
  source: Counts
  heardVia: Counts
}

export interface WaitlistRecruitment {
  /** Null until the counts have been read through the bridge at least once. */
  waitlist: WaitlistWideCounts | null
  waitlistAt: string | null
  review: { total: number; decision: Counts; shortlistedByCohort: Counts; shortlistedCreators: { emerging: number; established: number; unknown: number } }
  cohorts: { invited: Counts; accepted: Counts }
}

const PARTICIPATION = ['creating', 'supporting', 'both', 'exploring'] as const
const FEEDBACK = ['yes', 'maybe', 'no'] as const
const text = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null)
const num = (v: unknown) => {
  const n = Number(v ?? 0)
  return Number.isFinite(n) && n >= 0 ? n : 0
}

/** Counts keyed by short codes; anything else is dropped. */
export function counts(v: unknown): Counts {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
  const out: Counts = {}
  for (const [k, n] of Object.entries(v as Record<string, unknown>)) {
    if (/^[A-Za-z0-9_-]{1,40}$/.test(k) && typeof n === 'number' && Number.isInteger(n) && n >= 0) out[k] = n
  }
  return out
}

/** The new answers on one applicant row of app_founder_waitlist_overview (missing before 20270129100000). */
export function parseApplicationAnswers(a: Record<string, unknown>): WaitlistApplicationAnswers {
  const participation = text(a.participation)
  const feedback = text(a.feedback_willing)
  const url = text(a.creator_profile_url)
  return {
    country: text(a.country),
    participation: (PARTICIPATION as readonly string[]).includes(participation ?? '') ? (participation as WaitlistApplicationAnswers['participation']) : null,
    contentInterests: Array.isArray(a.content_interests) ? a.content_interests.filter((x): x is string => typeof x === 'string') : [],
    motivation: text(a.motivation),
    feedbackWilling: (FEEDBACK as readonly string[]).includes(feedback ?? '') ? (feedback as WaitlistApplicationAnswers['feedbackWilling']) : null,
    audienceSize: text(a.audience_size),
    publishingFrequency: text(a.publishing_frequency),
    // Shown as a link only if it is still an https link (the database checked it; this is belt and braces).
    creatorProfileUrl: url && /^https:\/\/[^\s<>"'`]+$/.test(url) ? url : null,
    heardVia: text(a.heard_via),
    detailsAt: text(a.details_at),
  }
}

/** The recruitment block of app_founder_waitlist_overview, or null before 20270129100000. */
export function parseRecruitment(v: unknown): WaitlistRecruitment | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const r = v as Record<string, unknown>
  const w = r.waitlist && typeof r.waitlist === 'object' && !Array.isArray(r.waitlist) ? (r.waitlist as Record<string, unknown>) : null
  const review = (r.review ?? {}) as Record<string, unknown>
  const creators = (review.shortlisted_creators ?? {}) as Record<string, unknown>
  const cohorts = (r.cohorts ?? {}) as Record<string, unknown>
  return {
    waitlist: w
      ? {
          total: num(w.total), pendingVerification: num(w.pending_verification), verified: num(w.verified), verifiedApplications: num(w.verified_applications),
          verifiedLegacy: num(w.verified_legacy), awaitingReview: num(w.awaiting_review), handedOff: num(w.handed_off), invited: num(w.invited),
          declined: num(w.declined), fromCreatorLinks: num(w.from_creator_links), participation: counts(w.participation), audienceSize: counts(w.audience_size),
          publishingFrequency: counts(w.publishing_frequency), platform: counts(w.platform), country: counts(w.country), contentInterests: counts(w.content_interests),
          feedbackWilling: counts(w.feedback_willing), source: counts(w.source), heardVia: counts(w.heard_via),
        }
      : null,
    waitlistAt: text(r.waitlist_at),
    review: {
      total: num(review.total),
      decision: counts(review.decision),
      shortlistedByCohort: counts(review.shortlisted_by_cohort),
      shortlistedCreators: { emerging: num(creators.emerging), established: num(creators.established), unknown: num(creators.unknown) },
    },
    cohorts: { invited: counts(cohorts.invited), accepted: counts(cohorts.accepted) },
  }
}

// ---------------------------------------------------------------------------
// The founder's status model (the least disruptive mapping onto what exists; no new waitlist status).

export type RecruitmentStatus = 'under_review' | 'shortlisted' | 'deferred' | 'declined'
export const STATUS_LABELS: Record<RecruitmentStatus | 'pending_verification' | 'verified' | 'invited' | 'accepted', string> = {
  pending_verification: 'Pending verification',
  verified: 'Verified',
  under_review: 'Under review',
  shortlisted: 'Shortlisted',
  invited: 'Invited',
  accepted: 'Accepted',
  deferred: 'Deferred',
  declined: 'Declined',
}

/** A review copy's status: once invited the copy is gone (the invitation counts take over). */
export function applicantStatus(a: Pick<WaitlistApplicant, 'decision'>): RecruitmentStatus {
  return a.decision === 'approved' ? 'shortlisted' : a.decision === 'deferred' ? 'deferred' : a.decision === 'declined' ? 'declined' : 'under_review'
}

export const PARTICIPATION_LABELS: Record<string, string> = {
  creating: 'Creating', supporting: 'Supporting', both: 'Creating and supporting', exploring: 'Exploring creating', legacy: 'Earlier form (no answer)',
}
export const AUDIENCE_LABELS: Record<string, string> = {
  under_1k: 'Under 1,000', '1k_5k': '1,000 to 4,999', '5k_10k': '5,000 to 9,999', '10k_50k': '10,000 to 49,999', '50k_100k': '50,000 to 99,999',
  '100k_500k': '100,000 to 499,999', '500k_plus': '500,000 or more',
}
export const AUDIENCE_ORDER = Object.keys(AUDIENCE_LABELS)
export const FREQUENCY_LABELS: Record<string, string> = {
  daily: 'Daily', several_weekly: 'A few times a week', weekly: 'Weekly', monthly: 'A few times a month', occasionally: 'Occasionally',
}
export const HEARD_VIA_LABELS: Record<string, string> = {
  friend: 'A friend or family member', creator: 'A creator', social_media: 'Social media', search: 'Search', news: 'News or an article', event: 'An event', other: 'Somewhere else',
}

/** Emerging (under 10,000) or established (10,000 or more), for balancing the creator cohort. */
export function creatorTier(audience: string | null): 'emerging' | 'established' | null {
  if (!audience || !AUDIENCE_ORDER.includes(audience)) return null
  return ['under_1k', '1k_5k', '5k_10k'].includes(audience) ? 'emerging' : 'established'
}

// ---------------------------------------------------------------------------
// The pilot objective (founder decision 5): 20 to 30 creators, balanced between emerging and established, and about
// 50 members per creator. Shown as progress only; it never selects anyone.

export const CREATOR_TARGET = { min: 20, max: 30 } as const
export const MEMBERS_PER_CREATOR = 50

export interface CohortProgress {
  shortlistedCreators: number
  emerging: number
  established: number
  unknownSize: number
  shortlistedMembers: number
  /** Members the shortlisted creators would call for (about 50 each). */
  membersWanted: number
  invited: Counts
  accepted: Counts
}

export function cohortProgress(r: WaitlistRecruitment): CohortProgress {
  const creators = r.review.shortlistedByCohort.creator ?? 0
  return {
    shortlistedCreators: creators,
    emerging: r.review.shortlistedCreators.emerging,
    established: r.review.shortlistedCreators.established,
    unknownSize: r.review.shortlistedCreators.unknown,
    shortlistedMembers: r.review.shortlistedByCohort.fan ?? 0,
    membersWanted: creators * MEMBERS_PER_CREATOR,
    invited: r.cohorts.invited,
    accepted: r.cohorts.accepted,
  }
}

/** Percentage of a in b, rounded, or null when b is 0. */
export const rate = (a: number, b: number): number | null => (b > 0 ? Math.round((a / b) * 100) : null)
export const sum = (c: Counts) => Object.values(c).reduce((s, n) => s + n, 0)

/** Counts in descending order (then by label), at most `limit` with the rest summed as "other". */
export function ranked(c: Counts, limit = 8, order?: string[]): Array<[string, number]> {
  const entries = Object.entries(c).filter(([, n]) => n > 0)
  if (order) return order.filter((k) => (c[k] ?? 0) > 0).map((k) => [k, c[k]])
  entries.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  if (entries.length <= limit) return entries
  const rest = entries.slice(limit - 1).reduce((s, [, n]) => s + n, 0)
  return [...entries.slice(0, limit - 1), ['__other', rest]]
}

// ---------------------------------------------------------------------------
// Filtering the applicants under review (manual selection only).

export interface ApplicantFilter {
  status: RecruitmentStatus | 'all'
  participation: string | 'all'
  tier: 'emerging' | 'established' | 'all'
  country: string | 'all'
  interest: string | 'all'
  feedback: string | 'all'
  search: string
}
export const NO_FILTER: ApplicantFilter = { status: 'all', participation: 'all', tier: 'all', country: 'all', interest: 'all', feedback: 'all', search: '' }

export type ReviewApplicant = WaitlistApplicant & Partial<WaitlistApplicationAnswers>

export function filterApplicants<T extends ReviewApplicant>(list: T[], f: ApplicantFilter): T[] {
  const q = f.search.trim().toLowerCase()
  return list.filter(
    (a) =>
      (f.status === 'all' || applicantStatus(a) === f.status) &&
      (f.participation === 'all' || (a.participation ?? 'legacy') === f.participation) &&
      (f.tier === 'all' || creatorTier(a.audienceSize ?? null) === f.tier) &&
      (f.country === 'all' || a.country === f.country) &&
      (f.interest === 'all' || (a.contentInterests ?? []).includes(f.interest)) &&
      (f.feedback === 'all' || a.feedbackWilling === f.feedback) &&
      (!q || a.email.toLowerCase().includes(q) || (a.motivation ?? '').toLowerCase().includes(q)),
  )
}

/** The same counts as the waitlist-wide view, over the applicants under review (for the cohort being assembled). */
export function reviewComposition(list: ReviewApplicant[]): { status: Counts; participation: Counts; audience: Counts; country: Counts; interests: Counts } {
  const add = (c: Counts, k: string | null | undefined) => {
    if (k) c[k] = (c[k] ?? 0) + 1
  }
  const out = { status: {} as Counts, participation: {} as Counts, audience: {} as Counts, country: {} as Counts, interests: {} as Counts }
  for (const a of list) {
    add(out.status, applicantStatus(a))
    add(out.participation, a.participation ?? 'legacy')
    add(out.audience, a.audienceSize)
    add(out.country, a.country)
    for (const i of a.contentInterests ?? []) add(out.interests, i)
  }
  return out
}

// ---------------------------------------------------------------------------
// SP-PRODUCT-005A (20270129700000): the explicit shortlist and controlled invitation waves (rows A12, A14, A15).
// Shortlisted = a review copy approved into a cohort (no new status). A wave is assembled by hand from the shortlist,
// within a founder-set limit (hard maximum 50), and invited only when the founder confirms it.

const WAVE_STATUS = ['draft', 'confirmed', 'cancelled'] as const
const WAVE_ACTIONS = ['created', 'members_added', 'members_removed', 'limit_changed', 'confirmed', 'cancelled'] as const
const UUID = /^[0-9a-f-]{36}$/

/** app_founder_waitlist_waves, or null when it returned nothing usable. */
export function parseWaves(v: unknown): WaitlistWaves | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const r = v as Record<string, unknown>
  const waves = (Array.isArray(r.waves) ? r.waves : []).flatMap((x): WaitlistWave[] => {
    if (!x || typeof x !== 'object') return []
    const w = x as Record<string, unknown>
    const status = String(w.status)
    if (typeof w.id !== 'string' || !UUID.test(w.id) || !(WAVE_STATUS as readonly string[]).includes(status)) return []
    const p = (w.progress ?? {}) as Record<string, unknown>
    return [{
      id: w.id, number: num(w.number), status: status as WaitlistWave['status'], sizeLimit: num(w.size_limit),
      createdAt: String(w.created_at ?? ''), confirmedAt: text(w.confirmed_at), cancelledAt: text(w.cancelled_at),
      memberIds: Array.isArray(w.member_ids) ? w.member_ids.filter((i): i is string => typeof i === 'string' && UUID.test(i)) : [],
      progress: {
        members: num(p.members), creators: num(p.creators), emerging: num(p.emerging), established: num(p.established),
        membersCohort: num(p.members_cohort), testers: num(p.testers), notInvited: num(p.not_invited), invited: num(p.invited),
        delivered: num(p.delivered), failed: num(p.failed), expired: num(p.expired), accepted: num(p.accepted),
      },
    }]
  })
  const history = (Array.isArray(r.history) ? r.history : []).flatMap((x): WaitlistWaveEvent[] => {
    if (!x || typeof x !== 'object') return []
    const h = x as Record<string, unknown>
    const action = String(h.action)
    if (!(WAVE_ACTIONS as readonly string[]).includes(action)) return []
    return [{ number: num(h.number), action: action as WaitlistWaveEvent['action'], at: String(h.at ?? ''), changed: num(h.changed), members: num(h.members), sizeLimit: num(h.size_limit) }]
  })
  return { hardMax: num(r.hard_max) || 50, maySend: r.may_send === true, waves, history }
}

/** The wave being assembled (at most one), if any. */
export const draftWave = (w: WaitlistWaves | null): WaitlistWave | null => w?.waves.find((x) => x.status === 'draft') ?? null

/** Which wave (number) each applicant under review is in. */
export function waveOf(w: WaitlistWaves | null): Map<string, WaitlistWave> {
  const out = new Map<string, WaitlistWave>()
  for (const wave of w?.waves ?? []) if (wave.status !== 'cancelled') for (const id of wave.memberIds) out.set(id, wave)
  return out
}

export interface ShortlistGroup {
  cohort: 'creator' | 'fan' | 'tester'
  label: string
  applicants: ReviewApplicant[]
  /** Not yet placed in a wave. */
  unplaced: number
}

/** The explicit shortlist (A14): shortlisted applicants by cohort, creators first, oldest decision order kept. */
export function shortlistGroups<T extends ReviewApplicant>(list: T[], waves: WaitlistWaves | null): ShortlistGroup[] {
  const placed = waveOf(waves)
  const groups: Array<[ShortlistGroup['cohort'], string]> = [['creator', 'Creators'], ['fan', 'Members'], ['tester', 'Testers']]
  return groups.map(([cohort, label]) => {
    const applicants = list.filter((a) => a.decision === 'approved' && a.cohort === cohort)
    return { cohort, label, applicants, unplaced: applicants.filter((a) => !placed.has(a.waitlistId)).length }
  })
}

export const WAVE_ACTION_LABELS: Record<WaitlistWaveEvent['action'], string> = {
  created: 'created', members_added: 'added', members_removed: 'removed', limit_changed: 'limit changed', confirmed: 'invited', cancelled: 'cancelled',
}

/** The three progress funnels of the founder's dashboard (A12): verification, qualification and invitation. */
export interface ProgressStep {
  label: string
  value: number
  /** Share of the step before it, when it has one. */
  of: number | null
}
export function progressFunnels(r: WaitlistRecruitment | null, waves: WaitlistWaves | null, invitationsAccepted: number, invitationsDelivered: number): {
  verification: ProgressStep[] | null
  qualification: ProgressStep[]
  invitation: ProgressStep[]
} {
  const w = r?.waitlist ?? null
  const d = r?.review.decision ?? {}
  const reviewed = sum(d)
  const shortlisted = d.approved ?? 0
  const invited = sum(r?.cohorts.invited ?? {})
  const accepted = sum(r?.cohorts.accepted ?? {})
  const waveMembers = (waves?.waves ?? []).filter((x) => x.status !== 'cancelled').reduce((s, x) => s + x.progress.members, 0)
  return {
    verification: w
      ? [
          { label: 'Applied', value: w.total, of: null },
          { label: 'Verified email', value: w.verified, of: rate(w.verified, w.total) },
          { label: 'Pending verification', value: w.pendingVerification, of: rate(w.pendingVerification, w.total) },
        ]
      : null,
    qualification: [
      { label: 'Under review', value: reviewed, of: null },
      { label: 'Shortlisted', value: shortlisted, of: rate(shortlisted, reviewed) },
      { label: 'Deferred', value: d.deferred ?? 0, of: rate(d.deferred ?? 0, reviewed) },
      { label: 'Declined', value: d.declined ?? 0, of: rate(d.declined ?? 0, reviewed) },
    ],
    invitation: [
      { label: 'In a wave', value: waveMembers, of: null },
      { label: 'Invited', value: invited, of: rate(invited, waveMembers || invited) },
      { label: 'Delivery confirmed', value: invitationsDelivered, of: rate(invitationsDelivered, invited) },
      { label: 'Accepted', value: accepted || invitationsAccepted, of: rate(accepted || invitationsAccepted, invited) },
    ],
  }
}
