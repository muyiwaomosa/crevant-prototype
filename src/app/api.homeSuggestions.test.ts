// SP-UX-002 v1.3 S5: Home suggestions (app_home_page's extra columns), "Show fewer posts like this"
// (app_home_show_fewer) and the founder's status (app_founder_home_recommendations).
import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AppApiError, createSupabaseApi, toHomeRecommendationsStatus } from './api'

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
const missing = (fn: string, params = '') => ({
  code: 'PGRST202',
  message: params ? `Could not find the function public.${fn}(${params}) in the schema cache` : `Could not find the function public.${fn} without parameters in the schema cache`,
  details: '',
  hint: null,
})
const row = (extra: Record<string, unknown> = {}) => ({
  id: 'p1', author_id: 'x', author_username: 'xavier', author_display_name: 'Xavier', body: 'Hello', created_at: '2026-12-01T09:00:00Z',
  like_count: 0, comment_count: 0, liked_by_me: false, author_in_my_clique: false, is_mine: false, media: null,
  activity_at: '2026-12-01T09:00:00Z', reposted_by_id: null, reposted_by_username: null, reposted_by_display_name: null, reposters: [], reposter_count: 0,
  ...extra,
})

describe('SP-UX-002 v1.3 S5: Home suggestions', () => {
  it('maps a suggestion row, and leaves every other row (and the switch-off nulls) without one', async () => {
    const { api } = fakeClient([
      {
        data: [
          row(),
          row({ id: 'p2', is_suggestion: false, suggestion_reason: null, suggestion_topic: null, suggestion_label: null, divider: null }),
          row({ id: 'p3', is_suggestion: true, suggestion_reason: 'interest', suggestion_topic: 'top.recipes', suggestion_label: 'Suggested for you · because you like Recipes', divider: null }),
          row({ id: 'p4', is_suggestion: true, suggestion_reason: 'popular', suggestion_topic: null, suggestion_label: 'Popular on Splitpost · suggested while you find people to follow', divider: 'Picked for you' }),
          // Never a suggestion without its label.
          row({ id: 'p5', is_suggestion: true, suggestion_reason: 'interest', suggestion_topic: 'top.x', suggestion_label: null }),
        ],
      },
    ])
    const posts = (await api.homeFeed(undefined, 'all'))!
    expect(posts.map((p) => p.suggestion ?? null)).toEqual([
      null,
      null,
      { reason: 'interest', label: 'Suggested for you · because you like Recipes', topic: 'top.recipes', divider: null },
      { reason: 'popular', label: 'Popular on Splitpost · suggested while you find people to follow', topic: null, divider: 'Picked for you' },
      null,
    ])
    expect('suggestion' in posts[0]).toBe(false)
  })

  it('"Show fewer posts like this": true when recorded, false before the function exists, other refusals thrown', async () => {
    const ok = fakeClient([{ data: { topic: 'top.recipes', until: '2027-01-09T00:00:00Z' } }])
    expect(await ok.api.homeShowFewer!('top.recipes')).toBe(true)
    expect(ok.calls).toEqual([{ fn: 'app_home_show_fewer', args: { p_topic: 'top.recipes' } }])
    expect(await fakeClient([{ error: missing('app_home_show_fewer', 'p_topic') }]).api.homeShowFewer!('top.recipes')).toBe(false)
    await expect(fakeClient([{ error: { code: 'P0001', message: 'not_available', details: '', hint: '' } }]).api.homeShowFewer!('top.recipes')).rejects.toBeInstanceOf(AppApiError)
  })

  it("the founder's status: null before the function exists; numbers only", async () => {
    expect(await fakeClient([{ error: missing('app_founder_home_recommendations') }]).api.founderHomeRecommendations!()).toBeNull()
    const { api, calls } = fakeClient([
      {
        data: {
          switch_on: false,
          suspended: true,
          suspension: { kind: 'coverage', reason: 'Automatic suspension (coverage): …', at: '2026-12-09T10:00:00Z' },
          coverage: { status: 'displacement_detected', displacements: 2, measure_healthy: true, last_measured: '2026-12-09T09:00:00Z' },
          last_check: { at: '2026-12-09T05:47:00Z', measure_healthy: true, failsafe_acted: false, reach_state: 'insufficient_data' },
          alerts: [{ kind: 'coverage', reason: 'x', at: '2026-12-09T10:00:00Z', suspended: true }],
          reach: [
            { day: '2026-12-09', state: 'insufficient_data', active_members: 12, decline: null, short: { active_members: { have: 12, need: 1000 } } },
            { day: '2026-12-08', state: 'bogus' },
          ],
          before_after: {
            activated_at: '2026-12-01T00:00:00Z',
            members: [
              { member: 'a', baseline_reach: 0.5, since_reach: 0.4 },
              { member: 'b', baseline_reach: 0.5, since_reach: 0.6 },
              { member: 'c', baseline_reach: null, since_reach: 0.6 },
            ],
          },
        },
      },
    ])
    const s = (await api.founderHomeRecommendations!())!
    expect(calls).toEqual([{ fn: 'app_founder_home_recommendations', args: undefined }])
    expect(s.suspended).toBe(true)
    expect(s.suspension?.kind).toBe('coverage')
    expect(s.coverage).toEqual({ status: 'displacement_detected', displacements: 2, measureHealthy: true, lastMeasured: '2026-12-09T09:00:00Z' })
    expect(s.reach).toEqual([{ day: '2026-12-09', state: 'insufficient_data', activeMembers: 12, decline: null, short: [{ name: 'active_members', have: 12, need: 1000 }] }])
    expect(s.beforeAfter).toEqual({ activatedAt: '2026-12-01T00:00:00Z', members: 3, lower: 1, higher: 1 })
    expect(toHomeRecommendationsStatus(null).coverage.status).toBe('ok')
    expect(s.measures).toBeNull()
  })

  it("the founder's measures (AC-10-2): counts only, unknown keys dropped", () => {
    const s = toHomeRecommendationsStatus({
      measures: {
        days: 28,
        suggestion_share: { pages: 4, relationship: 52, interest: 6, popular: 2, share: 0.1333 },
        topic_taps: { topic: 9, tag: 4 },
        follows_by_source: { suggestion: 3, discover: 5, 'bad key!': 7 },
        topics_per_post: { '0': 10, '1': 6, '3': 'x' },
      },
    })
    expect(s.measures).toEqual({
      days: 28,
      suggestionShare: { pages: 4, relationship: 52, interest: 6, popular: 2, share: 0.1333 },
      topicTaps: { topic: 9, tag: 4 },
      followsBySource: { suggestion: 3, discover: 5 },
      topicsPerPost: { '0': 10, '1': 6, '3': 0 },
    })
  })

  it("the founder's coverage (app_founder_home_measurement): null before the function exists; rows by cohort", async () => {
    expect(await fakeClient([{ error: missing('app_founder_home_measurement', 'p_days') }]).api.founderHomeMeasurement!()).toBeNull()
    const { api, calls } = fakeClient([
      {
        data: [
          { posted_on: '2026-12-01', cohort: 'established', posts: 3, creators: 2, eligible: 40, served: 38, viewed: 20, delivery: 0.95, reach: 0.5 },
          { posted_on: '2026-12-01', cohort: 'bogus', posts: 1 },
        ],
      },
    ])
    expect(await api.founderHomeMeasurement!(28)).toEqual([
      { postedOn: '2026-12-01', cohort: 'established', posts: 3, creators: 2, eligible: 40, served: 38, viewed: 20 },
    ])
    expect(calls).toEqual([{ fn: 'app_founder_home_measurement', args: { p_days: 28 } }])
  })
})
