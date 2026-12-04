import type { ConnectionProgress, LatestAward, PointsEntry } from './api'
import { POINTS_COPY } from './pointsCopy'

/**
 * SP-UX-002 UX-41: the shared Connection Points store, as pure functions.
 *
 * ConnectionProvider (connection.tsx) holds one state built from these, read
 * by the Score chip, the Score sheet, My Split and Boost your score, so every
 * screen shows the same authoritative balance. Nothing is estimated: an
 * award is added only once the server has confirmed it (app_latest_award, a
 * video report or a new ledger row in app_my_points_history), by exactly the
 * amount the server recorded, and the next server read always wins.
 *
 * Each award is counted once, by its key: the ledger row id when the history
 * read shows it, otherwise the post and action (the server awards once per
 * member, post and action). Pending awards (referral review, integrity hold)
 * are kept apart and never added to the score, today or the progress.
 */

export type AwardTarget = { postId: string; action: string }

export type Float = { id: number; anchor: string; text: string }
export type Milestone = { id: number; key: string; title: string; detail: string }
export type Pending = { points: number; referrals: number }

export type PointsState = {
  /** The server's progress with confirmed awards applied until the next read. Undefined while loading, null where unavailable. */
  progress: ConnectionProgress | null | undefined
  /** Rewards paused for everyone (app_features().rewards false). */
  paused: boolean
  pending: Pending
  /** Points confirmed since this visit began. */
  session: number
  /** Award keys already counted (ledger ids as "l:<id>", or "p:<post>:<action>"). */
  claimed: string[]
  /** The newest ledger id seen when the visit began: older rows are never new. Null until the first history read. */
  baseline: number | null
  floats: Float[]
  milestone: Milestone | null
  /** What screen readers hear next (polite), with an id so the same words can be said again for a new award. */
  spoken: { id: number; text: string } | null
  /** Delayed awards to show as a message (not beside an action). */
  notice: { id: number; title: string; detail: string } | null
  /** Milestone keys already shown, so a level is recognized once. */
  recognized: string[]
  seq: number
}

export const initialPoints = (saved?: Partial<Pick<PointsState, 'session' | 'claimed'>> | null): PointsState => ({
  progress: undefined,
  paused: false,
  pending: { points: 0, referrals: 0 },
  session: saved?.session ?? 0,
  claimed: saved?.claimed ?? [],
  baseline: null,
  floats: [],
  milestone: null,
  spoken: null,
  notice: null,
  recognized: [],
  seq: 0,
})

export const fmtCp = (n: number) => n.toLocaleString('en-US')
const COUNTED = new Set(['recognized', 'approved', 'settled'])
/** Actions whose award arrives later, from someone else's action or a review. */
const DELAYED = new Set(['external_share', 'qualified_referral', 'qualified_referral_recognition', 'own_audience_referral'])

/** The level the server would report for a score (sim.connection_level): the highest threshold reached, and integer progress to the next. */
export function applyAward(p: ConnectionProgress, points: number): ConnectionProgress {
  if (points <= 0) return p
  const score = p.score + points
  const next: ConnectionProgress = { ...p, score, today: p.today + points, thisMonth: p.thisMonth + points, unsettled: p.unifiedEconomy ? p.unsettled + points : p.unsettled }
  const levels = [...p.levels].sort((a, b) => a.threshold - b.threshold)
  if (levels.length === 0) {
    if (p.remaining !== null) next.remaining = Math.max(0, p.remaining - points)
    return next
  }
  const cur = [...levels].reverse().find((l) => l.threshold <= score) ?? levels[0]
  const nxt = levels.find((l) => l.threshold > score) ?? null
  next.level = cur.level
  next.levelName = cur.name
  next.nextLevel = nxt?.level ?? null
  next.nextName = nxt?.name ?? null
  next.nextThreshold = nxt?.threshold ?? null
  next.remaining = nxt ? nxt.threshold - score : null
  next.progressPct = nxt ? Math.min(100, Math.max(0, Math.floor(((score - cur.threshold) * 100) / (nxt.threshold - cur.threshold)))) : 100
  return next
}

