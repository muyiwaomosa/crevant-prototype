import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import clsx from 'clsx'
import { useDesignV2On } from './designV2'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Bookmark, Check, Compass, Eye, Heart, MessageSquare, Repeat2, X } from 'lucide-react'
import type { AppApi, BoostOverview, ConnectionProgress, PointsScheduleItem } from './api'
import { AppApiProvider, useAppApi, useMyProfile } from './AppApiContext'
import { useConnection } from './connection'
import { prefersReducedMotion } from '../components/swipeDismiss'
import { useFeaturesState } from './onboarding'
import { GUIDE_COPY, GUIDE_TOUR_COPY } from './guideCopy'
import { useRevisedEngine } from './revisedEngine'

/**
 * The interactive tour (SP-UX-001 UX-21). It replaces the inline tour card:
 * each stop spotlights a real part of the interface (the rest dimmed), moves
 * between the real screens through the router, and one optional practice
 * stop lets the member try Like, Comment and Repost on an example post the
 * tour draws itself. SP-UX-002 UX-30/31 shortened it to six stops
 * (interactive-2) with the same Back / Next / Finish on every stop and a
 * separate Exit tour; a stop saved by interactive-1 resumes at its place
 * here (LEGACY_STEPS).
 *
 * Nothing in the tour writes to the server except its own progress:
 *   - the practice card is local state only (it has no access to the API);
 *   - while the tour is open the whole members area runs on a sandboxed API
 *     (TourSandboxProvider): every method that would publish, create a
 *     relationship, record a view or an ad event, or award points resolves
 *     locally without a call. Only app_mark_milestone (completion and
 *     dismissal) and app_mark_tour_step (resume) pass through.
 *
 * State. Completion and dismissal stay social.member_milestones
 * (tour_completed_at, tour_dismissed_at; recorded once, a replay never resets
 * them), so members who completed or dismissed the earlier tour aren't offered
 * this one automatically. The step reached is kept on the account
 * (app_mark_tour_step / app_my_tour_progress, migration 20261231500000) so the
 * tour resumes on another device, and on this device as the fallback where
 * the account has no record.
 *
 * Every figure is the server's (app_boost_overview, falling back to
 * app_points_schedule and app_connection_progress). Where a figure isn't
 * available, the stop says the idea without numbers.
 */

export const TOUR_VERSION = 'interactive-2'

export type TourFigures = {
  schedule: PointsScheduleItem[] | null | undefined
  progress: ConnectionProgress | null | undefined
  boost: BoostOverview | null | undefined
  /** The legacy handover (20270116000000): no legacy per-action points or Clique multiplier is described. */
  legacyRetired?: boolean
  /** The rewards consolidation (20270117000000): supporter qualification is retired, so My Split says no "qualifying". */
  rewardsConsolidated?: boolean
  /** SP-PRODUCT-005I (live_points): the guide tour's points stop says the approved rules instead of today's. */
  livePoints?: boolean
  /** SP-PRODUCT-005I revised: the revised engine is in force (app_my_connections.in_force): no weekly wording. */
  revisedInForce?: boolean
  /** Active points count (active_points): comments and views of your posts earn. */
  activePoints?: boolean
}

export type DemoKind = 'engage'

export type TourStepDef = {
  key: string
  title: string
  body: (f: TourFigures) => string
  /** The screen the stop is on; the tour goes there first. Unset: wherever the member is. */
  route?: string
  /** data-tour anchors, in order of preference: the first one shown on screen is spotlighted. */
  anchors?: string[]
  /** Without any of its anchors on screen, the stop shows centred with no "isn't showing" note (the text stands alone). */
  centredWithout?: boolean
  /** A practice stop: the example post, with the actions to try. */
  demo?: DemoKind
  /** Tapping the spotlight goes here and on to the next stop (navigation only, never a write). */
  tryIt?: { label: string; go: string }
}

const n = (x: number) => x.toLocaleString('en-US')
const positive = (x: number | null | undefined): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
const times = (m: number) => (Number.isInteger(m) && m < WORDS.length ? `${WORDS[m]} times` : `${n(m)} times`)

/** The Clique multiplier and its wait, from the server (app_boost_overview, else app_connection_progress). */
function clique(f: TourFigures): { m: number; hours: number | null } | null {
  if (f.legacyRetired) return null
  const m = f.boost?.clique.multiplier ?? f.progress?.cliqueMultiplier
  if (!positive(m) || m <= 1) return null
  const h = f.boost ? f.boost.clique.minAgeHours : f.progress?.cliqueMinAgeHours
  return { m, hours: positive(h) ? h : null }
}

/** Whether the server says a like earns points (then the tour doesn't say they don't). */
function likesEarn(f: TourFigures): boolean {
  if (f.boost) return !!f.boost.actions.find((a) => a.action === 'like' && a.earns && a.general > 0)
  return !!f.schedule?.some((s) => s.action === 'like' && s.general > 0)
}

/**
 * SP-UX-002 UX-30/31: every word of the tour, in one place. PROPOSED COPY,
 * SUBJECT TO FOUNDER APPROVAL: change it here. Figures in the Clique line are
 * the server's; without them the line says the idea without numbers.
 */
