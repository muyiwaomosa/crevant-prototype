// SP-PRODUCT-005H: the founder dashboard's read (app_founder_intelligence), as the app reads it, and how it degrades on
// a database without it (member Production, and Staging until 20270129600000_sp005_founder_intelligence.sql): null, so
// Control Center shows no dashboard. not_available (founder_intelligence off) reads as 'off'; any other error, such as
// not_founder, is still a failure.
import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AppApiError, createSupabaseApi } from './api'
import { FOUNDER_INTELLIGENCE_ROW } from './founderIntelligence.fixture'
import { offRuleReferrals, toFounderIntelligence } from './founderIntelligenceModel'

type Answer = { data?: unknown; error?: unknown }
function fakeClient(answers: Answer[]) {
  const calls: { fn: string; args: unknown }[] = []
  const client = {
    async rpc(fn: string, args?: unknown) {
      calls.push({ fn, args })
      const a = answers.shift()
      if (!a) throw new Error('unexpected extra call')
      return { data: a.data ?? null, error: a.error ?? null }
    },
  }
  return { api: createSupabaseApi(client as unknown as SupabaseClient, 'u1'), calls }
}
const missing = (fn: string, params = '') => ({ code: 'PGRST202', message: `Could not find the function public.${fn}(${params}) in the schema cache`, details: '', hint: null })

