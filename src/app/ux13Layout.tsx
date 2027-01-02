import { useEffect, useState } from 'react'
import clsx from 'clsx'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { MessageSquareHeart, Plus, SlidersHorizontal } from 'lucide-react'
import { NavIcons } from './shell'
import { useKeptScrollX } from './navigation'
import type { MyQualification, Relationship } from './api'
import { MemberAvatar } from './components'
import { featureFor, useFeedbackAccess } from './feedback'
import { SAMPLE_LABEL_SUFFIX } from './sampleCreators'
import { ActivityBell, MessagesLink } from './activity'
import { useAppApi } from './AppApiContext'
import { GainPop } from './activePoints'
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

/** A Cobalt header control: 44px, a white outline icon on the cobalt band, a translucent white lift, a white focus ring. */
const signatureItem = ({ isActive }: { isActive: boolean }) =>
  clsx(
    'grid size-11 place-items-center rounded-full text-on-header transition-colors duration-150 ease-out hover:bg-header-hover focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-header-focus [&_svg]:size-6 [&_svg]:stroke-[1.75]',
    isActive && 'bg-header-hover',
  )

/**
 * SP-PRODUCT-007 Cobalt (founder amendment, Dec 23, final): the same three controls, white outline icons on the cobalt
 * band. SP-PRODUCT-007 Porcelain refinement, header Option A (founder amendment, Dec 23, second review; supersedes the
 * Search, Insights, bell order of section 2): after the badge and the Connection Points control, Activity (the bell, with
 * its unread dot), Insights and Settings, left to right, each a 44px target. Search is not on Home's header: it stays in
 * Discover. Insights opens the member's own Insights (/app/insights, the same page and checks as the Profile's Insights
 * action); Settings opens /app/settings. Saved stays in the Profile.
 */