export const TOUR_COPY = {
  stops: {
    home: {
      title: 'Home',
      body: 'Home is your people: posts and reposts from the members you follow, with your Clique first. Tap someone in Your Clique to catch up on what you missed.',
    },
    discover: {
      title: 'Discover',
      body: 'Discover is your interests: posts and creators you don’t follow yet, starting from the interests you chose.',
    },
    connect: {
      title: 'Follow and Clique',
      body: (c: { m: number; hours: number | null } | null) =>
        `Follow creators you enjoy. Add the people who matter most to your Clique: ${
          c ? `${c.hours ? `after ${n(c.hours)} hours` : 'after a short wait'}, your contributions to them count ${times(c.m)}.` : 'after a short wait, your contributions to them count for more.'
        }`,
      /** L4: after the legacy handover no Clique multiplier is said; R11's first instruction instead. */
      loyalty: 'Follow creators you enjoy. Build your Clique: add your favourite creators. You can have up to 25.',
    },
    engage: {
      title: 'Engage and repost',
      body: 'Like and comment to respond. Repost content you want others to discover. It appears on your profile and can reach people who follow you.',
    },
    points: {
      title: 'Connection Points and progress',
      body: (likesEarnPoints: boolean) =>
        `Saves, meaningful comments, reposts and watched videos earn Connection Points.${likesEarnPoints ? '' : ' Likes don’t.'} Your score and progress update as points are confirmed. Tap the chip to Boost your score.`,
      /** After the legacy handover (20270116000000). */
      loyalty:
        'Stay connected. Earn points. Keep up with posts from your Clique and earn bonus points for regularly keeping up with a creator. No need to like or comment. Tap the chip for how points work.',
    },
    split: {
      title: 'My Split',
      body: 'My Split shows your points, how close you are to qualifying, and your simulated rewards.',
      consolidated: "My Split shows your Connection Points, what's counting toward this month's simulated pool, and your simulated earnings.",
    },
  },
  controls: { back: 'Back', next: 'Next', finish: 'Finish', exit: 'Exit tour', count: (i: number, of: number) => `Tour · ${i} of ${of}` },
  // Home's card, only to resume a tour left part way (SP-ACT-001 R1.10: Home no longer invites a new member to start one).
  offer: {
    resumeTitle: 'Resume the tour',
    resumeLine: (i: number, of: number) => `Pick up at stop ${i} of ${of}.`,
    resume: 'Resume',
    notNow: 'Not now',
  },
  missing: 'This part of the screen isn’t showing right now.',
  practice: {
    start: 'Optional: try Like, Comment or Repost on the example. Nothing is posted.',
    liked: 'Liked, on the example only.',
    commented: 'Example only: your comment wasn’t posted.',
    reposted: 'Reposted, on the example only. Nothing went to your followers.',
  },
} as const

const S = TOUR_COPY.stops

export const TOUR_STEPS: TourStepDef[] = [
  { key: 'home', title: S.home.title, route: '/app', anchors: ['home'], body: () => S.home.body },
  { key: 'discover', title: S.discover.title, route: '/app/discover', anchors: ['discover'], body: () => S.discover.body },
  { key: 'connect', title: S.connect.title, route: '/app', anchors: ['clique-row'], centredWithout: true, body: (f) => (f.legacyRetired ? S.connect.loyalty : S.connect.body(clique(f))) },
  { key: 'engage', title: S.engage.title, demo: 'engage', body: () => S.engage.body },
  { key: 'points', title: S.points.title, route: '/app', anchors: ['score', 'split'], body: (f) => (f.legacyRetired ? S.points.loyalty : S.points.body(likesEarn(f))) },
  { key: 'split', title: S.split.title, route: '/app/split', anchors: ['split'], body: (f) => (f.rewardsConsolidated ? S.split.consolidated : S.split.body) },
]

/**
 * SP-PRODUCT-005E (guide_v2): the one simplified tour, four stops. Home and the Clique are one stop, Connection
 * Points and My Split are one stop, and the practice post stays. Off: TOUR_STEPS, exactly as before.
 */
export const GUIDE_TOUR_VERSION = 'guide-1'
const G = GUIDE_TOUR_COPY
export const GUIDE_TOUR_STEPS: TourStepDef[] = [
  { key: 'home', title: G.home.title, route: '/app', anchors: ['clique-row', 'home'], body: () => G.home.body },
  { key: 'discover', title: G.discover.title, route: '/app/discover', anchors: ['discover'], body: () => G.discover.body },
  { key: 'engage', title: G.engage.title, demo: 'engage', body: () => G.engage.body },
  { key: 'split', title: G.split.title, route: '/app/split', anchors: ['split'], body: (f) => (f.livePoints ? (f.revisedInForce ? G.split.revised : G.split.live) : f.activePoints ? G.split.active : G.split.off) },
]
/** Where a stop of the six-stop tour resumes in the guide tour. */
export const GUIDE_FROM: Readonly<Record<string, string>> = { home: 'home', connect: 'home', discover: 'discover', engage: 'engage', points: 'split', split: 'split' }

/** The tour's stops: the guide tour under guide_v2, else the six stops. */
export const tourSteps = (guide: boolean): TourStepDef[] => (guide ? GUIDE_TOUR_STEPS : TOUR_STEPS)

/** A saved (version, step) as a stop of the tour in force, or null. */
export function currentStepFor(guide: boolean, version: string | null | undefined, step: string | null | undefined): string | null {
  if (!guide) return currentStep(version, step)
  if (!version || !step) return null
  if (version === GUIDE_TOUR_VERSION) return GUIDE_TOUR_STEPS.some((s) => s.key === step) ? step : null
  const six = currentStep(version, step)
  return six ? (GUIDE_FROM[six] ?? null) : null
}

/** Where a stop saved by an earlier version of the tour resumes now (SP-UX-002: 12 stops became 6). */
export const LEGACY_STEPS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'interactive-1': {
    home: 'home',
    clique: 'connect',
    discover: 'discover',
    create: 'connect',
    engage: 'engage',
    repost: 'engage',
    share: 'engage',
    points: 'points',
    boost: 'points',
    split: 'split',
    insights: 'split',
    settings: 'split',
  },
}

/** A saved (version, step) as a stop of this version, or null. */
export function currentStep(version: string | null | undefined, step: string | null | undefined): string | null {
  if (!version || !step) return null
  const key = version === TOUR_VERSION ? step : LEGACY_STEPS[version]?.[step]
  return key && TOUR_STEPS.some((s) => s.key === key) ? key : null
}

const stepIndex = (key: string | null | undefined, steps: TourStepDef[] = TOUR_STEPS) => (key ? steps.findIndex((s) => s.key === key) : -1)

// ---------------------------------------------------------------------------
// The sandbox: while the tour is open, nothing the app does reaches the server
// as a write. Reads pass through (the screens behind the tour stay real).

