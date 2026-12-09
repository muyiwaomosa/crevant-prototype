// SP-UX-002 v1.3 S2: the public topic tags (app_post_topics) and the post layout switch (ux13_post_layout).
import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AppApiError, createSupabaseApi, toPostTopics } from './api'
import { topicPath } from './postTopics'

type Answer = { data?: unknown; error?: unknown } | Error
function fakeClient(answers: Answer[]) {
  const calls: Array<{ fn: string; args: Record<string, unknown> | undefined }> = []
  const client = {
    async rpc(fn: string, args?: Record<string, unknown>) {
      calls.push({ fn, args })
      const a = answers.shift()
      if (!a) throw new Error('unexpected extra call')
      if (a instanceof Error) throw a
      return { data: a.data ?? null, error: a.error ?? null }
    },
  }
  return { api: createSupabaseApi(client as unknown as SupabaseClient, 'u1'), calls }
}
const missing = (fn: string, params = '') => ({
  code: 'PGRST202',
  message: params ? `Could not find the function public.${fn}(${params}) in the schema cache` : `Could not find the function public.${fn} without parameters in the schema cache`,
  details: '',
  hint: null,
})
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const tag = (t: string, i = 'int.food', il = 'Food & cooking') => ({ id: t, label: t.replace('top.', ''), interest: i, interest_label: il })

describe('SP-UX-002 v1.3 S2: app_post_topics', () => {
  it('reads tags in batches of 100, real post ids only, keyed by post', async () => {
    const ids = Array.from({ length: 150 }, (_, i) => id(i))
    const { api, calls } = fakeClient([{ data: { [id(1)]: [tag('top.recipes'), tag('top.baking')] } }, { data: { [id(120)]: [tag('top.budget_travel', 'int.travel', 'Travel')] } }])
    expect(await api.postTopics!([...ids, 'example-1', id(1)])).toEqual({
      [id(1)]: [
        { id: 'top.recipes', label: 'recipes', interest: 'int.food', interestLabel: 'Food & cooking' },
        { id: 'top.baking', label: 'baking', interest: 'int.food', interestLabel: 'Food & cooking' },
      ],
      [id(120)]: [{ id: 'top.budget_travel', label: 'budget_travel', interest: 'int.travel', interestLabel: 'Travel' }],
    })
    expect(calls.map((c) => c.fn)).toEqual(['app_post_topics', 'app_post_topics'])
    expect((calls[0].args!.p_posts as string[]).length).toBe(100)
    expect((calls[1].args!.p_posts as string[]).length).toBe(50)
    const none = fakeClient([])
    expect(await none.api.postTopics!(['example-1'])).toEqual({})
    expect(none.calls).toHaveLength(0)
  })

  it('answers {} before the function exists, and {} when the switch is off (the server sends {})', async () => {
    const old = fakeClient([{ error: missing('app_post_topics', 'p_posts') }])
    expect(await old.api.postTopics!([id(1)])).toEqual({})
    const off = fakeClient([{ data: {} }])
    expect(await off.api.postTopics!([id(1)])).toEqual({})
    // Any other refusal is an error, never "no tags".
    const bad = fakeClient([{ error: { code: 'P0001', message: 'invalid_request', details: '', hint: '' } }])
    await expect(bad.api.postTopics!([id(1)])).rejects.toBeInstanceOf(AppApiError)
  })

  it('keeps at most three tags per post, in order, each once, and drops anything malformed', () => {
    expect(
      toPostTopics({
        a: [tag('top.one'), null, { id: 'top.x' }, { id: '', label: 'Empty' }, tag('top.one'), tag('top.two'), { id: 'top.three', label: 'Three' }, tag('top.four')],
        b: 'not a list',
        c: [],
      }),
    ).toEqual({
      a: [
        { id: 'top.one', label: 'one', interest: 'int.food', interestLabel: 'Food & cooking' },
        { id: 'top.two', label: 'two', interest: 'int.food', interestLabel: 'Food & cooking' },
        { id: 'top.three', label: 'Three', interest: '', interestLabel: '' },
      ],
    })
    expect(toPostTopics(null)).toEqual({})
    expect(toPostTopics([1, 2])).toEqual({})
  })

  it('links a tag to its topic page only for plain taxonomy ids', () => {
    expect(topicPath({ id: 'top.budget_travel', interest: 'int.travel' })).toBe('/app/topics/int.travel/top.budget_travel')
    expect(topicPath({ id: '../admin', interest: 'int.travel' })).toBeNull()
    expect(topicPath({ id: 'top.x', interest: '' })).toBeNull()
    expect(topicPath({ id: 'top.x?y=1', interest: 'int.a' })).toBeNull()
    expect(topicPath({ id: 'Top.X', interest: 'int.a' })).toBeNull()
  })
})

describe('SP-UX-002 v1.3 S2: the ux13_post_layout switch', () => {
  it('is on only when app_features says true; absent or false means off', async () => {
    const { api } = fakeClient([{ data: { ux13_post_layout: true } }, { data: { ux13_post_layout: false } }, { data: {} }])
    expect((await api.features())?.ux13PostLayout).toBe(true)
    expect((await api.features())?.ux13PostLayout).toBe(false)
    expect((await api.features())?.ux13PostLayout).toBe(false)
  })
})
