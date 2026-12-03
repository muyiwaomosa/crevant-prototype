import { describe, expect, it } from 'vitest'
import { AppApiError } from '../api'
import {
  DISCOVER_RANKING_RPCS,
  clearDiscoverRankingSettings,
  fetchDiscoverForYou,
  fetchDiscoverRankingSettings,
  setDiscoverRankingSettings,
  toDiscoverForYou,
} from './discoverRanking'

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

const missing = (fn: string): Answer => ({
  error: { code: 'PGRST202', message: `Could not find the function public.${fn} without parameters in the schema cache` },
})

const row = (id: string, extra: Record<string, unknown> = {}) => ({
  id, author_id: `a-${id}`, author_username: `u${id}`, author_display_name: `U ${id}`, body: `Post ${id}`,
  created_at: '2026-12-01T10:00:00Z', like_count: 3, comment_count: '2', liked_by_me: false, author_in_my_clique: false,
  is_mine: false, media: null, topic: 'money', topic_label: 'Money & business', ...extra,
})

describe('Discover ranking calls (20270111000000, ahead of member Production)', () => {
  it('functions ahead of member Production degrade when missing: reads answer null, the setter is unavailable', async () => {
    const { client } = fakeClient(DISCOVER_RANKING_RPCS.map((fn) => missing(fn)))
    expect(await fetchDiscoverForYou(client)).toBeNull()
    expect(await fetchDiscoverRankingSettings(client)).toBeNull()
    await expect(setDiscoverRankingSettings(client, { behavioural: true, perspectives: [] })).rejects.toMatchObject({ code: 'discover_ranking_unavailable' })
    expect(await clearDiscoverRankingSettings(client)).toBeNull()
  })

  it('while goal_discover is off: available false and no items, so the caller keeps today\'s Discover', async () => {
    const { client } = fakeClient([{ data: { available: false, mode: null, items: [] } }])
    expect(await fetchDiscoverForYou(client)).toEqual({ available: false, mode: null, configVersion: null, approved: false, items: [] })
    // Items are never taken from an unavailable answer.
    expect(toDiscoverForYou({ available: false, items: [row('x')] }).items).toEqual([])
  })

  it('refuses to turn things on while off, with the server\'s code', async () => {
    const { client } = fakeClient([{ error: { code: 'P0001', message: 'discover_ranking_unavailable' } }, { error: { code: 'P0001', message: 'invalid_discover_setting' } }])
    await expect(setDiscoverRankingSettings(client, { behavioural: true, perspectives: [] })).rejects.toBeInstanceOf(AppApiError)
    await expect(setDiscoverRankingSettings(client, { behavioural: false, perspectives: ['per.unknown'] })).rejects.toMatchObject({ code: 'invalid_discover_setting' })
  })

  it('sends the argument names the migration defines, and maps ranked items with their explanations', async () => {
    const { client, calls } = fakeClient([
      {
        data: {
          available: true, mode: 'ranked', config_version: 'dr-0.1', approved: false,
          items: [
            row('p1', { tier: 1, source: 'aspiration', signals: ['aspiration', 'capability', 'score'], reason: 'Because you\'re into Leadership',
                        explanation: { kind: 'interest', label: 'Leadership', text: 'Because you\'re into Leadership' } }),
            row('p2', { tier: 1, source: 'cold_start', signals: ['dimension_interest', 'cold_start'], reason: 'New creator in Money & business',
                        explanation: { kind: 'new_creator', label: 'Money & business', text: 'New creator in Money & business' } }),
            row('p3', { tier: 2, source: 'explore', signals: ['explore'], explanation: { kind: 'explore', label: 'Tech', text: 'Something new: Tech' } }),
            { id: 'broken' },
          ],
        },
      },
      { data: { available: true, behavioural: false, behavioural_since: null, perspectives: [], learned: [], updated_at: null } },
      { data: { available: true, behavioural: true, behavioural_since: '2026-12-03T10:00:00Z', perspectives: [{ id: 'per.professional', label: 'Professional' }], learned: ['Tech'], updated_at: '2026-12-03T10:00:00Z' } },
      { data: { available: true, behavioural: false, behavioural_since: null, perspectives: [], learned: [], updated_at: null } },
    ])
    const fy = await fetchDiscoverForYou(client, 20)
    expect(fy).toMatchObject({ available: true, mode: 'ranked', configVersion: 'dr-0.1', approved: false })
    expect(fy?.items.map((i) => [i.id, i.tier, i.source, i.explanation.kind, i.explanation.text])).toEqual([
      ['p1', 1, 'aspiration', 'interest', 'Because you\'re into Leadership'],
      ['p2', 1, 'cold_start', 'new_creator', 'New creator in Money & business'],
      ['p3', 2, 'explore', 'explore', 'Something new: Tech'],
    ])
    expect(fy?.items[0]).toMatchObject({ likeCount: 3, commentCount: 2, author: { id: 'a-p1', username: 'up1', displayName: 'U p1' }, reason: 'Because you\'re into Leadership' })
    // Signal codes are kept as codes; no score field exists on an item.
    expect(fy?.items[0].signals).toEqual(['aspiration', 'capability', 'score'])
    expect(Object.keys(fy?.items[0] ?? {})).not.toContain('score')
    expect(await fetchDiscoverRankingSettings(client)).toEqual({ available: true, behavioural: false, behaviouralSince: null, perspectives: [], learned: [], updatedAt: null })
    expect(await setDiscoverRankingSettings(client, { behavioural: true, perspectives: ['per.professional'] })).toMatchObject({
      behavioural: true, perspectives: [{ id: 'per.professional', label: 'Professional' }], learned: ['Tech'],
    })
    expect(await clearDiscoverRankingSettings(client)).toMatchObject({ behavioural: false })
    expect(calls).toEqual([
      { fn: 'app_discover_for_you', args: { p_limit: 20 } },
      { fn: 'app_discover_ranking_settings' },
      { fn: 'app_set_discover_ranking_settings', args: { p_behavioural: true, p_perspectives: ['per.professional'] } },
      { fn: 'app_clear_discover_ranking_settings' },
    ])
  })

  it('maps the fallback (no declarations: today\'s Discover) and tolerates unknown explanation kinds', () => {
    const fy = toDiscoverForYou({
      available: true, mode: 'fallback', config_version: 'dr-0.1', approved: false,
      items: [row('f1', { tier: 2, source: 'fallback', reason: 'New in Money & business. Choose interests to tailor this', explanation: { kind: 'fallback', text: 'New in Money & business. Choose interests to tailor this' } }),
              row('f2', { tier: 1, explanation: { kind: 'something_else' }, reason: 'Because you\'re interested in Money & business' })],
    })
    expect(fy.mode).toBe('fallback')
    expect(fy.items[0]).toMatchObject({ tier: 2, source: 'fallback', explanation: { kind: 'fallback', label: null } })
    expect(fy.items[1].explanation).toEqual({ kind: 'explore', label: null, text: 'Because you\'re interested in Money & business' })
  })
})
