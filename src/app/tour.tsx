import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react'
import clsx from 'clsx'
import { useLocation, useNavigate } from 'react-router-dom'
import { Compass, X } from 'lucide-react'
import type { ConnectionProgress, PointsScheduleItem } from './api'
import { useAppApi, useMyProfile } from './AppApiContext'
import { earning, useConnection } from './connection'

/**
 * The app tour (SP-UX-001 UX-03): one tour, eight stops, offered once per
 * account. The offer appears on Home until the member answers it (Start or
 * Not now); after that, and after Done or Finish later, Home shows no tour UI
 * at all. It is replayed from Help & getting started and from Your account.
 *
 * Remembered on the account (app_mark_milestone 'tour_completed' on Done,
 * 'tour_dismissed' on Not now or Finish later), with this device's record as
 * the fallback where the server has no milestones yet.
 *
 * Cobalt Signature (the approved preview's .tour-card): one inline card at a
 * time at the top of Home. Never a full-screen interruption, never modal:
 * the app stays usable around it.
 *
 * Every figure is the server's (app_points_schedule and
 * app_connection_progress, through useConnection). Where a figure isn't
 * available, the stop describes the idea without numbers.
 */

export type TourFigures = {
  schedule: PointsScheduleItem[] | null | undefined
  progress: ConnectionProgress | null | undefined
}

export type TourStopDef = {
  key: string
  /** The navigation item the stop is about (data-tour in the navigation). */
  spot: 'home' | 'discover' | 'create' | 'split' | 'profile'
  title: string
  /** One or two plain sentences, with the server's figures where it has them. */
  body: (f: TourFigures) => string
}

const n = (x: number) => x.toLocaleString('en-CA')
const positive = (x: number | null | undefined): x is number => typeof x === 'number' && x > 0

export const TOUR_STOPS: TourStopDef[] = [
  {
    key: 'home',
    spot: 'home',
    title: 'Home',
    body: () => 'Posts from creators you follow, newest first. Nothing is boosted or hidden by an algorithm.',
  },
  {
    key: 'discover',
    spot: 'discover',
    title: 'Discover',
    body: () => 'New creators matched to your interests, with the reason shown on every post.',
  },
  {
    key: 'clique',
    spot: 'profile',
    title: 'Following and your Clique',
    body: () => 'Follow creators to see their posts on Home. Add the creators you support most to your Clique.',
  },
  {
    key: 'create',
    spot: 'create',
    title: 'Creating and engaging',
    body: () => 'Post from Create. Save, comment and share the posts you value: that support is what Connection Points recognize.',
  },
  {
    key: 'points',
    spot: 'split',
    title: 'Connection Points',
    body: ({ schedule, progress }) => {
      const rows = schedule ? earning(schedule) : []
      if (rows.length === 0) return 'Eligible activities, such as saving a post, a meaningful comment or a share, earn Connection Points. Daily limits apply.'
      const list = rows.map((r, k) => `${k === 0 ? r.label : r.label.charAt(0).toLowerCase() + r.label.slice(1)} ${n(r.general)}`).join(', ')
      const like = schedule?.find((s) => s.action === 'like')
      const likes = like && like.general === 0 && !like.clique ? ' Likes earn nothing.' : ''
      const daily = positive(progress?.dailyLimit) ? ` At most ${n(progress!.dailyLimit)} a day.` : ''
      return `${list}.${likes}${daily}`
    },
  },
  {
    key: 'clique-multiplier',
    spot: 'profile',
    title: 'Your Clique',
    body: ({ progress }) => {
      const m = progress?.cliqueMultiplier
      const wait = positive(progress?.cliqueMinAgeHours) ? `${n(progress!.cliqueMinAgeHours!)} hours after they join your Clique` : '24 hours after they join your Clique'
      return positive(m) && m > 1
        ? `Your interactions with the creators in your Clique count ${n(m)} times, ${wait}.`
        : `Your interactions with the creators in your Clique count for more, ${wait}.`
    },
  },
  {
    key: 'score',
    spot: 'home',
    title: 'Connection Score',
    body: ({ progress }) => {
      const target = progress?.qualificationTarget
      return positive(target)
        ? `Your lifetime total. Supporters qualify for rewards at ${n(target)}, after a review.`
        : 'Your lifetime total. Supporters qualify for rewards at the qualification target, after a review.'
    },
  },
  {
    key: 'split',
    spot: 'split',
    title: 'My Split',
    body: () => 'Your activity, points, eligibility and simulated rewards in one place. Points have no fixed cash value.',
  },
]

