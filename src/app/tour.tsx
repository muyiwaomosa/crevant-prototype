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
import { useLocation, useNavigate } from 'react-router-dom'
import { Bookmark, Check, Compass, Eye, Heart, MessageSquare, Repeat2, Share as ShareIcon, X } from 'lucide-react'
import type { AppApi, BoostOverview, ConnectionProgress, PointsScheduleItem } from './api'
import { AppApiProvider, useAppApi, useMyProfile } from './AppApiContext'
import { useConnection } from './connection'
import { prefersReducedMotion } from '../components/swipeDismiss'

/**
 * The interactive tour (SP-UX-001 UX-21). It replaces the inline tour card:
 * each stop spotlights a real part of the interface (the rest dimmed), moves
 * between the real screens through the router, and the practice stops let the
 * member try Like, Comment, Repost and Share on an example post the tour
 * draws itself.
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

export const TOUR_VERSION = 'interactive-1'

export type TourFigures = {
  schedule: PointsScheduleItem[] | null | undefined
  progress: ConnectionProgress | null | undefined
  boost: BoostOverview | null | undefined
}

export type DemoKind = 'engage' | 'repost' | 'share'

export type TourStepDef = {
  key: string
  title: string
  body: (f: TourFigures) => string
  /** The screen the stop is on; the tour goes there first. Unset: wherever the member is. */
  route?: string
  /** data-tour anchors, in order of preference: the first one shown on screen is spotlighted. */
  anchors?: string[]
  /** A practice stop: the example post, with the action to try. */
  demo?: DemoKind
  /** Tapping the spotlight goes here and on to the next stop (navigation only, never a write). */
  tryIt?: { label: string; go: string }
}

const n = (x: number) => x.toLocaleString('en-US')
const positive = (x: number | null | undefined): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0

type Rule = { action: string; label: string; general: number; clique: number | null; dailyLimit: number | null }

/** The earning rules of the version in force: app_boost_overview first, else the points schedule. */
export function earningRules(f: TourFigures): Rule[] {
  if (f.boost) return f.boost.actions.filter((a) => a.earns && a.general > 0)
  return (f.schedule ?? []).filter((s) => s.general > 0 || (s.clique ?? 0) > 0)
}

/** Whether the server says a like earns nothing (an explicit 0, or absent from a schedule that lists only earning actions). */
export function likesEarnNothing(f: TourFigures): boolean {
  if (f.boost) {
    const like = f.boost.actions.find((a) => a.action === 'like')
    return !!like && !like.earns
  }
  return !!f.schedule && f.schedule.length > 0 && !f.schedule.some((s) => s.action === 'like' && s.general > 0)
}

function postsEarnNothing(f: TourFigures): boolean {
  const post = f.boost?.actions.find((a) => a.action === 'original_post' || a.action === 'post')
  return !!post && !post.earns
}

const SHORT: Record<string, string> = {
  save: 'Save',
  meaningful_comment: 'Comment',
  video_completion: 'Watch through',
  repost: 'Repost',
  external_share: 'Share',
  qualified_referral: 'Invite',
}

function rule(f: TourFigures, action: string): Rule | undefined {
  return earningRules(f).find((r) => r.action === action)
}

function dailyLimit(f: TourFigures): number | null {
  if (f.boost && positive(f.boost.dailyIssuance.limit)) return f.boost.dailyIssuance.limit
  return positive(f.progress?.dailyLimit) ? f.progress!.dailyLimit : null
}

function clique(f: TourFigures): { m: number; hours: number | null } | null {
  const m = f.boost?.clique.multiplier ?? f.progress?.cliqueMultiplier
  if (!positive(m) || m <= 1) return null
  const h = f.boost ? f.boost.clique.minAgeHours : f.progress?.cliqueMinAgeHours
  return { m, hours: positive(h) ? h : null }
}

