import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  Activity,
  Award,
  BarChart3,
  CalendarDays,
  ChevronRight,
  CircleHelp,
  Gift,
  Handshake,
  Megaphone,
  MessageCircleHeart,
  PenLine,
  PieChart,
  Sparkles,
  Star,
  Trophy,
  UserPlus,
  UserRound,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { Sheet } from '../components/ui'
import { ProgressRing } from './splitJourney'
import { fmt } from './connection'
import { colourStyle } from './v8/person'
import type { DayEntry, EarnCard, EarnCardKey, JourneyGoal } from './splitJourneyModel'
// v8 redesign (design_v3): My Split and Community Champions in the v8 colours. Every selector in it starts with
// :root[data-design-v3], so with the switch off nothing there matches.
import './v8/split.css'

/**
 * Premium redesign, PR B (design_v3): the top of My Split. The ring (cobalt on its track, never a tick), the balance in
 * its centre, "Simulated" beside the name, and this week in plain figures, all from the member's own points as the page
 * already reads them (the loyalty activity, else the points history). Nothing here is a promise or a new claim: points
 * stay simulated with no cash value, and the earning rules are the page's own (How you earn, below).
 *
 * My Split restructure (founder concept v6, Dec 24): under design_v3 the page is the title, the ring with "+N this week",
 * "How you earn" as a few compact rows (each row's full card in a sheet), one quiet line of the existing disclaimer, then
 * every other section folded into one "More" group, one row each, opening in place with its exact content. Nothing is
 * reworded and every gate is the page's own; with design_v3 off none of this renders.
 *
 * Dec 28, 2026 (founder, after trying the calmer look live): the one-figure card and the folded "History and rules" lost
 * the clarity needed to understand the page, so this structure stays, in the calmer look: one cobalt card, soft tinted
 * rows, icons in the same tints (v8/person.ts).
 */

const DAY = 24 * 60 * 60 * 1000

export type WeekSummary = { confirmed: number; pending: number; days: number; creators: number }

/** The last seven days of the member's own points: confirmed and pending totals, the days and creators they came from. */
export function weekSummary(entries: readonly DayEntry[] | null | undefined, now: Date = new Date()): WeekSummary | null {
  if (!entries) return null
  const since = now.getTime() - 7 * DAY
  const week = entries.filter((e) => {
    const t = Date.parse(e.at)
    return Number.isFinite(t) && t >= since && t <= now.getTime() + 60_000
  })
  const confirmed = week.filter((e) => e.state === 'confirmed')
  return {
    confirmed: confirmed.reduce((n, e) => n + Math.max(0, e.points), 0),
    pending: week.filter((e) => e.state === 'pending').reduce((n, e) => n + Math.max(0, e.points), 0),
    days: new Set(confirmed.filter((e) => e.points > 0).map((e) => e.at.slice(0, 10))).size,
    creators: new Set(confirmed.filter((e) => e.points > 0 && e.creatorId).map((e) => e.creatorId)).size,
  }
}

/** How far along the ring is: the goal's own percentage, else empty (never full for a goal that isn't there). */
export function ringPct(goal: JourneyGoal | null): number {
  return goal && (goal.kind === 'qualify' || goal.kind === 'level') ? Math.max(0, Math.min(100, goal.pct)) : 0
}

/** The pill under the ring: this week's confirmed points from the member's own entries; none while they are unknown. */
export function weekPill(week: WeekSummary | null): string | null {
  if (!week) return null
  return week.confirmed > 0 ? `+${fmt(week.confirmed)} this week` : 'This week: 0'
}

/** The page's title under design_v3 (the shell header already shows the balance, so it is not repeated here). */
export function SplitTitleV3() {
  return (
    <div className="sp3-split-head" data-testid="v3-split-head">
      <h1 className="sp3-split-h1">My Split</h1>
      <p className="sp3-split-sub" data-testid="v3-split-subtitle">
        Points for showing up for your Clique.
      </p>
    </div>
  )
}

