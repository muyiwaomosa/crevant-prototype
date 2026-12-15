import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { PointsEntry } from './api'
import { useAppApi } from './AppApiContext'
import { profilePath } from './components'
import { fmt } from './connection'
import { usePilotSplitOn } from './pilotSplit'
import { actionLabel, recentByCreator } from './pointsLabels'

/**
 * SP-PRODUCT-004 (founder decision, Dec 15): My Split's per creator breakdown, design_v2 only. A table of the
 * creators behind the member's recent Connection Points with a total, each row opening onto the entries behind it.
 *
 * Every number is a sum of points the server already recorded (the same history rows and the same exclusions as
 * "Where your points came from"); nothing about how points are earned or counted changes. A relationship level is
 * shown only where the server has one per creator, which today is the pilot preview while pilot_split is on, and it
 * is labelled as the pilot's.
 */

const day = new Intl.DateTimeFormat('en-CA', { month: 'short', day: 'numeric' })

/** Creator username → the pilot's level name, while the pilot preview is on; empty otherwise. */
function usePilotLevels(): Map<string, string> {
  const api = useAppApi()
  const on = usePilotSplitOn()
  const [levels, setLevels] = useState<Map<string, string>>(() => new Map())
  useEffect(() => {
    let live = true
    if (!on || !api.myPilotSplit) return
    api.myPilotSplit().then(
      (data) => live && data && setLevels(new Map(data.relationships.map((r) => [r.creator.username, r.levelName]))),
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [api, on])
  return on ? levels : new Map()
}

export function CreatorBreakdownPanel({ rows }: { rows: PointsEntry[] | undefined }) {
  const levels = usePilotLevels()
  if (rows === undefined) return null
  const creators = recentByCreator(rows)
  const total = creators.reduce((n, c) => n + c.points, 0)
  const anyLevel = creators.some((c) => levels.has(c.username))
  return (
    <article aria-labelledby="split-by-creator-title" className="grid gap-2.5 rounded-[18px] border border-hairline bg-card p-3.5" data-testid="split-by-creator">
      <h2 id="split-by-creator-title" className="font-display text-base font-extrabold leading-snug tracking-[-0.01em] text-ink-900">
        Points by creator
      </h2>
      {creators.length === 0 ? (
        <p className="text-sm text-ink-700" data-testid="split-by-creator-empty">
          When you earn Connection Points on a creator's posts, they show here by creator.
        </p>
      ) : (
        <table className="w-full border-collapse text-meta text-ink-900" data-testid="split-by-creator-table">
          <thead>
            <tr className="border-b border-hairline text-left text-caption text-ink-500">
              <th scope="col" className="py-1.5 font-semibold">Creator</th>
              <th scope="col" className="py-1.5 text-right font-semibold">Connection Points</th>
            </tr>
          </thead>
          <tbody>
            {creators.map((c) => {
              const to = profilePath(c)
              const level = levels.get(c.username)
              return (
                <tr key={c.username} className="border-b border-hairline align-top" data-testid="split-by-creator-row">
                  <td className="py-2 pr-2">
                    <details>
                      <summary className="cursor-pointer list-none">
                        {to ? (
                          <Link to={to} className="font-semibold text-ink-900 hover:underline">
                            {c.displayName}
                          </Link>
                        ) : (
                          <span className="font-semibold">{c.displayName}</span>
                        )}
                        <span className="block text-caption text-ink-500">
                          {c.entries.length === 1 ? '1 entry' : `${c.entries.length} entries`}
                          {level && <span data-testid="split-by-creator-level"> · Pilot level: {level}</span>}
                          <span className="text-brand-600"> · Show history</span>
                        </span>
                      </summary>
                      <ul className="mt-1.5 grid gap-1" data-testid="split-by-creator-history">
                        {c.entries.map((e) => (
                          <li key={e.id} className="flex justify-between gap-2 text-caption text-ink-700">
                            <span>
                              {actionLabel(e.action)} · {day.format(new Date(e.createdAt))}
                            </span>
                            <span className="tabular-nums">{fmt(e.points)}</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  </td>
                  <td className="py-2 text-right font-semibold tabular-nums">{fmt(c.points)}</td>
                </tr>
              )
            })}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" className="pt-2 text-left font-bold">Total</th>
              <td className="pt-2 text-right font-bold tabular-nums" data-testid="split-by-creator-total">
                {fmt(total)}
              </td>
            </tr>
          </tfoot>
        </table>
      )}
      <p className="text-caption text-ink-500" data-testid="split-by-creator-note">
        Recent: your latest activity only, so it may not add up to your score. Points waiting for review, and points that
        don't come from a creator's post (like referrals), aren't included.
        {anyLevel && ' Pilot levels come from the pilot preview, a simulation: nothing there is paid or redeemable.'}
      </p>
    </article>
  )
}