function target(f: TourFigures): number | null {
  const t = f.boost?.progress.qualificationTarget ?? f.progress?.qualificationTarget
  return positive(t) ? t : null
}

/** "Save +2 · Comment +3 · Watch through +3 · Repost +5. Likes earn nothing. Up to 200 a day." Server figures only. */
export function pointsLine(f: TourFigures): string {
  const rows = earningRules(f)
  const core = ['save', 'meaningful_comment', 'video_completion', 'repost']
  const shown = rows.filter((r) => core.includes(r.action))
  const list = (shown.length > 0 ? shown : rows.slice(0, 4)).map((r) => `${SHORT[r.action] ?? r.label} +${n(r.general)}`).join(' · ')
  const parts: string[] = []
  parts.push(list ? `${list}.` : 'Saving, a thoughtful comment, watching a video through and reposting earn Connection Points.')
  if (likesEarnNothing(f)) parts.push('Likes earn nothing.')
  const d = dailyLimit(f)
  if (d) parts.push(`Up to ${n(d)} a day.`)
  return parts.join(' ')
}

export const TOUR_STEPS: TourStepDef[] = [
  {
    key: 'home',
    title: 'Home',
    route: '/app',
    anchors: ['home'],
    body: () => 'Posts from people you follow, newest first. No algorithm, and nobody is added to your feed for you.',
  },
  {
    key: 'clique',
    title: 'Your Clique',
    route: '/app',
    anchors: ['clique-row', 'profile'],
    body: (f) => {
      const c = clique(f)
      const boost = c ? ` Points for supporting them count ${n(c.m)}×${c.hours ? ` after ${n(c.hours)} hours` : ' after a short wait'}.` : ''
      return `Add your favourite creators to your Clique. Their new posts come first on Home, and you manage it from your profile.${boost}`
    },
  },
  {
    key: 'discover',
    title: 'Discover',
    route: '/app/discover',
    anchors: ['discover'],
    body: () => 'New people, matched to your interests. Every post says why you are seeing it, and nothing is ranked by anyone’s score.',
  },
  {
    key: 'create',
    title: 'Create',
    anchors: ['create'],
    body: (f) => `Share text, a photo or a video with the people who follow you.${postsEarnNothing(f) ? ' Posting itself earns no points.' : ''}`,
  },
  {
    key: 'engage',
    title: 'Like and comment',
    demo: 'engage',
    body: (f) => {
      const c = rule(f, 'meaningful_comment')
      const like = likesEarnNothing(f) ? 'Likes show you enjoyed something; they earn no points.' : 'Likes show you enjoyed something.'
      return `Try it on this example. ${like} ${c ? `A thoughtful comment can earn +${n(c.general)}.` : 'A thoughtful comment is recognized with points.'}`
    },
  },
  {
    key: 'repost',
    title: 'Repost',
    demo: 'repost',
    body: (f) => {
      const r = rule(f, 'repost')
      const pts = r ? ` +${n(r.general)}${r.dailyLimit ? `, up to ${n(r.dailyLimit)} a day` : ''}.` : ''
      return `Repost puts a post in your followers’ Home once, credited to the creator.${pts}`
    },
  },
  {
    key: 'share',
    title: 'Share',
    demo: 'share',
    body: (f) => {
      const s = rule(f, 'external_share')
      return s
        ? `Share sends a link outside Splitpost. +${n(s.general)} if a member opens it and engages; nothing for sharing alone.`
        : 'Share sends a link outside Splitpost. Sharing alone earns nothing.'
    },
  },
  {
    key: 'points',
    title: 'Connection Points',
    route: '/app',
    anchors: ['score', 'split'],
    body: (f) => {
      const c = clique(f)
      const cl = c ? ` Clique ×${n(c.m)}${c.hours ? ` after ${n(c.hours)} hours` : ''}.` : ''
      return `${pointsLine(f)}${cl} They add up to your Connection Score, here.`
    },
  },
  {
    key: 'split',
    title: 'My Split',
    route: '/app/split',
    anchors: ['split'],
    body: () => 'Your points, how close you are to qualifying, and your rewards. Rewards are simulated.',
  },
  {
    key: 'boost',
    title: 'Boost your score',
    route: '/app/split',
    anchors: ['boost', 'split'],
    tryIt: { label: 'Open Boost your score', go: '/app/boost' },
    body: (f) => {
      const t = target(f)
      return `Every way to earn, what’s left today, and what to do next. ${t ? `Reach ${n(t)} points` : 'Reach the qualification target'} (points under review don’t count), stay in good standing and pass a review to qualify.`
    },
  },
  {
    key: 'insights',
    title: 'Insights',
    anchors: ['insights'],
    body: () => 'How your posts are doing: viewers, engagement and your audience. Totals only; never who viewed.',
  },
  {
    key: 'settings',
    title: 'Settings',
    anchors: ['settings'],
    body: () => 'Your account, privacy and notices. You can take this tour again here, or from Help.',
  },
]