export function SplitRingV3({
  balance,
  goal,
  entries,
  paused,
  status = null,
}: {
  balance: number | null
  goal: JourneyGoal | null
  entries: readonly DayEntry[] | null | undefined
  paused: boolean
  /** v8: the milestone's own status line (the More row's: "186.5 of 500 to qualify", "1,260 CP to Influencer"). */
  status?: string | null
}) {
  const week = weekSummary(entries)
  const pct = ringPct(goal)
  const pill = weekPill(week)
  return (
    <section aria-labelledby="sp3-split-title" className="sp3-split-hero" data-testid="v3-split-hero">
      <div className="sp3-split-pills">
        <span className="sp3-split-chip" data-testid="v3-split-simulated">
          Simulated
        </span>
        {pill && (
          <span className="sp3-split-week-pill" data-testid="v3-split-week-pill">
            <Sparkles aria-hidden="true" className="v8s-pill-icon" />
            {pill}
          </span>
        )}
      </div>
      <div className="sp3-split-ring" data-testid="v3-split-ring" data-pct={pct}>
        <ProgressRing pct={pct} size={208} stroke={16} testId="v3-split-ring-svg" />
        <span className="sp3-split-centre">
          <span className="sp3-split-figure" data-testid="v3-split-balance" aria-hidden="true">
            {balance === null ? '–' : fmt(balance)}
          </span>
          <h2 id="sp3-split-title" className="sp3-split-title">
            Connection Points
          </h2>
        </span>
      </div>
      <p className="sr-only">{balance === null ? 'Your Connection Points will show here.' : `${fmt(balance)} Connection Points, simulated.`}</p>
      {status && !paused && (
        <p className="v8s-card-status" data-testid="v3-split-hero-status">
          {status}
        </p>
      )}
      {week && week.pending > 0 && <p className="sp3-split-week-note">{fmt(week.pending)} CP being checked, not counted yet.</p>}
      {paused && <p className="sp3-split-week-note">Earning is paused right now.</p>}
    </section>
  )
}

/** This week in plain figures (PR B's panel), now one of the rows in More. */
export function SplitWeekV3({ entries }: { entries: readonly DayEntry[] | null | undefined }) {
  const week = weekSummary(entries)
  if (!week) return null
  return (
    <div className="sp3-split-week" data-testid="v3-split-week">
      <h3 className="sp3-split-week-title">This week</h3>
      <dl className="sp3-split-week-row">
        <div>
          <dt>Confirmed</dt>
          <dd data-testid="v3-split-week-confirmed">{week.confirmed > 0 ? `+${fmt(week.confirmed)}` : '0'}</dd>
        </div>
        <div>
          <dt>Active days</dt>
          <dd data-testid="v3-split-week-days">{fmt(week.days)}</dd>
        </div>
        <div>
          <dt>Creators</dt>
          <dd data-testid="v3-split-week-creators">{fmt(week.creators)}</dd>
        </div>
      </dl>
    </div>
  )
}

/** Each way to earn has its own soft colour, its icon in the same one (person.ts places). */
const EARN_COLOUR: Record<EarnCardKey, number> = { connect: 1, engage: 3, stay: 2, create: 4, invite: 0 }

const EARN_ICON: Record<EarnCardKey, typeof UserPlus> = { connect: UserPlus, engage: MessageCircleHeart, stay: Handshake, create: PenLine, invite: Megaphone }

/**
 * How you earn: the page's own earn cards (earnMoreCards, gated as today) as compact rows: an icon tile, the title, the
 * card's own words on one line, a chevron. Tapping a row opens its full card (figure, words and action) in a sheet;
 * focus goes back to the row when it closes. "Rules" opens How points work in More.
 */
export function HowYouEarnV3({ cards, paused, onRules, disclaimer }: { cards: EarnCard[]; paused: boolean; onRules: () => void; disclaimer: ReactNode }) {
  const [open, setOpen] = useState<EarnCardKey | null>(null)
  const card = open ? (cards.find((c) => c.key === open) ?? null) : null
  return (
    <section aria-labelledby="sp3-earn-title" className="sp3-earn" data-testid="v3-split-earn">
      <div className="sp3-earn-head">
        <h2 id="sp3-earn-title" className="sp3-earn-title">
          How you earn
        </h2>
        <button type="button" className="sp3-earn-rules" onClick={onRules} data-testid="v3-split-rules">
          Rules
        </button>
      </div>
      {paused ? (
        <p className="sp3-earn-paused" data-testid="split-next-paused">
          Earning is paused right now. Points you already have are never touched by a pause.
        </p>
      ) : (
        cards.length > 0 && (
          <ul className="sp3-earn-list" data-testid="v3-split-earn-list">
            {cards.map((c) => {
              const Icon = EARN_ICON[c.key]
              return (
                <li key={c.key}>
                  <button type="button" className="sp3-earn-row" style={colourStyle(EARN_COLOUR[c.key])} onClick={() => setOpen(c.key)} data-testid="v3-split-earn-row" data-card={c.key} aria-haspopup="dialog">
                    <span className="sp3-earn-tile" aria-hidden="true">
                      <Icon className="size-[22px]" />
                    </span>
                    <span className="sp3-earn-text">
                      <span className="sp3-earn-row-title">
                        {c.title}
                        {c.value && <span className="sp3-earn-value"> · {c.value}</span>}
                      </span>
                      <span className="sp3-earn-line">{c.detail}</span>
                    </span>
                    <ChevronRight className="sp3-earn-chevron" aria-hidden="true" />
                  </button>
                </li>
              )
            })}
          </ul>
        )
      )}
      {disclaimer}
      <Sheet open={card !== null} onClose={() => setOpen(null)} title={card?.title ?? ''} testId="v3-split-earn-sheet">
        {card && (
          <div className="sp3-earn-sheet" style={colourStyle(EARN_COLOUR[card.key])} data-testid="split-earn-card" data-card={card.key}>
            {card.value && (
              <p className="sp3-earn-sheet-value" data-testid="split-earn-value">
                {card.value}
              </p>
            )}
            <p className="sp3-earn-sheet-detail" data-testid="split-earn-detail">
              {card.detail}
            </p>
            <Link to={card.to} className="sp3-earn-sheet-action" data-testid="split-earn-action" onClick={() => setOpen(null)}>
              {card.action}
              <ChevronRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
        )}
      </Sheet>
    </section>
  )
}

