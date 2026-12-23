import { useEffect, useState } from 'react'
import clsx from 'clsx'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { MessageSquareHeart, Plus, Search } from 'lucide-react'
import { NavIcons } from './shell'
import { useKeptScrollX } from './navigation'
import type { MyQualification, Relationship } from './api'
import { MemberAvatar } from './components'
import { featureFor, useFeedbackAccess } from './feedback'
import { SAMPLE_LABEL_SUFFIX } from './sampleCreators'
import { ActivityBell, MessagesLink } from './activity'
import { useAppApi } from './AppApiContext'
import { fmt, qualifyingScore, useConnection } from './connection'
import { useFeaturesState } from './onboarding'
import { useCountUp } from './points'
import { POINTS_COPY } from './pointsCopy'
import { goalSentence, journeyBalance, journeyGoal, journeyLevels } from './splitJourneyModel'
import { useCliqueLimit } from './cliqueLimit'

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

/** A Porcelain header control: 44px, midnight on the ivory header, a cobalt focus ring. */
const signatureItem = ({ isActive }: { isActive: boolean }) =>
  clsx(
    'grid size-11 place-items-center rounded-full text-on-header transition-colors duration-150 ease-out hover:bg-ink-100 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent-edge [&_svg]:size-6 [&_svg]:stroke-[1.75]',
    isActive && 'bg-nav-active-bg',
  )

/**
 * SP-PRODUCT-007 Porcelain refinement (Dec 23 amendment, section 2): the header's right side is Search, Insights and the
 * Activity bell, in that order, each a 44px target. Search opens the one search across creators, topics and posts
 * (Discover itself while ux13_discover is off, where that search lives); Insights opens the member's own Insights
 * (/app/insights, the same page and checks as the Profile's Insights action); the bell opens Activity. Saved stays in
 * the Profile; Settings and Help Shape Splitpost stay in the owner's Profile menu.
 */
export function SignatureHeaderEnd() {
  const features = useFeaturesState()
  const search = features?.ux13Discover === true ? '/app/discover/search' : '/app/discover'
  return (
    <div className="flex items-center gap-0.5 max-[359.98px]:gap-0" data-testid="header-actions" data-design="signature">
      <NavLink to={search} end aria-label="Search" title="Search" data-testid="header-search" className={signatureItem}>
        <Search aria-hidden="true" />
      </NavLink>
      <NavLink to="/app/insights" aria-label="Insights" title="Insights" data-testid="header-insights" className={signatureItem}>
        <NavIcons.insights />
      </NavLink>
      <ActivityBell className={signatureItem} />
    </div>
  )
}

/**
 * The server's qualification progress (app_my_qualification), read only while live_points is on, as My Split does.
 * Undefined until the answer for the current switch state is in, so the ring never draws the superseded goal first.
 */
function useQualification(on: boolean, balance: number | null): MyQualification | null | undefined {
  const api = useAppApi()
  const [read, setRead] = useState<{ on: boolean; value: MyQualification | null } | null>(null)
  useEffect(() => {
    if (!on || typeof api.myQualification !== 'function') {
      setRead({ on, value: null })
      return
    }
    let live = true
    Promise.resolve()
      .then(() => api.myQualification!())
      .then(
        (v) => live && setRead({ on, value: v ?? null }),
        () => live && setRead({ on, value: null }),
      )
    return () => {
      live = false
    }
    // Read again as the balance moves, so the ring follows the points just confirmed.
  }, [api, on, balance])
  return read && read.on === on ? read.value : undefined
}

/**
 * SP-PRODUCT-006A (design_v2), restyled for SP-PRODUCT-007 Porcelain: the header's Connection Points control, one link
 * to My Split: the balance ("1,240 CP") and "+N today" over a thin horizontal bar to the milestone. The balance, today's points and the ring's goal are exactly My
 * Split's (journeyBalance and journeyGoal over the same reads), so Home and My Split never disagree:
 * qualification at the server's threshold while it applies (with live_points on, app_my_qualification), else the next
 * membership level. With no goal from the server, or while points are paused, the ring has no fill (no invented
 * milestone). Nothing while the points are unknown or unavailable.
 */