const stepIndex = (key: string | null | undefined) => (key ? TOUR_STEPS.findIndex((s) => s.key === key) : -1)

// ---------------------------------------------------------------------------
// The sandbox: while the tour is open, nothing the app does reaches the server
// as a write. Reads pass through (the screens behind the tour stay real).

/** Every AppApi method that changes something on the server, except the tour's own progress. */
export const TOUR_SANDBOXED: ReadonlySet<string> = new Set([
  // publishing and editing
  'createPost', 'createPhotoPost', 'createVideoPost', 'deletePost', 'editPost', 'setPostTopic', 'addComment', 'deleteComment',
  'uploadPhoto', 'requestPhotoCleanup', 'beginVideoUpload', 'uploadVideoFile', 'verifyVideo', 'uploadVideoPoster',
  // engagement and points
  'like', 'unlike', 'save', 'unsave', 'repost', 'unrepost', 'recordShare', 'shareLink', 'openShared', 'videoSessionStart', 'videoSessionReport',
  // relationships
  'follow', 'unfollow', 'cliqueAdd', 'cliqueRemove', 'cliqueReplace', 'mute', 'unmute', 'block', 'unblock', 'recordSupportIntent',
  // measurement and background writes
  'markViewed', 'noteOpen', 'noteSearch', 'noteSearchSelection', 'adFor', 'adEvent', 'markNoticesRead', 'dismissOfficial',
  // profile, settings and requests
  'saveProfile', 'saveDetails', 'setMyWebsite', 'setCreatorTopics', 'setPublicPreviews', 'setAdPreference', 'clearAdPreferences', 'removeAdExclusion',
  'uploadAvatar', 'removeAvatar', 'uploadCover', 'setCoverFocus', 'removeCover', 'attestAdult', 'acceptCurrentPolicies',
  'report', 'appeal', 'sendFeedback', 'requestAdvertising', 'submitMemberRequest', 'withdrawMemberRequest', 'myReferralCode',
])

/** The local answer of a sandboxed method: what "nothing happened" looks like to its caller. */
const SANDBOX_ANSWER: Record<string, unknown> = { markViewed: 0, shareLink: null, openShared: null, videoSessionStart: null, videoSessionReport: null, adFor: null, myReferralCode: null }

