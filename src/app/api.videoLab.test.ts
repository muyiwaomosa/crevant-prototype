import { describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createSupabaseApi } from './api'

function api(answer: { data?: unknown; error?: unknown }) {
  const rpc = vi.fn((_n: string, _a?: object) => Promise.resolve({ data: null, error: null, ...answer }))
  return { rpc, api: createSupabaseApi({ rpc } as unknown as SupabaseClient, 'me') }
}
const missing = (name: string) => ({ error: { code: 'PGRST202', message: `Could not find the function public.${name}(x) in the schema cache` } })
const PLAY = { id: 'i', post: 'p', piece: null, chosen: true, watchedMs: 5000, loadedMs: 9000, passed: 2 }
const SETTINGS = { cpmCents: 600, fill: 100, creator: 50, watch: 50, usdPerGb: 0.09, cadPerUsd: 1.4426, rateDate: '2026-12-30' }

describe('video measurement', () => {
  it('is null on a database without it, and a play never throws', async () => {
    await expect(api(missing('app_founder_video_lab')).api.founderVideoLab!(30)).resolves.toBeNull()
    await expect(api(missing('app_video_play')).api.videoPlay!(PLAY)).resolves.toBeUndefined()
    await expect(api(missing('app_founder_video_lab_save')).api.founderVideoLabSave!(SETTINGS)).rejects.toBeTruthy()
  })
  it('sends exactly the play and the assumptions', async () => {
    const t = api({})
    await t.api.videoPlay!(PLAY)
    await t.api.founderVideoLabSave!(SETTINGS)
    expect(t.rpc.mock.calls).toEqual([
      ['app_video_play', { p_id: 'i', p_post: 'p', p_chosen: true, p_watched_ms: 5000, p_loaded_ms: 9000, p_passed: 2, p_piece: null }],
      ['app_founder_video_lab_save', { p_cpm_cents: 600, p_fill: 100, p_creator: 50, p_watch: 50, p_usd_per_gb: 0.09, p_cad_per_usd: 1.4426, p_rate_date: '2026-12-30' }],
    ])
  })
  it('reads the totals', async () => {
    const data = {
      on: true, since: '2026-12-30', team: { plays: 1, watched: 2, bytes: 3 },
      bands: [{ band: 3, plays: 4, chosen: 3, watched: 100, watched_chosen: 90, bytes: 5, before_ads: 2, break_ads: 1, videos: 1, file_bytes: 6, file_seconds: 7 }],
      settings: { cpm_cents: 600, fill: 100, creator: 50, watch: 50, usd_per_gb: 0.09, cad_per_usd: 1.4426, rate_date: '2026-12-30' },
    }
    await expect(api({ data }).api.founderVideoLab!(7)).resolves.toEqual({
      on: true, since: '2026-12-30', team: { plays: 1, watched: 2, bytes: 3 },
      bands: [{ band: 3, plays: 4, chosen: 3, watched: 100, watchedChosen: 90, bytes: 5, beforeAds: 2, breakAds: 1, videos: 1, fileBytes: 6, fileSeconds: 7 }],
      settings: SETTINGS,
    })
  })
})