/** A new level, or the qualification target newly met (the server's flag), between two reads. */
export function milestoneBetween(before: ConnectionProgress | null | undefined, after: ConnectionProgress | null | undefined): Omit<Milestone, 'id'> | null {
  if (!before || !after) return null
  if (after.meetsQualificationTarget && !before.meetsQualificationTarget && after.unifiedEconomy && !after.qualified)
    return { key: 'qualification', title: POINTS_COPY.levelUp(fmtCp(after.qualificationTarget)), detail: POINTS_COPY.qualificationReached(fmtCp(after.qualificationTarget)) }
  if (after.level > before.level) return { key: `level:${after.level}`, title: POINTS_COPY.levelUp(after.levelName), detail: POINTS_COPY.levelUpDetail(after.level, after.levelName) }
  return null
}

/** Points recorded but not counted: pending-review rows in the score's currency, and (one-currency economy off) referrals waiting for review. */
export function pendingFrom(rows: PointsEntry[], p: ConnectionProgress | null | undefined): Pending {
  let points = 0
  let referrals = 0
  const unified = p?.unifiedEconomy === true
  for (const r of rows) {
    if (r.status !== 'pending_review' || r.points <= 0) continue
    // With the economy off, a referral's reward-eligible entry isn't Connection Points; its recognition comes on approval.
    if (!unified && r.redeemable) referrals++
    else points += r.points
  }
  return { points: points + (unified && p && !p.qualified ? Math.max(0, p.onHold) : 0), referrals }
}

export type PointsAction =
  | { type: 'loaded'; progress: ConnectionProgress | null; paused?: boolean; rows?: PointsEntry[] | null; inFlight?: string[] }
  /** float: shown beside the action; speak: said in the store's polite region (when no message says it already). */
  | { type: 'award'; target: AwardTarget; award: LatestAward; rows: PointsEntry[] | null; float: boolean; speak: boolean }
  /**
   * The loyalty member experience (L2): a server-confirmed loyalty award for a post (app_loyalty_award), counted
   * once per post in "this session". The balance itself is read again from the server (app_points_balance); the
   * legacy score and progress are not moved by it (they are another ledger).
   */
  | { type: 'loyalty-award'; postId: string; points: number }
  | { type: 'float-done'; id: number }
  | { type: 'milestone-done'; id: number }
  | { type: 'unavailable' }

export const postKey = (t: AwardTarget) => `p:${t.postId}:${t.action}`

/** The ledger row for this post and action that the visit hasn't counted yet, if the history read shows one. */
function freshRow(s: PointsState, rows: PointsEntry[], t: AwardTarget): { row: PointsEntry | null; old: boolean } {
  const mine = rows.filter((r) => r.postId === t.postId && r.action === t.action && r.points > 0)
  if (mine.length === 0) return { row: null, old: false }
  const row = mine.find((r) => !s.claimed.includes(`l:${r.id}`) && (s.baseline === null || r.id > s.baseline)) ?? null
  // Only rows this visit already knew about: the award is an earlier one (an unsave and save again earns nothing).
  return { row, old: row === null }
}

/** A milestone between two values of the progress, recognized once; said after the award's own words (prefix), in one polite message. */
function withMilestone(s: PointsState, before: ConnectionProgress | null | undefined, after: ConnectionProgress | null | undefined, prefix?: string): Pick<PointsState, 'milestone' | 'recognized' | 'seq' | 'spoken'> {
  const m = milestoneBetween(before, after)
  if (!m || s.recognized.includes(m.key) || !after) return { milestone: s.milestone, recognized: s.recognized, seq: s.seq, spoken: s.spoken }
  const seq = s.seq + 1
  const milestone: Milestone = { id: seq, ...m }
  const spoken = { id: seq, text: [prefix, `${m.title}. ${m.detail}`].filter(Boolean).join(' ') }
  return { milestone, recognized: [...s.recognized, m.key], seq, spoken }
}

