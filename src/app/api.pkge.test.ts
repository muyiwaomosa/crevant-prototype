// SP-PRODUCT-003 v3.1 Package E (20270127300000): the Activity Centre as the app calls it, and how each call degrades on
// a database without it (member Production until a release is approved).
import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createSupabaseApi, toActivityPage, toMyActivity } from './api'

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
const ana = { id: 'a1', username: 'ana', display_name: 'Ana Ruiz' }

describe('Package E: the Activity Centre', () => {
  it('reads Notifications, leaving out items without an actor or of an unknown kind', () => {
    const p = toActivityPage({
      seen_at: '2026-12-12T10:00:00Z',
      items: [
        { kind: 'reply', at: '2026-12-12T11:00:00Z', actor: ana, post_id: 'p1', comment_id: 'c1', excerpt: 'Hi', new: true },
        { kind: 'follow', at: '2026-12-12T09:00:00Z', actor: ana, post_id: null, comment_id: null, excerpt: null, new: false },
        { kind: 'payout', at: '2026-12-12T09:00:00Z', actor: ana },
        { kind: 'like', at: '2026-12-12T09:00:00Z', actor: null },
      ],
    })
    expect(p!.seenAt).toBe('2026-12-12T10:00:00Z')
    expect(p!.items).toEqual([
      { kind: 'reply', at: '2026-12-12T11:00:00Z', actor: { id: 'a1', username: 'ana', displayName: 'Ana Ruiz' }, postId: 'p1', commentId: 'c1', excerpt: 'Hi', isNew: true },
      { kind: 'follow', at: '2026-12-12T09:00:00Z', actor: { id: 'a1', username: 'ana', displayName: 'Ana Ruiz' }, postId: null, commentId: null, excerpt: null, isNew: false },
    ])
    expect(toActivityPage(null)).toBeNull()
    expect(toActivityPage([])).toBeNull()
  })

  it('reads My Activity, leaving out unknown kinds and items without a post', () => {
    const a = toMyActivity([
      { kind: 'save', at: '2026-12-12T11:00:00Z', post_id: 'p1', comment_id: null, excerpt: null, author: ana, post_excerpt: 'Bread' },
      { kind: 'boost', at: '2026-12-12T11:00:00Z', post_id: 'p1', author: ana },
      { kind: 'like', at: '2026-12-12T11:00:00Z', post_id: null, author: ana },
    ])
    expect(a).toEqual([{ kind: 'save', at: '2026-12-12T11:00:00Z', postId: 'p1', commentId: null, excerpt: null, author: { id: 'a1', username: 'ana', displayName: 'Ana Ruiz' }, postExcerpt: 'Bread' }])
    expect(toMyActivity(null)).toEqual([])
  })

  it('calls the four functions with their arguments', async () => {
    const { api, calls } = fakeClient([{ data: { seen_at: null, items: [] } }, { data: { new: 3, unread_replies: '2' } }, { data: '2026-12-12T12:00:00Z' }, { data: [] }])
    expect(await api.activity!('2026-12-12T10:00:00Z', 30)).toEqual({ seenAt: null, items: [] })
    expect(await api.activitySummary!()).toEqual({ fresh: 3, unreadReplies: 2 })
    await api.markActivitySeen!()
    expect(await api.myActivity!(null, 30)).toEqual([])
    expect(calls).toEqual([
      { fn: 'app_activity', args: { p_before: '2026-12-12T10:00:00Z', p_limit: 30 } },
      { fn: 'app_activity_summary', args: undefined },
      { fn: 'app_mark_activity_seen', args: undefined },
      { fn: 'app_my_activity', args: { p_before: null, p_limit: 30 } },
    ])
  })

  it('SP-PRODUCT-005D (20270129400000): conversations_unread is read when the server sends it, and stays absent otherwise', async () => {
    const { api } = fakeClient([{ data: { new: 1, unread_replies: 0, conversations_unread: '5' } }, { data: { new: 1, unread_replies: 2 } }, { data: { new: 0, unread_replies: 0, conversations_unread: 0 } }])
    expect(await api.activitySummary!()).toEqual({ fresh: 1, unreadReplies: 0, conversationsUnread: 5 })
    const old = await api.activitySummary!()
    expect(old).toEqual({ fresh: 1, unreadReplies: 2 })
    expect(old && 'conversationsUnread' in old).toBe(false)
    expect(await api.activitySummary!()).toEqual({ fresh: 0, unreadReplies: 0, conversationsUnread: 0 })
  })

  it('SP-PRODUCT-007H: conversations_beyond is read when the server sends it, and stays absent otherwise', async () => {
    const { api } = fakeClient([{ data: { new: 2, unread_replies: 1, conversations_unread: 9, conversations_beyond: '4' } }, { data: { new: 2, unread_replies: 1, conversations_unread: 9 } }])
    expect(await api.activitySummary!()).toEqual({ fresh: 2, unreadReplies: 1, conversationsUnread: 9, conversationsBeyond: 4 })
    const older = await api.activitySummary!()
    expect(older && 'conversationsBeyond' in older).toBe(false)
  })

  it('degrades on a database without Package E: nothing to show, nothing thrown', async () => {
    const { api } = fakeClient([
      { error: missing('app_activity', 'p_before, p_limit') },
      { error: missing('app_activity_summary', '') },
      { error: missing('app_mark_activity_seen', '') },
      { error: missing('app_my_activity', 'p_before, p_limit') },
    ])
    expect(await api.activity!()).toBeNull()
    expect(await api.activitySummary!()).toBeNull()
    await expect(api.markActivitySeen!()).resolves.toBeUndefined()
    expect(await api.myActivity!()).toBeNull()
  })

  it('reads the switch: absent means off and not available', async () => {
    const { api } = fakeClient([{ data: { activity_centre: true } }, { data: {} }])
    expect(await api.features()).toMatchObject({ activityCentre: true, activityCentreAvailable: true })
    expect(await api.features()).toMatchObject({ activityCentre: false, activityCentreAvailable: false })
  })

  it('passes on any other error', async () => {
    const { api } = fakeClient([{ error: { code: 'P0001', message: 'not_available', details: '', hint: null } }])
    await expect(api.activity!()).rejects.toBeTruthy()
  })
})