/** Every AppApi method that changes something on the server, except the tour's own progress. */
export const TOUR_SANDBOXED: ReadonlySet<string> = new Set([
  // publishing and editing
  'createPost', 'createPhotoPost', 'createVideoPost', 'deletePost', 'editPost', 'setPostTopic', 'setPostLabels', 'addComment', 'deleteComment',
  'uploadPhoto', 'requestPhotoCleanup', 'beginVideoUpload', 'uploadVideoFile', 'verifyVideo', 'uploadVideoPoster',
  // Splitpost v8.3 photos in comments (20270131980000).
  'uploadCommentPhoto', 'addCommentPhoto',
  // engagement and points
  'like', 'unlike', 'save', 'unsave', 'repost', 'unrepost', 'recordShare', 'shareLink', 'openShared', 'videoSessionStart', 'videoSessionReport', 'videoPlay',
  'readingSessionStart', 'readingSessionReport', 'readingSessionEnd', 'loyaltyAward',
  // relationships
  'follow', 'unfollow', 'cliqueAdd', 'cliqueRemove', 'cliqueReplace', 'mute', 'unmute', 'block', 'unblock', 'recordSupportIntent', 'recordSupportInterestStep', 'muteReposts', 'unmuteReposts',
  // measurement and background writes
  'markViewed', 'noteOpen', 'noteSearch', 'noteSearchSelection', 'adFor', 'adEvent', 'markNoticesRead', 'dismissOfficial',
  // profile, settings and requests
  'saveProfile', 'saveDetails', 'setMyWebsite', 'setCreatorTopics', 'setPublicPreviews', 'setAdPreference', 'clearAdPreferences', 'removeAdExclusion', 'clearDiscoverRankingSettings',
  'uploadAvatar', 'removeAvatar', 'uploadCover', 'setCoverFocus', 'removeCover', 'attestAdult', 'acceptCurrentPolicies', 'finishJoining',
  'report', 'appeal', 'sendFeedback', 'requestAdvertising', 'submitMemberRequest', 'withdrawMemberRequest', 'myReferralCode',
])

/** The local answer of a sandboxed method: what "nothing happened" looks like to its caller. */
const SANDBOX_ANSWER: Record<string, unknown> = { markViewed: 0, shareLink: null, openShared: null, videoSessionStart: null, videoSessionReport: null, readingSessionStart: null, readingSessionReport: null, readingSessionEnd: null, loyaltyAward: null, clearDiscoverRankingSettings: null, adFor: null, myReferralCode: null }

/** Moderator, founder and other writes (never reached from the tour's screens, sandboxed all the same). */
const OTHER_WRITES = new Set([
  'modHide', 'modRestore', 'modDismiss', 'modStorageCleanup', 'modReportPhoto', 'modMediaDrain', 'modReportVideo', 'modReportTakePieces', 'modRemoveCover', 'modEnforce',
  'modLift', 'modDecideAppeal', 'runPhotoCheck', 'setFeedbackStatus', 'addFeedbackNote', 'founderRecordDeviceTest', 'founderSetVideoCap',
  'founderVideoEmergencyStop', 'founderReviewReferral', 'founderRecordSimRevenue', 'founderCloseMonth', 'founderSaveAdvertiser',
  'founderReviewAdvertiser', 'founderSaveCampaign', 'founderSetCampaignStatus', 'founderRecordConversions', 'founderAttributeCampaignRevenue',
  'founderSetRegistration', 'founderCreateInvitationLink', 'founderRevokeInvitationLink', 'founderWaitlistDecide', 'founderWaitlistForget',
  'founderWaitlistImport', 'founderWaitlistSend', 'founderWaitlistForgetEmail', 'founderWaitlistReplace', 'founderWaitlistRecruitment', 'founderWaitlistWaves', 'founderWaitlistWave', 'founderOfficialPublish',
  'founderOfficialEdit', 'founderOfficialWithdraw', 'founderSetSwitch', 'founderSetGoals', 'founderSettleEligible', 'founderDecideQualification',
  'founderPlaceHold', 'founderReleaseHold', 'founderCorrectRevenue', 'founderCorrectAllocation', 'founderResolveMemberRequest', 'founderDeleteMember',
  // SP-UX-002 v1.3 S6: the duplicate link and feedback recognition.
  'founderVideoLabSave', 'founderLongVideoMember', 'founderAdAdvertiserSave', 'founderAdCampaignSave', 'founderAdDiscover', 'founderAdVideoSave', 'founderAdFile', 'founderLinkFeedback', 'founderRecogniseFeedback', 'founderReverseFeedbackRecognition',
])

/** Whether the tour sandboxes a method: the lists above, and anything named like a write that a later change adds. */
export function isSandboxed(name: string): boolean {
  if (name === 'markMilestone' || name === 'markTourStep') return false
  if (TOUR_SANDBOXED.has(name) || OTHER_WRITES.has(name)) return true
  return /^(set|record|mark|upload|remove|create|delete|add|save|unsave|send|submit|withdraw|accept|attest)([A-Z]|$)/.test(name)
}

/** The API as the members area sees it: unchanged, except that sandboxed methods resolve locally while `active()` is true. */
export function sandboxApi(api: AppApi, active: () => boolean): AppApi {
  return new Proxy(api, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver)
      if (typeof prop !== 'string' || typeof value !== 'function' || !isSandboxed(prop)) return value
      return (...args: unknown[]) => (active() ? Promise.resolve(SANDBOX_ANSWER[prop]) : (value as (...a: unknown[]) => unknown).apply(target, args))
    },
  })
}

const SandboxCtx = createContext<{ current: boolean } | null>(null)

/** Wraps the members area: its API is sandboxed whenever the tour is open. */
export function TourSandboxProvider({ children }: { children: ReactNode }) {
  const api = useAppApi()
  const active = useRef(false)
  const sandboxed = useMemo(() => sandboxApi(api, () => active.current), [api])
  return (
    <SandboxCtx.Provider value={active}>
      <AppApiProvider api={sandboxed}>{children}</AppApiProvider>
    </SandboxCtx.Provider>
  )
}

// ---------------------------------------------------------------------------
// This device's record (the fallback where the account has no record yet).

const tourKey = (id: string) => `splitpost.tour.${id}`
const stepKey = (id: string) => `splitpost.tour-step.${id}`

