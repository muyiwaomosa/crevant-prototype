// SP-PRODUCT-005I revised: the two reads the revised Connection Points engine adds for My Split (app_my_connections,
// app_my_qualification), as the app reads them, and how each degrades on a database without them (member Production,
// and Staging until 20270130000000_sp005_revised_engine.sql): they answer null, so My Split stays as today.
// not_available (split_journey off) is null too; any other error is still a failure.
import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createSupabaseApi, toMyConnections, toMyQualification } from './api'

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
const missing = (fn: string) => ({
  error: { code: 'PGRST202', message: `Could not find the function public.${fn} without parameters in the schema cache`, details: '', hint: null },
})
const notAvailable = { error: { code: 'P0001', message: 'not_available', details: '', hint: '' } }
const denied = { error: { code: '42501', message: 'permission denied', details: '', hint: null } }

const tiers = [
  { tier: 2, name: 'Growing', start_months: 2, multiplier: 1.5 },
  { tier: 1, name: 'New connection', start_months: 1, multiplier: 1 },
  { tier: 5, name: 'Deep connection', start_months: 12, multiplier: 3.75 },
]

describe('SP-PRODUCT-005I revised: app_my_connections', () => {
  it('reads the tiers and each relationship (exact multipliers, the period, the next tier)', async () => {
    const { api, calls } = fakeClient([
      {
        data: {
          in_force: true,
          period_basis: 'rolling_30_days',
          period_days: 30,
          active_day_minimum: 3,
          base_points: 1,
          tiers,
          relationships: [
            {
              creator_id: 'c1',
              username: 'ada',
              display_name: 'Adaeze N.',
              name: 'Growing',
              tier: 2,
              multiplier: 1.5,
              multiplier_milli: 1500,
              active_months: 3,
              credited_months: 2,
              earn_per_engagement: 1.5,
              period: { started_at: '2026-12-01T00:00:00Z', ends_at: '2026-12-31T00:00:00Z', active_days: 1, days_needed: 2 },
              next: { name: 'Connected', multiplier: 2, months_to_next: 1 },
            },
            { creator_id: 'c2', name: 'Deep connection', tier: 5, multiplier: 3.75, active_months: 13, credited_months: 12, next: null },
            { creator_id: 'bad', name: 'No multiplier' },
          ],
          redeemable: false,
        },
      },
    ])
    const r = await api.myConnections!()
    expect(calls).toEqual([{ fn: 'app_my_connections', args: undefined }])
    expect(r).toEqual({
      inForce: true,
      periodBasis: 'rolling_30_days',
      periodDays: 30,
      activeDayMinimum: 3,
      basePoints: 1,
      tiers: [
        { tier: 1, name: 'New connection', startMonths: 1, multiplier: 1 },
        { tier: 2, name: 'Growing', startMonths: 2, multiplier: 1.5 },
        { tier: 5, name: 'Deep connection', startMonths: 12, multiplier: 3.75 },
      ],
      relationships: [
        {
          creatorId: 'c1',
          username: 'ada',
          displayName: 'Adaeze N.',
          name: 'Growing',
          tier: 2,
          multiplier: 1.5,
          activeMonths: 3,
          creditedMonths: 2,
          earnPerEngagement: 1.5,
          period: { startedAt: '2026-12-01T00:00:00Z', endsAt: '2026-12-31T00:00:00Z', activeDays: 1, daysNeeded: 2 },
          next: { name: 'Connected', multiplier: 2, monthsToNext: 1 },
        },
        {
          creatorId: 'c2',
          username: null,
          displayName: null,
          name: 'Deep connection',
          tier: 5,
          multiplier: 3.75,
          activeMonths: 13,
          creditedMonths: 12,
          earnPerEngagement: 3.75,
          period: { startedAt: null, endsAt: null, activeDays: 0, daysNeeded: 0 },
          next: null,
        },
      ],
    })
  })

  it('answers null where the function is missing or split_journey is off; other errors fail', async () => {
    expect(await fakeClient([missing('app_my_connections')]).api.myConnections!()).toBeNull()
    expect(await fakeClient([notAvailable]).api.myConnections!()).toBeNull()
    await expect(fakeClient([denied]).api.myConnections!()).rejects.toBeTruthy()
  })

  it('an answer without relationships or tiers is none', () => {
    expect(toMyConnections(null)).toBeNull()
    expect(toMyConnections({ tiers })).toBeNull()
    expect(toMyConnections({ relationships: [], tiers: [] })).toMatchObject({ inForce: false, relationships: [], tiers: [] })
  })
})

describe('SP-PRODUCT-005I revised: app_my_qualification', () => {
  it('reads the provisional threshold, exact points, the window, active days and the checks', async () => {
    const { api, calls } = fakeClient([
      {
        data: {
          threshold: 500,
          provisional: true,
          points: 77.25,
          points_milli: 77250,
          remaining: 422.75,
          progress: 0.155,
          reached_at: null,
          window: { days: 60, start: '2026-12-01T00:00:00Z', end: '2027-01-30T00:00:00Z', days_left: 43, points: 77.25, within_window_only: false },
          active_days: { have: 4, need: 8, in_days: 30 },
          account_age_days: 30,
          checks: { points: false, account_age: true, active_days: false, verified: true, policies: true, good_standing: true, integrity: true, odd: 'x' },
          qualified: false,
          in_force: false,
          redeemable: false,
          valuation: 'none',
        },
      },
    ])
    expect(await api.myQualification!()).toEqual({
      threshold: 500,
      provisional: true,
      points: 77.25,
      remaining: 422.75,
      progress: 0.155,
      reachedAt: null,
      window: { days: 60, start: '2026-12-01T00:00:00Z', end: '2027-01-30T00:00:00Z', daysLeft: 43, points: 77.25, withinWindowOnly: false },
      activeDays: { have: 4, need: 8, inDays: 30 },
      accountAgeDays: 30,
      checks: { points: false, account_age: true, active_days: false, verified: true, policies: true, good_standing: true, integrity: true },
      qualified: false,
      inForce: false,
    })
    expect(calls).toEqual([{ fn: 'app_my_qualification', args: undefined }])
  })

  it('answers null where the function is missing or split_journey is off; other errors fail', async () => {
    expect(await fakeClient([missing('app_my_qualification')]).api.myQualification!()).toBeNull()
    expect(await fakeClient([notAvailable]).api.myQualification!()).toBeNull()
    await expect(fakeClient([denied]).api.myQualification!()).rejects.toBeTruthy()
  })

  it('an answer without a threshold or points is none; progress stays between 0 and 1', () => {
    expect(toMyQualification(null)).toBeNull()
    expect(toMyQualification({ points: 3 })).toBeNull()
    expect(toMyQualification({ threshold: 500 })).toBeNull()
    expect(toMyQualification({ threshold: 500, points: 900, progress: 1.8 })).toMatchObject({ progress: 1, remaining: 0, provisional: true })
  })
})
