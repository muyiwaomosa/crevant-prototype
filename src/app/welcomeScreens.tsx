import clsx from 'clsx'
import { authV8On, useAuthV8Dark } from '../public/auth/authV8'
import { AuthV8Collage, AuthV8Wordmark } from '../public/auth/AuthV8Frame'
import '../public/auth/authV8.css'
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'

/**
 * The four welcome screens (founder-approved onboarding correction): shown
 * once, to new members only, straight after the confirmation link and before
 * the name step. "New" is decided as first run always has: the profile has no
 * name yet, or its details are not marked onboarded (MemberArea.tsx). Which
 * screen the member is on is remembered on this device per member, like the
 * other first-run tips, so an interrupted member resumes where they left off;
 * "Let's get started" marks them seen and they never come back.
 *
 * The wording and the illustrations are locked: do not edit them.
 */

export const WELCOME_SCREEN_COUNT = 4

// Not splitpost.welcome.<id>: an earlier welcome used that key.
const welcomeKey = (memberId: string) => `splitpost.welcome-screens.${memberId}`

/** The screen to resume on (0 to 3), or 'done' once "Let's get started" was pressed. */
export function welcomeProgress(memberId: string): number | 'done' {
  try {
    const v = window.localStorage.getItem(welcomeKey(memberId))
    if (v === 'done') return 'done'
    const n = Number(v)
    return Number.isInteger(n) && n >= 0 && n < WELCOME_SCREEN_COUNT ? n : 0
  } catch {
    return 0
  }
}

function saveWelcomeProgress(memberId: string, v: number | 'done') {
  try {
    window.localStorage.setItem(welcomeKey(memberId), String(v))
  } catch {
    // Without storage the screens can show again on a later visit, until first run is finished.
  }
}

// ---------------------------------------------------------------------------
// The illustrations (locked geometry).

export function WelcomeIllustration1() {
  return (
    <svg viewBox="0 0 240 125" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" data-testid="welcome-illustration-1">
      <rect x="86" y="20" width="68" height="82" rx="15" fill="none" stroke="#FAF7F1" strokeWidth="2" />
      <path d="M95 34 L145 34 L145 52 L95 65Z" fill="#FAF7F1" />
      <path d="M95 74 L145 61 L145 88 L95 88Z" fill="#A8D9CF" />
      <path d="M78 75 L162 53" stroke="#F6B888" strokeWidth="4" strokeLinecap="round" />
    </svg>
  )
}

export function WelcomeIllustration2() {
  return (
    <svg viewBox="0 0 240 125" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" data-testid="welcome-illustration-2">
      <circle cx="45" cy="62" r="25" fill="#A8D9CF" />
      <circle cx="45" cy="55" r="8" fill="#2447A6" />
      <path d="M31 76 Q45 56 59 76" fill="#2447A6" />
      <circle cx="195" cy="62" r="25" fill="#A8D9CF" />
      <circle cx="195" cy="55" r="8" fill="#2447A6" />
      <path d="M181 76 Q195 56 209 76" fill="#2447A6" />
      <path d="M72 62 H168" stroke="#FAF7F1" strokeWidth="2" strokeDasharray="5 5" />
      <circle cx="120" cy="62" r="29" fill="#FAF7F1" />
      <path d="M120 78 C85 56 110 38 120 54 C130 38 155 56 120 78" fill="#2447A6" />
    </svg>
  )
}

export function WelcomeIllustration3() {
  return (
    <svg viewBox="0 0 240 125" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" data-testid="welcome-illustration-3">
      <path d="M35 107 H205" stroke="#7188C5" strokeWidth="1" />
      <rect x="53" y="82" width="23" height="25" rx="5" fill="#A8D9CF" />
      <rect x="90" y="64" width="23" height="43" rx="5" fill="#A8D9CF" />
      <rect x="127" y="45" width="23" height="62" rx="5" fill="#A8D9CF" />
      <rect x="164" y="26" width="23" height="81" rx="5" fill="#F6B888" />
      <path d="M48 69 L90 52 L125 44 L181 26" stroke="#FAF7F1" strokeWidth="3" fill="none" strokeLinecap="round" />
    </svg>
  )
}