export function tourSeen(id: string) {
  try {
    return window.localStorage.getItem(tourKey(id)) !== null
  } catch {
    return false
  }
}

export function markTourSeen(id: string) {
  try {
    window.localStorage.setItem(tourKey(id), 'seen')
  } catch {
    // The account's record still holds.
  }
}

type SavedStep = { version: string; step: string }

function readLocalStep(id: string): SavedStep | null {
  try {
    const v = JSON.parse(window.localStorage.getItem(stepKey(id)) ?? 'null') as { version?: string; step?: string } | null
    // A stop saved by an earlier version resumes at its place in this one (decided when it is read: currentStepFor).
    return v && typeof v.version === 'string' && typeof v.step === 'string' ? { version: v.version, step: v.step } : null
  } catch {
    return null
  }
}

function writeLocalStep(id: string, step: string | null, version: string = TOUR_VERSION) {
  try {
    if (step === null) window.localStorage.removeItem(stepKey(id))
    else window.localStorage.setItem(stepKey(id), JSON.stringify({ version, step }))
  } catch {
    // Kept for this visit only.
  }
}

// ---------------------------------------------------------------------------

type Record_ = { completed: boolean; dismissed: boolean }

type Tour = {
  /** Undefined while the account's record loads (nothing is offered until then). */
  answered: boolean | undefined
  /** The open stop, or null. */
  step: number | null
  /** Where an unfinished tour would resume (an index), or null. */
  resumeAt: number | null
  /** Starts the tour, at the stop it was left at if it was never finished. */
  start: () => void
  /** "Not now" on the offer. */
  dismiss: () => void
  go: (step: number) => void
  /** Done (completed) or Skip (dismissed, resumable). */
  finish: (completed: boolean) => void
  /** The stops in force (the guide tour under guide_v2, else the six stops). */
  steps: TourStepDef[]
  /** guide_v2 is on: the guide tour, offered once on Home. */
  guide: boolean
  /** The account completed a tour (the guide's first-use tips then never repeat what it said). Undefined while loading. */
  completed: boolean | undefined
}
const TourCtx = createContext<Tour | null>(null)

/** The tour's controls, or null outside the members area. */
export function useTour() {
  return useContext(TourCtx)
}

/**
 * The one way into the tour (SP-UX-001 r2). Every "Take the tour" (Home's
 * invitation, the side card, Help, Settings) calls this. Null outside the
 * members area.
 */
export function useLaunchTour(): (() => void) | null {
  const tour = useTour()
  return tour ? tour.start : null
}

export function TourProvider({ children }: { children: ReactNode }) {
  const api = useAppApi()
  const sandbox = useContext(SandboxCtx)
  const { profile } = useMyProfile()
  const [step, setStep] = useState<number | null>(null)
  const [record, setRecord] = useState<Record_ | undefined>(undefined)
  const [savedRaw, setSaved] = useState<SavedStep | null>(() => readLocalStep(profile.id))
  const launcher = useRef<HTMLElement | null>(null)
  // SP-PRODUCT-005E: guide_v2 picks the guide tour (off, or while the switches load: the six stops, as before).
  const guide = useFeaturesState()?.guideV2 === true
  const steps = tourSteps(guide)
  const version = guide ? GUIDE_TOUR_VERSION : TOUR_VERSION
  const saved = savedRaw ? currentStepFor(guide, savedRaw.version, savedRaw.step) : null

  useEffect(() => {
    let live = true
    const local = tourSeen(profile.id)
    Promise.all([api.myMilestones().catch(() => null), api.myTourProgress().catch(() => null)]).then(([m, p]) => {
      if (!live) return
      const completed = !!(m?.tourCompletedAt || p?.tourCompletedAt)
      const dismissed = !!(m?.tourDismissedAt || p?.tourDismissedAt)
      // An earlier tour seen on this device (the inline tour recorded "seen" on Start) counts as answered.
      setRecord({ completed, dismissed: dismissed || (local && !completed) })
      // Kept as saved, so either tour can resume from it (currentStepFor). Only a stop one of them knows replaces this device's.
      if (p?.tourVersion && p.tourStep && (currentStep(p.tourVersion, p.tourStep) || currentStepFor(true, p.tourVersion, p.tourStep)))
        setSaved({ version: p.tourVersion, step: p.tourStep })
    })
    return () => {
      live = false
    }
  }, [api, profile.id])

  // The sandbox is on exactly while a stop is open.
  if (sandbox) sandbox.current = step !== null

  const resumeAt = record && !record.completed && stepIndex(saved, steps) > 0 ? stepIndex(saved, steps) : null

  const go = useCallback(
    (i: number) => {
      const s = steps[i]
      if (!s) return
      setStep(i)
      setSaved({ version, step: s.key })
      writeLocalStep(profile.id, s.key, version)
      // Best effort: the device's record covers a database without tour progress.
      void Promise.resolve()
        .then(() => api.markTourStep(version, s.key))
        .catch(() => undefined)
    },
    [api, profile.id, steps, version],
  )

  const start = useCallback(() => {
    launcher.current = (document.activeElement as HTMLElement | null) ?? null
    go(resumeAt ?? 0)
  }, [go, resumeAt])

  const mark = useCallback(
    (kind: 'tour_completed' | 'tour_dismissed') => {
      markTourSeen(profile.id)
      void Promise.resolve()
        .then(() => api.markMilestone(kind))
        .catch(() => undefined)
    },
    [api, profile.id],
  )

  const dismiss = useCallback(() => {
    if (record && !record.completed && !record.dismissed) mark('tour_dismissed')
    setRecord((r) => ({ completed: r?.completed ?? false, dismissed: true }))
  }, [mark, record])

  const finish = useCallback(
    (completed: boolean) => {
      setStep(null)
      if (completed) {
        // Recorded once: a replay after completion changes nothing on the account.
        if (!record?.completed) mark('tour_completed')
        setRecord((r) => ({ completed: true, dismissed: r?.dismissed ?? false }))
        writeLocalStep(profile.id, null)
        setSaved(null)
      } else {
        if (record && !record.completed && !record.dismissed) mark('tour_dismissed')
        setRecord((r) => ({ completed: r?.completed ?? false, dismissed: true }))
      }
      // Focus goes back where the tour was started from, or to the page.
      const back = launcher.current
      launcher.current = null
      setTimeout(() => {
        if (back && back !== document.body && back.isConnected) back.focus({ preventScroll: true })
        else document.getElementById('main')?.focus({ preventScroll: true })
      }, 0)
    },
    [mark, profile.id, record],
  )

  const answered = record === undefined ? undefined : record.completed || record.dismissed
  const completed = record?.completed
  const value = useMemo<Tour>(
    () => ({ answered, step, resumeAt, start, dismiss, go, finish, steps, guide, completed }),
    [answered, step, resumeAt, start, dismiss, go, finish, steps, guide, completed],
  )
  return (
    <TourCtx.Provider value={value}>
      {children}
      {step !== null && <TourOverlay step={step} />}
    </TourCtx.Provider>
  )
}

