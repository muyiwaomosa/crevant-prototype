import { describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createSupabaseApi } from './api'

const MISSING = { code: 'PGRST202', message: 'Could not find the function in the schema cache' }
function api(answer: { data?: unknown; error?: unknown }) {
  const rpc = vi.fn((_n: string, _a?: object) => Promise.resolve({ data: null, error: null, ...answer }))
  return { rpc, api: createSupabaseApi({ rpc } as unknown as SupabaseClient, 'me') }
}

describe('test ads', () => {
  it('are null on a database without them, and never throw when counting', async () => {
    const t = api({ error: { ...MISSING, message: 'Could not find the function public.app_ad_test without parameters in the schema cache' } })
    await expect(t.api.adTest!()).resolves.toBeNull()
    await expect(t.api.adTestSeen!('i', 'baking', 1)).resolves.toBeUndefined()
    await expect(t.api.adTestMark!('i', 'click')).resolves.toBeUndefined()
    const f = api({ error: { ...MISSING, message: 'Could not find the function public.app_founder_ad_test(p_days) in the schema cache' } })
    await expect(f.api.founderAdTest!(30)).resolves.toBeNull()
  })
  it('are null while off for the member, and otherwise name the hidden ones', async () => {
    await expect(api({ data: { available: false } }).api.adTest!()).resolves.toBeNull()
    await expect(api({ data: { available: true, hidden: ['walks'] } }).api.adTest!()).resolves.toEqual({ hidden: ['walks'] })
  })
  it('send exactly what happened', async () => {
    const t = api({})
    await t.api.adTestSeen!('i', 'baking', 2)
    await t.api.adTestMark!('i', 'pass')
    expect(t.rpc.mock.calls).toEqual([
      ['app_ad_test_seen', { p_id: 'i', p_ad: 'baking', p_slot: 2 }],
      ['app_ad_test_mark', { p_id: 'i', p_what: 'pass' }],
    ])
  })
  it('read the founder\'s totals', async () => {
    const r = await api({ data: { on: true, since: '2027-01-01T00:00:00Z', members: 3, seen: 9, clicks: 1, passed: 4, hidden: 0, post_views: 40, by_ad: null } }).api.founderAdTest!(30)
    expect(r).toEqual({ on: true, since: '2027-01-01T00:00:00Z', members: 3, seen: 9, clicks: 1, passed: 4, hidden: 0, postViews: 40, byAd: null })
  })
})