/** Moderator, founder and other writes (never reached from the tour's screens, sandboxed all the same). */
const OTHER_WRITES = new Set([
  'modHide', 'modRestore', 'modDismiss', 'modStorageCleanup', 'modReportPhoto', 'modMediaDrain', 'modReportVideo', 'modRemoveCover', 'modEnforce',
  'modLift', 'modDecideAppeal', 'runPhotoCheck', 'setFeedbackStatus', 'addFeedbackNote', 'founderRecordDeviceTest', 'founderSetVideoCap',
  'founderVideoEmergencyStop', 'founderReviewReferral', 'founderRecordSimRevenue', 'founderCloseMonth', 'founderSaveAdvertiser',
  'founderReviewAdvertiser', 'founderSaveCampaign', 'founderSetCampaignStatus', 'founderRecordConversions', 'founderAttributeCampaignRevenue',
  'founderSetRegistration', 'founderCreateInvitationLink', 'founderRevokeInvitationLink', 'founderWaitlistDecide', 'founderWaitlistForget',
  'founderWaitlistImport', 'founderWaitlistSend', 'founderWaitlistForgetEmail', 'founderWaitlistReplace', 'founderOfficialPublish',
  'founderOfficialEdit', 'founderOfficialWithdraw', 'founderSetSwitch', 'founderSetGoals', 'founderSettleEligible', 'founderDecideQualification',
  'founderPlaceHold', 'founderReleaseHold', 'founderCorrectRevenue', 'founderCorrectAllocation', 'founderResolveMemberRequest', 'founderDeleteMember',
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

function readLocalStep(id: string): string | null {
  try {
    const v = JSON.parse(window.localStorage.getItem(stepKey(id)) ?? 'null') as { version?: string; step?: string } | null
    return v && v.version === TOUR_VERSION && typeof v.step === 'string' ? v.step : null
  } catch {
    return null
  }
}

function writeLocalStep(id: string, step: string | null) {
  try {
    if (step === null) window.localStorage.removeItem(stepKey(id))
    else window.localStorage.setItem(stepKey(id), JSON.stringify({ version: TOUR_VERSION, step }))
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
  const [saved, setSaved] = useState<string | null>(() => readLocalStep(profile.id))
  const launcher = useRef<HTMLElement | null>(null)

  useEffect(() => {
    let live = true
    const local = tourSeen(profile.id)
    Promise.all([api.myMilestones().catch(() => null), api.myTourProgress().catch(() => null)]).then(([m, p]) => {
      if (!live) return
      const completed = !!(m?.tourCompletedAt || p?.tourCompletedAt)
      const dismissed = !!(m?.tourDismissedAt || p?.tourDismissedAt)
      // An earlier tour seen on this device (the inline tour recorded "seen" on Start) counts as answered.
      setRecord({ completed, dismissed: dismissed || (local && !completed) })
      if (p && p.tourVersion === TOUR_VERSION && p.tourStep && stepIndex(p.tourStep) >= 0) setSaved(p.tourStep)
    })
    return () => {
      live = false
    }
  }, [api, profile.id])

  // The sandbox is on exactly while a stop is open.
  if (sandbox) sandbox.current = step !== null

  const resumeAt = record && !record.completed && stepIndex(saved) > 0 ? stepIndex(saved) : null

  const go = useCallback(
    (i: number) => {
      const s = TOUR_STEPS[i]
      if (!s) return
      setStep(i)
      setSaved(s.key)
      writeLocalStep(profile.id, s.key)
      // Best effort: the device's record covers a database without tour progress.
      void Promise.resolve()
        .then(() => api.markTourStep(TOUR_VERSION, s.key))
        .catch(() => undefined)
    },
    [api, profile.id],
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
  const value = useMemo<Tour>(() => ({ answered, step, resumeAt, start, dismiss, go, finish }), [answered, step, resumeAt, start, dismiss, go, finish])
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
 * The tour on Home: once per account, a compact invitation ("New here? Take
 * the tour"), or "Resume the tour" when it was left part way. Nothing after
 * Done, Skip or Not now (replay from Help and Settings).
 */
export function HomeTourEntry() {
  const tour = useTour()
  const launch = useLaunchTour()
  if (!tour || !launch || tour.step !== null || tour.answered !== false) return null
  const resume = tour.resumeAt
  return (
    <section
      aria-labelledby="tour-offer-title"
      className="my-2.5 grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-2.5 rounded-[18px] border-[1.5px] border-brand-600 bg-card py-2 pl-3 pr-1.5 motion-safe:animate-fade"
      data-testid="home-tour-entry"
      data-state={resume !== null ? 'resume' : 'offer'}
    >
      <span className="grid size-9 place-items-center rounded-full bg-sp-secondary-tint text-brand-600" aria-hidden="true">
        <Compass className="size-[18px]" />
      </span>
      <div className="min-w-0">
        <h2 id="tour-offer-title" className="font-display text-body font-extrabold leading-tight text-ink-900">
          {resume !== null ? 'Resume the tour' : 'New here? Take the tour'}
        </h2>
        <p className="truncate text-meta text-sp-muted">{resume !== null ? `Pick up at stop ${resume + 1} of ${TOUR_STEPS.length}.` : 'One minute. Learn by doing.'}</p>
      </div>
      <button type="button" onClick={launch} className={tourButton('primary')}>
        {resume !== null ? 'Resume' : 'Start'}
      </button>
      <button
        type="button"
        onClick={tour.dismiss}
        aria-label="Not now"
        title="Not now"
        className="grid size-10 place-items-center rounded-full text-sp-muted transition-colors duration-150 ease-out hover:bg-ink-100"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </section>
  )
}

/** "Take the tour" as a row (Settings): the same launch as everywhere else. */
export function TourReplayRow({ className }: { className?: string }) {
  const launch = useLaunchTour()
  if (!launch) return null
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
  return { schedule: connection?.schedule, progress: connection?.progress, boost }
}

function TourOverlay({ step }: { step: number }) {
  const tour = useTour()!
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const figures = useTourFigures()
  const def = TOUR_STEPS[step]
  const last = step === TOUR_STEPS.length - 1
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
  const skip = useCallback(() => tour.finish(false), [tour])

  // Escape skips; the arrow keys move between stops; Tab stays in the dialog.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        return skip()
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
  }, [back, next, skip])

  const tryIt = def.tryIt
  function onSpotlight() {
    if (!tryIt) return
    navigate(tryIt.go)
    next()
  }

  const practice = def.demo
  const done = practice ? practised.size >= (practice === 'engage' ? 2 : 1) : true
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
  const count = `${step + 1} of ${TOUR_STEPS.length}`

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
          'absolute inset-x-4 mx-auto grid max-h-[calc(100dvh-2rem)] w-auto max-w-[420px] gap-2.5 overflow-y-auto rounded-[22px] border-[1.5px] border-brand-600 bg-card p-4 shadow-nav',
          !reduced && 'motion-safe:animate-fade',
          mode === 'anchor' && !placeTop && 'bottom-[calc(env(safe-area-inset-bottom)+104px)] desk:bottom-8',
          mode === 'anchor' && placeTop && 'top-20',
          mode !== 'anchor' && 'top-1/2 -translate-y-1/2',
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-caption font-bold uppercase tracking-[0.06em] text-brand-600" data-testid="tour-count">
            Tour · {count}
          </p>
          <button type="button" onClick={skip} className={tourButton('quiet')} data-testid="tour-skip">
            Skip tour
          </button>
        </div>
        <h2 ref={heading} id="tour-title" tabIndex={-1} className="font-display text-subhead font-extrabold leading-tight tracking-[-0.01em] text-ink-900 outline-none">
          {def.title}
        </h2>
        <p id="tour-message" className="text-body leading-normal text-ink-900" data-testid="tour-message">
          {body}
        </p>
        {practice && <PracticePost kind={practice} practised={practised} onPractise={(a) => setPractised((s) => new Set(s).add(a))} />}
        {mode === 'missing' && (
          <p className="text-meta text-sp-muted" data-testid="tour-missing">
            This part of the screen isn't showing right now.
          </p>
        )}
        {tryIt && mode === 'anchor' && (
          <button type="button" onClick={onSpotlight} className={clsx(tourButton('ghost'), 'justify-self-start')} data-testid="tour-try">
            {tryIt.label}
          </button>
        )}
        <div className="mt-1 flex items-center justify-between gap-2">
          <button type="button" onClick={back} disabled={step === 0} className={clsx(tourButton('ghost'), 'disabled:invisible')} data-testid="tour-back">
            Back
          </button>
          <button type="button" onClick={next} className={tourButton('primary')} data-testid="tour-next">
            {last ? 'Done' : practice && !done ? 'Skip this step' : 'Next'}
          </button>
        </div>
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

export function PracticePost({ kind, practised, onPractise }: { kind: DemoKind; practised: Set<string>; onPractise: (action: string) => void }) {
  const [liked, setLiked] = useState(false)
  const [commenting, setCommenting] = useState(false)
  const [draft, setDraft] = useState('')
  const [comment, setComment] = useState<string | null>(null)
  const [reposted, setReposted] = useState(false)
  const [shared, setShared] = useState(false)
  const input = useRef<HTMLInputElement | null>(null)
  useEffect(() => {
    if (commenting) input.current?.focus()
  }, [commenting])
  const live = (a: string) => (kind === 'engage' ? (a === 'like' || a === 'comment') && !practised.has(a) : kind === a && !practised.has(a))
  const feedback =
    kind === 'engage'
      ? comment !== null
        ? 'Example only: your comment wasn’t posted.'
        : liked
          ? 'Liked, on the example. Now try Comment.'
          : 'Tap the heart to like the example.'
      : kind === 'repost'
        ? reposted
          ? 'Reposted, on the example only. Nothing went to your followers.'
          : 'Tap Repost on the example.'
        : shared
          ? 'Here your phone’s share sheet would open. Nothing was shared.'
          : 'Tap Share on the example.'
  return (
    <div className="grid gap-2" data-testid="tour-practice" data-kind={kind}>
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
            onClick={() => kind === 'engage' && setCommenting((v) => !v)}
            className={clsx(ACTION, live('comment') && LIVE)}
            disabled={kind !== 'engage'}
            data-testid="tour-comment"
          >
            <MessageSquare className="size-5" aria-hidden="true" />
            <span className="sr-only">Comment on the example</span>
          </button>
          <button
            type="button"
            aria-pressed={reposted}
            onClick={() => {
              if (kind !== 'repost') return
              setReposted((v) => !v)
              onPractise('repost')
            }}
            disabled={kind !== 'repost'}
            className={clsx(ACTION, reposted && 'text-brand-600', live('repost') && LIVE)}
            data-testid="tour-repost"
          >
            <Repeat2 className="size-5" aria-hidden="true" />
            <span className="sr-only">Repost the example</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (kind !== 'share') return
              setShared(true)
              onPractise('share')
            }}
            disabled={kind !== 'share'}
            className={clsx(ACTION, live('share') && LIVE)}
            data-testid="tour-share"
          >
            <ShareIcon className="size-5" aria-hidden="true" />
            <span className="sr-only">Share the example</span>
          </button>
          <span className={clsx(ACTION, 'opacity-60')} aria-hidden="true">
            <Bookmark className="size-5" />
          </span>
          <span className={clsx(ACTION, 'ml-auto opacity-60')} aria-hidden="true">
            <Eye className="size-5" />
          </span>
        </div>
        {kind === 'engage' && commenting && comment === null && (
          <form
            className="mb-2 mt-1 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              setComment(draft.trim() || 'What a view!')
              setCommenting(false)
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
        {(kind === 'engage' ? practised.size >= 2 : practised.size >= 1) && <Check className="size-4 text-success" aria-hidden="true" />}
        {feedback}
      </p>
    </div>
  )
}

/** For tests: the anchors a stop looks for. */
export function anchorsOf(key: string): string[] {
  return TOUR_STEPS.find((s) => s.key === key)?.anchors ?? []
}
