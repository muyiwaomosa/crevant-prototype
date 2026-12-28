// SP-PRODUCT-005D leaderboard categories (20270130100000; founder decision Dec 18, 2026): Top Creators and Top
// Supporters as the app reads them (app_champions_category), and how the read degrades on a database without the
// function (member Production, and Staging until 20270130100000): null, so the board offers Overall only. not_available
// (champions_periods off) is null too; any other error is still a failure.
import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createSupabaseApi } from './api'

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

describe('SP-PRODUCT-005D leaderboard categories: app_champions_category', () => {
  it('asks for one period and category and keeps only display name, position, points, movement and the rising mark', async () => {
    const { api, calls } = fakeClient([
      {
        data: {
          scope: 'week',
          show_in_champions: true,
          me: { position: 7, points: 7, movement: null },
          rows: [
            { position: 1, display_name: 'Cat 03', points: 1500, movement: 2, rising: false, member_id: 'leak', username: 'leak' },
            { position: 7, display_name: 'You', points: 7, movement: null, rising: false },
          ],
          rising: [],
        },
      },
    ])
    expect(await api.championsCategory!('week', 'creators')).toEqual({
      scope: 'week',
      showInChampions: true,
      me: { position: 7, points: 7, movement: null },
      rows: [
        { position: 1, displayName: 'Cat 03', points: 1500, movement: 2, rising: false },
        { position: 7, displayName: 'You', points: 7, movement: null, rising: false },
      ],
      rising: [],
    })
    expect(calls).toEqual([{ fn: 'app_champions_category', args: { p_period: 'week', p_category: 'creators' } }])
  })

  it('answers null where the function is missing (isMissingFunction) or the switch is off; other errors fail', async () => {
    expect(await fakeClient([missing('app_champions_category', 'p_category, p_period')]).api.championsCategory!('week', 'supporters')).toBeNull()
    expect(await fakeClient([notAvailable]).api.championsCategory!('month', 'creators')).toBeNull()
    await expect(fakeClient([denied]).api.championsCategory!('all', 'supporters')).rejects.toBeTruthy()
  })
})