export function HeaderPoints() {
  const ctx = useConnection()
  const features = useFeaturesState()
  const livePoints = features?.livePoints === true
  const p = ctx?.progress ?? null
  const loyalty = ctx?.loyalty ?? null
  const balance = journeyBalance(loyalty, p, null)
  const qualification = useQualification(livePoints, balance)
  const shown = useCountUp(balance ?? undefined)
  if (!ctx || balance === null) return null
  const paused = ctx.paused
  const counted = loyalty ? balance : p ? qualifyingScore(p) : balance
  const levels = journeyLevels(p?.levels, balance)
  // Until the switches are known (and, with live_points on, the server's qualification), no goal: the ring never shows
  // the superseded goal first.
  const goal = features === undefined || qualification === undefined ? null : journeyGoal({ p, balance, counted, livePoints, consolidated: ctx.rewardsConsolidated === true, levels, qualification: qualification ?? null })
  const progress = !paused && goal && (goal.kind === 'qualify' || goal.kind === 'level') ? goal.pct : null
  const today = loyalty ? loyalty.today : (p?.today ?? null)
  const todayText = paused ? POINTS_COPY.pausedChip : today !== null ? `+${fmt(today)} today` : null
  // The name starts with exactly what is on screen (WCAG 2.5.3 label in name), then says it all in words.
  const visibleToday = paused ? 'Points paused' : todayText
  const said = [
    `${fmt(shown)} CP${visibleToday ? ` ${visibleToday}` : ''},`,
    progress !== null && goal ? goalSentence(goal) : `${fmt(balance)} Connection Points.`,
    todayText ? `${todayText}.` : '',
    'Simulated points, no cash value. Open My Split',
  ]
    .filter(Boolean)
    .join(' ')
  return (
    <Link
      to="/app/split"
      aria-label={said}
      className="mr-auto flex min-h-11 min-w-0 shrink items-center rounded-full px-2 py-1 text-on-header transition-colors duration-150 ease-out hover:bg-ink-100 focus-visible:outline-2 focus-visible:outline-accent-edge"
      data-testid="header-points"
      data-tour="score"
      data-goal={goal?.kind ?? 'pending'}
      data-paused={paused ? 'true' : undefined}
    >
      <span className="grid min-w-0 gap-1 leading-tight">
        <span className="flex items-baseline gap-1.5">
          <span className="whitespace-nowrap font-display text-body tabular-nums" data-testid="header-points-balance" data-value={balance}>
            {fmt(shown)} CP
          </span>
          {todayText && (
            <span className={clsx('truncate text-caption font-medium text-text-secondary', !paused && 'tabular-nums')} aria-hidden="true" data-testid="header-points-today">
              {paused ? 'Points paused' : todayText}
            </span>
          )}
        </span>
        {/* SP-PRODUCT-007 Porcelain: a thin horizontal bar to the same real milestone the ring showed (no ring). No goal
            from the server, or points paused: an empty track, never an invented milestone. */}
        <span
          className="block h-[3px] w-full min-w-16 overflow-hidden rounded-full bg-accent-2/45"
          data-testid="header-points-bar"
          data-pct={Math.round(progress ?? 0)}
          data-progress={progress ?? undefined}
          aria-hidden="true"
        >
          <span className="block h-full rounded-full bg-accent transition-[width] duration-300 ease-out motion-reduce:transition-none" style={{ width: `${Math.max(0, Math.min(100, progress ?? 0))}%` }} />
        </span>
      </span>
    </Link>
  )
}

/** Where Add to Clique goes: Discover's Creators, opened from the Clique (which shows the Clique's count and Manage Clique). */
export const CLIQUE_ADD_PATH = '/app/discover?tab=creators&from=clique'

/** "9+" above nine; the server caps counts at 10 (meaning more than 9). */
const badge = (n: number) => (n > 9 ? '9+' : String(n))

export type StripMember = Relationship & { unseenCount: number; latestUnseenAt?: string | null }