export function WelcomeIllustration4() {
  return (
    <svg viewBox="0 0 240 125" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" data-testid="welcome-illustration-4">
      <circle cx="120" cy="62" r="45" fill="#FAF7F1" />
      <path d="M120 17 A45 45 0 0 1 146.45 98.4 L120 62Z" fill="#F6B888" />
      <path d="M146.45 98.4 A45 45 0 0 1 77.2 75.9 L120 62Z" fill="#A8D9CF" />
      <circle cx="120" cy="62" r="21" fill="#2447A6" />
    </svg>
  )
}

// ---------------------------------------------------------------------------
// The screens.

type Screen = { eyebrow: string; headline: string; illustration: ReactNode; body: ReactNode }

const bodyClass = 'font-sp-body text-base leading-relaxed text-sp-bg sm:text-lg'
const closingClass = 'font-sp-body text-base font-semibold leading-relaxed text-sp-secondary sm:text-lg'

const SCREENS: Screen[] = [
  {
    eyebrow: 'WELCOME TO SPLITPOST',
    headline: 'You deserve a split.',
    illustration: <WelcomeIllustration1 />,
    body: (
      <>
        <p className={bodyClass}>You create. You watch. You connect. You support.</p>
        <p className={bodyClass}>You help make social media successful. Why shouldn't you get a split of that success?</p>
        <p className={closingClass}>Welcome to Splitpost.</p>
      </>
    ),
  },
  {
    eyebrow: 'BUILT DIFFERENTLY',
    headline: 'Built on connections. Not algorithms.',
    illustration: <WelcomeIllustration2 />,
    body: (
      <>
        <p className={bodyClass}>Creators shouldn't have to hope their followers see their posts.</p>
        <p className={bodyClass}>And you shouldn't have to scroll endlessly to find the people and content you care about.</p>
        <p className={closingClass}>Real connections. Real value.</p>
      </>
    ),
  },
  {
    eyebrow: 'GROW TOGETHER',
    headline: 'We grow together. We split together.',
    illustration: <WelcomeIllustration3 />,
    body: (
      <>
        <p className={bodyClass}>Creators deserve to earn a living doing what they love.</p>
        <p className={bodyClass}>Fans deserve a split for helping them succeed.</p>
        <p className={closingClass}>When we create value together, we split that value together.</p>
      </>
    ),
  },
  {
    eyebrow: "THAT'S SPLITPOST",
    headline: "Don't just post. Get your split.",
    illustration: <WelcomeIllustration4 />,
    body: (
      <>
        <dl className="space-y-3">
          <div>
            <dt className="font-sp-display text-xl font-bold text-sp-secondary">Post.</dt>
            <dd className={bodyClass}>The content that brings us together.</dd>
          </div>
          <div>
            <dt className="font-sp-display text-xl font-bold text-sp-accent">Split.</dt>
            <dd className={bodyClass}>The value we earn together.</dd>
          </div>
        </dl>
        <p className={closingClass}>Discover what matters. Stay connected. Get rewarded.</p>
        <p className="font-sp-body text-sm leading-relaxed text-sp-bg" data-testid="welcome-disclosure">
          During early access, rewards are simulated and have no cash value.
        </p>
      </>
    ),
  },
]

/** A horizontal swipe of at least this many pixels moves one screen. */
const SWIPE_DISTANCE = 48

