import clsx from 'clsx'
import { createContext, useContext, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { buttonClass } from '../components/ui'
import type { Me, PointsScheduleItem } from './api'
import { useAppApi } from './AppApiContext'
import { useLoad } from './components'
import { earning, fmt, useConnection } from './connection'
import { useLaunchTour } from './tour'

/**
 * The Cobalt Signature app shell (SP-UX-001 A2), shared by the layout in
 * MemberArea.tsx. Every value here is the approved preview's
 * (splitpost-design-preview.html, .screen[data-dir="b"] and its
 * `@container app (min-width: 900px)` rules): phones get the cobalt header
 * band and the floating bar; from 900px the band runs full width over a
 * full-bleed grid of 232px rail, content and 300px context rail.
 */

/** The desktop grid (the preview's .app from 900px). */
export const DESK_GRID = 'desk:grid desk:grid-cols-[232px_minmax(0,1fr)_300px]'

/** A left-rail destination (.rail button): the seafoam tint, cobalt and bold when current. */
export function railItemClass(active: boolean) {
  return clsx(
    'flex items-center gap-3 rounded-xl px-3 py-2.5 text-left text-body leading-[1.5] transition-colors duration-150 ease-out [&_svg]:size-5.5 [&_svg]:shrink-0',
    active ? 'bg-sp-secondary-tint font-bold text-brand-600' : 'font-[550] text-ink-900 hover:bg-ink-50',
  )
}

/** A destination in the floating bar (.nav button): icon over label; cobalt on #EEF2FB when current. */
export function barItemClass(active: boolean) {
  return clsx(
    'relative grid min-h-12 content-center justify-items-center gap-[3px] rounded-[14px] px-0.5 py-1.5 text-micro font-semibold leading-[1.5] transition-colors duration-150 ease-out [&_svg]:size-5.5',
    active ? 'bg-brand-50 text-brand-600' : 'text-muted hover:text-ink-900',
  )
}

// ---------------------------------------------------------------------------
// The preview's icons, path for path (24px grid, stroke 2).

const svg = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, 'aria-hidden': true } as const

export const NavIcons = {
  home: () => (
    <svg {...svg} strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />
    </svg>
  ),
  discover: () => (
    <svg {...svg} strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <path d="m15.5 8.5-2 5-5 2 2-5z" />
    </svg>
  ),
  create: () => (
    <svg {...svg} strokeLinecap="round">
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <path d="M12 8v8M8 12h8" />
    </svg>
  ),
  split: () => (
    <svg {...svg} strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="4" width="16" height="16" rx="4" />
      <path d="m4 13 16-4" />
    </svg>
  ),
  profile: () => (
    <svg {...svg} strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </svg>
  ),
  plus: () => (
    <svg {...svg} strokeLinecap="round">
      <path d="M12 5v14M5 12h14" />
    </svg>
  ),
  // SP-UX-001 r2, the header's utilities: a bar chart (Insights) and a gear (Settings), the familiar symbols.
  insights: () => (
    <svg {...svg} strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 20h16" />
      <path d="M7 16v-5M12 16V6M17 16v-8" />
    </svg>
  ),
  settings: () => (
    <svg {...svg} strokeLinecap="round" strokeLinejoin="round">
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  ),
}

// ---------------------------------------------------------------------------
// The right context rail (desktop). Pages put what belongs beside them into
// it with <ContextRailPortal>; under that, the preview's two side cards.

const RailSlot = createContext<HTMLElement | null>(null)
export const ContextRailProvider = RailSlot.Provider

/** Renders its children into the right context rail on desktop; nothing on phones. */
export function ContextRailPortal({ children }: { children: ReactNode }) {
  const slot = useContext(RailSlot)
  return slot ? createPortal(children, slot) : null
}

/** The preview's .side-card: white, a hairline, radius 16, padding 14, an 8px gap. */
export const sideCardClass = 'grid gap-2 rounded-2xl border border-hairline bg-card p-3.5'

export function SideCard({ title, children, testId }: { title: string; children: ReactNode; testId?: string }) {
  return (
    <section className={sideCardClass} data-testid={testId}>
      {/* Not a heading: the rail is beside the page, not part of its outline. */}
      <p className="font-display text-body font-extrabold leading-[1.5] tracking-[-0.01em] text-ink-900">{title}</p>
      {children}
    </section>
  )
}

const sideText = 'm-0 text-meta leading-[1.5] text-muted'

export function ContextRail({ slotRef }: { slotRef: (el: HTMLDivElement | null) => void }) {
  return (
    <aside
      aria-label="Context"
      data-testid="context-rail"
      className="hidden desk:sticky desk:top-16 desk:grid desk:h-[calc(100dvh-4rem)] desk:content-start desk:gap-3.5 desk:self-start desk:overflow-y-auto desk:border-l desk:border-hairline desk:p-4"
    >
      <div ref={slotRef} data-testid="context-rail-slot" className="grid gap-3.5 empty:hidden" />
      <CliqueCard />
      <PointsCard />
    </aside>
  )
}

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
const times = (m: number) => (m < WORDS.length ? WORDS[m] : fmt(m))

/** Your Clique: how many creators are in it and the Clique multiplier, both from the server; no numbers without them. */
function CliqueCard() {
  const api = useAppApi()
  const me = useLoad<Me | null>(() => api.me().catch(() => null), [api])
  const progress = useConnection()?.progress
  const m = progress?.cliqueMultiplier ?? 0
  const hours = progress?.cliqueMinAgeHours
  // The server's wait (clique_min_age_hours); otherwise the published Rules' 24 hours (Rewards Rules 1.1).
  const wait = `once they've been in your Clique for ${fmt(hours && hours > 0 ? hours : 24)} hours`
  const n = me.data?.cliqueCount
  const count = n === undefined ? '' : n === 0 ? 'No creators yet. ' : `${fmt(n)} ${n === 1 ? 'creator' : 'creators'}. `
  return (
    <SideCard title="Your Clique" testId="side-clique">
      <p className={sideText}>
        {m > 1
          ? `${count}Interactions with ${n === 0 ? 'creators you add' : 'them'} count ${times(m)} times ${wait}.`
          : `${count}The creators you support most, in one place.`}
      </p>
    </SideCard>
  )
}

/** The schedule in one line, from the server: "Save 2 · Meaningful comment 3 · …". */
export function pointsSummary(schedule: PointsScheduleItem[]): string {
  const items = earning(schedule)
  const line = items.map((s) => `${s.label} ${fmt(s.general)}`).join(' · ')
  const free = !items.some((s) => s.action === 'like' || s.action === 'post')
  return line ? `${line}.${free ? ' Likes and posting earn nothing.' : ''}` : ''
}

/** How points work: the points summary from the server's schedule, and the tour again. Hidden where points aren't on. */
function PointsCard() {
  const ctx = useConnection()
  const launch = useLaunchTour()
  const summary = ctx?.schedule ? pointsSummary(ctx.schedule) : ''
  if (!summary) return null
  return (
    <SideCard title="How points work" testId="side-points">
      <p className={sideText}>{summary}</p>
      {launch && (
        <button type="button" onClick={launch} className={clsx(buttonClass('tint'), 'w-full')} data-testid="side-tour">
          Take the tour again
        </button>
      )}
    </SideCard>
  )
}
