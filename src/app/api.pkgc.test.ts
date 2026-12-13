// SP-PRODUCT-003 v3.1 Package C (20270127100000): reactions as the app calls them, and how each degrades on a
// database without them (member Production until a release is approved).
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
const missing = (fn: string) => ({ code: 'PGRST202', message: `Could not find the function public.${fn}(p_posts) in the schema cache`, details: '', hint: null })
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

describe('Package C: reactions', () => {
  it('reads the cards in batches of 100, real post ids only', async () => {
    const ids = Array.from({ length: 150 }, (_, i) => id(i + 1))
    const { api, calls } = fakeClient([{ data: { [id(1)]: { takes: 2, take_allowed: true, reaction: null } } }, { data: {} }])
    const r = await api.postReactions!([...ids, 'tour-1', id(1)])
    expect(calls.map((c) => c.fn)).toEqual(['app_post_reactions', 'app_post_reactions'])
    expect((calls[0].args!.p_posts as string[]).length).toBe(100)
    expect((calls[1].args!.p_posts as string[]).length).toBe(50)
    expect(r[id(1)]).toEqual({ takes: 2, takeAllowed: true, reaction: null })
  })

  it('without the migration: no takes, no Takes list, no setting', async () => {
    const { api } = fakeClient([{ error: missing('app_post_reactions') }, { error: missing('app_post_takes') }, { error: missing('app_reaction_setting') }])
    expect(await api.postReactions!([id(1)])).toEqual({})
    expect(await api.postTakes!(id(1))).toBeNull()
    expect(await api.reactionSetting!()).toBeNull()
  })

  it('publishes a take with its original, request id and optional media', async () => {
    const { api, calls } = fakeClient([{ data: id(9) }, { data: id(10) }])
    expect(await api.createReaction!(id(1), 'My take', 'rq', null)).toBe(id(9))
    expect(calls[0]).toEqual({ fn: 'app_create_reaction', args: { p_original: id(1), p_body: 'My take', p_request_id: 'rq', p_media: null, p_media_description: null } })
    await api.createReaction!(id(1), '', 'rq2', { uploadId: 'up', description: 'A photo' })
    expect(calls[1].args).toMatchObject({ p_media: 'up', p_media_description: 'A photo' })
  })

  it('pages the takes and reads and sets the creator setting', async () => {
    const row = { id: id(5), author_id: 'a', author_username: 'ana', author_display_name: 'Ana', body: 'Take', created_at: '2026-12-12T00:00:00Z', like_count: 0, comment_count: 0, liked_by_me: false, author_in_my_clique: false, is_mine: false, media: null }
    const { api, calls } = fakeClient([{ data: [row] }, { data: 'followers' }, { data: 'something-else' }, {}])
    const takes = await api.postTakes!(id(1), { at: '2026-12-12T01:00:00Z', id: id(6) })
    expect(takes?.[0]).toMatchObject({ id: id(5), body: 'Take', author: { username: 'ana' } })
    expect(calls[0].args).toEqual({ p_post: id(1), p_before_at: '2026-12-12T01:00:00Z', p_before_id: id(6) })
    expect(await api.reactionSetting!()).toBe('followers')
    expect(await api.reactionSetting!()).toBe('everyone')
    await api.setReactionSetting!('nobody')
    expect(calls[3]).toEqual({ fn: 'app_set_reaction_setting', args: { p_allow: 'nobody' } })
  })
})
