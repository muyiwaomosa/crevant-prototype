import { useEffect, useId, useRef, useState } from 'react'
import clsx from 'clsx'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { Menu, MessageSquareHeart, MessagesSquare, Plus } from 'lucide-react'
import { NavIcons } from './shell'
import type { MyQualification, Relationship } from './api'
import { MemberAvatar } from './components'
import { featureFor, useFeedbackAccess } from './feedback'
import { SAMPLE_LABEL_SUFFIX } from './sampleCreators'
import { ActivityBell, MessagesLink, useMessagesOn } from './activity'
import { useAppApi } from './AppApiContext'
import { fmt, qualifyingScore, useConnection } from './connection'
import { useFeaturesState } from './onboarding'
import { useCountUp } from './points'
import { POINTS_COPY } from './pointsCopy'
import { ProgressRing } from './splitJourney'
import { goalSentence, journeyBalance, journeyGoal, journeyLevels } from './splitJourneyModel'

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

/** A Signature header control: 44px, white on cobalt, a white focus ring. */
const signatureItem = ({ isActive }: { isActive: boolean }) =>
  clsx(
    'grid size-11 place-items-center rounded-full text-on-header transition-colors duration-150 ease-out hover:bg-white/12 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-white [&_svg]:size-6 [&_svg]:stroke-2',
    isActive && 'bg-white/15',
  )

/**
 * SP-PRODUCT-006A (design_v2, Signature): the header's right side is the Activity bell alone (with its unread count).
 * Conversations become a filter inside Activity, and Settings, Creator Insights and Help Shape Splitpost move to the
 * owner's Profile. Until those entries exist, HeaderMoreMenu keeps every one of them one tap away.
 */
export function SignatureHeaderEnd() {
  return (
    <div className="flex items-center gap-0.5" data-testid="header-actions" data-design="signature">
      <HeaderMoreMenu />
      <ActivityBell className={signatureItem} />
    </div>
  )
}

/**
 * TEMPORARY (SP-PRODUCT-006A integration): Insights, Help Shape Splitpost, Settings and Conversations, which used to be
 * header icons, behind one menu button so none of them becomes unreachable while their new homes (the owner's Profile
 * menu, the Activity filter) are merged. Remove this menu once those entries are in the integration branch.
 */
export function HeaderMoreMenu() {
  const { available } = useFeedbackAccess()
  const messages = useMessagesOn()
  const { pathname } = useLocation()
  const from = featureFor(pathname)
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const menuId = useId()
  useEffect(() => setOpen(false), [pathname])
  useEffect(() => {
    if (!open) return
    const outside = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      button.current?.focus()
    }
    document.addEventListener('mousedown', outside)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('mousedown', outside)
      document.removeEventListener('keydown', key)
    }
  }, [open])
  const row = ({ isActive }: { isActive: boolean }) =>
    clsx(
      'flex min-h-11 items-center gap-3 rounded-[12px] px-3 text-body font-semibold text-text-primary hover:bg-ink-100 focus-visible:outline-2 focus-visible:outline-accent-edge [&_svg]:size-5 [&_svg]:shrink-0',
      isActive && 'bg-nav-active-bg text-nav-active-fg',
    )
  return (
    <div ref={box} className="relative" data-testid="header-more">
      <button
        ref={button}
        type="button"
        aria-label="More"
        title="More"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((o) => !o)}
        className={signatureItem({ isActive: open })}
        data-testid="header-more-button"
      >
        <Menu aria-hidden="true" />
      </button>
      {open && (
        <div id={menuId} className="absolute right-0 top-full z-50 mt-1.5 grid min-w-56 gap-0.5 rounded-[18px] bg-surface-elevated p-1.5 shadow-sheet ring-1 ring-border motion-safe:animate-fade">
          <NavLink to="/app/insights" className={row} data-testid="header-insights" data-tour="insights">
            <NavIcons.insights /> Creator Insights
          </NavLink>
          {messages && (
            <NavLink to="/app/messages" className={row} data-testid="header-messages">
              <MessagesSquare aria-hidden="true" /> Conversations
            </NavLink>
          )}
          {available && (
            <NavLink to="/app/feedback" state={from ? { feedbackFrom: from } : undefined} className={row} data-testid="header-feedback">
              <MessageSquareHeart aria-hidden="true" /> Help Shape Splitpost
            </NavLink>
          )}
          <NavLink to="/app/settings" className={row} data-testid="header-settings" data-tour="settings">
            <NavIcons.settings /> Settings
          </NavLink>
        </div>
      )}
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
 * SP-PRODUCT-006A (design_v2, Signature): the header's Connection Points control, one link to My Split: a mint ring,
 * the balance ("1,240 CP") and "+N today" under it. The balance, today's points and the ring's goal are exactly My
 * Split's (journeyBalance, journeyGoal and ProgressRing over the same reads), so Home and My Split never disagree:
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
  const said = [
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
      className="flex min-h-11 min-w-0 shrink items-center gap-2 rounded-full py-1 pl-1 pr-2 text-on-header transition-colors duration-150 ease-out hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white"
      data-testid="header-points"
      data-tour="score"
      data-goal={goal?.kind ?? 'pending'}
      data-paused={paused ? 'true' : undefined}
    >
      <span className="grid shrink-0 text-accent-2" data-testid="header-points-ring" data-progress={progress ?? undefined}>
        <ProgressRing pct={progress ?? 0} size={34} stroke={6} testId="header-ring" />
      </span>
      <span className="grid min-w-0 leading-tight">
        <span className="whitespace-nowrap font-display text-body font-extrabold tabular-nums tracking-[-0.01em]" data-testid="header-points-balance" data-value={balance}>
          {fmt(shown)} CP
        </span>
        {todayText && (
          <span className={clsx('truncate text-caption font-medium opacity-90', !paused && 'tabular-nums')} aria-hidden="true" data-testid="header-points-today">
            {paused ? 'Points paused' : todayText}
          </span>
        )}
      </span>
    </Link>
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
 *
 * SP-PRODUCT-006A (design_v2, `signature`): no heading, Edit Clique as a dashed cobalt circle with a plus, then every
 * Clique creator in a mint ring (a heavier ring and the count while they have unseen posts) with the name under it in
 * bold, in one horizontal scroll.
 */
export function CliqueStrip({ clique, samples, signature = false }: { clique: StripMember[]; samples: ReadonlySet<string>; signature?: boolean }) {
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

/**
 * The desktop rail's "Creators to Discover" card (duplication review): shown
 * everywhere except Discover and the creators See All, where the page lists
 * the same people. Today's rail has no such card yet; whoever adds it asks this.
 */
export function railShowsCreators(pathname: string): boolean {
  // Discover and everything under it (its See All pages, creators included) list the people already.
  return !/^\/app\/discover(\/|$)/.test(pathname)
}
