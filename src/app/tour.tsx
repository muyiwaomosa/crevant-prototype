import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Compass } from 'lucide-react'
import { buttonClass } from '../components/ui'
import { useMyProfile } from './AppApiContext'

/**
 * The app tour (Nov 28; UX-004-07): an optional, skippable, replayable walk
 * through Splitpost's five principles (Discover, Connect, Create, Contribute
 * and Earn), each explaining its value and spotlighting the navigation item
 * where it happens. It only points at what is there: it never navigates,
 * changes anything or blocks the app. Always reachable from Home (offered,
 * then a compact "Take the tour" that stays after dismissal) and from Profile,
 * Help & getting started. Whether it was seen is remembered on this device
 * only (approved for the MVP); seeing it never brings back a mandatory step.
 */

export type TourStopDef = {
  key: string
  /** The navigation item to spotlight (data-tour in the navigation). */
  spot: string
  title: string
  /** The founder-approved core message, verbatim. */
  message: string
  /** One plain, accurate sentence on the value of this principle. */
  detail: string
  /** Earn only: how members work toward earning a split, in order. */
  how?: string[]
}

export const TOUR_STOPS: TourStopDef[] = [
  {
    key: 'discover',
    spot: 'discover',
    title: 'Discover',
    message: 'Find valuable content and people who share your interests.',
    detail: 'Search, or browse For you, People and Topics; nobody is added to your feed for you.',
  },
  {
    key: 'connect',
    spot: 'home',
    title: 'Connect',
    message: 'Build meaningful relationships through following and your Clique.',
    detail: 'Home shows posts from the people you follow, newest first, and you choose who joins your Clique, whose posts come first.',
  },
  {
    key: 'create',
    spot: 'create',
    title: 'Create',
    message: 'Share your knowledge, creativity and experiences.',
    detail: 'Posting is optional, and each post goes into your followers’ Home feeds.',
  },
  {
    key: 'contribute',
    spot: 'home',
    title: 'Contribute',
    message: 'Help others grow through meaningful engagement, sharing and genuine referrals.',
    detail: 'Thoughtful comments, saves, reposts and shares on posts are recognized with Connection Points, and your personal invitation link is in My Split.',
  },
  {
    key: 'earn',
    spot: 'split',
    title: 'Earn',
    message: 'Understand how eligible contributions, qualification, review and rewards allocation work together.',
    detail: 'My Split shows each step, and every pilot amount is simulated: nothing is paid.',
    how: [
      'Your eligible contributions earn Connection Points, which add up to your Connection Score.',
      'Supporters qualify when their score reaches the target shown in My Split; creators qualify through their creator goals.',
      'A Splitpost review checks your eligibility.',
      'Once it is approved, your locked simulated amounts unlock.',
    ],
  },
]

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
    // Offered again next time at worst.
  }
}

type Tour = { start: () => void; seen: boolean; dismiss: () => void }
const TourCtx = createContext<Tour | null>(null)

/** The tour's controls, or null outside the members area. */
export function useTour() {
  return useContext(TourCtx)
}

export function TourProvider({ children }: { children: ReactNode }) {
  const { profile } = useMyProfile()
  const [step, setStep] = useState<number | null>(null)
  const [seen, setSeen] = useState(() => tourSeen(profile.id))
  const dismiss = useCallback(() => {
    markTourSeen(profile.id)
    setSeen(true)
  }, [profile.id])
  const start = useCallback(() => {
    dismiss()
    setStep(0)
  }, [dismiss])
  const finish = useCallback(() => {
    dismiss()
    setStep(null)
  }, [dismiss])
  return (
    <TourCtx.Provider value={{ start, seen, dismiss }}>
      {children}
      {step !== null && <TourStop step={step} onStep={setStep} onFinish={finish} />}
    </TourCtx.Provider>
  )
}

/**
 * The tour's entry on Home (UX-004-07). Until the tour has been seen it is a
 * short offer with "Not now"; after that, or after "Not now", it stays as one
 * compact "Take the tour" button, so the tour is never lost and never
 * mandatory.
 */
export function HomeTourEntry() {
  const tour = useTour()
  if (!tour) return null
  if (!tour.seen)
    return (
      <div className="mb-4 rounded-2xl bg-brand-50 px-4 py-3 text-[13.5px] text-brand-900" data-testid="home-tour-entry" data-state="offer">
        <p>
          <strong className="font-semibold">New here?</strong> A one-minute tour of how Splitpost works: Discover, Connect, Create, Contribute and Earn.
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" onClick={tour.start} className={buttonClass('primary', 'sm')}>
            <Compass className="h-4 w-4" aria-hidden="true" /> Take the tour
          </button>
          <button type="button" onClick={tour.dismiss} className={buttonClass('ghost', 'sm')}>
            Not now
          </button>
        </div>
      </div>
    )
  return (
    <div className="-mt-2 mb-2 flex justify-end" data-testid="home-tour-entry" data-state="compact">
      <button
        type="button"
        onClick={tour.start}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold text-brand-700 hover:bg-brand-50"
      >
        <Compass className="h-4 w-4" aria-hidden="true" /> Take the tour
      </button>
    </div>
  )
}

