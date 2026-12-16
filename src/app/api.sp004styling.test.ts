// SP-PRODUCT-004 2.7 (20270128200000): creator styling as the app calls it, and how it degrades on a database without
// it (member Production until a release is approved).
import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createSupabaseApi } from './api'

type Answer = { data?: unknown; error?: unknown }
function fakeClient(answers: Answer[]) {
  const calls: Array<{ fn: string; args: Record<string, unknown> | undefined }> = []
  const client = {
    async rpc(fn: string, args?: Record<string, unknown>) {
      calls.push({ fn, args })
      const a = answers.shift()
      if (!a) throw new Error('unexpected extra call')
      return { data: a.data ?? null, error: a.error ?? null }
    },
  }
  return { api: createSupabaseApi(client as unknown as SupabaseClient, 'u1'), calls }
}
const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const style = { v: 1, background: 'seafoam', align: 'left', marks: [] }

describe('SP-PRODUCT-004 2.7: creator styling', () => {
  it('reads styles for real post ids only, once each, and keeps only real ids from the answer', async () => {
    const { api, calls } = fakeClient([{ data: { [A]: style, 'not-a-post': style } }])
    expect(await api.postStyles!([A, A, 'local-1', B])).toEqual({ [A]: style })
    expect(calls).toEqual([{ fn: 'app_post_styles', args: { p_posts: [A, B] } }])
  })

  it('saves or clears a style on the member\'s post', async () => {
    const { api, calls } = fakeClient([{ data: null }, { data: null }])
    await api.setPostStyle!(A, style)
    await api.setPostStyle!(A, null)
    expect(calls).toEqual([
      { fn: 'app_set_post_style', args: { p_post: A, p_style: style } },
      { fn: 'app_set_post_style', args: { p_post: A, p_style: null } },
    ])
  })

  it('reads nothing on a database without the function (every post plain), and passes other errors on', async () => {
    const { api } = fakeClient([
      { error: { code: 'PGRST202', message: 'Could not find the function public.app_post_styles(p_posts) in the schema cache', details: '', hint: null } },
      { error: { code: 'P0001', message: 'invalid_request', details: '', hint: null } },
    ])
    expect(await api.postStyles!([A])).toEqual({})
    await expect(api.postStyles!([A])).rejects.toBeTruthy()
  })
})
