import { useEffect, useState } from 'react'
import { useAppApi } from '../AppApiContext'
import type { InsightsCounts, InsightsPeriod, InsightsTotals } from '../api'
import { shortCount } from './otherShared'
import './other.css'

/**
 * v8 redesign (design_v3): Insights trends (O27). The member's own totals for the chosen period (others' likes,
 * comments, reactions and saves on their posts) against the period before, then the reactions they received each day.
 * Counts only: no points, no money. Hidden entirely when the read answers null (not on this database, or design_v3
 * off) or fails; a quiet placeholder while it loads.
 */
export function V8InsightsTrends({ days }: { days: number }) {
  const api = useAppApi()
  const period: InsightsPeriod = days === 7 || days === 28 || days === 30 ? days : null
  const [data, setData] = useState<InsightsTotals | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    if (!api.insightsTotals) {
      setData(null)
      return
    }
    setData(undefined)
    api.insightsTotals(period).then(
      (t) => live && setData(t),
      () => live && setData(null),
    )
    return () => {
      live = false
    }
  }, [api, period])
  if (data === null) return null
  if (data === undefined)
    return (
      <section className="v8o-trends" aria-busy="true" data-testid="v8-insights-trends-loading">
        <span className="sr-only">Loading your totals…</span>
        <div className="v8o-trend-grid" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="v8o-skel v8o-trend-skel" />
          ))}
        </div>
      </section>
    )
  const tiles: Array<{ key: keyof InsightsCounts; label: string }> = [
    { key: 'likes', label: 'Likes' },
    { key: 'comments', label: 'Comments' },
    { key: 'reactions', label: 'Reactions' },
    { key: 'saves', label: 'Saves' },
  ]
  const span = data.days ? `Last ${data.days} days` : 'All time'
  const bars = data.dailyReactions.slice(-28)
  const max = Math.max(1, ...bars.map((b) => b.count))
  const peak = bars.reduce((p, b, i) => (b.count > (bars[p]?.count ?? -1) ? i : p), 0)
  const total = bars.reduce((n, b) => n + b.count, 0)
  return (
    <section className="v8o-trends" aria-labelledby="v8-trends-title" data-testid="v8-insights-trends">
      <h2 id="v8-trends-title" className="sr-only">
        Your totals, {span.toLowerCase()}
      </h2>
      <dl className="v8o-trend-grid">
        {tiles.map((t, i) => (
          <div key={t.key} className="v8o-trend" data-tone={i} data-testid={`v8-trend-${t.key}`}>
            <dt>{t.label}</dt>
            <dd className="v8o-trend-value">{shortCount(data.totals[t.key])}</dd>
            <dd className="v8o-trend-delta">{deltaText(data.totals[t.key], data.previous?.[t.key] ?? null, data.days) ?? span}</dd>
          </div>
        ))}
      </dl>
      {bars.length > 0 && (
        <figure className="v8o-trend-chart" data-testid="v8-insights-daily">
          <figcaption>
            <b>Reactions to your posts</b>
            <span>
              {total === 1 ? '1 reaction' : `${shortCount(total)} reactions`} · Reposts {shortCount(data.totals.reposts)}
            </span>
          </figcaption>
          <div className="v8o-bars" role="img" aria-label={`Reactions each day, ${span.toLowerCase()}: ${bars.map((b) => `${longDay(b.day)} ${b.count}`).join(', ')}`}>
            {bars.map((b, i) => (
              <span key={b.day} className="v8o-bar" data-peak={i === peak && b.count > 0 ? '' : undefined}>
                <i style={{ height: `${Math.max(4, Math.round((b.count / max) * 100))}%` }} />
                {bars.length <= 7 && <small aria-hidden="true">{dayLabel(b.day, bars.length)}</small>}
              </span>
            ))}
          </div>
        </figure>
      )}
    </section>
  )
}

/** "+18% vs previous 7 days", "Same as previous 7 days", or null when there is nothing to compare. */
export function deltaText(now: number, before: number | null, days: number | null): string | null {
  if (before === null || days === null) return null
  const was = `previous ${days} days`
  if (now === before) return `Same as ${was}`
  if (before === 0) return `+${shortCount(now)} vs ${was}`
  const pct = Math.round(((now - before) / before) * 100)
  return `${pct > 0 ? '+' : '−'}${Math.abs(pct)}% vs ${was}`
}

function dayLabel(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00`)
  if (Number.isNaN(d.getTime())) return day
  return n <= 7 ? d.toLocaleDateString('en', { weekday: 'narrow' }) : d.toLocaleDateString('en', { month: 'short', day: 'numeric' })
}

function longDay(day: string): string {
  const d = new Date(`${day}T12:00:00`)
  return Number.isNaN(d.getTime()) ? day : d.toLocaleDateString('en', { weekday: 'short', month: 'short', day: 'numeric' })
}
