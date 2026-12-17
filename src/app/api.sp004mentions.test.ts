// SP-PRODUCT-004 v1.1 B1 (20270127900000): mention suggestions as the app calls them, and how the call degrades on a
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

describe('SP-PRODUCT-004 B1: mention suggestions', () => {
  it('asks for at most 8 people matching what is typed and reads them in order', async () => {
    const { api, calls } = fakeClient([
      { data: [
        { user_id: 'a1', username: 'ana', display_name: 'Ana Ruiz', connected: true },
        { user_id: 'b2', username: 'anand', display_name: 'Anand K', connected: false },
      ] },
      { data: [] },
    ])
    expect(await api.mentionSuggestions!('an')).toEqual([
      { id: 'a1', username: 'ana', displayName: 'Ana Ruiz', connected: true },
      { id: 'b2', username: 'anand', displayName: 'Anand K', connected: false },
    ])
    expect(calls[0]).toEqual({ fn: 'app_mention_suggestions', args: { p_query: 'an', p_limit: 8 } })
    // The switch off answers an empty list.
    expect(await api.mentionSuggestions!('an')).toEqual([])
  })

  it('answers null on a database without the function, and passes other errors on', async () => {
    const { api } = fakeClient([
      { error: { code: 'PGRST202', message: 'Could not find the function public.app_mention_suggestions(p_limit, p_query) in the schema cache', details: '', hint: null } },
      { error: { code: 'P0001', message: 'no_pilot_access', details: '', hint: null } },
    ])
    expect(await api.mentionSuggestions!('an')).toBeNull()
    await expect(api.mentionSuggestions!('an')).rejects.toBeTruthy()
  })
})
