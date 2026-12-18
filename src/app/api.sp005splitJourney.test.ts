// SP-PRODUCT-005 005D: the three reads the My Split journey and the Champions periods add (app_champions_period,
// app_my_points_by_source, app_my_achievements), as the app reads them, and how each degrades on a database without
// them (member Production, and Staging until 20270129400000_sp005_split_journey.sql): they answer null, so My Split and
// Champions stay as today. not_available (the switch off) is null too; any other error is still a failure.
import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createSupabaseApi, toChampionsPeriodBoard, toMyMilestones, toPointsBySource } from './api'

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
const missing = (fn: string, params = '') => ({
  error: { code: 'PGRST202', message: `Could not find the function public.${fn}(${params}) in the schema cache`, details: '', hint: null },
})
const notAvailable = { error: { code: 'P0001', message: 'not_available', details: '', hint: '' } }
const denied = { error: { code: '42501', message: 'permission denied', details: '', hint: null } }

describe('SP-PRODUCT-005 005D: the switches', () => {
  it('reads split_journey, champions_periods and live_points from app_features (absent means off)', async () => {
    const on = await fakeClient([{ data: { split_journey: true, champions_periods: true, live_points: true } }]).api.features()
    expect(on).toMatchObject({ splitJourney: true, championsPeriods: true, livePoints: true })
    const off = await fakeClient([{ data: { ads: true } }]).api.features()
    expect(off).toMatchObject({ splitJourney: false, championsPeriods: false, livePoints: false })
  })
})

describe('SP-PRODUCT-005 005D: app_champions_period', () => {
  it('asks for one view and keeps only display name, position, points, movement and the rising mark', async () => {
    const { api, calls } = fakeClient([
      {
        data: {
          scope: 'clique',
          show_in_champions: true,
          me: { position: 3, points: 40, movement: 2 },
          rows: [
            { position: 2, display_name: 'Marcus H.', points: 70, movement: -1, rising: false, username: 'leak', member_id: 'x' },
            { position: 1, display_name: 'Adaeze N.', points: 80, movement: null, rising: true },
            { position: 'bad', display_name: 'Nope', points: 1 },
          ],
          rising: [{ display_name: 'Adaeze N.', gained: 4, member_id: 'x' }, { display_name: 'Zero', gained: 0 }],
        },
      },
    ])
    expect(await api.championsPeriod!('clique')).toEqual({
      scope: 'clique',
      showInChampions: true,
      me: { position: 3, points: 40, movement: 2 },
      rows: [
        { position: 1, displayName: 'Adaeze N.', points: 80, movement: null, rising: true },
        { position: 2, displayName: 'Marcus H.', points: 70, movement: -1, rising: false },
      ],
      rising: [{ displayName: 'Adaeze N.', gained: 4 }],
    })
    expect(calls).toEqual([{ fn: 'app_champions_period', args: { p_period: 'clique' } }])
  })

  it('answers null where the function is missing or the switch is off; other errors fail', async () => {
    expect(await fakeClient([missing('app_champions_period', 'p_period')]).api.championsPeriod!('week')).toBeNull()
    expect(await fakeClient([notAvailable]).api.championsPeriod!('month')).toBeNull()
    await expect(fakeClient([denied]).api.championsPeriod!('all')).rejects.toBeTruthy()
  })

  it('an answer without rows is no board', () => {
    expect(toChampionsPeriodBoard(null, 'week')).toBeNull()
    expect(toChampionsPeriodBoard({ show_in_champions: true }, 'week')).toBeNull()
  })
})

describe('SP-PRODUCT-005 005D: app_my_points_by_source', () => {
  it('reads the sources and adds them up by side (audience, creator, other), largest first', async () => {
    const { api, calls } = fakeClient([
      {
        data: {
          sources: [
            { key: 'clique_views', side: 'audience', points: 120 },
            { key: 'reaction_attribution', side: 'creator', points: 30 },
            { key: 'creator_views', side: 'creator', points: 50 },
            { key: 'qualified_referral', side: 'other', points: 10 },
            { key: 'mystery', label: 'Something new', side: 'sideways', points: 5 },
            { key: 'bad', side: 'audience', points: -3 },
            { side: 'audience', points: 9 },
          ],
        },
      },
    ])
    const r = await api.myPointsBySource!()
    expect(calls).toEqual([{ fn: 'app_my_points_by_source', args: undefined }])
    expect(r).toMatchObject({ total: 215, audience: 120, creator: 80, other: 15 })
    expect(r!.sources.map((s) => [s.key, s.side, s.points])).toEqual([
      ['clique_views', 'audience', 120],
      ['creator_views', 'creator', 50],
      ['reaction_attribution', 'creator', 30],
      ['qualified_referral', 'other', 10],
      ['mystery', 'other', 5],
    ])
    expect(r!.sources.find((s) => s.key === 'mystery')!.label).toBe('Something new')
  })

  it('answers null where the function is missing or the switch is off; other errors fail', async () => {
    expect(await fakeClient([missing('app_my_points_by_source')]).api.myPointsBySource!()).toBeNull()
    expect(await fakeClient([notAvailable]).api.myPointsBySource!()).toBeNull()
    await expect(fakeClient([denied]).api.myPointsBySource!()).rejects.toBeTruthy()
    expect(toPointsBySource({})).toBeNull()
  })
})

describe('SP-PRODUCT-005 005D: app_my_achievements', () => {
  it('lists achieved milestones newest first, then the ones still ahead', async () => {
    const { api, calls } = fakeClient([
      {
        data: [
          { key: 'level_2', title: 'Connector', kind: 'level', achieved_at: '2026-12-01T10:00:00Z', points: 100 },
          { key: 'qualify', title: 'Qualified', kind: 'qualification', achieved_at: null, points: 2500 },
          { key: 'first_ref', title: 'First referral', kind: 'referral', achieved_at: '2026-12-10T10:00:00Z' },
          { key: 'broken', title: '' },
        ],
      },
    ])
    const r = await api.myAchievements!()
    expect(calls).toEqual([{ fn: 'app_my_achievements', args: undefined }])
    expect(r!.map((m) => m.key)).toEqual(['first_ref', 'level_2', 'qualify'])
    expect(r![2]).toEqual({ key: 'qualify', title: 'Qualified', kind: 'qualification', achievedAt: null, points: 2500 })
    expect(toMyMilestones({ items: [{ key: 'a', title: 'A' }] })).toHaveLength(1)
  })

  it('answers null where the function is missing or the switch is off; other errors fail', async () => {
    expect(await fakeClient([missing('app_my_achievements')]).api.myAchievements!()).toBeNull()
    expect(await fakeClient([notAvailable]).api.myAchievements!()).toBeNull()
    await expect(fakeClient([denied]).api.myAchievements!()).rejects.toBeTruthy()
    expect(toMyMilestones('nope')).toBeNull()
  })

  it('leaves onboarding’s app_my_milestones (welcome and tour) alone', async () => {
    const { api, calls } = fakeClient([{ data: { welcome_completed_at: null, tour_completed_at: null, tour_dismissed_at: null } }])
    await api.myMilestones()
    expect(calls[0].fn).toBe('app_my_milestones')
  })
})
