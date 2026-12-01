import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import clsx from 'clsx'
import { Wordmark } from '../components/Wordmark'
import { SplitpostLogo } from '../logo/SplitpostLogo'

/**
 * The welcome (SP-UX-001 UX-01, UX-02): five full-screen cobalt cards in the
 * founder's words, shown once per account, right after registration and
 * before setup. Swipe, Back and Next, the arrow keys, a progress bar, Skip and
 * a live region ("Card 2 of 5"); no motion when the member prefers reduced
 * motion. The art is the split geometry drawn in SVG (no image files).
 *
 * Completion is recorded on the account (app_mark_milestone
 * 'welcome_completed', see MemberArea's Gate); this device's record below is
 * only the fallback where the server has no milestones yet. Replaying it from
 * Help (/app/welcome) never touches either record.
 *
 * Nothing here promises income, payouts, reach or ownership.
 */

export type WelcomeCard = { title: string; body: string }

/** The founder's copy, verbatim (UX-02). */
export const WELCOME_CARDS: WelcomeCard[] = [
  {
    title: "Don't just post. Get your split.",
    body: 'Welcome to a social network built around the people who make it valuable. A place where your content, connections and contributions matter.',
  },
  {
    title: "Your audience shouldn't be a lottery.",
    body: "You've worked hard to build your audience. Staying connected with them shouldn't depend on luck. Build relationships you can count on.",
  },
  {
    title: "You're more than a user. You're a partner.",
    body: "Whether you're creating content or supporting someone who does, you're helping build this ecosystem. Your contribution deserves recognition.",
  },
  {
    title: 'Make every connection count.',
    body: 'Find your people. Build your Clique. Create, connect and contribute. Earn Connection Points for eligible activities and track the value you’re creating.',
  },
  {
    title: 'When we grow, we grow together.',
    body: 'Build meaningful connections, grow your influence and unlock opportunities to share in the value you help create. This is your community. This is your Split.',
  },
]

/** The last card's button (UX-02). */
export const WELCOME_DONE = 'Welcome to Splitpost'

const SWIPE_MIN = 48

/**
 * The five cards over the whole screen. `onDone` runs on the last card's
 * button, on Skip and on Escape (a skip is a completion, UX-01). `replay`
 * (from Help) says Close instead of Skip and Done instead of the welcome.
 */
export function WelcomeIntro({ onDone, replay = false }: { onDone: () => void; replay?: boolean }) {
  const [i, setI] = useState(0)
  const [enter, setEnter] = useState<'left' | 'right' | null>(null)
  const root = useRef<HTMLDivElement | null>(null)
  const heading = useRef<HTMLHeadingElement | null>(null)
  const next = useRef<HTMLButtonElement | null>(null)
  const drag = useRef<{ x: number; y: number } | null>(null)
  const last = WELCOME_CARDS.length - 1

  // The first card's heading takes focus, so a screen reader starts with the words.
  useEffect(() => {
    heading.current?.focus()
  }, [])

  function go(to: number) {
    if (to < 0 || to > last || to === i) return
    setEnter(to > i ? 'right' : 'left')
    setI(to)
    // Back is disabled on the first card: keep the keyboard on Next.
    if (to === 0 && document.activeElement?.hasAttribute('data-welcome-back')) next.current?.focus()
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'ArrowRight') go(i + 1)
    else if (e.key === 'ArrowLeft') go(i - 1)
    else if (e.key === 'Escape') onDone()
    else if (e.key === 'Tab') {
      // A dialog over the page: Tab stays inside it.
      const items = Array.from(root.current?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])
      if (items.length === 0) return
      const at = items.indexOf(document.activeElement as HTMLElement)
      items[(at + (e.shiftKey ? -1 : 1) + items.length) % items.length].focus()
    } else return
    e.preventDefault()
  }
  function onPointerDown(e: PointerEvent) {
    if ((e.target as HTMLElement).closest('button, a')) return
    drag.current = { x: e.clientX, y: e.clientY }
  }
  function onPointerUp(e: PointerEvent) {
    const d = drag.current
    drag.current = null
    if (!d) return
    const dx = e.clientX - d.x
    if (Math.abs(dx) < SWIPE_MIN || Math.abs(dx) < Math.abs(e.clientY - d.y) * 1.5) return
    go(i + (dx < 0 ? 1 : -1))
  }

  const card = WELCOME_CARDS[i]
  const anim = enter === 'right' ? 'motion-safe:animate-[face-in-right_240ms_ease-out]' : enter === 'left' ? 'motion-safe:animate-[face-in-left_240ms_ease-out]' : ''
  // The approved preview (direction B, .welcome): cobalt, ivory type, three rows.
  return (
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label={replay ? 'How Splitpost works' : 'Welcome to Splitpost'}
      onKeyDown={onKeyDown}
      className="fixed inset-0 z-[60] grid grid-rows-[auto_minmax(0,1fr)_auto] overflow-y-auto overflow-x-hidden bg-brand-600 text-paper"
      data-testid="welcome"
      data-card={i + 1}
    >
      <div className="flex items-center justify-between px-5 pt-[max(18px,env(safe-area-inset-top))]">
        <Wordmark size="sm" tone="ivory" />
        <button type="button" onClick={onDone} className="min-h-10 min-w-10 rounded-lg p-2 text-body font-semibold opacity-85 transition-opacity duration-150 ease-out hover:opacity-100 focus-visible:outline-paper">
          {replay ? 'Close' : 'Skip'}
        </button>
      </div>

      <div className="grid min-h-0 content-center" onPointerDown={onPointerDown} onPointerUp={onPointerUp} style={{ touchAction: 'pan-y' }}>
        <section
          key={i}
          aria-roledescription="slide"
          aria-label={`Card ${i + 1} of ${WELCOME_CARDS.length}`}
          className={clsx('grid content-center gap-[18px] px-7 py-2.5 desk:justify-items-center desk:text-center', anim)}
        >
          <div className="grid h-[210px] place-items-center">
            <CardArt index={i} />
          </div>
          <h1 ref={heading} tabIndex={-1} className="my-7 font-display text-display font-extrabold leading-[1.02] tracking-[-0.01em] text-balance outline-none" data-testid="welcome-title">
            {card.title}
          </h1>
          <p className="max-w-[34ch] text-base leading-[1.55] opacity-92 desk:mx-auto">{card.body}</p>
        </section>
      </div>

      <div className="grid gap-3.5 px-6 pb-[max(26px,env(safe-area-inset-bottom))] desk:mx-auto desk:w-[520px] desk:px-0">
        <div className="flex gap-1.5" aria-hidden="true" data-testid="welcome-progress">
          {WELCOME_CARDS.map((_, k) => (
            <span key={k} className={clsx('h-1 flex-1 rounded-[4px] transition-colors duration-200 ease-out', k <= i ? 'bg-sp-accent' : 'bg-paper/25')} />
          ))}
        </div>
        <p className="sr-only" aria-live="polite" data-testid="welcome-live">
          Card {i + 1} of {WELCOME_CARDS.length}
        </p>
        <div className="flex gap-2.5">
          <button
            type="button"
            data-welcome-back=""
            onClick={() => go(i - 1)}
            disabled={i === 0}
            className="min-h-[50px] flex-1 rounded-full px-4 text-base font-semibold shadow-[inset_0_0_0_1.5px_rgb(250_247_241/0.45)] transition-colors duration-150 ease-out hover:bg-paper/10 disabled:hover:bg-transparent focus-visible:outline-paper"
          >
            Back
          </button>
          <button
            ref={next}
            type="button"
            onClick={() => (i === last ? onDone() : go(i + 1))}
            className="min-h-[50px] flex-1 rounded-full bg-paper px-4 text-base font-semibold text-brand-600 transition-colors duration-150 ease-out hover:bg-white focus-visible:outline-paper"
          >
            {i === last ? (replay ? 'Done' : WELCOME_DONE) : 'Next'}
          </button>
        </div>
      </div>
    </div>
  )
}