export function pointsReducer(s: PointsState, a: PointsAction): PointsState {
  switch (a.type) {
    case 'unavailable':
      return { ...s, progress: null }
    case 'loaded': {
      const paused = a.paused ?? s.paused
      let next: PointsState = { ...s, progress: a.progress, paused }
      if (a.rows) {
        const newest = a.rows.reduce((m, r) => Math.max(m, r.id), 0)
        next.pending = paused ? { points: 0, referrals: 0 } : pendingFrom(a.rows, a.progress)
        if (s.baseline === null) next.baseline = newest
        else if (!paused) {
          // Awards that arrived on their own (a verified share, an approved referral): counted once, said once.
          const inFlight = new Set(a.inFlight ?? [])
          const fresh = a.rows.filter(
            (r) => r.id > s.baseline! && !s.claimed.includes(`l:${r.id}`) && !(r.postId && s.claimed.includes(`p:${r.postId}:${r.action}`)) && !(r.postId && inFlight.has(`p:${r.postId}:${r.action}`)),
          )
          // The score's currency only (sim.connection_score: not redeemable, or in the one-currency economy).
          const counted = fresh.filter((r) => r.points > 0 && COUNTED.has(r.status) && (!r.redeemable || a.progress?.unifiedEconomy === true))
          const delayed = counted.filter((r) => DELAYED.has(r.action) || !r.postId)
          next.claimed = [...s.claimed, ...fresh.map((r) => `l:${r.id}`)]
          const add = counted.reduce((n, r) => n + r.points, 0)
          if (add > 0) next.session = s.session + add
          if (delayed.length > 0) {
            const total = delayed.reduce((n, r) => n + r.points, 0)
            const first = delayed[0]
            const label = delayed.length === 1 ? (POINTS_COPY.delayedLabel[first.action] ?? POINTS_COPY.delayedDefault) : POINTS_COPY.delayedDefault
            next.seq = next.seq + 1
            // Shown (and said) as a message by RecognitionProvider: there is no action to show it beside.
            next.notice = { id: next.seq, title: POINTS_COPY.delayed(label, fmtCp(total)), detail: '' }
          }
        }
      }
      if (paused) next = { ...next, floats: [], pending: { points: 0, referrals: 0 } }
      // A level reached through activity elsewhere is recognized too (never on the first read).
      if (s.progress && a.progress && !paused) next = { ...next, ...withMilestone(next, s.progress, a.progress) }
      return next
    }
    case 'award': {
      const { target, award } = a
      if (s.paused) return s
      if (award.status !== 'recognized' && award.status !== 'pending_review' && award.status !== 'held') return s
      if (award.points <= 0) return s
      let key = postKey(target)
      let points = award.points
      if (a.rows) {
        const { row, old } = freshRow(s, a.rows, target)
        if (old) return s
        if (row) {
          key = `l:${row.id}`
          points = row.points
        }
      }
      if (s.claimed.includes(key) || s.claimed.includes(postKey(target))) return s
      const claimed = [...s.claimed, key, ...(key === postKey(target) ? [] : [postKey(target)])]
      const seq = s.seq + 1
      if (award.status !== 'recognized') {
        // Pending or on hold: said, kept apart, never added to the score, today or the progress.
        return { ...s, claimed, seq, pending: award.status === 'pending_review' ? { ...s.pending, points: s.pending.points + points } : s.pending }
      }
      // Where the score isn't available (null), the award is still counted once and said; there is just no score to move.
      const progress = s.progress ? applyAward(s.progress, points) : s.progress
      const floats = a.float ? [...s.floats.filter((f) => f.anchor !== postKey(target)), { id: seq, anchor: postKey(target), text: POINTS_COPY.float(fmtCp(points)) }] : s.floats
      const words = POINTS_COPY.spoken(fmtCp(points), award.clique)
      const spoken = a.speak ? { id: seq, text: words } : s.spoken
      const base: PointsState = { ...s, progress, claimed, seq, session: s.session + points, floats, spoken }
      return { ...base, ...withMilestone(base, s.progress, progress, a.speak ? words : undefined) }
    }
    case 'loyalty-award': {
      const key = `y:${a.postId}`
      if (s.paused || a.points <= 0 || s.claimed.includes(key)) return s
      return { ...s, claimed: [...s.claimed, key], session: s.session + a.points }
    }
    case 'float-done':
      return { ...s, floats: s.floats.filter((f) => f.id !== a.id) }
    case 'milestone-done':
      return s.milestone?.id === a.id ? { ...s, milestone: null } : s
  }
}