// ---------------------------------------------------------------------------
// Home: the offer (once per account) and the resume card.

const BTN = 'min-h-10 rounded-full px-4 py-2 text-sm font-semibold transition-colors duration-150 ease-out'
function tourButton(kind: 'primary' | 'ghost' | 'quiet') {
  return clsx(
    BTN,
    kind === 'primary' && 'bg-brand-600 text-paper hover:bg-brand-500',
    kind === 'ghost' && 'bg-sp-secondary-tint text-brand-600 hover:bg-sp-secondary/40',
    kind === 'quiet' && 'px-3 text-sp-muted hover:bg-ink-100 hover:text-ink-900',
  )
}

/**
 * The tour on Home: only "Resume the tour", when a tour started from Help or
 * Settings was left part way (the page closed mid-tour). SP-ACT-001 R1.10
 * (progressive onboarding): Home no longer invites a new member to take the
 * tour; it is offered in Help & getting started, Settings and Your account.
 * Nothing after Done, Exit tour or Not now.
 */
export function HomeTourEntry() {
  const tour = useTour()
  const launch = useLaunchTour()
  // SP-PRODUCT-005E (guide_v2): the one tour is offered once on Home to a member who never answered it (Start,
  // or X for Not now, recorded as before: it never comes back). Off: only "Resume the tour", as before.
  if (tour && launch && tour.guide && tour.step === null && tour.answered === false && tour.resumeAt === null) return <GuideTourOffer onStart={launch} onDismiss={tour.dismiss} />
  if (!tour || !launch || tour.step !== null || tour.answered !== false || tour.resumeAt === null) return null
  const resume = tour.resumeAt
  return (
    <section
      aria-labelledby="tour-offer-title"
      className="my-2.5 grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-2.5 rounded-[18px] border-[1.5px] border-brand-600 bg-card py-2 pl-3 pr-1.5 motion-safe:animate-fade"
      data-testid="home-tour-entry"
      data-state="resume"
    >
      <span className="grid size-9 place-items-center rounded-full bg-sp-secondary-tint text-brand-600" aria-hidden="true">
        <Compass className="size-[18px]" />
      </span>
      <div className="min-w-0">
        <h2 id="tour-offer-title" className="font-display text-body font-extrabold leading-tight text-ink-900">
          {TOUR_COPY.offer.resumeTitle}
        </h2>
        <p className="truncate text-meta text-sp-muted">{TOUR_COPY.offer.resumeLine(resume + 1, tour.steps.length)}</p>
      </div>
      <button type="button" onClick={launch} className={tourButton('primary')}>
        {TOUR_COPY.offer.resume}
      </button>
      <button
        type="button"
        onClick={tour.dismiss}
        aria-label={TOUR_COPY.offer.notNow}
        title={TOUR_COPY.offer.notNow}
        className="grid size-10 place-items-center rounded-full text-sp-muted transition-colors duration-150 ease-out hover:bg-ink-100"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </section>
  )
}

/** guide_v2: the one-time offer of the guide tour on Home, the same compact card as Resume. */
function GuideTourOffer({ onStart, onDismiss }: { onStart: () => void; onDismiss: () => void }) {
  return (
    <section
      aria-labelledby="tour-offer-title"
      className="my-2.5 grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-2.5 rounded-[18px] border border-hairline bg-card py-2 pl-3 pr-1.5 motion-safe:animate-fade"
      data-testid="home-tour-entry"
      data-state="offer"
    >
      <span className="grid size-9 place-items-center rounded-full bg-sp-secondary-tint text-brand-600" aria-hidden="true">
        <Compass className="size-[18px]" />
      </span>
      <div className="min-w-0">
        <h2 id="tour-offer-title" className="font-display text-body font-extrabold leading-tight text-ink-900">
          {GUIDE_TOUR_COPY.offerTitle}
        </h2>
        <p className="truncate text-meta text-sp-muted">{GUIDE_TOUR_COPY.offerLine}</p>
      </div>
      <button type="button" onClick={onStart} className={tourButton('primary')} data-testid="home-tour-start">
        {GUIDE_TOUR_COPY.offerStart}
      </button>
      <button
        type="button"
        onClick={onDismiss}
        aria-label={TOUR_COPY.offer.notNow}
        title={TOUR_COPY.offer.notNow}
        className="grid size-10 place-items-center rounded-full text-sp-muted transition-colors duration-150 ease-out hover:bg-ink-100"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </section>
  )
}

/** "Take the tour" as a row (Settings): the same launch as everywhere else. */
export function TourReplayRow({ className }: { className?: string }) {
  const tour = useTour()
  const launch = useLaunchTour()
  if (!launch) return null
  // SP-PRODUCT-005E (guide_v2): the guide, which holds the tour replay (one way in, not two).
  if (tour?.guide)
    return (
      <Link
        to="/app/guide"
        className={clsx('flex min-h-12 w-full items-center justify-between gap-3 px-5 text-left text-body font-semibold text-ink-800 hover:bg-ink-50', className)}
        data-testid="settings-tour"
      >
        <span className="flex items-center gap-2">
          <Compass className="size-4 text-brand-600" aria-hidden="true" /> {GUIDE_COPY.title}
        </span>
        <span aria-hidden="true">›</span>
      </Link>
    )
  return (
    <button
      type="button"
      onClick={launch}
      className={clsx('flex min-h-12 w-full items-center justify-between gap-3 px-5 text-left text-body font-semibold text-ink-800 hover:bg-ink-50', className)}
      data-testid="settings-tour"
    >
      <span className="flex items-center gap-2">
        <Compass className="size-4 text-brand-600" aria-hidden="true" /> Take the tour
      </span>
      <span aria-hidden="true">›</span>
    </button>
  )
}

