// SP-PRODUCT-004 (20270128700000): the My Clique limit as the app reads it, and how it degrades on a database without
// it (member Production until a release is approved): no limit shown, exactly as before.
import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createSupabaseApi } from './api'

type Answer = { data?: unknown; error?: unknown }
function fakeClient(answers: Answer[]) {
  const calls: string[] = []
  const client = {
    async rpc(fn: string) {
      calls.push(fn)
      const a = answers.shift()
      if (!a) throw new Error('unexpected extra call')
      return { data: a.data ?? null, error: a.error ?? null }
    },
  }
  return { api: createSupabaseApi(client as unknown as SupabaseClient, 'u1'), calls }
}

describe('SP-PRODUCT-004: My Clique limit', () => {
  it('reads the limit from app_clique_limit', async () => {
    const { api, calls } = fakeClient([{ data: 25 }])
    expect(await api.cliqueLimit!()).toBe(25)
    expect(calls).toEqual(['app_clique_limit'])
  })

  it('shows no limit where the function is missing', async () => {
    const { api } = fakeClient([
      { error: { code: 'PGRST202', message: 'Could not find the function public.app_clique_limit without parameters in the schema cache', details: '', hint: null } },
    ])
    expect(await api.cliqueLimit!()).toBeNull()
  })

  it('any other error is a failure, not a reason to drop the limit', async () => {
    const { api } = fakeClient([{ error: { code: '42501', message: 'permission denied', details: '', hint: null } }])
    await expect(api.cliqueLimit!()).rejects.toBeTruthy()
  })
})
