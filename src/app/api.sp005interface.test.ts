// SP-PRODUCT-005 (20270129000000): the profile's originals and reactions, their counts, and the unified Activity feed
// with its read marks, as the app reads them, and how each degrades on a database without them (member Production until
// a release is approved): the reads answer null, so the profile and Activity stay exactly as today, and the marks do
// nothing. Any other error is still a failure.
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
const missing = (fn: string) => ({
  error: { code: 'PGRST202', message: `Could not find the function public.${fn}(p_member) in the schema cache`, details: '', hint: null },
})
const denied = { error: { code: '42501', message: 'permission denied', details: '', hint: null } }

describe('SP-PRODUCT-005: profile originals, reactions and counts', () => {
  it('memberPostsOfKind asks for one kind, paged by the last post', async () => {
    const { api, calls } = fakeClient([{ data: [] }])
    expect(await api.memberPostsOfKind!('m1', 'reactions', { createdAt: '2026-12-18T10:00:00Z', id: 'p9' })).toEqual([])
    expect(calls).toEqual([
      { fn: 'app_member_posts_kind_page', args: { p_member: 'm1', p_kind: 'reactions', p_before_at: '2026-12-18T10:00:00Z', p_before_id: 'p9', p_limit: 20 } },
    ])
  })

  it('memberPostCounts reads the three counts', async () => {
    const { api } = fakeClient([{ data: { originals: 4, reactions: 2, reposts: 1 } }])
    expect(await api.memberPostCounts!('m1')).toEqual({ originals: 4, reactions: 2, reposts: 1 })
  })

  it('where the functions are missing, both answer null (the profile as today)', async () => {
    const { api } = fakeClient([missing('app_member_posts_kind_page'), missing('app_member_post_counts')])
    expect(await api.memberPostsOfKind!('m1', 'originals')).toBeNull()
    expect(await api.memberPostCounts!('m1')).toBeNull()
  })

  it('any other error is a failure', async () => {
    const { api } = fakeClient([denied, denied])
    await expect(api.memberPostsOfKind!('m1', 'originals')).rejects.toBeTruthy()
    await expect(api.memberPostCounts!('m1')).rejects.toBeTruthy()
  })
})

describe('SP-PRODUCT-005: the unified Activity feed', () => {
  it('where the feed is missing it answers null (the tabbed Activity as today)', async () => {
    const { api } = fakeClient([missing('app_activity_feed')])
    expect(await api.activityFeed!(null, 30)).toBeNull()
  })

  it('where the read marks are missing they do nothing', async () => {
    const { api } = fakeClient([missing('app_mark_activity_read'), missing('app_mark_all_activity_read')])
    await expect(api.markActivityRead!(['0123456789abcdef0123456789abcdef'])).resolves.toBeUndefined()
    await expect(api.markAllActivityRead!()).resolves.toBeUndefined()
  })

  it('marks at most 50 keys a call, and none means no call', async () => {
    const keys = Array.from({ length: 60 }, (_, n) => n.toString(16).padStart(32, '0'))
    const { api, calls } = fakeClient([{ data: 50 }])
    await api.markActivityRead!([])
    await api.markActivityRead!(keys)
    expect(calls).toHaveLength(1)
    expect((calls[0].args as { p_keys: string[] }).p_keys).toHaveLength(50)
  })

  it('any other error is a failure', async () => {
    const { api } = fakeClient([denied, denied, denied])
    await expect(api.activityFeed!(null, 30)).rejects.toBeTruthy()
    await expect(api.markActivityRead!(['0123456789abcdef0123456789abcdef'])).rejects.toBeTruthy()
    await expect(api.markAllActivityRead!()).rejects.toBeTruthy()
  })
})
