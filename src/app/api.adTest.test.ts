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
    await expect(t.api.adTestShown!('i', 'baking', 1)).resolves.toBeUndefined()
    await expect(t.api.adTestMark!('i', 'click')).resolves.toBeUndefined()
    await expect(t.api.adTestVisit!('i', 30)).resolves.toBeUndefined()
    await expect(t.api.founderAdTestSave!({ every: 5, control: 0, cpmCents: 1, cpcCents: 1, creator: 50, fanPool: 0 })).rejects.toBeTruthy()
    const f = api({ error: { ...MISSING, message: 'Could not find the function public.app_founder_ad_test(p_days) in the schema cache' } })
    await expect(f.api.founderAdTest!(30)).resolves.toBeNull()
  })
  it('are null while off for the member, and otherwise name the hidden ones', async () => {
    await expect(api({ data: { available: false } }).api.adTest!()).resolves.toBeNull()
    await expect(api({ data: { available: true, show: true, every: 8, hidden: ['walks'] } }).api.adTest!()).resolves.toEqual({ show: true, every: 8, hidden: ['walks'] })
    await expect(api({ data: { available: true, show: false, every: 5, hidden: [] } }).api.adTest!()).resolves.toEqual({ show: false, every: 5, hidden: [] })
  })
  it('send exactly what happened', async () => {
    const t = api({})
    await t.api.adTestShown!('i', 'baking', 2)
    await t.api.adTestMark!('i', 'pass')
    await t.api.adTestVisit!('v', 30)
    await t.api.founderAdTestSave!({ every: 8, control: 10, cpmCents: 600, cpcCents: 50, creator: 40, fanPool: 20 })
    expect(t.rpc.mock.calls).toEqual([
      ['app_ad_test_shown', { p_id: 'i', p_ad: 'baking', p_slot: 2 }],
      ['app_ad_test_mark', { p_id: 'i', p_what: 'pass' }],
      ['app_ad_test_visit', { p_id: 'v', p_seconds: 30 }],
      ['app_founder_ad_test_save', { p_every: 8, p_control: 10, p_cpm_cents: 600, p_cpc_cents: 50, p_creator: 40, p_fan_pool: 20 }],
    ])
  })
  it('read the founder\'s totals', async () => {
    const g = { members: 10, visits: 20, seconds: 1200, actions: 5, views: 60, day1_due: 10, day1_back: 6, day7_due: 8, day7_back: 2 }
    const data = {
      on: true, since: '2027-01-01T00:00:00Z', members: 3, shown: 12, viewed: 9, clicks: 1, passed: 4, hidden: 0, settled: 8, abandoned: 2, content_views: 40, content_views_ads: 30,
      by_ad: [{ ad: 'baking', shown: 12, viewed: 9, clicks: 1, hidden: 0 }], groups: { ads: g, control: g },
      settings: { every: 5, control: 10, cpm_cents: 600, cpc_cents: 50, creator: 50, fan_pool: 0 }, every_since: '2027-01-01T00:00:00Z', control_since: null,
    }
    const r = await api({ data }).api.founderAdTest!(30)
    const G = { members: 10, visits: 20, seconds: 1200, actions: 5, views: 60, day1Due: 10, day1Back: 6, day7Due: 8, day7Back: 2 }
    expect(r).toEqual({
      on: true, since: '2027-01-01T00:00:00Z', members: 3, shown: 12, viewed: 9, clicks: 1, passed: 4, hidden: 0, settled: 8, abandoned: 2, contentViews: 40, contentViewsAds: 30,
      byAd: data.by_ad, groups: { ads: G, control: G }, settings: { every: 5, control: 10, cpmCents: 600, cpcCents: 50, creator: 50, fanPool: 0 }, everySince: '2027-01-01T00:00:00Z', controlSince: null,
    })
    expect((await api({ data: { ...data, groups: null, by_ad: null } }).api.founderAdTest!(30))).toMatchObject({ groups: null, byAd: null })
  })
  it('carry the founder\'s campaigns, with pictures from storage and only plain addresses', async () => {
    const row = { ad: 'pesa_family', name: 'pesa', made_up: false, headline: 'Support your family', body: 'Send money', cta: 'Visit pesa.co', url: 'https://www.pesa.co/', image: 'pesa/family.webp', image_alt: 'Two people', image_focus: null }
    const made = { ...row, ad: 'walks', name: 'Hollowfern Trails', made_up: true, body: null, url: null, image: '/media/x.jpg', image_focus: '50% 60%' }
    const rpc = vi.fn(() => Promise.resolve({ data: { available: true, show: true, every: 5, hidden: [], discover: true, ads: [row, made, { ...row, url: 'https://www.pesa.co/?u=me' }] }, error: null }))
    const storage = { from: (b: string) => ({ getPublicUrl: (path: string) => ({ data: { publicUrl: `https://files.test/${b}/${path}` } }) }) }
    const r = await createSupabaseApi({ rpc, storage } as unknown as SupabaseClient, 'me').adTest!()
    expect(r!.discover).toBe(true)
    expect(r!.ads![0]).toEqual({ id: 'pesa_family', name: 'pesa', line: 'Send money', button: 'Visit pesa.co', image: 'https://files.test/ad-creatives/pesa/family.webp', alt: 'Two people', url: 'https://www.pesa.co/' })
    expect(r!.ads![1]).toEqual({ id: 'walks', name: 'Hollowfern Trails', line: 'Support your family', button: 'Visit pesa.co', image: '/media/x.jpg', alt: 'Two people', focus: '50% 60%' })
    expect(r!.ads![2].url).toBeUndefined()
  })
  it('count a campaign with where it was, and never throw', async () => {
    const t = api({ error: MISSING })
    await t.api.adTestShown!('i', 'walks', 1, 'discover')
    expect(t.rpc.mock.calls).toEqual([['app_ad_test_placed', { p_id: 'i', p_ad: 'walks', p_slot: 1, p_place: 'discover' }]])
    const f = api({ error: { ...MISSING, message: 'Could not find the function public.app_founder_ad_campaigns(p_days) in the schema cache' } })
    await expect(f.api.founderAdCampaigns!(30)).resolves.toBeNull()
  })
})