/**
 * The split geometry of the approved preview, one drawing per card
 * (decorative: the words carry the meaning). Seafoam for relationships,
 * apricot for the split, ivory lines.
 */
function CardArt({ index }: { index: number }) {
  const ivory = 'var(--color-paper)'
  const seafoam = 'var(--color-sp-secondary)'
  const apricot = 'var(--color-sp-accent)'
  if (index === 0) return <SplitpostLogo className="size-[113px]" />
  let art: ReactNode
  if (index === 1) {
    const nodes = [0, 60, 120, 180, 240, 300].map((d) => {
      const r = (d * Math.PI) / 180
      return [170 + Math.cos(r) * 78, 100 + Math.sin(r) * 62] as const
    })
    art = (
      <g fill="none" stroke={ivory} strokeWidth="4" strokeLinecap="round">
        <circle cx="170" cy="100" r="22" fill={apricot} stroke="none" />
        {nodes.map(([x, y]) => (
          <g key={`${x}-${y}`}>
            <line x1="170" y1="100" x2={x} y2={y} />
            <circle cx={x} cy={y} r="13" fill={seafoam} stroke="none" />
          </g>
        ))}
      </g>
    )
  } else if (index === 2) {
    art = (
      <g>
        <rect x="70" y="50" width="100" height="100" rx="20" fill={seafoam} />
        <rect x="170" y="50" width="100" height="100" rx="20" fill={apricot} />
        <rect x="60" y="96" width="220" height="8" fill={ivory} transform="rotate(-14 170 100)" />
      </g>
    )
  } else if (index === 3) {
    art = (
      <g>
        {[0, 1, 2, 3, 4].map((k) => (
          <circle key={k} cx={90 + k * 40} cy={100 + (k % 2 ? -18 : 18)} r={16 + (k === 2 ? 10 : 0)} fill={k === 2 ? apricot : seafoam} />
        ))}
        <path d="M90 118 130 82 170 118 210 82 250 118" fill="none" stroke={ivory} strokeWidth="4" strokeLinecap="round" />
      </g>
    )
  } else {
    art = (
      <g>
        <path d="M100 160 V110 M140 160 V90 M180 160 V70 M220 160 V50" stroke={apricot} strokeWidth="22" strokeLinecap="round" />
        <path d="M80 120 240 60" stroke={ivory} strokeWidth="5" strokeLinecap="round" />
      </g>
    )
  }
  return (
    <svg viewBox="0 0 340 200" className="h-full w-full max-w-[320px]" aria-hidden="true">
      {art}
    </svg>
  )
}

const seenKey = (id: string) => `splitpost.welcome.${id}`

/** This device's record of the welcome (the fallback where the account has no milestones yet). */
export function welcomeSeen(id: string) {
  try {
    return window.localStorage.getItem(seenKey(id)) === 'seen'
  } catch {
    // No storage and no account record: not shown at every visit.
    return true
  }
}
export function markWelcomeSeen(id: string) {
  try {
    window.localStorage.setItem(seenKey(id), 'seen')
  } catch {
    // Without storage the account's record still holds.
  }
}