// ---------------------------------------------------------------------------
// This device's record (the fallback where the account has no milestones yet).

const tourKey = (id: string) => `splitpost.tour.${id}`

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

// ---------------------------------------------------------------------------

type Tour = {
  /** Undefined while the account's record loads (nothing is offered until then). */
  answered: boolean | undefined
  /** The open stop, or null. */
  step: number | null
  /** Starts (or replays) the tour on Home. */
  start: () => void
  /** "Not now" on the offer. */
  dismiss: () => void
  go: (step: number) => void
  /** Done (completed) or Finish later (dismissed). */
  finish: (completed: boolean) => void
}
const TourCtx = createContext<Tour | null>(null)

/** The tour's controls, or null outside the members area. */
export function useTour() {
  return useContext(TourCtx)
}

/**
 * The one way into the tour (SP-UX-001 r2). Every "Take the tour" (Home's
 * invitation, the side card, Help, Your account) calls this, so the later
 * interactive tour replaces the launch in this one place. Null outside the
 * members area.
 */
export function useLaunchTour(): (() => void) | null {
  const tour = useTour()
  return tour ? tour.start : null
}

export function TourProvider({ children }: { children: ReactNode }) {
  const api = useAppApi()
  const { profile } = useMyProfile()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [step, setStep] = useState<number | null>(null)
  const [answered, setAnswered] = useState<boolean | undefined>(undefined)

  useEffect(() => {
    let live = true
    const local = tourSeen(profile.id)
    api.myMilestones().then(
      (m) => live && setAnswered(local || (!!m && (!!m.tourCompletedAt || !!m.tourDismissedAt))),
      () => live && setAnswered(local),
    )
    return () => {
      live = false
    }
  }, [api, profile.id])

  const record = useCallback(
    (kind: 'tour_completed' | 'tour_dismissed') => {
      markTourSeen(profile.id)
      setAnswered(true)
      // Best effort: this device's record covers a failed write.
      void api.markMilestone(kind).catch(() => undefined)
    },
    [api, profile.id],
  )

  const start = useCallback(() => {
    markTourSeen(profile.id)
    setAnswered(true)
    setStep(0)
    // The card scrolls itself into view and takes focus (TourCard).
    if (pathname.replace(/\/+$/, '') !== '/app') navigate('/app')
  }, [navigate, pathname, profile.id])
  const dismiss = useCallback(() => record('tour_dismissed'), [record])
  const finish = useCallback(
    (completed: boolean) => {
      setStep(null)
      record(completed ? 'tour_completed' : 'tour_dismissed')
    },
    [record],
  )

  const value = useMemo<Tour>(() => ({ answered, step, start, dismiss, go: setStep, finish }), [answered, step, start, dismiss, finish])
  return <TourCtx.Provider value={value}>{children}</TourCtx.Provider>
}

/**
 * The tour on Home (UX-03): the open stop's card; otherwise, once per
 * account, a compact invitation (SP-UX-001 r2, in place of the Getting
 * started checklist, which stays under Help): "Take the tour", Start, and an
 * x for Not now. Otherwise nothing.
 */
