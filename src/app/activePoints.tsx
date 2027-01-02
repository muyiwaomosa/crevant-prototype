import { useEffect, useRef, useState } from 'react'
import type { ActivePoints, ActivePointsKind, AppApi } from './api'
import { ACTIVE_POINTS_KINDS } from './api'

/**
 * Active points (active_points, 20270207000000; founder decision, Jan 2, 2027): creators earn a point for each person who
 * sees a post for the first time; members earn for adding a creator to their Clique, a real comment and coming back.
 * The server counts; this keeps the member's own totals up to date while the app is open, and says what just arrived.
 * Simulated: no cash value, never redeemable.
 */

/** How often the totals are read while the app is on screen; slower once nothing has moved for a while. */
export const ACTIVE_POLL_MS = 12_000
export const ACTIVE_POLL_QUIET_MS = 45_000
const QUIET_AFTER = 10
/** How long a gain stays on screen; a milestone a little longer. */
export const GAIN_MS = 4_000
export const MILESTONE_MS = 8_000

export const ACTIVE_NO_LIKES_LINE = 'No need to like anything to earn.'

const fmt = (n: number) => n.toLocaleString('en-US')

/** What just arrived. `away`: earned since the member last had the app open. `milestone`: a round number just passed. */
export type ActiveGain = { id: number; points: number; away: boolean; milestone: number | null; kinds: Partial<Record<ActivePointsKind, number>> }
/** off: the database has none. once: nothing counts now, but points already earned still show. live: kept up to date. */
export type ActiveMode = 'off' | 'once' | 'live'

/** 50, 100, 250, 500, 1,000, 2,500, 5,000, and on in the same steps. */
export function nextMilestone(total: number): number {
  if (total < 50) return 50
  for (let ten = 100; ; ten *= 10) for (const m of [ten, ten * 2.5, ten * 5]) if (total < m) return m
}
export function lastMilestone(total: number): number {
  let m = 0
  while (nextMilestone(m) <= total) m = nextMilestone(m)
  return m
}

/** What grew between two reads; null when nothing did (a correction down is shown, never celebrated). */
export function gainBetween(before: ActivePoints | { total: number; kinds?: undefined }, now: ActivePoints, id: number, away = false): ActiveGain | null {
  const points = now.total - before.total
  if (points <= 0) return null
  const reached = lastMilestone(now.total)
  const kinds: ActiveGain['kinds'] = {}
  if (before.kinds) for (const k of ACTIVE_POINTS_KINDS) if (now.kinds[k].points > before.kinds[k].points) kinds[k] = now.kinds[k].points - before.kinds[k].points
  return { id, points, away, milestone: reached > before.total ? reached : null, kinds }
}

const seenKey = (member: string) => `splitpost.active.${member}`
function readSeen(member: string): number | null {
  try {
    const raw = window.localStorage.getItem(seenKey(member))
    const n = raw === null ? NaN : Number(raw)
    return Number.isFinite(n) && n >= 0 ? n : null
  } catch {
    return null
  }
}
function saveSeen(member: string, total: number) {
  try {
    window.localStorage.setItem(seenKey(member), String(total))
  } catch {
    // A courtesy only: without it, nothing is said about points earned while away.
  }
}

export function useActivePoints(api: AppApi, member: string | undefined, mode: ActiveMode): { active: ActivePoints | null; gain: ActiveGain | null } {
  const [active, setActive] = useState<ActivePoints | null>(null)
  const [gain, setGain] = useState<ActiveGain | null>(null)
  const known = useRef<ActivePoints | null>(null)
  useEffect(() => {
    known.current = null
    setActive(null)
    setGain(null)
  }, [member])
  useEffect(() => {
    if (mode === 'off' || !api.activePoints) return
    let live = true
    let timer: number | undefined
    let still = 0
    let failures = 0
    let reading = false
    const plan = () => {
      window.clearTimeout(timer)
      if (!live || mode !== 'live' || document.visibilityState !== 'visible') return
      const wait = failures > 0 ? Math.min(ACTIVE_POLL_MS * 2 ** failures, 300_000) : still >= QUIET_AFTER ? ACTIVE_POLL_QUIET_MS : ACTIVE_POLL_MS
      timer = window.setTimeout(() => void read(), wait)
    }
    const read = async () => {
      if (reading) return
      reading = true
      try {
        const now = await api.activePoints!()
        if (!live) return
        failures = 0
        if (now) {
          const before = known.current
          const seen = before || !member ? null : readSeen(member)
          const grew = before ? gainBetween(before, now, Date.now()) : seen !== null ? gainBetween({ total: seen }, now, Date.now(), true) : null
          const same = before !== null && before.total === now.total && before.today === now.today && before.earning === now.earning
          still = same ? still + 1 : 0
          known.current = now
          if (!same) setActive(now)
          if (grew) setGain(grew)
          if (member) saveSeen(member, now.total)
        }
      } catch {
        // A failed read keeps what was known, and waits longer before the next one.
        failures += 1
      } finally {
        reading = false
        plan()
      }
    }
    const back = () => {
      if (document.visibilityState !== 'visible') return window.clearTimeout(timer)
      still = 0
      void read()
    }
    void read()
    if (mode === 'live') document.addEventListener('visibilitychange', back)
    return () => {
      live = false
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', back)
    }
  }, [api, member, mode])
  const id = gain?.id
  const big = gain?.milestone != null
  useEffect(() => {
    if (id === undefined) return
    const t = window.setTimeout(() => setGain((g) => (g?.id === id ? null : g)), big ? MILESTONE_MS : GAIN_MS)
    return () => window.clearTimeout(t)
  }, [id, big])
  return { active, gain }
}

/** The gain in words, once, for screen readers. */
export function ActivePointsSpoken({ active, gain }: { active: ActivePoints | null; gain: ActiveGain | null }) {
  if (!active) return null
  return (
    <p className="sr-only" role="status" data-testid="active-points-spoken">
      {gain
        ? `${fmt(gain.points)} ${gain.points === 1 ? 'point' : 'points'} earned${gain.away ? ' while you were away' : ''}.${gain.milestone ? ` You passed ${fmt(gain.milestone)} points.` : ''}`
        : ''}
    </p>
  )
}

/** "+3" beside the balance in the header, for a few seconds. Said by ActivePointsSpoken, so hidden here. */
export function GainPop({ gain }: { gain: ActiveGain | null | undefined }) {
  if (!gain) return null
  return (
    <span key={gain.id} className="ap-pop" aria-hidden="true" data-testid="header-points-gain">
      +{fmt(gain.points)}
    </span>
  )
}
