import { describe, expect, it } from 'vitest'
import type { ConnectionProgress, PointsScheduleItem } from './api'
import { awardText, legacyRewardsRetired, withoutLegacyLimits, withoutLegacySchedule } from './connection'
import { withoutLegacyRules, type BoostView } from './boost'

// The legacy handover (20270116000000): with clique_loyalty on, or once legacy content awards are retired, the legacy
// per-action rewards are over in the app; without either (member Production today) nothing changes.
describe('the legacy handover in the app', () => {
  it('is in effect with clique_loyalty on or legacy content retired, never when app_features names neither', () => {
    expect(legacyRewardsRetired({ cliqueLoyalty: true })).toBe(true)
    expect(legacyRewardsRetired({ cliqueLoyalty: false, legacyContentRetired: true })).toBe(true)
    expect(legacyRewardsRetired({ cliqueLoyalty: false, legacyContentRetired: false })).toBe(false)
    expect(legacyRewardsRetired({})).toBe(false)
    expect(legacyRewardsRetired(null)).toBe(false)
  })

  it('says no legacy award or daily limit after the handover, and exactly what it said before otherwise', () => {
    const limit = { status: 'limit_reached', points: 0, clique: false } as const
    const award = { status: 'recognized', points: 15, clique: true } as const
    expect(awardText(limit)).toEqual({ title: 'Daily points limit reached', detail: "You've reached today's points limit for this. You can keep engaging; points start again tomorrow." })
    expect(awardText(award)).toEqual({ title: '+15 Connection Points', detail: 'Thanks for supporting someone in your Clique!' })
    expect(awardText(limit, true)).toBeNull()
    expect(awardText(award, true)).toBeNull()
    expect(awardText({ status: 'pending_review', points: 20, clique: false }, true)).toBeNull()
  })

  it('keeps only the referral rows of the schedule, with no daily limit or Clique figure', () => {
    const schedule: PointsScheduleItem[] = [
      { action: 'save', label: 'Save a post', general: 2, clique: 10, dailyLimit: 5 },
      { action: 'repost', label: 'Repost', general: 5, clique: 25, dailyLimit: 3 },
      { action: 'original_post', label: 'Original post', general: 1, clique: null, dailyLimit: 2 },
      { action: 'qualified_referral', label: 'Qualified referral', general: 20, clique: null, dailyLimit: 2 },
    ]
    expect(withoutLegacySchedule(schedule)).toEqual([{ action: 'qualified_referral', label: 'Qualified referral', general: 20, clique: null, dailyLimit: null }])
  })

  it('drops the daily total and the Clique multiplier from the progress, keeping the score and points', () => {
    const p = { score: 1234, today: 200, thisMonth: 340, dailyLimit: 200, cliqueMultiplier: 5 } as unknown as ConnectionProgress
    expect(withoutLegacyLimits(p)).toMatchObject({ score: 1234, today: 200, thisMonth: 340, dailyLimit: 0, cliqueMultiplier: 1 })
  })

  it('Boost your score keeps referrals and the server figures, and no legacy way to earn, limit or multiplier', () => {
    const v = {
      source: 'overview', paused: false, score: 1225, qualifyingScore: 1200, target: 2500, meets: false, level: 3, levelName: 'Contributor', nextName: 'Influencer',
      remaining: 1275, today: 12, thisMonth: 240,
      earn: [
        { action: 'save', label: 'Save', general: 2, clique: 10, dailyLimit: 5, leftToday: 4 },
        { action: 'qualified_referral', label: 'Qualified referral', general: 20, clique: null, dailyLimit: 2, leftToday: 2 },
      ],
      zero: [{ action: 'like', label: 'Like a post' }], dailyLimit: 200, dailyLeft: 188, creatorDailyLimit: 100,
      clique: { multiplier: 5, minAgeHours: 24, ready: 0, waiting: 1 }, video: { minSeconds: 10, requiredShare: 0.9 }, shareVerified: true, duplicateWindowDays: 7,
      recent: [{ action: 'save', points: 10, clique: true, status: 'recognized', createdAt: '2026-11-30T10:00:00Z', creator: 'Creator 1' }],
    } satisfies BoostView
    const r = withoutLegacyRules(v)
    expect(r.earn).toEqual([{ action: 'qualified_referral', label: 'Qualified referral', general: 20, clique: null, dailyLimit: null, leftToday: null }])
    expect([r.zero, r.dailyLimit, r.dailyLeft, r.creatorDailyLimit, r.clique, r.video]).toEqual([[], null, null, null, null, null])
    expect([r.score, r.today, r.thisMonth, r.recent]).toEqual([1225, 12, 240, v.recent])
    expect(r.legacyRetired).toBe(true)
    // Consolidated (20270117000000): the referral row shows the one award the server makes, 10.
    expect(withoutLegacyRules(v, true).earn).toEqual([{ action: 'qualified_referral', label: 'Qualified referral', general: 10, clique: null, dailyLimit: null, leftToday: null }])
  })
})