export function HomeTourEntry() {
  const tour = useTour()
  const launch = useLaunchTour()
  if (!tour) return null
  if (tour.step !== null) return <TourCard step={tour.step} />
  if (tour.answered !== false || !launch) return null
  return (
    <section
      aria-labelledby="tour-offer-title"
      className="my-2.5 grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-2.5 rounded-[18px] border-[1.5px] border-brand-600 bg-card py-2 pl-3 pr-1.5 motion-safe:animate-fade"
      data-testid="home-tour-entry"
      data-state="offer"
    >
      <span className="grid size-9 place-items-center rounded-full bg-sp-secondary-tint text-brand-600" aria-hidden="true">
        <Compass className="size-[18px]" />
      </span>
      <div className="min-w-0">
        <h2 id="tour-offer-title" className="font-display text-body font-extrabold leading-tight text-ink-900">
          Take the tour
        </h2>
        <p className="truncate text-meta text-sp-muted">A one-minute look around.</p>
      </div>
      <button type="button" onClick={launch} className={tourButton('primary')}>
        Start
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

const TOUR_TITLE = 'font-display text-subhead font-extrabold leading-tight tracking-[-0.01em] text-ink-900 outline-none'
const TOUR_TEXT = 'text-body leading-normal text-ink-900'
/** The preview's .btn: a 40px pill, 14px semibold; ghost is the seafoam tint with cobalt text. */
function tourButton(kind: 'primary' | 'ghost') {
  return clsx(
    'min-h-10 rounded-full px-4 py-2 text-sm font-semibold transition-colors duration-150 ease-out',
    kind === 'primary' ? 'bg-brand-600 text-paper hover:bg-brand-500' : 'bg-sp-secondary-tint text-brand-600 hover:bg-sp-secondary/40',
  )
}

function TourFrame({
  label,
  titleId,
  testId,
  state,
  stop,
  children,
  onKeyDown,
  frameRef,
}: {
  label: string
  titleId: string
  testId: string
  state?: string
  stop?: string
  children: ReactNode
  onKeyDown?: (e: KeyboardEvent) => void
  frameRef?: Ref<HTMLElement>
}) {
  return (
    <section
      ref={frameRef}
      aria-labelledby={titleId}
      onKeyDown={onKeyDown}
      className="my-2.5 grid scroll-mt-20 gap-2 rounded-[18px] border-[1.5px] border-brand-600 bg-card p-3.5 motion-safe:animate-fade"
      data-testid={testId}
      data-state={state}
      data-stop={stop}
    >
      <p className="text-caption font-bold uppercase tracking-[0.04em] text-brand-600" data-testid="tour-count">
        {label}
      </p>
      {children}
    </section>
  )
}

/** One stop: the inline card at the top of Home. Not modal. */
function TourCard({ step }: { step: number }) {
  const tour = useTour()!
  const connection = useConnection()
  const figures: TourFigures = { schedule: connection?.schedule, progress: connection?.progress }
  const stop = TOUR_STOPS[step]
  const last = step === TOUR_STOPS.length - 1
  const heading = useRef<HTMLHeadingElement | null>(null)
  const card = useRef<HTMLElement | null>(null)
  // Each new stop takes focus and comes into view, so keyboards and screen readers follow.
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
    const el = card.current
    if (el && typeof el.getBoundingClientRect === 'function') {
      const r = el.getBoundingClientRect()
      if (r.top < 64 || r.bottom > window.innerHeight) el.scrollIntoView?.({ block: 'start', behavior: 'auto' })
    }
  }, [step])
  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault()
      tour.finish(false)
    }
  }
  return (
    <TourFrame label={`Tour · ${step + 1} of ${TOUR_STOPS.length}`} titleId="tour-title" testId="app-tour" stop={stop.key} onKeyDown={onKeyDown} frameRef={card}>
      <h2 ref={heading} id="tour-title" tabIndex={-1} className={TOUR_TITLE}>
        {stop.title}
      </h2>
      <p className={TOUR_TEXT} data-testid="tour-message">
        {stop.body(figures)}
      </p>
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => tour.finish(false)} className={tourButton('ghost')}>
          Finish later
        </button>
        <button type="button" onClick={() => (last ? tour.finish(true) : tour.go(step + 1))} className={tourButton('primary')}>
          {last ? 'Done' : 'Next'}
        </button>
      </div>
    </TourFrame>
  )
}
