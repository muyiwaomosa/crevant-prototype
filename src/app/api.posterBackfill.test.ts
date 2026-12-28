// SP-PRODUCT-007 poster backfill: the member's own posterless videos (app_my_videos_without_poster, 20270130600000), as
// the app reads them, and how they degrade on a database without them (member Production, and Staging before the
// migration): an empty list, so the owner's profile adds no posters and nothing else changes. Any other error is still
// a failure (the backfill itself swallows it, see posterBackfill.test.tsx).
import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AppApiError, createSupabaseApi } from './api'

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

describe('SP-PRODUCT-007: app_my_videos_without_poster', () => {
  it('asks for three and maps post and upload, at most three, dropping malformed rows', async () => {
    const rows = [
      { post_id: 'p1', upload_id: 'u1' },
      { post_id: 'p2', upload_id: null },
      { post_id: 'p3', upload_id: 'u3' },
      { post_id: 'p4', upload_id: 'u4' },
      { post_id: 'p5', upload_id: 'u5' },
    ]
    const { api, calls } = fakeClient([{ data: rows }])
    expect(await api.myVideosWithoutPoster!()).toEqual([
      { postId: 'p1', uploadId: 'u1' },
      { postId: 'p3', uploadId: 'u3' },
      { postId: 'p4', uploadId: 'u4' },
    ])
    expect(calls).toEqual([{ fn: 'app_my_videos_without_poster', args: { p_limit: 3 } }])
  })

  it('a database without the migration answers an empty list; another error is a failure', async () => {
    expect(await fakeClient([{ error: missing('app_my_videos_without_poster', 'p_limit') }]).api.myVideosWithoutPoster!()).toEqual([])
    expect(await fakeClient([{ data: null }]).api.myVideosWithoutPoster!()).toEqual([])
    await expect(fakeClient([{ error: missing('app_other') }]).api.myVideosWithoutPoster!()).rejects.toBeInstanceOf(AppApiError)
    await expect(fakeClient([{ error: { code: 'P0001', message: 'invalid_request' } }]).api.myVideosWithoutPoster!()).rejects.toBeInstanceOf(AppApiError)
  })
})