// ---------------------------------------------------------------------------
// The overlay: the spotlight, the dimmed page and the step dialog.

type Box = { top: number; left: number; width: number; height: number }

/** Whether an element is on screen (the desktop rail and the phone bar carry the same anchors; one of them is hidden). */
function shown(el: Element): boolean {
  const e = el as HTMLElement & { checkVisibility?: () => boolean }
  if (typeof e.checkVisibility === 'function') return e.checkVisibility()
  // Without a layout engine (tests), anything in the document counts.
  return el.isConnected
}

export function findAnchor(keys: string[] | undefined): { key: string; el: HTMLElement } | null {
  for (const key of keys ?? []) {
    const all = Array.from(document.querySelectorAll<HTMLElement>(`[data-tour="${key}"]`))
    const el = all.find(shown)
    if (el) return { key, el }
  }
  return null
}

const PAD = 6
const HEADER = 64

function useTourFigures(): TourFigures {
  const api = useAppApi()
  const connection = useConnection()
  const [boost, setBoost] = useState<BoostOverview | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    api.boostOverview().then(
      (b) => live && setBoost(b),
      () => live && setBoost(null),
    )
    return () => {
      live = false
    }
  }, [api])
  const livePoints = useFeaturesState()?.livePoints === true
  const revisedInForce = useRevisedEngine(livePoints)?.inForce === true
  return { schedule: connection?.schedule, progress: connection?.progress, boost, legacyRetired: connection?.legacyRetired === true, rewardsConsolidated: connection?.rewardsConsolidated === true, livePoints, revisedInForce, activePoints: connection?.active?.earning === true }
}

