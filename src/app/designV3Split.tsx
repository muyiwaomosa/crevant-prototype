import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  Activity,
  Award,
  BarChart3,
  CalendarDays,
  ChevronRight,
  CircleHelp,
  Clock,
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
 * My Split under design_v3, the calmer look: the card (ring and balance), Ways to earn as three tiles, then one row,
 * History and rules, holding everything else. All from the member's own points as the page already reads them. Nothing
 * here is a promise or a new claim: points stay simulated with no cash value, and the rules are the page's own. With
 * design_v3 off none of this renders.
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

/** The page's title under design_v3: the tab names the page, so it is said for screen readers only. */
export function SplitTitleV3() {
  return (
    <h1 className="sr-only" data-testid="v3-split-head">
      My Split
    </h1>
  )
}

/**
 * The card (the calmer look, founder approved Dec 28, 2026): one ring, one figure. While qualifying applies, the points
 * counting toward it in the centre and the balance beneath; otherwise the balance in the centre and what comes next
 * beneath. This week's figures are a row in History and rules.
 */
export function SplitRingV3({ balance, goal, entries, paused, status = null }: { balance: number | null; goal: JourneyGoal | null; entries: readonly DayEntry[] | null | undefined; paused: boolean; /** The milestone's own status line ("186.5 of 500 to qualify", "1,260 CP to Influencer"). */ status?: string | null }) {
  const week = weekSummary(entries)
  const pct = ringPct(goal)
  const qualifying = goal?.kind === 'qualify' && !goal.qualified && !paused ? goal : null
  const total = balance === null ? '–' : fmt(balance)
  return (
    <section aria-labelledby="sp3-split-title" className="sp3-split-hero" data-testid="v3-split-hero">
      <h2 id="sp3-split-title" className="sr-only">
        Your Connection Points
      </h2>
      <div className="sp3-split-ring" data-testid="v3-split-ring" data-pct={pct}>
        <ProgressRing pct={pct} size={200} stroke={16} testId="v3-split-ring-svg" />
        <span className="sp3-split-centre">
          {qualifying ? (
            <>
              <span className="sp3-split-figure">{fmt(qualifying.value)}</span>{' '}
              <span className="sp3-split-of" data-testid="v3-split-hero-status">
                of {fmt(qualifying.target)} to qualify
              </span>
            </>
          ) : (
            <>
              <span className="sp3-split-figure" data-testid="v3-split-balance">
                {total}
              </span>{' '}
              <span className="sp3-split-of">points in total</span>
            </>
          )}
        </span>
      </div>
      {qualifying ? (
        <p className="v8s-card-status">
          <b data-testid="v3-split-balance">{total}</b> points in total
        </p>
      ) : (
        status &&
        !paused && (
          <p className="v8s-card-status" data-testid="v3-split-hero-status">
            {status}
          </p>
        )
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

const EARN_ICON: Record<EarnCardKey, typeof UserPlus> = { connect: UserPlus, engage: MessageCircleHeart, stay: Handshake, create: PenLine, invite: Megaphone }

const EARN_COLOUR: Record<EarnCardKey, number> = { connect: 0, engage: 0, create: 4, invite: 1, stay: 3 }
/** The tiles' own short words (the card's title and full words are in its sheet). */
const EARN_TILE: Record<EarnCardKey, string> = { connect: 'Build your Clique', engage: 'Engage with your Clique', create: 'Create posts', invite: 'Invite a friend', stay: 'Stay connected' }

/** The three ways shown first: building a Clique while it is empty, else engaging with it; then creating and inviting. */
export function mainEarnCards(cards: readonly EarnCard[]): EarnCard[] {
  const first: EarnCardKey = cards.find((c) => c.key === 'connect')?.primary ? 'connect' : 'engage'
  return ([first, 'create', 'invite'] as EarnCardKey[]).flatMap((k) => cards.find((c) => c.key === k) ?? [])
}

/**
 * The page's own earn cards (earnMoreCards, gated as today): tiles (Ways to earn) or rows (the others, in History and
 * rules). Tapping one opens its full card (figure, words and action) in a sheet; focus goes back when it closes.
 */
export function EarnCardsV3({ cards, look }: { cards: EarnCard[]; look: 'tiles' | 'rows' }) {
  const [open, setOpen] = useState<EarnCardKey | null>(null)
  const card = open ? (cards.find((c) => c.key === open) ?? null) : null
  if (cards.length === 0) return null
  return (
    <>
      <ul className="sp3-earn-list" data-look={look} style={{ '--n': cards.length } as CSSProperties} data-testid={look === 'tiles' ? 'v3-split-earn-list' : 'v3-split-earn-more'}>
        {cards.map((c) => {
          const Icon = EARN_ICON[c.key]
          const figure = c.figure ?? c.value
          return (
            <li key={c.key}>
              <button type="button" className="sp3-earn-row" style={colourStyle(EARN_COLOUR[c.key])} onClick={() => setOpen(c.key)} data-testid="v3-split-earn-row" data-card={c.key} aria-haspopup="dialog">
                <Icon className="sp3-earn-icon" aria-hidden="true" />
                {figure && <span className="sp3-earn-figure">{figure.replace(/ CP$/, '')}</span>}
                {figure && / CP$/.test(figure) && <span className="sr-only"> CP, </span>}
                <span className="sp3-earn-row-title">{EARN_TILE[c.key]}</span>
              </button>
            </li>
          )
        })}
      </ul>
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
    </>
  )
}

export function HowYouEarnV3({ cards, paused }: { cards: EarnCard[]; paused: boolean }) {
  return (
    <section aria-labelledby="sp3-earn-title" className="sp3-earn" data-testid="v3-split-earn">
      <h2 id="sp3-earn-title" className="sp3-earn-title">
        Ways to earn
      </h2>
      {paused ? (
        <p className="sp3-earn-paused" data-testid="split-next-paused">
          Earning is paused right now. Points you already have are never touched by a pause.
        </p>
      ) : (
        <EarnCardsV3 cards={mainEarnCards(cards)} look="tiles" />
      )}
    </section>
  )
}

/**
 * Each row's icon in History and rules, by the row's key.
 */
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
 * History and rules: one row that says the points are simulated, opening every other section of the page, one row each.
 * A row opens in place (a disclosure button) with the section's exact content; the content stays mounted (hidden while
 * closed), so its reads, anchors and gates are the page's own, and a row whose section draws nothing is not shown. A
 * link to a section (#activity, "Rules") opens the group with it. `lead`: the other ways to earn and what earns nothing.
 */
export function MoreGroupV3({ items, open, onToggle, note, lead }: { items: MoreItem[]; open: string | null; onToggle: (key: string | null) => void; note: string; lead?: ReactNode }) {
  const [shown, setShown] = useState(false)
  const id = useId()
  const on = shown || open !== null
  useEffect(() => {
    if (open !== null) setShown(true)
  }, [open])
  return (
    <section aria-label="History and rules" className="sp3-more" data-testid="v3-split-more" data-open={on ? 'true' : undefined}>
      <h2 className="contents">
        <button
          type="button"
          className="sp3-more-head"
          aria-expanded={on}
          aria-controls={id}
          onClick={() => {
            if (on && open !== null) onToggle(null)
            setShown(!on)
          }}
          data-testid="v3-split-more-toggle"
        >
          <span className="v8s-tile" style={colourStyle(2)} aria-hidden="true">
            <Clock className="size-5" />
          </span>
          <span className="sp3-more-text">
            <span className="sp3-more-row-title">History and rules</span>
            <span className="sp3-more-status" data-testid="v3-split-disclaimer-simulated">
              {note}
            </span>
          </span>
          <ChevronRight className="sp3-more-chevron" aria-hidden="true" />
        </button>
      </h2>
      <div id={id} hidden={!on} className="sp3-more-body">
        {lead}
        <ul className="sp3-more-list">
          {items.map((it) => (
            <MoreRow key={it.key} item={it} open={open === it.key} onToggle={() => onToggle(open === it.key ? null : it.key)} />
          ))}
        </ul>
      </div>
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
        <Icon className="sp3-more-icon" aria-hidden="true" />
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