/**
 * SP-PRODUCT-007B (Porcelain): when a strip member last posted, in epoch ms: the later of their latest post and their
 * latest unseen post (so a post that arrived since the list was read still counts); -Infinity for no post.
 */
export function latestPostTime(m: Pick<StripMember, 'latestPostAt' | 'latestUnseenAt'>): number {
  const t = (iso: string | null | undefined) => {
    const v = iso ? Date.parse(iso) : NaN
    return Number.isNaN(v) ? -Infinity : v
  }
  return Math.max(t(m.latestPostAt), t(m.latestUnseenAt))
}

/**
 * The compact Clique strip (AC-3.3-1, AC-3.3-2): Edit Clique first, then each
 * Clique creator as a 46px picture in a 54px ring (seafoam with a count while
 * they have unseen posts) over their first name. With an empty Clique, the
 * hint line instead.
 *
 * SP-PRODUCT-006A (design_v2, `signature`): no heading, Edit Clique as a dashed cobalt circle with a plus, then every
 * Clique creator in a mint ring (a heavier ring and the count while they have unseen posts) with the name under it in
 * bold, in one horizontal scroll.
 */
export function CliqueStrip({ clique, samples, signature = false }: { clique: StripMember[]; samples: ReadonlySet<string>; signature?: boolean }) {
  if (signature) return <PortraitCliqueStrip clique={clique} samples={samples} />
  const cell = signature ? 'w-[68px] gap-1.5 text-meta font-bold' : 'w-[60px] gap-1 text-micro font-medium'
  return (
    <section
      aria-label="Your Clique"
      className={clsx('-mx-3 -mt-3 mb-3 border-b border-border', signature ? 'pb-3 pt-3.5' : 'pb-2 pt-2.5')}
      data-testid="clique-row"
      data-tour="clique-row"
      data-layout="ux13"
      data-design={signature ? 'signature' : undefined}
    >
      <ul className={clsx('no-scrollbar relative flex overflow-x-auto px-3 [scrollbar-width:none]', signature ? 'gap-2' : 'gap-1.5')}>
        <li className="shrink-0">
          <Link
            to="/app/clique"
            className={clsx('flex flex-col items-center whitespace-nowrap rounded-xl text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500', cell)}
            data-testid="clique-edit"
          >
            <span
              aria-hidden="true"
              className={clsx(
                'grid place-items-center rounded-full border-dashed',
                signature ? 'size-[60px] border-2 border-accent-edge text-accent-edge' : 'size-[54px] border-[1.5px] border-text-secondary text-text-secondary',
              )}
              data-testid="clique-edit-circle"
            >
              <Plus className={signature ? 'size-7' : 'size-5'} strokeWidth={signature ? 2 : 2.2} />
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
                className={clsx('relative flex flex-col items-center whitespace-nowrap rounded-xl text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500', cell)}
              >
                <span
                  aria-hidden="true"
                  data-testid="clique-ring"
                  className={clsx(
                    'block rounded-full',
                    signature
                      ? clsx('size-[60px] border-accent-2', fresh ? 'border-[3px] p-[2px]' : 'border-2 p-[3px]')
                      : clsx('size-[54px] border-[2.5px] p-[1.5px]', fresh ? 'border-accent-2' : 'border-transparent'),
                  )}
                >
                  <MemberAvatar member={c} size={signature ? 50 : 46} ring="none" />
                </span>
                {fresh && (
                  <span
                    aria-hidden="true"
                    data-testid="unseen-badge"
                    className={clsx(
                      'absolute -top-0.5 h-[18px] min-w-[18px] rounded-full border-2 bg-accent px-1 text-center text-micro font-bold leading-[14px] text-on-accent',
                      signature ? 'right-0 border-surface-card' : 'right-0.5 border-surface-page',
                    )}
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

/** What a strip member is called to assistive technology: the full name, the sample label, and whether there is something new. */
function stripMemberLabel(c: StripMember, samples: ReadonlySet<string>): string {
  const count = c.unseenCount > 9 ? 'more than 9' : String(c.unseenCount)
  return `${c.displayName}${samples.has(c.id) ? SAMPLE_LABEL_SUFFIX : ''}${c.unseenCount > 0 ? ` has ${count} new ${c.unseenCount === 1 ? 'post' : 'posts'}` : ' has nothing new'}`
}

/**
 * SP-PRODUCT-007B (Porcelain, design_v2): the Clique as larger portraits, scrolled sideways. No heading. Each member is a
 * rounded portrait card (88 by 120, growing with text size) filled by their picture (or their initials on a brand tint),
 * their first name at the bottom over a quiet scrim, and a small dot while they have unseen posts. The order is the
 * caller's (newest post first, pagesClique stripMembers). Add to Clique (Dec 23 amendment, section 3, replacing Edit
 * Clique) comes last, in an open dashed slot of the same size with a plus: it opens Discover's Creators, where every card
 * has Add to Clique (the existing Clique logic and limit; a full Clique opens the replacement sheet), with the Clique's
 * count and a Manage Clique link at the top. When the Clique is full the slot says so, and still goes there. The row
 * keeps its scroll position per history entry (Back returns to it), every card is a link reachable by keyboard, and each
 * is named in full to assistive technology.
 */
function PortraitCliqueStrip({ clique, samples }: { clique: StripMember[]; samples: ReadonlySet<string> }) {
  const row = useKeptScrollX<HTMLUListElement>('clique-strip')
  const limit = useCliqueLimit()
  const full = !!limit && clique.length >= limit
  const card = 'relative block h-[7.5rem] w-[5.5rem] overflow-hidden rounded-[14px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-edge'
  return (
    <section aria-label="Your Clique" className="-mx-3 -mt-3 mb-3 border-b border-hairline pb-3 pt-3" data-testid="clique-row" data-tour="clique-row" data-layout="ux13" data-design="porcelain">
      <ul ref={row} className="no-scrollbar relative flex gap-2 overflow-x-auto px-3 [scrollbar-width:none]" data-testid="clique-strip">
        {clique.map((c) => {
          const fresh = c.unseenCount > 0
          const latest = latestPostTime(c)
          return (
            <li key={c.id} className="shrink-0">
              <Link
                to={`/app/catch-up/${c.username}`}
                data-unseen={fresh ? 'true' : 'false'}
                data-latest={Number.isFinite(latest) ? new Date(latest).toISOString() : ''}
                title={c.displayName}
                className={clsx(card, 'bg-surface-tint')}
                data-testid="clique-portrait"
              >
                <MemberAvatar member={c} size={96} ring="none" className="absolute! inset-0 h-full! w-full! rounded-none!" />
                <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-3/5 bg-linear-to-t from-scrim to-transparent" />
                <span aria-hidden="true" className="absolute inset-x-0 bottom-0 flex items-center gap-1 px-2 pb-1.5 text-meta font-semibold leading-tight text-on-media">
                  <span className="min-w-0 truncate">{c.displayName.split(/\s+/)[0]}</span>
                  {fresh && <span className="ml-auto size-2 shrink-0 rounded-full bg-accent-2 ring-2 ring-on-media" data-testid="unseen-dot" />}
                </span>
                <span className="sr-only">{stripMemberLabel(c, samples)}</span>
              </Link>
            </li>
          )
        })}
        {clique.length === 0 && (
          <li className="max-w-[230px] shrink-0 self-center text-meta leading-[1.4] text-text-secondary" data-testid="clique-hint">
            Your Clique is the few creators you never want to miss. Add them from any profile.
          </li>
        )}
        <li className="shrink-0">
          <Link
            to={CLIQUE_ADD_PATH}
            className={clsx(card, 'flex flex-col items-center justify-center gap-1.5 border-[1.5px] border-dashed border-accent-edge px-1 text-center text-meta font-semibold leading-tight text-accent-edge hover:bg-surface-tint')}
            data-testid="clique-add"
            data-full={full ? 'true' : 'false'}
          >
            <Plus aria-hidden="true" className="size-6" strokeWidth={2} data-testid="clique-add-slot" />
            <span>Add to Clique</span>
            {full && (
              <span className="text-caption font-medium text-text-secondary" data-testid="clique-add-full">
                Full: swap someone
              </span>
            )}
          </Link>
        </li>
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
