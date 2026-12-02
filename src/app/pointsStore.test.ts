import { describe, expect, it } from 'vitest'
import type { ConnectionProgress, PointsEntry } from './api'
import { applyAward, initialPoints, pendingFrom, pointsReducer, type PointsState } from './pointsStore'

const LEVELS = [
  { level: 1, name: 'Member', threshold: 0 },
  { level: 2, name: 'Connector', threshold: 100 },
  { level: 3, name: 'Contributor', threshold: 500 },
]
const progress = (score: number, extra: Partial<ConnectionProgress> = {}): ConnectionProgress => ({
  score,
  today: 10,
  level: score >= 500 ? 3 : score >= 100 ? 2 : 1,
  levelName: score >= 500 ? 'Contributor' : score >= 100 ? 'Connector' : 'Member',
  nextLevel: score >= 500 ? null : score >= 100 ? 3 : 2,
  nextName: score >= 500 ? null : score >= 100 ? 'Contributor' : 'Connector',
  nextThreshold: score >= 500 ? null : score >= 100 ? 500 : 100,
  remaining: score >= 500 ? null : score >= 100 ? 500 - score : 100 - score,
  progressPct: 0,
  qualificationTarget: 2500,
  cliqueMultiplier: 5,
  levels: LEVELS,
  thisMonth: 100,
  dailyLimit: 200,
  meetsQualificationTarget: false,
  unifiedEconomy: true,
  unsettled: 0,
  settled: 0,
  onHold: 0,
  qualified: false,
  qualificationState: 'not_eligible',
  eligibilityPaused: false,
  settledLockedCents: 0,
  settledUnlockedCents: 0,
  onHoldCents: 0,
  ...extra,
})
const row = (id: number, action: string, points: number, postId: string | null, status = 'recognized', redeemable = false): PointsEntry => ({
  id,
  action,
  points,
  redeemable,
  status,
  createdAt: '2026-12-01T10:00:00Z',
  creator: null,
  postId,
})
const loaded = (score: number, rows: PointsEntry[], paused = false): PointsState =>
  pointsReducer(initialPoints(), { type: 'loaded', progress: progress(score), rows, paused })

describe('SP-UX-002 UX-41 points store', () => {
  it('adds exactly the ledger row amount, not the award estimate, once per key', () => {
    let s = loaded(240, [row(1, 'save', 2, 'old')])
    const rows = [row(2, 'save', 10, 'p1'), row(1, 'save', 2, 'old')]
    s = pointsReducer(s, { type: 'award', target: { postId: 'p1', action: 'save' }, award: { status: 'recognized', points: 2, clique: true }, rows, float: true, speak: true })
    expect(s.progress?.score).toBe(250)
    expect(s.session).toBe(10)
    expect(s.floats.map((f) => f.text)).toEqual(['+10 CP'])
    const again = pointsReducer(s, { type: 'award', target: { postId: 'p1', action: 'save' }, award: { status: 'recognized', points: 10, clique: true }, rows, float: true, speak: true })
    expect(again).toBe(s)
    // The background re-read of the same row adds nothing more.
    const reread = pointsReducer(s, { type: 'loaded', progress: progress(250), rows })
    expect(reread.session).toBe(10)
    expect(reread.notice).toBeNull()
  })

  it('a like or a zero-point action changes nothing', () => {
    const s = loaded(240, [])
    expect(pointsReducer(s, { type: 'award', target: { postId: 'p', action: 'like' }, award: { status: 'none', points: 0, clique: false }, rows: [], float: true, speak: true })).toBe(s)
    expect(pointsReducer(s, { type: 'award', target: { postId: 'p', action: 'save' }, award: { status: 'recognized', points: 0, clique: false }, rows: [], float: true, speak: true })).toBe(s)
  })

  it('keeps pending apart from the score and progress, and paused shows neither awards nor pending', () => {
    const rows = [row(5, 'qualified_referral', 20, null, 'pending_review', true)]
    expect(pendingFrom(rows, progress(240))).toEqual({ points: 20, referrals: 0 })
    const s = loaded(240, rows)
    expect(s.progress?.score).toBe(240)
    expect(s.pending.points).toBe(20)
    const p = loaded(240, rows, true)
    expect(p.pending).toEqual({ points: 0, referrals: 0 })
    expect(pointsReducer(p, { type: 'award', target: { postId: 'x', action: 'save' }, award: { status: 'recognized', points: 2, clique: false }, rows: [], float: true, speak: true })).toBe(p)
  })

  it('moves the level with the award and recognizes it once', () => {
    expect(applyAward(progress(495), 5).levelName).toBe('Contributor')
    let s = loaded(495, [])
    s = pointsReducer(s, { type: 'award', target: { postId: 'p', action: 'repost' }, award: { status: 'recognized', points: 5, clique: false }, rows: null, float: false, speak: true })
    expect(s.milestone?.key).toBe('level:3')
    const r = pointsReducer(s, { type: 'loaded', progress: progress(500), rows: [] })
    expect(r.milestone?.id).toBe(s.milestone?.id)
  })
})