function TourOverlay({ step }: { step: number }) {
  const v2On = useDesignV2On()
  const tour = useTour()!
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const figures = useTourFigures()
  const steps = tour.steps
  const def = steps[step]
  const last = step === steps.length - 1
  // What the search found, for which stop on which screen: anything else is stale and reads as still searching.
  const [found, setFound] = useState<{ step: number; here: string; anchor: { key: string; el: HTMLElement } | null } | null>(null)
  const [box, setBox] = useState<{ el: HTMLElement; box: Box } | null>(null)
  const [practised, setPractised] = useState<Set<string>>(new Set())
  const dialog = useRef<HTMLDivElement | null>(null)
  const heading = useRef<HTMLHeadingElement | null>(null)
  const reduced = useMemo(() => prefersReducedMotion(), [])
  const here = pathname.replace(/\/+$/, '') || '/'

  // Go to the stop's screen.
  useEffect(() => {
    if (def.route && here !== def.route) navigate(def.route)
  }, [def.route, here, navigate])

  // Find the anchor on the screen (it may appear after its data loads); give up after 1.5 seconds and show the stop centred.
  useEffect(() => setPractised(new Set()), [step])
  useEffect(() => {
    if (!def.anchors || def.demo) return
    if (def.route && here !== def.route) return
    let tries = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const look = () => {
      const hit = findAnchor(def.anchors)
      if (hit) {
        setFound({ step, here, anchor: hit })
        const r = hit.el.getBoundingClientRect()
        const bottomBar = window.innerWidth < 900 ? 96 : 0
        // The header icons and the navigation stay put; anything in the page scrolls to just under the header
        // when it sits low, so the stop's card (below it) never covers it.
        const pinned = !!hit.el.closest('header, nav')
        if (!pinned && r.height > 0 && (r.top < HEADER + 8 || r.bottom > window.innerHeight * 0.45 || r.bottom > window.innerHeight - bottomBar - 8)) {
          if (typeof window.scrollBy === 'function') window.scrollBy({ top: r.top - (HEADER + 16), behavior: reduced ? 'auto' : 'smooth' })
          else hit.el.scrollIntoView?.({ block: 'start', behavior: reduced ? 'auto' : 'smooth' })
        }
        return
      }
      if (++tries >= 15) return setFound({ step, here, anchor: null })
      timer = setTimeout(look, 100)
    }
    look()
    return () => clearTimeout(timer)
  }, [def, here, reduced, step])
  const current = found && found.step === step && found.here === here ? found : null
  const anchor = current?.anchor ?? null
  const searching = !def.demo && !current
  // The card's height, so it can be placed where it doesn't cover the spotlighted element.
  const [dialogH, setDialogH] = useState(0)
  useLayoutEffect(() => {
    const h = dialog.current?.offsetHeight ?? 0
    if (h !== dialogH) setDialogH(h)
  })

  // Follow the anchor as the page scrolls or resizes.
  useLayoutEffect(() => {
    if (!anchor) return
    let frame = 0
    const measure = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const r = anchor.el.getBoundingClientRect()
        setBox({ el: anchor.el, box: { top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 } })
      })
    }
    const r = anchor.el.getBoundingClientRect()
    setBox({ el: anchor.el, box: { top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 } })
    window.addEventListener('scroll', measure, true)
    window.addEventListener('resize', measure)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', measure, true)
      window.removeEventListener('resize', measure)
    }
  }, [anchor])

  // Each stop takes focus, so keyboards and screen readers follow (and again after the page under it changes).
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [step])
  useEffect(() => {
    if (!dialog.current?.contains(document.activeElement)) heading.current?.focus({ preventScroll: true })
  }, [here, searching])

  const next = useCallback(() => (last ? tour.finish(true) : tour.go(step + 1)), [last, step, tour])
  const back = useCallback(() => step > 0 && tour.go(step - 1), [step, tour])
  const exit = useCallback(() => tour.finish(false), [tour])

  // Escape exits (resumable); the arrow keys move between stops; Tab stays in the dialog.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        return exit()
      }
      const t = e.target as HTMLElement | null
      const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)
      if (!typing && e.key === 'ArrowRight') {
        e.preventDefault()
        return next()
      }
      if (!typing && e.key === 'ArrowLeft') {
        e.preventDefault()
        return back()
      }
      if (e.key !== 'Tab' || !dialog.current) return
      const focusables = Array.from(
        dialog.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'),
      )
      if (focusables.length === 0) return
      const first = focusables[0]
      const lastEl = focusables[focusables.length - 1]
      const active = document.activeElement
      if (!dialog.current.contains(active)) {
        e.preventDefault()
        first.focus()
      } else if (e.shiftKey && (active === first || active === heading.current)) {
        e.preventDefault()
        lastEl.focus()
      } else if (!e.shiftKey && active === lastEl) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [back, exit, next])

  const tryIt = def.tryIt
  function onSpotlight() {
    if (!tryIt) return
    navigate(tryIt.go)
    next()
  }

  // The practice is optional: it never relabels or holds back Next.
  const practice = def.demo
  const spot = anchor && box && box.el === anchor.el ? box.box : null
  const mode: 'anchor' | 'missing' | 'demo' | 'searching' = practice ? 'demo' : searching || (anchor && !spot) ? 'searching' : spot ? 'anchor' : 'missing'
  // Below the target when it sits in the top half of the screen, above it otherwise; centred without one. If the
  // preferred side would cover the target (a tall card on a short screen), the other side is used when it fits.
  let placeTop = mode === 'anchor' && spot ? spot.top + spot.height / 2 > window.innerHeight / 2 : false
  if (mode === 'anchor' && spot && dialogH > 0) {
    const bottomOffset = window.innerWidth < 900 ? 104 : 32
    const fitsBelow = spot.top + spot.height + 8 <= window.innerHeight - bottomOffset - dialogH
    const fitsAbove = spot.top >= 80 + dialogH + 8
    if (placeTop && !fitsAbove && fitsBelow) placeTop = false
    else if (!placeTop && !fitsBelow && fitsAbove) placeTop = true
  }
  const body = def.body(figures)
  const count = `${step + 1} of ${steps.length}`
  const C = TOUR_COPY.controls
  // SP-PRODUCT-004 (welcome tour concept): under design_v2, progress segments, a lighter card, and Exit tour in the
  // footer beside Back and Next (the words stay as they were: Exit tour, never Skip). The stops, their words and what they point at are unchanged.
  const v2 = v2On

  return createPortal(
    <div className="fixed inset-0 z-[80]" data-testid="tour-overlay" data-mode={mode}>
      {/* The page stays visible but can't be used while the tour is open: practice happens on the example only. */}
      <div
        aria-hidden="true"
        data-testid="tour-scrim"
        className={clsx('absolute inset-0', mode === 'anchor' ? 'bg-transparent' : 'bg-[rgb(9_18_48/0.62)]', !reduced && 'motion-safe:animate-fade')}
      />
      {mode === 'anchor' && spot && (
        <div
          aria-hidden="true"
          data-testid="tour-spotlight"
          data-anchor={anchor?.key}
          onClick={onSpotlight}
          className={clsx(
            'absolute rounded-[14px] ring-[3px] ring-sp-accent shadow-[0_0_0_200vmax_rgb(9_18_48/0.62)]',
            tryIt ? 'cursor-pointer' : 'pointer-events-none',
            !reduced && 'motion-safe:transition-[top,left,width,height] motion-safe:duration-200 motion-safe:ease-out',
          )}
          style={{ top: spot.top, left: spot.left, width: spot.width, height: spot.height }}
        />
      )}
      <p className="sr-only" role="status" aria-live="polite" data-testid="tour-live">
        {`Tour, stop ${count}: ${def.title}`}
      </p>
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-message"
        data-tour-dialog=""
        data-testid="app-tour"
        data-stop={def.key}
        data-anchor={mode === 'anchor' ? anchor?.key : mode}
        className={clsx(
          'absolute inset-x-4 mx-auto grid max-h-[calc(100dvh-2rem)] w-auto max-w-[420px] gap-2.5 overflow-y-auto bg-card p-4 shadow-nav',
          v2 ? 'rounded-[20px] p-5' : 'rounded-[22px] border-[1.5px] border-brand-600',
          !reduced && 'motion-safe:animate-fade',
          mode === 'anchor' && !placeTop && 'bottom-[calc(env(safe-area-inset-bottom)+104px)] desk:bottom-8',
          mode === 'anchor' && placeTop && 'top-20',
          mode !== 'anchor' && 'top-1/2 -translate-y-1/2',
        )}
      >
        {v2 ? (
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className="flex flex-1 gap-1" data-testid="tour-segments">
              {steps.map((t, i) => (
                <span key={t.key} className={clsx('h-1 flex-1 rounded-full', i <= step ? 'bg-brand-600' : 'bg-ink-100')} />
              ))}
            </span>
            <p className="shrink-0 text-caption font-semibold text-ink-500" data-testid="tour-count">
              {C.count(step + 1, steps.length)}
            </p>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <p className="text-caption font-bold uppercase tracking-[0.06em] text-brand-600" data-testid="tour-count">
              {C.count(step + 1, steps.length)}
            </p>
            <button type="button" onClick={exit} className={tourButton('quiet')} data-testid="tour-exit">
              {C.exit}
            </button>
          </div>
        )}
        <h2 ref={heading} id="tour-title" tabIndex={-1} className="font-display text-subhead font-extrabold leading-tight tracking-[-0.01em] text-ink-900 outline-none">
          {def.title}
        </h2>
        <p id="tour-message" className="text-body leading-normal text-ink-900" data-testid="tour-message">
          {body}
        </p>
        {practice && <PracticePost practised={practised} onPractise={(a) => setPractised((s) => new Set(s).add(a))} />}
        {mode === 'missing' && !def.centredWithout && (
          <p className="text-meta text-sp-muted" data-testid="tour-missing">
            {TOUR_COPY.missing}
          </p>
        )}
        {tryIt && mode === 'anchor' && (
          <button type="button" onClick={onSpotlight} className={clsx(tourButton('ghost'), 'justify-self-start')} data-testid="tour-try">
            {tryIt.label}
          </button>
        )}
        {v2 ? (
          <div className="mt-1 flex items-center gap-2">
            <button type="button" onClick={exit} className={clsx(tourButton('quiet'), 'mr-auto')} data-testid="tour-exit">
              {C.exit}
            </button>
            {step > 0 && (
              <button type="button" onClick={back} className={tourButton('ghost')} data-testid="tour-back">
                {C.back}
              </button>
            )}
            <button type="button" onClick={next} className={tourButton('primary')} data-testid="tour-next">
              {last ? C.finish : C.next}
            </button>
          </div>
        ) : (
          <div className="mt-1 flex items-center justify-between gap-2">
            <button type="button" onClick={back} disabled={step === 0} className={clsx(tourButton('ghost'), 'disabled:invisible')} data-testid="tour-back">
              {C.back}
            </button>
            <button type="button" onClick={next} className={tourButton('primary')} data-testid="tour-next">
              {last ? C.finish : C.next}
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}

// ---------------------------------------------------------------------------
// The practice post: drawn by the tour, labelled Example, local state only.
// It has no access to the API, so nothing it does can publish, follow, or earn.

const ACTION = 'inline-flex min-h-10 min-w-10 items-center justify-center gap-1 rounded-xl px-1.5 text-meta font-semibold text-sp-muted transition-colors duration-150 ease-out'
const LIVE = 'ring-2 ring-sp-accent bg-sp-accent/15 text-ink-900'

export function PracticePost({ practised, onPractise }: { practised: Set<string>; onPractise: (action: string) => void }) {
  const [liked, setLiked] = useState(false)
  const [commenting, setCommenting] = useState(false)
  const [draft, setDraft] = useState('')
  const [comment, setComment] = useState<string | null>(null)
  const [reposted, setReposted] = useState(false)
  const [latest, setLatest] = useState<'liked' | 'commented' | 'reposted' | null>(null)
  const input = useRef<HTMLInputElement | null>(null)
  useEffect(() => {
    if (commenting) input.current?.focus()
  }, [commenting])
  const live = (a: string) => !practised.has(a)
  const P = TOUR_COPY.practice
  const feedback = latest ? P[latest] : P.start
  return (
    <div className="grid gap-2" data-testid="tour-practice" data-kind="engage">
      <article aria-label="Example post" className="rounded-[18px] border border-hairline bg-paper px-3.5 pb-1 pt-3" data-testid="tour-example-post">
        <header className="flex items-center gap-2.5">
          <span aria-hidden="true" className="grid size-9 place-items-center rounded-full bg-brand-600 font-display text-sm font-extrabold text-paper">
            A
          </span>
          <div className="min-w-0">
            <p className="text-body font-[650] leading-tight text-ink-900">Alex Example</p>
            <p className="text-meta text-sp-muted">@example · now</p>
          </div>
          <span className="ml-auto rounded-full bg-sp-accent/25 px-2 py-0.5 text-caption font-bold text-ink-900">Example</span>
        </header>
        <p className="mt-2 text-body leading-[1.5] text-ink-900">First light over the harbour this morning. Worth the early alarm.</p>
        {comment !== null && (
          <p className="mt-2 rounded-xl bg-card px-3 py-2 text-meta text-ink-900" data-testid="tour-example-comment">
            <span className="font-semibold">You</span> {comment}
          </p>
        )}
        <div className="-mx-1.5 mt-1.5 flex items-center gap-0.5" role="group" aria-label="Example actions">
          <button
            type="button"
            aria-pressed={liked}
            onClick={() => {
              setLiked((v) => !v)
              setLatest('liked')
              onPractise('like')
            }}
            className={clsx(ACTION, liked && 'text-danger', live('like') && LIVE)}
            data-testid="tour-like"
          >
            <Heart className={clsx('size-5', liked && 'fill-current')} aria-hidden="true" />
            <span className="sr-only">{liked ? 'Unlike the example' : 'Like the example'}</span>
          </button>
          <button
            type="button"
            aria-expanded={commenting}
            onClick={() => setCommenting((v) => !v)}
            className={clsx(ACTION, live('comment') && LIVE)}
            data-testid="tour-comment"
          >
            <MessageSquare className="size-5" aria-hidden="true" />
            <span className="sr-only">Comment on the example</span>
          </button>
          <button
            type="button"
            aria-pressed={reposted}
            onClick={() => {
              setReposted((v) => !v)
              setLatest('reposted')
              onPractise('repost')
            }}
            className={clsx(ACTION, reposted && 'text-brand-600', live('repost') && LIVE)}
            data-testid="tour-repost"
          >
            <Repeat2 className="size-5" aria-hidden="true" />
            <span className="sr-only">Repost the example</span>
          </button>
          <span className={clsx(ACTION, 'opacity-60')} aria-hidden="true">
            <Bookmark className="size-5" />
          </span>
          <span className={clsx(ACTION, 'ml-auto opacity-60')} aria-hidden="true">
            <Eye className="size-5" />
          </span>
        </div>
        {commenting && comment === null && (
          <form
            className="mb-2 mt-1 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              setComment(draft.trim() || 'What a view!')
              setCommenting(false)
              setLatest('commented')
              onPractise('comment')
            }}
          >
            <label className="sr-only" htmlFor="tour-comment-input">
              Practice comment (not posted)
            </label>
            <input
              ref={input}
              id="tour-comment-input"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Write a practice comment"
              maxLength={140}
              className="min-h-10 min-w-0 flex-1 rounded-full border border-hairline bg-card px-3 text-meta text-ink-900"
            />
            <button type="submit" className={tourButton('primary')} data-testid="tour-comment-send">
              Send
            </button>
          </form>
        )}
      </article>
      <p className="flex items-center gap-1.5 text-meta text-ink-900" role="status" data-testid="tour-practice-feedback">
        {latest && <Check className="size-4 shrink-0 text-success" aria-hidden="true" />}
        {feedback}
      </p>
    </div>
  )
}

/** For tests: the anchors a stop looks for. */
export function anchorsOf(key: string): string[] {
  return TOUR_STEPS.find((s) => s.key === key)?.anchors ?? []
}
