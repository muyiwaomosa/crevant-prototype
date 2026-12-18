// SP-PRODUCT-005C (20270129500000): reaction permanence as the app reads and calls it, and how each call degrades on a
// database without it (member Production until a release is approved).
import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createSupabaseApi, toPostReactions } from './api'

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
const missing = (fn: string, args = '') => ({
  code: 'PGRST202',
  message: args ? `Could not find the function public.${fn}(${args}) in the schema cache` : `Could not find the function public.${fn} without parameters in the schema cache`,
  details: '',
  hint: null,
})
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const creator = { id: id(2), username: 'mia', display_name: 'Mia Chen' }

describe('SP-PRODUCT-005C: the original state on reaction cards', () => {
  it('reads nothing new when the server sends nothing new (both switches off)', () => {
    const r = toPostReactions({ [id(1)]: { takes: 0, take_allowed: false, reaction: { state: 'removed', original_creator: creator, original: null } } })
    expect(r[id(1)]).toEqual({ takes: 0, takeAllowed: false, reaction: { state: 'removed', originalCreator: { id: id(2), username: 'mia', displayName: 'Mia Chen' }, original: null } })
    expect('originalState' in r[id(1)].reaction!).toBe(false)
    expect('permanenceOffered' in r[id(1)]).toBe(false)
  })

  it('tells a voluntary deletion from moderation, and keeps a retained original', () => {
    const retained = { id: id(3), author_id: id(2), author_username: 'mia', author_display_name: 'Mia Chen', body: 'As it was', created_at: '2026-12-18T10:00:00Z', retained: true, media: { kind: 'photo', width: 640, height: 480, description: null } }
    const r = toPostReactions({
      [id(1)]: { takes: 0, take_allowed: false, permanence_offered: false, reaction: { state: 'available', original_state: 'deleted_by_creator', permanent: true, original_creator: creator, original: retained } },
      [id(4)]: { takes: 0, take_allowed: false, reaction: { state: 'removed', original_state: 'removed_by_moderation', original_creator: creator, original: null } },
      [id(5)]: { takes: 0, take_allowed: false, reaction: { state: 'removed', original_state: 'deleted_by_creator', permanent: false, original_creator: creator, original: null } },
      [id(6)]: { takes: 0, take_allowed: false, reaction: { state: 'available', original_state: 'something_new', original_creator: creator, original: null } },
    })
    expect(r[id(1)].reaction).toMatchObject({ state: 'available', originalState: 'deleted_by_creator', permanent: true, original: { id: id(3), body: 'As it was', retained: true, author: { username: 'mia' } } })
    expect(r[id(1)].permanenceOffered).toBe(false)
    expect(r[id(4)].reaction).toMatchObject({ state: 'removed', originalState: 'removed_by_moderation', original: null })
    expect(r[id(5)].reaction).toMatchObject({ state: 'removed', originalState: 'deleted_by_creator', permanent: false })
    // An unknown state is left out, never guessed.
    expect(r[id(6)].reaction!.originalState).toBeUndefined()
    expect(r[id(6)].reaction!.state).toBe('unavailable')
  })

  it('keeps an original whose creator deleted their account, with no author', () => {
    const r = toPostReactions({
      [id(1)]: { takes: 0, take_allowed: false, reaction: { state: 'available', original_state: 'account_deleted', permanent: true, original_creator: null,
        original: { id: id(3), author_id: null, author_username: null, author_display_name: null, body: 'Kept', created_at: '2026-12-18T10:00:00Z', retained: true,
          media: { kind: 'video', width: 720, height: 1280, description: null, duration_ms: 15000, poster: true } } } },
    })
    const x = r[id(1)].reaction!
    expect(x).toMatchObject({ state: 'removed', originalState: 'account_deleted', permanent: true, original: null, originalCreator: null })
    expect(x.formerOriginal).toMatchObject({ id: id(3), body: 'Kept', createdAt: '2026-12-18T10:00:00Z' })
    expect(x.formerOriginal!.media?.kind).toBe('video')
  })
})

describe('SP-PRODUCT-005C: the creator setting and the author acceptance', () => {
  it('reads and sets the creator setting, and accepts for one publication', async () => {
    const { api, calls } = fakeClient([{ data: { available: true, keep: true, notice_version: 'permanence-draft-1' } }, {}, {}])
    expect(await api.reactionPersistence!()).toEqual({ available: true, keep: true, noticeVersion: 'permanence-draft-1' })
    await api.setReactionPersistence!(false)
    await api.acceptReactionPermanence!(id(3), 'rq-1')
    expect(calls).toEqual([
      { fn: 'app_reaction_persistence', args: undefined },
      { fn: 'app_set_reaction_persistence', args: { p_keep: false } },
      { fn: 'app_accept_reaction_permanence', args: { p_original: id(3), p_request_id: 'rq-1' } },
    ])
  })

  it('passes the server refusals through', async () => {
    const { api } = fakeClient([{ error: { code: 'P0001', message: 'permanence_not_offered' } }])
    await expect(api.acceptReactionPermanence!(id(3), 'rq-1')).rejects.toMatchObject({ code: 'permanence_not_offered' })
  })

  it('without the migration: no setting, and nothing can be turned on or accepted', async () => {
    const { api } = fakeClient([
      { error: missing('app_reaction_persistence') },
      { error: missing('app_set_reaction_persistence', 'p_keep') },
      { error: missing('app_accept_reaction_permanence', 'p_original, p_request_id') },
    ])
    expect(await api.reactionPersistence!()).toBeNull()
    await expect(api.setReactionPersistence!(true)).rejects.toMatchObject({ code: 'not_available' })
    await expect(api.acceptReactionPermanence!(id(3), 'rq-1')).rejects.toMatchObject({ code: 'not_available' })
  })
})