/** The visible navigation item for a stop (the phone tab bar or the sidebar, whichever is shown). */
function target(key: string): DOMRect | null {
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(`[data-tour="${key}"]`))) {
    const r = el.getBoundingClientRect()
    if (r.width > 0 && r.height > 0) return r
  }
  return null
}

function TourStop({ step, onStep, onFinish }: { step: number; onStep: (n: number) => void; onFinish: () => void }) {
  const stop = TOUR_STOPS[step]
  const last = step === TOUR_STOPS.length - 1
  const [rect, setRect] = useState<DOMRect | null>(null)
  const next = useRef<HTMLButtonElement | null>(null)
  const dialog = useRef<HTMLDivElement | null>(null)
  const returnTo = useRef<Element | null>(null)
  useLayoutEffect(() => {
    const measure = () => setRect(target(stop.spot))
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [stop.spot])
  useEffect(() => {
    if (!returnTo.current) returnTo.current = document.activeElement
    next.current?.focus()
  }, [step])
  useEffect(() => {
    const prev = returnTo
    return () => {
      if (prev.current instanceof HTMLElement) prev.current.focus()
    }
  }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onFinish()
      // Keep keyboard focus inside the tour card while it is open.
      if (e.key === 'Tab' && dialog.current) {
        const items = Array.from(dialog.current.querySelectorAll<HTMLElement>('button'))
        if (items.length === 0) return
        const i = items.indexOf(document.activeElement as HTMLElement)
        e.preventDefault()
        items[(i + (e.shiftKey ? -1 : 1) + items.length) % items.length].focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onFinish])
  const pad = 4
  // Below the middle of the screen (the phone tab bar): the card sits above it. Otherwise (the sidebar): beside it.
  const below = rect ? rect.top > window.innerHeight / 2 : false
  const cardStyle: React.CSSProperties = !rect
    ? { left: 16, right: 16, bottom: 96 }
    : below
      ? { left: 16, right: 16, bottom: window.innerHeight - rect.top + 16 }
      : { left: rect.right + 16, top: Math.max(16, Math.min(rect.top - 16, window.innerHeight - (stop.how ? 460 : 300))), width: 360 }
  return (
    <div className="fixed inset-0 z-[60]" data-testid="app-tour">
      {rect ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute rounded-2xl ring-[3px] ring-white"
          style={{ left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2, boxShadow: '0 0 0 9999px rgb(15 20 30 / 0.62)' }}
        />
      ) : (
        <div aria-hidden="true" className="absolute inset-0 bg-[rgb(15_20_30/0.62)]" />
      )}
      <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-body" className="absolute max-h-[calc(100dvh-120px)] max-w-md overflow-y-auto rounded-[22px] bg-white p-5 shadow-xl" style={cardStyle} data-stop={stop.key}>
        <p className="text-[12px] font-bold uppercase tracking-wide text-brand-700">
          {step + 1} of {TOUR_STOPS.length}
        </p>
        <h2 id="tour-title" className="mt-1 font-display text-[20px] font-extrabold text-ink-900">
          {stop.title}
        </h2>
        <div id="tour-body">
          <p className="mt-1 text-[15.5px] font-semibold leading-snug text-ink-900" data-testid="tour-message">
            {stop.message}
          </p>
          <p className="mt-1.5 text-[14px] leading-relaxed text-ink-700">{stop.detail}</p>
          {stop.how && (
            <ol className="mt-3 space-y-1.5 text-[14px] leading-snug text-ink-800" data-testid="tour-earn-steps">
              {stop.how.map((h, i) => (
                <li key={h} className="flex gap-2.5">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand-50 text-[12px] font-bold text-brand-800" aria-hidden="true">
                    {i + 1}
                  </span>
                  <span>{h}</span>
                </li>
              ))}
            </ol>
          )}
          {last && <p className="mt-3 text-[12.5px] text-ink-600">Take this tour again any time from Home, or from Profile, Help &amp; getting started.</p>}
        </div>
        <div className="mt-4 flex items-center justify-between gap-2">
          <button type="button" onClick={onFinish} className="text-[14px] font-semibold text-ink-600 hover:text-ink-900">
            Skip tour
          </button>
          <div className="flex gap-2">
            {step > 0 && (
              <button type="button" onClick={() => onStep(step - 1)} className={buttonClass('secondary', 'sm')}>
                Back
              </button>
            )}
            <button ref={next} type="button" onClick={() => (last ? onFinish() : onStep(step + 1))} className={buttonClass('primary', 'sm')}>
              {last ? 'Done' : 'Next'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
