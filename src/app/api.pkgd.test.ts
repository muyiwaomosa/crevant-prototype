// SP-PRODUCT-003 v3.1 Package D (20270127200000): conversations as the app calls them, and how each degrades on a
// database without them (member Production until a release is approved).
import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createSupabaseApi, toConversation, toTakeComments } from './api'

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
const missing = (fn: string, arg: string) => ({ code: 'PGRST202', message: `Could not find the function public.${fn}(${arg}) in the schema cache`, details: '', hint: null })
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const ana = { id: 'a1', username: 'ana', display_name: 'Ana Ruiz' }

describe('Package D: conversations', () => {
  it('reads a conversation, leaving out comments without an author', () => {
    const c = toConversation({
      post_id: id(1),
      enabled: true,
      is_creator: false,
      state: 'muted',
      read_at: '2026-12-12T10:00:00Z',
      unread: '2',
      pinned_id: id(2),
      comments: [
        { id: id(2), parent_id: null, root_id: null, author: ana, reply_to: null, body: 'Hi', created_at: '2026-12-12T09:00:00Z', is_mine: true, hidden: false },
        { id: id(3), parent_id: id(2), root_id: id(2), author: ana, reply_to: ana, body: 'Re', created_at: '2026-12-12T11:00:00Z', is_mine: false, hidden: true },
        { id: id(4), author: null, body: 'nobody' },
      ],
    })
    expect(c).toMatchObject({ postId: id(1), enabled: true, state: 'muted', unread: 2, pinnedId: id(2), readAt: '2026-12-12T10:00:00Z' })
    expect(c!.comments.map((x) => x.id)).toEqual([id(2), id(3)])
    expect(c!.comments[1]).toMatchObject({ parentId: id(2), rootId: id(2), replyTo: { username: 'ana' }, hidden: true, isMine: false })
    expect(toConversation({ post_id: id(1), state: 'loud' })!.state).toBe('none')
    expect(toConversation(null)).toBeNull()
    expect(toConversation([])).toBeNull()
  })

  it('reads the comments takes quote, never showing one that is not available', () => {
    const r = toTakeComments({
      [id(1)]: { state: 'available', author: ana, comment: { id: id(2), post_id: id(3), body: 'Quoted', created_at: '2026-12-12T09:00:00Z' } },
      [id(4)]: { state: 'available', author: ana, comment: null },
      [id(5)]: { state: 'removed', author: ana, comment: null },
      'tour-1': { state: 'available' },
    })
    expect(Object.keys(r).sort()).toEqual([id(1), id(4), id(5)])
    expect(r[id(1)]).toEqual({ state: 'available', author: { id: 'a1', username: 'ana', displayName: 'Ana Ruiz' }, comment: { id: id(2), postId: id(3), body: 'Quoted', createdAt: '2026-12-12T09:00:00Z' } })
    expect(r[id(4)].state).toBe('unavailable')
    expect(r[id(5)].state).toBe('removed')
  })

  it('without the migration: no conversation, no list, no quoted comments', async () => {
    const { api } = fakeClient([
      { error: missing('app_conversation', 'p_post') },
      { error: missing('app_my_conversations', 'p_limit') },
      { error: missing('app_take_comments', 'p_posts') },
    ])
    expect(await api.conversation!(id(1))).toBeNull()
    expect(await api.myConversations!()).toBeNull()
    expect(await api.takeComments!([id(1)])).toEqual({})
  })

  it('sends each write with exactly its arguments', async () => {
    const { api, calls } = fakeClient([{ data: id(9) }, { data: id(10) }, {}, {}, {}, {}, { data: id(11) }])
    expect(await api.addConversationComment!(id(1), 'Top', 'rq1')).toBe(id(9))
    await api.addConversationComment!(id(1), 'Reply', 'rq2', id(9))
    await api.setConversationState!(id(1), 'muted')
    await api.markConversationRead!(id(1))
    await api.pinComment!(id(9), true)
    await api.hideComment!(id(10), false)
    expect(await api.createCommentReaction!(id(9), 'My take', 'rq3', { uploadId: 'up', description: 'Photo' })).toBe(id(11))
    expect(calls).toEqual([
      { fn: 'app_add_conversation_comment', args: { p_post: id(1), p_body: 'Top', p_request_id: 'rq1', p_parent: null } },
      { fn: 'app_add_conversation_comment', args: { p_post: id(1), p_body: 'Reply', p_request_id: 'rq2', p_parent: id(9) } },
      { fn: 'app_set_conversation_state', args: { p_post: id(1), p_state: 'muted' } },
      { fn: 'app_mark_conversation_read', args: { p_post: id(1) } },
      { fn: 'app_pin_comment', args: { p_comment: id(9), p_pinned: true } },
      { fn: 'app_hide_comment', args: { p_comment: id(10), p_hidden: false } },
      { fn: 'app_create_comment_reaction', args: { p_comment: id(9), p_body: 'My take', p_request_id: 'rq3', p_media: 'up', p_media_description: 'Photo' } },
    ])
  })

  it('lists the member conversations and reads quoted comments in batches of 100', async () => {
    const ids = Array.from({ length: 120 }, (_, i) => id(i + 1))
    const { api, calls } = fakeClient([
      { data: [{ post_id: id(1), author: ana, excerpt: 'Post', last_activity: '2026-12-12T09:00:00Z', unread: 3 }, { post_id: id(2), author: null }] },
      { data: {} },
      { data: {} },
    ])
    expect(await api.myConversations!(10)).toEqual([{ postId: id(1), author: { id: 'a1', username: 'ana', displayName: 'Ana Ruiz' }, excerpt: 'Post', lastActivity: '2026-12-12T09:00:00Z', unread: 3 }])
    expect(calls[0].args).toEqual({ p_limit: 10 })
    await api.takeComments!([...ids, 'tour-1'])
    expect((calls[1].args!.p_posts as string[]).length).toBe(100)
    expect((calls[2].args!.p_posts as string[]).length).toBe(20)
  })
})
