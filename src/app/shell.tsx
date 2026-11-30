import clsx from 'clsx'
import { createContext, useContext, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { BookOpen, ChevronRight, Users } from 'lucide-react'
import { ICON_NAV, cardClass } from '../components/ui'

/**
 * The Cobalt Signature app shell (SP-UX-001 6.2), shared by the layout in
 * MemberArea.tsx and the links that sit in it. Phones: the cobalt header
 * band and the floating pill bar. From 900px (desk): the band across the
 * top, a left rail with labels, a 600px content column and a right
 * context rail.
 */

/**
 * The three desktop columns: the rails hug the content column, whatever the
 * width. From 900px compact rails (200 and 220px) keep the column wider than
 * a phone; from 1180px the rails are 232 and 272px and the column 600px.
 */
export const DESK_COLUMNS =
  'desk:grid desk:grid-cols-[minmax(200px,1fr)_minmax(0,600px)_minmax(220px,1fr)] desk:gap-x-5 desk:px-5 wide:grid-cols-[minmax(232px,1fr)_minmax(0,600px)_minmax(272px,1fr)] wide:gap-x-8'

/** The rails' own widths, matching DESK_COLUMNS. */
export const LEFT_RAIL_WIDTH = 'desk:w-[200px] wide:w-[232px]'
export const RIGHT_RAIL_WIDTH = 'desk:w-[220px] wide:w-[272px]'

/** A left-rail destination: cobalt on the brand-50 capsule when it is the current page. */
export function railItemClass(active: boolean) {
  return clsx(
    'flex h-12 items-center gap-3 rounded-2xl px-3 text-body font-semibold transition-colors duration-150 ease-out',
    active ? 'bg-brand-50 font-bold text-brand-600' : 'text-ink-700 hover:bg-ink-50 hover:text-ink-900',
  )
}

/** A destination in the floating bar: icon over label on a 48px target; the capsule when current. */
export function barItemClass(active: boolean) {
  return clsx(
    'flex min-h-12 flex-col items-center justify-center gap-1 rounded-2xl px-0.5 py-1.5 text-caption font-semibold leading-none transition-colors duration-150 ease-out',
    active ? 'bg-brand-50 text-brand-600' : 'text-ink-500 hover:text-ink-900',
  )
}

export const navIconClass = ICON_NAV

// ---------------------------------------------------------------------------
// The right context rail (desktop). Pages put what belongs beside them into
// it with <ContextRailPortal>; until one does, it shows two quiet links.

const RailSlot = createContext<HTMLElement | null>(null)
export const ContextRailProvider = RailSlot.Provider

/** Renders its children into the right context rail on desktop; nothing on phones. */
export function ContextRailPortal({ children }: { children: ReactNode }) {
  const slot = useContext(RailSlot)
  return slot ? createPortal(children, slot) : null
}

export function ContextRail({ slotRef }: { slotRef: (el: HTMLDivElement | null) => void }) {
  return (
    <aside
      aria-label="Context"
      data-testid="context-rail"
      className={clsx(
        'hidden desk:sticky desk:top-16 desk:flex desk:h-[calc(100dvh-4rem)] desk:flex-col desk:gap-3 desk:self-start desk:overflow-y-auto desk:py-6',
        RIGHT_RAIL_WIDTH,
      )}
    >
      <div ref={slotRef} data-testid="context-rail-slot" className="flex flex-col gap-3 empty:hidden" />
      <RailCard icon={<Users className="size-5" aria-hidden="true" />} title="Your Clique" to="/app/clique" link="Open your Clique">
        The creators you support most, in one place.
      </RailCard>
      <RailCard icon={<BookOpen className="size-5" aria-hidden="true" />} title="How Splitpost works" to="/app/help" link="Help and getting started">
        Answers to common questions, and the tour whenever you want it.
      </RailCard>
    </aside>
  )
}

function RailCard({ icon, title, children, to, link }: { icon: ReactNode; title: string; children: ReactNode; to: string; link: string }) {
  return (
    <section className={clsx(cardClass, 'p-4')}>
      <div className="flex items-center gap-2.5">
        <span className="grid size-9 place-items-center rounded-xl bg-brand-50 text-brand-600">{icon}</span>
        {/* Not a heading: the rail is beside the page, not part of its outline. */}
        <p className="font-display text-body font-bold text-ink-900">{title}</p>
      </div>
      <p className="mt-2 text-meta leading-relaxed text-ink-600">{children}</p>
      <Link to={to} className="-mx-2 mt-1 inline-flex min-h-10 items-center gap-1 rounded-xl px-2 text-meta font-semibold text-brand-700 hover:bg-brand-50">
        {link} <ChevronRight className="size-4" aria-hidden="true" />
      </Link>
    </section>
  )
}
