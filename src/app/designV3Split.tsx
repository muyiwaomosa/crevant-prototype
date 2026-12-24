import { ProgressRing } from './splitJourney'
import { fmt } from './connection'
import type { DayEntry, JourneyGoal } from './splitJourneyModel'

/**
 * Premium redesign, PR B (design_v3): the top of My Split. The ring (cobalt on its track, never a tick), the balance in
 * its centre, "Simulated" beside the name, and this week in plain figures, all from the member's own points as the page
 * already reads them (the loyalty activity, else the points history). Nothing here is a promise or a new claim: points
 * stay simulated with no cash value, and the earning rules are the page's own (How you earn, below).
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

export function SplitRingV3({ balance, goal, entries, paused }: { balance: number | null; goal: JourneyGoal | null; entries: readonly DayEntry[] | null | undefined; paused: boolean }) {
  const week = weekSummary(entries)
  const pct = ringPct(goal)
  return (
    <section aria-labelledby="sp3-split-title" className="sp3-split-hero" data-testid="v3-split-hero">
      <div className="sp3-split-ring" data-testid="v3-split-ring" data-pct={pct}>
        <ProgressRing pct={pct} size={184} stroke={14} testId="v3-split-ring-svg" />
        <span className="sp3-split-centre" aria-hidden="true">
          <span className="sp3-split-figure" data-testid="v3-split-balance">
            {balance === null ? '–' : fmt(balance)}
          </span>
          <span className="sp3-split-unit">CP</span>
        </span>
      </div>
      <h2 id="sp3-split-title" className="sp3-split-title">
        Connection Points <span className="sp3-split-chip">Simulated</span>
      </h2>
      <p className="sr-only">{balance === null ? 'Your Connection Points will show here.' : `${fmt(balance)} Connection Points, simulated.`}</p>
      {week && (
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
          {week.pending > 0 && <p className="sp3-split-week-note">{fmt(week.pending)} CP being checked, not counted yet.</p>}
          {paused && <p className="sp3-split-week-note">Earning is paused right now.</p>}
        </div>
      )}
    </section>
  )
}
