// SP-UX-002 M6b (20261231910000): the client methods for the Post Connection
// Score (UX-45). Each answers null where the migration isn't deployed, and
// shows only what the server sends (never a 0).
import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AppApiError, createSupabaseApi } from './api'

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
const missing = (fn: string, params: string) => ({ code: 'PGRST202', message: `Could not find the function public.${fn}(${params}) in the schema cache`, details: '', hint: null })
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

describe('Post Connection Score (20261231910000)', () => {
  it('returns null before the migration; any other refusal is an error', async () => {
    const { api } = fakeClient([
      { error: missing('app_post_connection_scores', 'p_posts') },
      { error: missing('app_post_connection_score_detail', 'p_post') },
      { error: { code: 'P0001', message: 'not_found', details: '', hint: '' } },
    ])
    expect(await api.postConnectionScores([id(1)])).toBeNull()
    expect(await api.postConnectionScoreDetail('p1')).toBeNull()
    await expect(api.postConnectionScoreDetail('p2')).rejects.toBeInstanceOf(AppApiError)
  })

  it('reads scores in batches of 100, real post ids only, keeping only positive whole numbers', async () => {
    const ids = Array.from({ length: 120 }, (_, i) => id(i))
    const { api, calls } = fakeClient([
      { data: [{ post_id: id(1), score: 42 }, { post_id: id(2), score: 0 }, { post_id: id(3), score: 'x' }] },
      { data: [{ post_id: id(110), score: '22' }] },
    ])
    expect(await api.postConnectionScores([...ids, 'example-1', id(1)])).toEqual({ [id(1)]: 42, [id(110)]: 22 })
    expect(calls.map((c) => c.fn)).toEqual(['app_post_connection_scores', 'app_post_connection_scores'])
    expect((calls[0].args!.p_posts as string[]).length).toBe(100)
    const none = fakeClient([])
    expect(await none.api.postConnectionScores(['example-1'])).toEqual({})
    expect(none.calls).toHaveLength(0)
  })

  it('maps the author section, null while switched off, and drops unknown types', async () => {
    const { api } = fakeClient([
      { data: null },
      { data: { suppressed: true, threshold: 5, score: null, contributors: null, score_per_contributor: null, breakdown: null } },
      {
        data: {
          suppressed: false, threshold: 5, score: 22, contributors: 4, score_per_contributor: 5.5,
          breakdown: [
            { type: 'save', count: 2, weight: 2, points: 4 },
            { type: 'repost', count: 2, weight: 5, points: 10 },
            { type: 'member_id', count: 1, weight: 0, points: 0 },
          ],
        },
      },
    ])
    expect(await api.postConnectionScoreDetail('p1')).toBeNull()
    expect(await api.postConnectionScoreDetail('p1')).toEqual({ suppressed: true, threshold: 5, score: null, contributors: null, scorePerContributor: null, breakdown: [] })
    const d = await api.postConnectionScoreDetail('p1')
    expect(d).toEqual({
      suppressed: false, threshold: 5, score: 22, contributors: 4, scorePerContributor: 5.5,
      breakdown: [
        { type: 'save', count: 2, weight: 2, points: 4 },
        { type: 'repost', count: 2, weight: 5, points: 10 },
      ],
    })
  })
})