describe('test ads in videos', () => {
  const client = (rpc: (fn: string, args: unknown) => unknown) =>
    ({ rpc: vi.fn(async (fn: string, args: unknown) => rpc(fn, args)), storage: { from: (b: string) => ({ getPublicUrl: (p: string) => ({ data: { publicUrl: `https://files.test/${b}/${p}` } }) }) } }) as unknown as SupabaseClient
  const card = { ad: 'pesa_family', name: 'pesa', made_up: false, headline: 'Support', body: 'Send money', cta: 'Visit pesa.co', url: 'https://www.pesa.co/', image: 'pesa/family.webp', image_alt: 'Two people', image_focus: null, video: 'pesa/family.mp4' }
  it('reads where they go and which, from the public bucket', async () => {
    const c = client(() => ({ data: { spots: [0, 4], ads: [card] }, error: null }))
    expect(await createSupabaseApi(c, 'u').adVideo!('p1', false)).toMatchObject({ spots: [0, 4], ads: [{ id: 'pesa_family', video: 'https://files.test/ad-creatives/pesa/family.mp4', url: 'https://www.pesa.co/' }] })
    expect(c.rpc).toHaveBeenCalledWith('app_ad_video', { p_post: 'p1', p_preview: false })
  })
  it('is null on a database without them, and a lost count disturbs nothing', async () => {
    const c = client((fn) => {
      if (fn === 'app_ad_video_mark') throw new Error('offline')
      return { data: null, error: { code: 'PGRST202', message: `Could not find the function public.${fn}(p) in the schema cache` } }
    })
    const api = createSupabaseApi(c, 'u')
    expect([await api.adVideo!('p1', false), await api.founderAdVideo!(30)]).toEqual([null, null])
    await expect(api.adVideoShown!('i', 'p1', 'pesa_family', 0)).resolves.toBeUndefined()
    await expect(api.adVideoMark!('i', 'skip', 6)).resolves.toBeUndefined()
  })
})
