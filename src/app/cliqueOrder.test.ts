// @vitest-environment jsdom
// The Clique row's order (design_v3; founder, Dec 28, 2026): whoever last posted something the app shows comes first. A
// hidden text post (visual_first) must never move someone to the front.
import { describe, expect, it } from 'vitest'
import { createSupabaseApi } from './api'
import { shownOrder } from './pages'
import type { StripMember } from './ux13Layout'

const m = (id: string, latestPostAt: string | null, latestUnseenAt?: string): StripMember =>
  ({ id, username: id, displayName: id, latestPostAt, latestUnseenAt, unseenCount: latestUnseenAt ? 1 : 0 }) as unknown as StripMember
const ids = (list: StripMember[]) => list.map((x) => x.id)

// As the relationships read has them: tom and daniel posted text today, which nobody is shown.
const TOM = m('tom', '2026-12-28T14:00:00Z')
const SUSAN = m('susan', '2026-12-28T12:40:00Z')
const DANIEL = m('daniel', '2026-12-28T12:00:00Z')
const EDEN = m('eden', '2026-12-28T11:40:00Z')

describe('shownOrder', () => {
  it('orders by the last post the app shows; people missing from the feed come after everyone in it', () => {
    const at = { susan: '2026-12-28T12:40:00Z', eden: '2026-12-28T11:40:00Z' }
    expect(ids(shownOrder([TOM, SUSAN, DANIEL, EDEN], { at }))).toEqual(['susan', 'eden', 'tom', 'daniel'])
    expect(ids(shownOrder([TOM, SUSAN, DANIEL, EDEN], { at: { ...at, tom: '2026-12-10T09:00:00Z' } }))).toEqual(['susan', 'eden', 'tom', 'daniel'])
  })
  it('a new post that arrived since the feed was read still counts', () => {
    expect(ids(shownOrder([SUSAN, m('eden', null, '2026-12-28T13:00:00Z')], { at: { susan: '2026-12-28T12:40:00Z' } }))).toEqual(['eden', 'susan'])
  })
  it('without the feed’s answer the order is as it was', () => {
    for (const none of [null, undefined]) expect(ids(shownOrder([TOM, SUSAN], none))).toEqual(['tom', 'susan'])
  })
})

describe('cliqueLatest', () => {
  const client = (answer: unknown) => {
    const calls: unknown[] = []
    return { calls, rpc: async (fn: string, args: unknown) => (calls.push([fn, args]), answer) }
  }
  it('reads the Clique feed once, without counting it as Home being served, and keeps each author’s newest time', async () => {
    const c = client({ data: [{ author_id: 'a', created_at: '2026-12-28T10:00:00Z' }, { author_id: 'b', created_at: '2026-12-27T10:00:00Z' }, { author_id: 'a', created_at: '2026-12-26T10:00:00Z' }], error: null })
    const api = createSupabaseApi(c as never, 'me')
    expect(await api.cliqueLatest!()).toEqual({ at: { a: '2026-12-28T10:00:00Z', b: '2026-12-27T10:00:00Z' } })
    expect(c.calls).toEqual([['app_home_feed_page', { p_filter: 'clique', p_before_at: null, p_before_id: null, p_limit: 50 }]])
  })
  it('answers null where the read is missing', async () => {
    const c = client({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.app_home_feed_page(p_before_at, p_before_id, p_filter, p_limit) in the schema cache' } })
    expect(await createSupabaseApi(c as never, 'me').cliqueLatest!()).toBeNull()
  })
})