export function SignatureHeaderEnd({ quiet = false }: { quiet?: boolean } = {}) {
  // design_v3 (`quiet`): Insights, Settings, then the bell beside Connection Points (founder, Dec 28, 2026: Insights and
  // Settings back at the top).
  const insights = (
    <NavLink key="insights" to="/app/insights" aria-label="Insights" title="Insights" data-testid="header-insights" className={signatureItem}>
      <NavIcons.insights />
    </NavLink>
  )
  const settings = (
    <NavLink key="settings" to="/app/settings" aria-label="Settings" title="Settings" data-testid="header-settings" data-tour="settings" className={signatureItem}>
      <NavIcons.settings />
    </NavLink>
  )
  const bell = <ActivityBell key="bell" className={signatureItem} />
  return (
    <div className="flex items-center gap-0.5 max-[359.98px]:gap-0" data-testid="header-actions" data-design={quiet ? 'v3' : 'signature'}>
      {quiet ? [insights, settings, bell] : [bell, insights, settings]}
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
 * to My Split: the balance ("1,240 CP") over a horizontal bar to the milestone. SP-PRODUCT-007 Cobalt (founder amendment,
 * Dec 23, final): the balance is the larger white serif, "+N today" is no longer in the header (today's points stay in
 * My Split), and the bar is a 5px rounded mint bar on a translucent white track, about a third of a phone's width. The balance, today's points and the ring's goal are exactly My
 * Split's (journeyBalance and journeyGoal over the same reads), so Home and My Split never disagree:
 * qualification at the server's threshold while it applies (with live_points on, app_my_qualification), else the next
 * membership level. With no goal from the server, or while points are paused, the ring has no fill (no invented
 * milestone). Nothing while the points are unknown or unavailable.
 */
export function HeaderPoints({ quiet = false }: { quiet?: boolean } = {}) {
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
  // Active points are in the balance, never in a level, the goal or qualification.
  const own = balance - (loyalty?.active ?? 0)
  const counted = loyalty ? own : p ? qualifyingScore(p) : own
  const levels = journeyLevels(p?.levels, own)
  // Until the switches are known (and, with live_points on, the server's qualification), no goal: the ring never shows
  // the superseded goal first.
  const goal = features === undefined || features?.livePointsPending === true || qualification === undefined ? null : journeyGoal({ p, balance: own, counted, livePoints, consolidated: ctx.rewardsConsolidated === true, levels, qualification: qualification ?? null })
  const progress = !paused && goal && (goal.kind === 'qualify' || goal.kind === 'level') ? goal.pct : null
  // SP-PRODUCT-007 Cobalt: today's points are in My Split, not the header; only the paused state is still shown here.
  // The name starts with exactly what is on screen (WCAG 2.5.3 label in name), then says it all in words.
  const said = [
    `${fmt(shown)} CP${paused ? ' Points paused' : ''},`,
    progress !== null && goal ? goalSentence(goal) : `${fmt(balance)} Connection Points.`,
    paused ? `${POINTS_COPY.pausedChip}.` : '',
    'Simulated points, no cash value. Open My Split',
  ]
    .filter(Boolean)
    .join(' ')
  // Premium redesign (design_v3, `quiet`): the number and "CP", no bar; the same link and name.
  if (quiet)
    return (
      <Link to={features?.creatorPath ? '/app/split?view=points' : '/app/split'} aria-label={said} className="sp3-cp" data-testid="header-points" data-tour="score" data-goal={goal?.kind ?? 'pending'} data-paused={paused ? 'true' : undefined} data-design="v3">
        <span data-testid="header-points-balance" data-value={balance}>
          {fmt(shown)}
        </span>
        <small>CP</small>
        <GainPop gain={loyalty ? ctx.gain : null} />
      </Link>
    )
  return (
    <Link
      to="/app/split"
      aria-label={said}
      className="mr-auto flex min-h-11 min-w-0 shrink items-center rounded-2xl px-2 py-0.5 text-on-header transition-colors duration-150 ease-out hover:bg-header-hover focus-visible:outline-2 focus-visible:outline-header-focus"
      data-testid="header-points"
      data-tour="score"
      data-goal={goal?.kind ?? 'pending'}
      data-paused={paused ? 'true' : undefined}
    >
      {/* Where a page title stands in the header row (Discover, Saved on phones: data-replaces-brand), the title keeps its
          full width and this block yields: the balance one step smaller and the bar narrowed to the room left (never
          wider than on Home). */}
      <span className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1 leading-none">
        <span className="flex items-baseline gap-1.5">
          <span className="whitespace-nowrap font-display text-title tabular-nums min-[360px]:text-title-lg [header:has([data-replaces-brand])_&]:text-title max-[359.98px]:[header:has([data-replaces-brand])_&]:text-body" data-testid="header-points-balance" data-value={balance}>
            {fmt(shown)} CP
          </span>
          {paused && (
            <span className="truncate text-caption font-medium text-header-muted" aria-hidden="true" data-testid="header-points-paused">
              Points paused
            </span>
          )}
        </span>
        {/* SP-PRODUCT-007 Cobalt: a 5px rounded mint bar on a translucent white track, 33% of a phone's width (a fixed
            9.5rem on wider screens), to the same real milestone as before. No goal from the server, or points paused:
            an empty track, never an invented milestone. */}
        <span
          className="block h-[5px] w-[33vw] max-w-full overflow-hidden rounded-full bg-header-track tab:w-38"
          data-testid="header-points-bar"
          data-pct={Math.round(progress ?? 0)}
          data-progress={progress ?? undefined}
          aria-hidden="true"
        >
          <span className="block h-full rounded-full bg-header-progress transition-[width] duration-300 ease-out motion-reduce:transition-none" style={{ width: `${Math.max(0, Math.min(100, progress ?? 0))}%` }} />
        </span>
      </span>
    </Link>
  )
}

/**
 * Discover's Creators opened for the Clique (its count and Manage Clique at the top). The strip's Add to Clique went
 * there until the Fine Frame review replaced it with Manage Clique (/app/clique); the address still works.
 */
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
 * SP-PRODUCT-007B (Porcelain, design_v2), Fine Frame (founder amendment, Dec 23, second review, Option A): the Clique as
 * portraits, scrolled sideways. No heading. Each member is a rectangular portrait with softly rounded corners in a thin
 * cobalt frame with a subtle ivory inset, filled by their picture (or their initials on a brand tint), a small dot while
 * they have unseen posts, and their first name beneath it. The order is the caller's (newest post first, pagesClique
 * stripMembers). Manage Clique (replacing Add to Clique) comes last, a tile of the same size and frame with a sliders
 * icon: it opens the existing Clique management (/app/clique), where members are added, removed and replaced within the
 * existing limit. The row keeps its scroll position per history entry (Back returns to it), every tile is a link
 * reachable by keyboard, and each is named in full to assistive technology.
 */
function PortraitCliqueStrip({ clique, samples }: { clique: StripMember[]; samples: ReadonlySet<string> }) {
  const row = useKeptScrollX<HTMLUListElement>('clique-strip')
  const limit = useCliqueLimit()
  const full = !!limit && clique.length >= limit
  // SP-PRODUCT-007 Cobalt: a 76 by 92 tile (was 84 by 108): a fine 1.5px cobalt frame (the lifted cobalt in dark), a
  // 3px white inset (the card surface, so the dark sheet in dark), then the picture with the inner radius.
  const tile = 'flex w-[4.75rem] flex-col items-center gap-1.5 rounded-[14px] text-meta font-semibold leading-tight text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-edge'
  const frame = 'relative block h-[5.75rem] w-full rounded-[14px] border-[1.5px] border-accent-edge bg-surface-card p-[3px]'
  return (
    <section aria-label="Your Clique" className="-mx-3 -mt-3 mb-3 border-b border-hairline pb-1 pt-5" data-testid="clique-row" data-tour="clique-row" data-layout="ux13" data-design="porcelain" data-frame="fine">
      <ul ref={row} className="no-scrollbar relative flex gap-3 overflow-x-auto px-3 pb-0.5 [scrollbar-width:none]" data-testid="clique-strip">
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
                className={tile}
                data-testid="clique-portrait"
              >
                <span aria-hidden="true" className={frame} data-testid="clique-frame">
                  <span className="relative block h-full w-full overflow-hidden rounded-[10px] bg-avatar-soft">
                    {/* Initials (no picture yet): the soft blue tile with a cobalt serif letter, not the warm tints. */}
                    <MemberAvatar
                      member={c}
                      size={96}
                      ring="none"
                      className="absolute! inset-0 h-full! w-full! rounded-none! data-[avatar=initials]:bg-avatar-soft! data-[avatar=initials]:font-normal! data-[avatar=initials]:text-on-avatar-soft! data-[avatar=initials]:text-display!"
                    />
                  </span>
                  {fresh && <span className="absolute -right-1 -top-1 size-3 rounded-full bg-accent-2 ring-2 ring-surface-card" data-testid="unseen-dot" />}
                </span>
                <span aria-hidden="true" className="max-w-full truncate">
                  {c.displayName.split(/\s+/)[0]}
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
          <Link to="/app/clique" className={tile} data-testid="clique-manage" data-full={full ? 'true' : 'false'}>
            <span aria-hidden="true" className={clsx(frame, 'grid place-items-center text-accent-edge')} data-testid="clique-frame">
              <span className="grid h-full w-full place-items-center rounded-[10px] bg-surface-card" data-testid="clique-manage-inset">
                <SlidersHorizontal className="size-6" strokeWidth={2} data-testid="clique-manage-icon" />
              </span>
            </span>
            <span className="text-center">Manage Clique</span>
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
