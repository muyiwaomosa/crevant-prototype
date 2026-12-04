import { describe, expect, it } from 'vitest'
import { AppApiError } from '../api'
import { PERSONALISATION_COPY_RPC, fetchMyPersonalisationCopy, toPersonalisationCopy } from './personalisationCopy'

type Answer = { data?: unknown; error?: { code?: string; message?: string; details?: string } }

function fakeClient(answers: Answer[]) {
  const calls: Array<{ fn: string; args?: Record<string, unknown> }> = []
  const client = {
    async rpc(fn: string, args?: Record<string, unknown>) {
      calls.push(args === undefined ? { fn } : { fn, args })
      const a = answers.shift()
      if (!a) throw new Error('unexpected extra call')
      return { data: a.data ?? null, error: a.error ?? null }
    },
  }
  return { client: client as never, calls }
}

describe('the personalisation access copy (20270112000000, ahead of member Production)', () => {
  it('answers null when the function is missing (member Production before the migration)', async () => {
    const { client } = fakeClient([
      { error: { code: 'PGRST202', message: `Could not find the function public.${PERSONALISATION_COPY_RPC} without parameters in the schema cache` } },
    ])
    expect(await fetchMyPersonalisationCopy(client)).toBeNull()
  })

  it('passes other errors on', async () => {
    const { client } = fakeClient([{ error: { code: '42501', message: 'permission denied for function app_my_personalisation_copy' } }])
    await expect(fetchMyPersonalisationCopy(client)).rejects.toBeInstanceOf(AppApiError)
  })

  it('calls without arguments and maps the Discover settings', async () => {
    const { client, calls } = fakeClient([
      {
        data: {
          generated_at: '2026-12-03T10:00:00Z',
          focus: { selections: [] },
          creator_profile: null,
          observed_summary_consent: { recommendation_signal: false },
          discover_settings: {
            stored: true, behavioural: true, behavioural_since: '2026-12-01T09:00:00Z',
            perspectives: [{ id: 'per.faith_based', label: 'Faith based' }, { id: '' }], updated_at: '2026-12-02T09:00:00Z', learned: ['Cooking', 7],
          },
        },
      },
    ])
    const copy = await fetchMyPersonalisationCopy(client)
    expect(calls).toEqual([{ fn: 'app_my_personalisation_copy' }])
    expect(copy?.discoverSettings).toEqual({
      stored: true, behavioural: true, behaviouralSince: '2026-12-01T09:00:00Z',
      perspectives: [{ id: 'per.faith_based', label: 'Faith based' }], updatedAt: '2026-12-02T09:00:00Z', learned: ['Cooking'],
    })
    expect(copy?.focus).toEqual({ selections: [] })
  })

  it('reads an empty answer as nothing stored', () => {
    expect(toPersonalisationCopy(null).discoverSettings).toEqual({
      stored: false, behavioural: false, behaviouralSince: null, perspectives: [], updatedAt: null, learned: [],
    })
  })
})