describe('SP-PRODUCT-005H: app_founder_intelligence', () => {
  it('maps the selected engine, whether it is in force, and the revised multipliers (20270130200000)', async () => {
    const row = {
      ...FOUNDER_INTELLIGENCE_ROW,
      economy: { ...FOUNDER_INTELLIGENCE_ROW.economy, engine: 'revised', engine_in_force: true, average_multiplier: 1.75,
                 multiplier_distribution: [{ multiplier: 1.5, count: 2 }, { multiplier: 2, count: 2 }], pending: [] },
      retention: { ...FOUNDER_INTELLIGENCE_ROW.retention, multipliers: [{ multiplier: 1.5, count: 1 }, { multiplier: 2, count: 2 }], multipliers_pending: false },
    }
    const { api } = fakeClient([{ data: row }])
    const r = await api.founderIntelligence!(28)
    if (!r || r === 'off') throw new Error('expected a report')
    expect(r.economy).toMatchObject({ engine: 'revised', engineInForce: true, averageMultiplier: 1.75, pending: [] })
    expect(r.economy.multiplierDistribution).toEqual([{ multiplier: 1.5, count: 2 }, { multiplier: 2, count: 2 }])
    expect(r.retention.multipliers).toEqual([{ multiplier: 1.5, count: 1 }, { multiplier: 2, count: 2 }])
    expect(r.retention.multipliersPending).toBe(false)
    // An answer without engine_in_force (before 20270130200000): not in force.
    const { api: older } = fakeClient([{ data: FOUNDER_INTELLIGENCE_ROW }])
    const o = await older.founderIntelligence!(28)
    if (!o || o === 'off') throw new Error('expected a report')
    expect(o.economy.engineInForce).toBe(false)
  })

  it('asks for the chosen period and maps every section', async () => {
    const { api, calls } = fakeClient([{ data: FOUNDER_INTELLIGENCE_ROW }])
    const r = await api.founderIntelligence!(90)
    expect(calls).toEqual([{ fn: 'app_founder_intelligence', args: { p_days: 90 } }])
    if (!r || r === 'off') throw new Error('expected a report')
    expect(r.days).toBe(28)
    expect(r.sources).toEqual({ livePointsOn: false, liveShares: 0, shadowEngineOn: true, shadowConfig: 'pilot-v3.1', shadowLastRun: '2026-12-17T12:00:00+00:00', shadowEntries: 6 })
    expect(r.groups.genuine).toEqual({ accounts: 8, pointsPeriod: 32 })
    expect(r.groups.founder).toEqual({ accounts: 1, pointsPeriod: 4 })
    expect(r.issuance).toMatchObject({ confirmedAllTime: 2540, confirmedPeriod: 32, membersPeriod: 4, pendingNow: 4, reversedPeriod: 4, bucket: 'day' })
    expect(r.issuance.series[2]).toEqual({ start: '2026-12-18', points: 20, cumulative: 2540 })
    expect(r.allocations.live.bySource.referral).toBe(10)
    expect(r.allocations.shadow.byKind.reaction_original).toBe(2)
    expect(r.reactions.shadow).toEqual({ originalEntries: 1, originalPoints: 2, authorEntries: 1, authorPoints: 2 })
    expect(r.qualification).toMatchObject({ threshold: 2500, provisional: true, members: 8, reached: 1, medianBalance: 8, shadowQualified: 1 })
    expect(r.qualification.bands[4]).toEqual({ from: 2500, to: null, members: 1 })
    expect(r.connections.weeks[1]).toEqual({ start: '2026-12-14', consumers: 4, creators: 2, connections: 5 })
    expect(r.retention).toMatchObject({ activePrevious: 2, retained: 1, activePeriod: 4 })
    expect(r.retention.multipliers).toBeNull()
    expect(r.retention.multipliersPending).toBe(true)
    expect(r.economy).toMatchObject({
      engine: 'pending',
      qualifiedEngagementsPeriod: 3,
      qualifiedEngagementsAllTime: 5,
      pointsBySide: { supporter: 30, creator: 2, other: 0 },
      targetCreatorShare: 0.5,
      creatorShare: 0.0625,
      averageMultiplier: null,
      multiplierDistribution: null,
      pending: ['average_multiplier', 'multiplier_distribution'],
    })
    expect(r.economy.engagementsSeries[2]).toEqual({ start: '2026-12-18', engagements: 2 })
    expect(r.qualification.candidates).toHaveLength(5)
    expect(r.qualification.candidates[1]).toEqual({ threshold: 500, reached: 1 })
    expect(r.qualification.preferredCandidate).toBe(500)
    // Amounts are numeric: fractional points are kept, never rounded to whole points.
    expect(r.allocations.shadow.byKind.view).toBe(5.5)
    expect(r.exposure.shadowOutstandingPoints).toBe(31.5)
    expect(r.concentration.all).toEqual({ members: 4, points: 32, top1Share: 0.375, top10Share: 0.375, gini: 0.2813 })
    expect(r.concentration.shadowCreator).toEqual({ members: 0, points: 0, top1Share: null, top10Share: null, gini: null })
    expect(r.integrity).toMatchObject({ openHolds: 1, openRingHolds: 1, overdueHolds: 1, accountHoldsOpen: 1, holdReasons: { view_ring: 1 } })
    expect(r.integrity.decisions).toEqual({ released: 0, declined: 0, reversed: 1, restored: 0, byFounder: 1, automatic: 0 })
    expect(r.integrity.openHoldsByGroup).toEqual({ genuine: 1, founder: 0, test: 0, sample: 0, other: 0 })
    expect(r.referrals).toMatchObject({ joined: 1, verified: 1, awarded: 1, points: 10, rulePoints: 10, shadowReferralPoints: 20, pointsValues: { '10': 1 } })
    expect(r.exposure).toMatchObject({
      poolCentsPer1000Engagements: 300,
      qualifiedEngagementsPeriod: 3,
      poolPeriodCents: 0.9,
      poolAllTimeCents: 1.5,
      pointsPeriod: 32,
      effectiveCentsPer1000CpPeriod: 28.13,
      outstandingPoints: 2540,
      overThresholdPoints: 2510,
    })
  })

  it('degrades: missing is null, switched off is off, anything else throws', async () => {
    const { api } = fakeClient([
      { error: missing('app_founder_intelligence', 'p_days') },
      { error: { code: 'P0001', message: 'not_available', details: '', hint: '' } },
      { error: { code: 'P0001', message: 'not_founder', details: 'Only the founder can do this.', hint: '' } },
      { error: missing('app_something_else') },
    ])
    expect(await api.founderIntelligence!(28)).toBeNull()
    expect(await api.founderIntelligence!(28)).toBe('off')
    await expect(api.founderIntelligence!(28)).rejects.toMatchObject({ code: 'not_founder' })
    await expect(api.founderIntelligence!(28)).rejects.toBeInstanceOf(AppApiError)
  })

  it('reads an empty or partial answer as zeros, never as a crash', () => {
    const r = toFounderIntelligence({ days: 7, issuance: { bucket: 'fortnight' }, groups: { genuine: { accounts: 'x' } } })
    expect(r.issuance.bucket).toBe('day')
    expect(r.issuance.series).toEqual([])
    expect(r.groups.genuine).toEqual({ accounts: 0, pointsPeriod: 0 })
    expect(r.groups.other).toEqual({ accounts: 0, pointsPeriod: 0 })
    expect(r.qualification.medianBalance).toBeNull()
    expect(r.referrals.rulePoints).toBe(10)
    // Without the revised engine's figures, the multipliers read as pending (null), never as zero.
    expect(r.economy.averageMultiplier).toBeNull()
    expect(r.economy.multiplierDistribution).toBeNull()
    expect(r.retention.multipliers).toBeNull()
    expect(r.exposure.effectiveCentsPer1000CpPeriod).toBeNull()
  })

  it('counts referral awards that are not the rule\'s 10 CP', () => {
    expect(offRuleReferrals({ ...toFounderIntelligence(FOUNDER_INTELLIGENCE_ROW).referrals, pointsValues: { '10': 4, '20': 2, '5': 1 } })).toBe(3)
    expect(offRuleReferrals(toFounderIntelligence(FOUNDER_INTELLIGENCE_ROW).referrals)).toBe(0)
  })
})
