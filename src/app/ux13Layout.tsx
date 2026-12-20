import clsx from 'clsx'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { MessageSquareHeart, Plus } from 'lucide-react'
import { NavIcons } from './shell'
import type { Relationship } from './api'
import { MemberAvatar } from './components'
import { featureFor, useFeedbackAccess } from './feedback'
import { SAMPLE_LABEL_SUFFIX } from './sampleCreators'
import { ActivityBell, MessagesLink } from './activity'

/**
 * SP-UX-002 v1.3, stream S3 (04-TECHNICAL-IMPACT §7, decision 3; baseline
 * m01, m04, m09, d01, d04): the header, the Clique strip and the owner area.
 * Rendered only while the ux13_layout switch is on (app_features; absent
 * means off); the shell and the pages keep today's layout otherwise.
 */

/**
 * The header's icons, on phones and desktop (FA-04, founder acceptance, Dec 10):
 * Insights, Help Shape Splitpost (the feedback page; reversal R1: the one
 * feedback entry, and only where feedback exists) and Settings, all the same
 * size, as the quiet utilities of SP-UX-001 r2. Create is not here: it is in
 * the navigation.
 */
export function HeaderActions() {
  const { available } = useFeedbackAccess()
  const { pathname } = useLocation()
  const from = featureFor(pathname)
  const item = ({ isActive }: { isActive: boolean }) =>
    clsx(
      'grid size-10 place-items-center rounded-xl text-on-header transition-colors duration-150 ease-out hover:bg-white/12 focus-visible:outline-white [&_svg]:size-5.5',
      isActive && 'bg-white/15',
    )
  return (
    <div className="flex gap-0.5" data-testid="header-actions">
      <NavLink to="/app/insights" aria-label="Insights" title="Insights" data-testid="header-insights" data-tour="insights" className={item}>
        <NavIcons.insights />
      </NavLink>
      {available && (
        <NavLink
          to="/app/feedback"
          // The form records the part of the app it was opened from (a fixed name, never the address).
          state={from ? { feedbackFrom: from } : undefined}
          aria-label="Help Shape Splitpost"
          title="Help Shape Splitpost"
          data-testid="header-feedback"
          className={item}
        >
          <MessageSquareHeart aria-hidden="true" />
        </NavLink>
      )}
      {/* SP-PRODUCT-003 v3.1 Package E: the Activity Centre's bell (nothing while activity_centre is off). */}
      {/* SP-PRODUCT-005F: conversations beside the bell (nothing unless activity_feed and conversations are on). */}
      <MessagesLink className={item} />
      <ActivityBell className={item} />
      <NavLink to="/app/settings" aria-label="Settings" title="Settings" data-testid="header-settings" data-tour="settings" className={item}>
        <NavIcons.settings />
      </NavLink>
    </div>
  )
}

/** "9+" above nine; the server caps counts at 10 (meaning more than 9). */
const badge = (n: number) => (n > 9 ? '9+' : String(n))

export type StripMember = Relationship & { unseenCount: number }

/**
 * The compact Clique strip (AC-3.3-1, AC-3.3-2): Edit Clique first, then each
 * Clique creator as a 46px picture in a 54px ring (seafoam with a count while
 * they have unseen posts) over their first name. With an empty Clique, the
 * hint line instead.
 */
export function CliqueStrip({ clique, samples }: { clique: StripMember[]; samples: ReadonlySet<string> }) {
  return (
    <section aria-label="Your Clique" className="-mx-3 -mt-3 mb-3 border-b border-border pb-2 pt-2.5" data-testid="clique-row" data-tour="clique-row" data-layout="ux13">
      <ul className="no-scrollbar relative flex gap-1.5 overflow-x-auto px-3 [scrollbar-width:none]">
        <li className="shrink-0">
          <Link
            to="/app/clique"
            className="flex w-[60px] flex-col items-center gap-1 whitespace-nowrap rounded-xl text-micro font-medium text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500"
            data-testid="clique-edit"
          >
            <span aria-hidden="true" className="grid size-[54px] place-items-center rounded-full border-[1.5px] border-dashed border-text-secondary text-text-secondary">
              <Plus className="size-5" strokeWidth={2.2} />
            </span>
            <span>Edit Clique</span>
          </Link>
        </li>
        {clique.map((c) => {
          const fresh = c.unseenCount > 0
          const count = c.unseenCount > 9 ? 'more than 9' : String(c.unseenCount)
          return (
            <li key={c.id} className="shrink-0">
              <Link
                to={`/app/catch-up/${c.username}`}
                data-unseen={fresh ? 'true' : 'false'}
                title={c.displayName}
                className="relative flex w-[60px] flex-col items-center gap-1 whitespace-nowrap rounded-xl text-micro font-medium text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500"
              >
                <span
                  aria-hidden="true"
                  data-testid="clique-ring"
                  className={clsx('block size-[54px] rounded-full border-[2.5px] p-[1.5px]', fresh ? 'border-accent-2' : 'border-transparent')}
                >
                  <MemberAvatar member={c} size={46} ring="none" />
                </span>
                {fresh && (
                  <span
                    aria-hidden="true"
                    data-testid="unseen-badge"
                    className="absolute -top-0.5 right-0.5 h-[18px] min-w-[18px] rounded-full border-2 border-surface-page bg-accent px-1 text-center text-micro font-bold leading-[14px] text-on-accent"
                  >
                    {badge(c.unseenCount)}
                  </span>
                )}
                <span aria-hidden="true" className="max-w-full truncate">
                  {c.displayName.split(/\s+/)[0]}
                </span>
                <span className="sr-only">
                  {c.displayName}
                  {samples.has(c.id) ? SAMPLE_LABEL_SUFFIX : ''}
                  {fresh ? ` has ${count} new ${c.unseenCount === 1 ? 'post' : 'posts'}` : ' has nothing new'}
                </span>
              </Link>
            </li>
          )
        })}
        {clique.length === 0 && (
          <li className="max-w-[230px] self-center text-meta leading-[1.4] text-text-secondary" data-testid="clique-hint">
            Your Clique is the few creators you never want to miss. Add them from any profile.
          </li>
        )}
      </ul>
    </section>
  )
}

/**
 * The desktop rail's "Creators to Discover" card (duplication review): shown
 * everywhere except Discover and the creators See All, where the page lists
 * the same people. Today's rail has no such card yet; whoever adds it asks this.
 */
export function railShowsCreators(pathname: string): boolean {
  // Discover and everything under it (its See All pages, creators included) list the people already.
  return !/^\/app\/discover(\/|$)/.test(pathname)
}
