import clsx from 'clsx'
import { Link, useLocation } from 'react-router-dom'
import { ChevronRight, Lock, MessageSquareHeart, Plus } from 'lucide-react'
import type { Relationship } from './api'
import { MemberAvatar } from './components'
import { featureFor, useFeedbackAccess } from './feedback'
import { SAMPLE_LABEL_SUFFIX } from './sampleCreators'
import { useFeaturesState } from './onboarding'

/**
 * SP-UX-002 v1.3, stream S3 (04-TECHNICAL-IMPACT §7, decision 3; baseline
 * m01, m04, m09, d01, d04): the header, the Clique strip and the owner area.
 * Rendered only while the ux13_layout switch is on (app_features; absent
 * means off); the shell and the pages keep today's layout otherwise.
 */

/**
 * The header's two actions, on phones and desktop: Help Shape Splitpost (the
 * feedback page; reversal R1: the one feedback entry, nothing in the rail)
 * and Create. Help Shape Splitpost appears only where feedback exists.
 */
export function HeaderActions() {
  const { available } = useFeedbackAccess()
  const { pathname } = useLocation()
  const from = featureFor(pathname)
  return (
    <div className="flex gap-2" data-testid="header-actions">
      {available && (
        <Link
          to="/app/feedback"
          // The form records the part of the app it was opened from (a fixed name, never the address).
          state={from ? { feedbackFrom: from } : undefined}
          aria-label="Help Shape Splitpost"
          title="Help Shape Splitpost"
          data-testid="header-feedback"
          className="grid size-10 place-items-center rounded-xl bg-white/14 text-paper transition-colors duration-150 ease-out hover:bg-white/20 focus-visible:outline-white"
        >
          <MessageSquareHeart className="size-[21px]" aria-hidden="true" />
        </Link>
      )}
      <Link
        to="/app/new"
        aria-label="Create a post"
        title="Create a post"
        data-testid="header-create"
        className="grid size-10 place-items-center rounded-xl bg-paper text-brand-600 transition-colors duration-150 ease-out hover:bg-white focus-visible:outline-white"
      >
        <Plus className="size-[21px]" strokeWidth={2.2} aria-hidden="true" />
      </Link>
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
    <section aria-label="Your Clique" className="-mx-3 -mt-3 mb-3 border-b border-hairline pb-2 pt-2.5" data-testid="clique-row" data-tour="clique-row" data-layout="ux13">
      <ul className="no-scrollbar relative flex gap-1.5 overflow-x-auto px-3 [scrollbar-width:none]">
        <li className="shrink-0">
          <Link
            to="/app/clique"
            className="flex w-[60px] flex-col items-center gap-1 whitespace-nowrap rounded-xl text-micro font-medium text-ink-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500"
            data-testid="clique-edit"
          >
            <span aria-hidden="true" className="grid size-[54px] place-items-center rounded-full border-[1.5px] border-dashed border-brand-400 text-brand-600">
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
                className="relative flex w-[60px] flex-col items-center gap-1 whitespace-nowrap rounded-xl text-micro font-medium text-ink-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500"
              >
                <span
                  aria-hidden="true"
                  data-testid="clique-ring"
                  className={clsx('block size-[54px] rounded-full border-[2.5px] p-[1.5px]', fresh ? 'border-sp-secondary' : 'border-transparent')}
                >
                  <MemberAvatar member={c} size={46} ring="none" />
                </span>
                {fresh && (
                  <span
                    aria-hidden="true"
                    data-testid="unseen-badge"
                    className="absolute -top-0.5 right-0.5 h-[18px] min-w-[18px] rounded-full border-2 border-paper bg-brand-600 px-1 text-center text-micro font-bold leading-[14px] text-paper"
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
          <li className="max-w-[230px] self-center text-meta leading-[1.4] text-sp-muted" data-testid="clique-hint">
            Your Clique is the few creators you never want to miss. Add them from any profile.
          </li>
        )}
      </ul>
    </section>
  )
}

/**
 * "Only you can see this" (AC-3.4-2, m04, d04): on your own profile, the
 * places only you have. Insights and Settings moved here from the header.
 */
export function OwnerArea() {
  // SP-UX-002 v1.3 S4: My Interests, between Insights and Settings (baseline m04, d04), while ux13_my_interests is on.
  const interests = useFeaturesState()?.ux13MyInterests === true
  const rows: Array<[string, string, string]> = [
    ['/app/saved', 'Saved posts', 'owner-saved'],
    ['/app/insights', 'Insights', 'owner-insights'],
    ...(interests ? ([['/app/interests', 'My Interests', 'owner-interests']] as Array<[string, string, string]>) : []),
    ['/app/settings', 'Settings', 'owner-settings'],
  ]
  return (
    <section aria-labelledby="owner-area-title" className="overflow-hidden rounded-[18px] border border-ink-100 bg-white" data-testid="owner-area">
      <h2 id="owner-area-title" className="flex items-center gap-1.5 px-3.5 pb-1 pt-2.5 text-xs font-semibold text-sp-muted">
        <Lock className="size-[13px]" strokeWidth={2.2} aria-hidden="true" />
        Only you can see this
      </h2>
      <ul>
        {rows.map(([to, label, testId]) => (
          <li key={to} className="border-t border-ink-100">
            <Link to={to} className="flex min-h-[46px] items-center justify-between px-3.5 text-body font-medium text-ink-900 hover:bg-ink-50" data-testid={testId}>
              {label}
              <ChevronRight className="size-[18px] text-ink-500" aria-hidden="true" />
            </Link>
          </li>
        ))}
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
