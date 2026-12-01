import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { PointsEntry } from './api'
import { ACTION_LABEL, GAM2_ACTIONS, actionLabel, entryTags, recentSources } from './pointsLabels'

const entry = (over: Partial<PointsEntry>): PointsEntry => ({
  id: 1,
  action: 'save',
  points: 2,
  redeemable: false,
  status: 'recognized',
  createdAt: '2026-11-30T12:00:00Z',
  creator: null,
  postId: null,
  ...over,
})

describe('My Split activity labels (SP-UX-001 UX-12)', () => {
  it('every gam2-v1 action has a plain label, and video_completion is never shown as its raw key', () => {
    // The actions the point rules allow (20261230000000's check constraint), read from the migration itself.
    const sql = readFileSync(join(__dirname, '..', '..', 'supabase', 'migrations', '20261230000000_connection_progression.sql'), 'utf8')
    const check = sql.slice(sql.indexOf('add constraint point_rules_action_check'))
    const allowed = [...check.slice(0, check.indexOf(');')).matchAll(/'([a-z_]+)'/g)].map((m) => m[1])
    expect(allowed.length).toBeGreaterThan(10)
    expect([...allowed].sort()).toEqual([...GAM2_ACTIONS].sort())
    for (const a of allowed) {
      expect(ACTION_LABEL[a]).toBeTruthy()
      expect(actionLabel(a)).not.toMatch(/_/)
    }
    expect(actionLabel('video_completion')).toBe('Watched a video through')
  })

  it('an unknown action is still shown in words', () => {
    expect(actionLabel('new_kind_of_thing')).toBe('New kind of thing')
  })

  it('tags only what the history says: Reviewed after an approval; no Clique or recognition-only guesses', () => {
    expect(entryTags(entry({ status: 'approved' }))).toEqual(['Reviewed'])
    expect(entryTags(entry({ status: 'recognized', points: 10 }))).toEqual([])
    expect(entryTags(entry({ status: 'pending_review' }))).toEqual(['Waiting for review'])
    expect(entryTags(entry({ status: 'reversal', points: -2 }))).toEqual(['Reversed'])
  })
})

describe('"Where your points came from" (recent, from the loaded history)', () => {
  it('sums by category, cancels reversals, leaves out reviews in progress, largest first', () => {
    const rows = [
      entry({ id: 9, action: 'save', points: 2 }),
      entry({ id: 8, action: 'save', points: 10 }),
      entry({ id: 7, action: 'repost', points: 5 }),
      entry({ id: 6, action: 'meaningful_comment', points: 3, status: 'reversal' }),
      entry({ id: 5, action: 'meaningful_comment', points: -3, status: 'reversal' }),
      entry({ id: 4, action: 'qualified_referral_recognition', points: 20, status: 'pending_review' }),
      entry({ id: 3, action: 'video_completion', points: 3 }),
    ]
    expect(recentSources(rows)).toEqual([
      { label: 'Saves', points: 12 },
      { label: 'Shares with followers', points: 5 },
      { label: 'Videos watched', points: 3 },
    ])
    expect(recentSources([])).toEqual([])
  })
})