/** Each More row's icon and its soft colour, by the row's key. */
const MORE_COLOUR: Record<string, number> = { connection: 2, today: 3, week: 5, connections: 1, levels: 4, alongside: 0, sources: 3, creators: 1, achievements: 2, activity: 4, referrals: 5, 'how-points-work': 3 }
const MORE_ICON: Record<string, LucideIcon> = {
  connection: Star,
  today: BarChart3,
  week: CalendarDays,
  connections: Users,
  levels: Sparkles,
  alongside: Trophy,
  sources: PieChart,
  creators: UserRound,
  achievements: Award,
  activity: Activity,
  referrals: Gift,
  'how-points-work': CircleHelp,
}

export type MoreItem = {
  /** The row's key, and the anchors inside it that open it (#connection, #activity, …). */
  key: string
  title: string
  /** One short status line from the page's own figures; none when there is nothing exact to say. */
  status?: string | null
  /** The section's exact existing content. */
  content: ReactNode
}

/**
 * More: every other section of the page, one row each. A row opens in place (a disclosure button) with the section's
 * exact content; the content stays mounted (hidden while closed), so its reads, anchors and gates are the page's own,
 * and a row whose section draws nothing is not shown.
 */
export function MoreGroupV3({ items, open, onToggle }: { items: MoreItem[]; open: string | null; onToggle: (key: string | null) => void }) {
  return (
    <section aria-labelledby="sp3-more-title" className="sp3-more" data-testid="v3-split-more">
      <h2 id="sp3-more-title" className="sp3-more-title">
        More
      </h2>
      <ul className="sp3-more-list">
        {items.map((it) => (
          <MoreRow key={it.key} item={it} open={open === it.key} onToggle={() => onToggle(open === it.key ? null : it.key)} />
        ))}
      </ul>
    </section>
  )
}

function MoreRow({ item, open, onToggle }: { item: MoreItem; open: boolean; onToggle: () => void }) {
  const panelId = useId()
  const panel = useRef<HTMLDivElement>(null)
  const empty = useEmpty(panel)
  const Icon = MORE_ICON[item.key] ?? ChevronRight
  return (
    <li className="sp3-more-item" hidden={empty} data-testid="v3-split-more-item" data-key={item.key} data-open={open ? 'true' : undefined}>
      <button type="button" className="sp3-more-row" aria-expanded={open} aria-controls={panelId} onClick={onToggle} data-testid="v3-split-more-row" data-key={item.key}>
        <span className="v8s-tile" style={colourStyle(MORE_COLOUR[item.key] ?? 0)} aria-hidden="true">
          <Icon className="size-[19px]" />
        </span>
        <span className="sp3-more-text">
          <span className="sp3-more-row-title">{item.title}</span>
          {item.status && <span className="sp3-more-status">{item.status}</span>}
        </span>
        <ChevronRight className="sp3-more-chevron" aria-hidden="true" />
      </button>
      <div ref={panel} id={panelId} className="sp3-more-panel" hidden={!open} data-testid="v3-split-more-panel" data-key={item.key}>
        {item.content}
      </div>
    </li>
  )
}

/** Whether a panel's content draws nothing (an optional read that answered empty, a switch that is off). */
function useEmpty(ref: React.RefObject<HTMLElement | null>): boolean {
  const [empty, setEmpty] = useState(false)
  const check = useCallback(() => {
    const el = ref.current
    if (el) setEmpty((el.textContent ?? '').trim() === '')
  }, [ref])
  useEffect(() => {
    check()
    const el = ref.current
    if (!el || typeof MutationObserver === 'undefined') return
    const o = new MutationObserver(check)
    o.observe(el, { childList: true, subtree: true, characterData: true })
    return () => o.disconnect()
  }, [check, ref])
  return empty
}
