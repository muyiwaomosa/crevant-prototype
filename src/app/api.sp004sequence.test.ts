// SP-PRODUCT-004 3.3 (20270128300000): sequenced takes as the app calls them, and how it degrades on a database
// without them (member Production until a release is approved).
import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createSupabaseApi } from './api'

type Answer = { data?: unknown; error?: unknown }
const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
function fakeClient(answers: Answer[], invoked?: Answer) {
  const calls: Array<{ fn: string; args: unknown }> = []
  const client = {
    async rpc(fn: string, args?: Record<string, unknown>) {
      calls.push({ fn, args })
      const a = answers.shift()
      if (!a) throw new Error('unexpected extra call')
      return { data: a.data ?? null, error: a.error ?? null }
    },
    functions: {
      async invoke(fn: string, opts: { body: unknown }) {
        calls.push({ fn, args: opts.body })
        return { data: invoked?.data ?? null, error: invoked?.error ?? null }
      },
    },
    storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: 'https://x.test/storage/v1/object/public/post-videos/x' } }) }) },
  }
  return { api: createSupabaseApi(client as unknown as SupabaseClient, 'u1'), calls }
}

describe('SP-PRODUCT-004 3.3: sequenced takes', () => {
  it('publishes a take with its pieces in one call', async () => {
    const { api, calls } = fakeClient([{ data: B }])
    const pieces = [{ placement: 'before' as const, upload_id: A }, { placement: 'pause' as const, at_ms: 5000, text: 'Here' }]
    expect(await api.createSequencedReaction!(A, 'My take', B, pieces)).toBe(B)
    expect(calls).toEqual([{ fn: 'app_create_sequenced_reaction', args: { p_original: A, p_body: 'My take', p_request_id: B, p_segments: pieces } }])
  })

  it('reads pieces for real take ids only, and drops any piece that is not well formed', async () => {
    const good = [
      { position: 1, placement: 'before', at_ms: null, text: null, clip: true, duration_ms: 6000 },
      { position: 2, placement: 'pause', at_ms: 5000, text: 'Look', clip: false, duration_ms: null },
      { position: 3, placement: 'pause', at_ms: null, text: 'no point', clip: false, duration_ms: null },
      { position: 4, placement: 'after', at_ms: null, text: 'x', clip: true, duration_ms: 10 },
    ]
    const { api, calls } = fakeClient([{ data: { [A]: good, junk: good } }])
    expect(await api.takeSegments!([A, A, 'local-1'])).toEqual({
      [A]: [
        { position: 1, placement: 'before', atMs: null, text: null, clip: true, durationMs: 6000 },
        { position: 2, placement: 'pause', atMs: 5000, text: 'Look', clip: false, durationMs: null },
      ],
    })
    expect(calls).toEqual([{ fn: 'app_take_segments', args: { p_takes: [A] } }])
  })

  it('reads nothing on a database without the function (every take ordinary), and passes other errors on', async () => {
    const { api } = fakeClient([
      { error: { code: 'PGRST202', message: 'Could not find the function public.app_take_segments(p_takes) in the schema cache', details: '', hint: null } },
      { error: { code: 'P0001', message: 'invalid_request', details: '', hint: null } },
    ])
    expect(await api.takeSegments!([A])).toEqual({})
    await expect(api.takeSegments!([A])).rejects.toBeTruthy()
  })

  it('keeps only signed clip links for real takes and pieces', async () => {
    const { api, calls } = fakeClient([], { data: { clips: {
      [`${A}:1`]: { src: '/object/sign/post-videos/u/a.mp4?token=t', poster: '/object/sign/post-videos/u/a-poster.jpg?token=t' },
      [`${A}:11`]: { src: '/object/sign/post-videos/u/b.mp4?token=t', poster: null },
      [`${A}:2`]: { src: 'https://elsewhere.test/b.mp4', poster: null },
    } } })
    const links = await api.takeClipLinks!([A, 'local-1'])
    expect(Object.keys(links)).toEqual([`${A}:1`])
    expect(links[`${A}:1`].src).toBe('https://x.test/storage/v1/object/sign/post-videos/u/a.mp4?token=t')
    expect(calls).toEqual([{ fn: 'post-media/video-segment-links', args: { ids: [A] } }])
  })
})