function prefersReducedMotion() {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

/**
 * The four full-screen welcome screens: swipe, Next and Back, or the Left and
 * Right arrow keys. Each screen is announced ("Screen 2 of 4"). With reduced
 * motion the screens change without sliding.
 */
export function WelcomeScreens({ memberId, onDone, replay = false }: { memberId?: string; onDone: () => void; replay?: boolean }) {
  const [index, setIndex] = useState(() => {
    if (replay || !memberId) return 0
    const p = welcomeProgress(memberId)
    return p === 'done' ? WELCOME_SCREEN_COUNT - 1 : p
  })
  const [drag, setDrag] = useState(0)
  const start = useRef<{ x: number; y: number; id: number } | null>(null)
  const regionRef = useRef<HTMLElement>(null)
  const [still] = useState(prefersReducedMotion)
  const last = index === WELCOME_SCREEN_COUNT - 1
  const [look] = useState(() => (authV8On() ? 'v8' : undefined))
  const dark = useAuthV8Dark()

  const go = useCallback(
    (next: number) => {
      const n = Math.max(0, Math.min(WELCOME_SCREEN_COUNT - 1, next))
      setIndex(n)
      if (!replay && memberId) saveWelcomeProgress(memberId, n)
    },
    [memberId, replay],
  )
  const ctaRef = useRef<HTMLButtonElement>(null)
  // Focus the region, so the arrow keys work at once and screen readers start here.
  useEffect(() => {
    regionRef.current?.focus()
  }, [])
  // Back leaves the first screen and Next the last: the keyboard moves on instead of being lost.
  useEffect(() => {
    const region = regionRef.current
    if (!region || region.contains(document.activeElement)) return
    // Without scrolling: the screen opens at its top (the eyebrow), even when the button is below the fold.
    if (index === WELCOME_SCREEN_COUNT - 1) ctaRef.current?.focus({ preventScroll: true })
    else region.focus()
  }, [index])

  function finish() {
    if (!replay && memberId) saveWelcomeProgress(memberId, 'done')
    onDone()
  }
  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'ArrowRight') {
      e.preventDefault()
      go(index + 1)
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault()
      go(index - 1)
    }
  }
  function onPointerDown(e: PointerEvent) {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId }
  }
  function onPointerMove(e: PointerEvent) {
    const s = start.current
    if (!s || s.id !== e.pointerId) return
    const dx = e.clientX - s.x
    // A mostly vertical move is a scroll, not a swipe.
    if (Math.abs(dx) > Math.abs(e.clientY - s.y)) setDrag(still ? 0 : dx)
  }
  function onPointerEnd(e: PointerEvent) {
    const s = start.current
    start.current = null
    setDrag(0)
    if (!s || s.id !== e.pointerId) return
    const dx = e.clientX - s.x
    if (Math.abs(dx) < SWIPE_DISTANCE || Math.abs(dx) < Math.abs(e.clientY - s.y)) return
    go(dx < 0 ? index + 1 : index - 1)
  }

  const controlClass =
    'inline-flex min-h-11 min-w-[5.5rem] items-center justify-center rounded-full px-4 font-sp-body text-sm font-semibold text-sp-bg ring-1 ring-sp-bg/60 hover:ring-sp-bg focus:outline-none focus-visible:ring-2 focus-visible:ring-sp-secondary'

  const screens = (
    <section
      ref={regionRef}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      aria-roledescription="carousel"
      aria-label="Welcome to Splitpost"
      data-testid="welcome-screens"
      data-screen={index + 1}
      data-first-run={replay ? undefined : 'true'}
      // v8.3 (authV8.ts): the v8 navy ground, each illustration on a colour block, Archivo capitals. Same words, same art.
      data-look={look}
      data-skin={look ? (dark ? 'dark' : 'light') : undefined}
      data-auth-v8={look ? '' : undefined}
      className="fixed inset-0 z-[60] flex h-dvh flex-col overflow-hidden bg-sp-primary text-sp-bg outline-none"
    >
      {replay && (
        <div className="flex shrink-0 justify-end px-4 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <button type="button" onClick={onDone} className={controlClass}>
            Close
          </button>
        </div>
      )}
      {/* v8.3: the concept board's Welcome: the photo collage and the logo above the screens (decorative; the same on all four). */}
      {look && (
        <div className="welcome-v8-top shrink-0">
          <AuthV8Collage variant="hero" />
          <AuthV8Wordmark />
        </div>
      )}
      <div
        className="relative min-h-0 flex-1 touch-pan-y overflow-hidden"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onPointerLeave={onPointerEnd}
      >
        <div
          className={clsx('flex h-full', !still && drag === 0 && 'transition-transform duration-300 ease-out motion-reduce:transition-none')}
          style={{ transform: `translateX(calc(${-index * 100}% + ${drag}px))` }}
          data-testid="welcome-track"
        >
          {SCREENS.map((s, i) => {
            const current = i === index
            return (
              <div
                key={s.eyebrow}
                role="group"
                aria-roledescription="slide"
                aria-label={`Screen ${i + 1} of ${WELCOME_SCREEN_COUNT}`}
                aria-hidden={!current}
                inert={!current}
                className="h-full w-full shrink-0 overflow-y-auto overscroll-contain"
                data-testid={`welcome-screen-${i + 1}`}
              >
                <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col justify-center px-6 py-8 sm:px-10">
                  <p className="welcome-eyebrow text-center font-sp-body text-xs font-semibold uppercase tracking-[0.18em] text-sp-secondary sm:text-sm">{s.eyebrow}</p>
                  <div className="welcome-art mx-auto mt-5 w-full max-w-[15rem] sm:mt-6 sm:max-w-[17rem] [&>svg]:block [&>svg]:h-auto [&>svg]:w-full">{s.illustration}</div>
                  <h1 className="welcome-headline mt-5 text-center font-sp-display text-[clamp(1.875rem,8vw,2.75rem)] font-bold leading-[1.08] tracking-tight text-sp-bg sm:mt-6">
                    {s.headline}
                  </h1>
                  <div className="mx-auto mt-5 max-w-md space-y-4 text-center sm:mt-6">{s.body}</div>
                  {i === WELCOME_SCREEN_COUNT - 1 && (
                    <div className="mt-6 flex justify-center">
                      <button
                        ref={ctaRef}
                        type="button"
                        onClick={finish}
                        className="inline-flex min-h-12 w-full max-w-xs items-center justify-center rounded-full bg-sp-bg px-6 font-sp-body text-base font-bold text-sp-primary hover:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-sp-secondary focus-visible:ring-offset-2 focus-visible:ring-offset-sp-primary"
                      >
                        Let's get started
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>
      <p className="sr-only" aria-live="polite" data-testid="welcome-announcement">
        Screen {index + 1} of {WELCOME_SCREEN_COUNT}
      </p>
      <div className="mx-auto grid w-full max-w-xl shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3 px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3">
        <div>
          {index > 0 && (
            <button type="button" onClick={() => go(index - 1)} className={controlClass}>
              Back
            </button>
          )}
        </div>
        <ol className="flex items-center gap-2.5" aria-label="Welcome screens" data-testid="welcome-dots">
          {SCREENS.map((s, i) => (
            <li
              key={s.eyebrow}
              aria-current={i === index ? 'step' : undefined}
              className={clsx('h-2 w-2 rounded-full', i === index ? 'bg-sp-bg' : 'bg-sp-pagination')}
            >
              <span className="sr-only">Screen {i + 1}</span>
            </li>
          ))}
        </ol>
        <div className="flex justify-end">
          {!last && (
            <button type="button" onClick={() => go(index + 1)} className={controlClass}>
              Next
            </button>
          )}
        </div>
      </div>
    </section>
  )
  // From Help, over the app: a dialog. First run: the page.
  return replay ? (
    <div role="dialog" aria-modal="true" aria-label="How Splitpost works" data-testid="welcome-replay">
      {screens}
    </div>
  ) : (
    <main id="main">{screens}</main>
  )
}

/** Shows the welcome screens first if this member hasn't finished them on this device. */
export function WelcomeGate({ memberId, children }: { memberId: string; children: ReactNode }) {
  const [seen, setSeen] = useState(() => welcomeProgress(memberId) === 'done')
  if (!seen) return <WelcomeScreens memberId={memberId} onDone={() => setSeen(true)} />
  return <>{children}</>
}
