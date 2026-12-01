// SP-UX-001 refinement (20261231500000): the client methods for profile covers,
// Boost your score, Post Insights detail, top posts and tour progress. Each
// answers null where the migration (or the cover routes) isn't deployed yet.
import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AppApiError, createSupabaseApi } from './api'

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
// What PostgREST answers for a function that isn't deployed.
const missing = (fn: string, params = '') => ({
  code: 'PGRST202',
  message: params ? `Could not find the function public.${fn}(${params}) in the schema cache` : `Could not find the function public.${fn} without parameters in the schema cache`,
  details: '',
  hint: null,
})

describe('SP-UX-001 refinement (20261231500000)', () => {
  it('returns null for every new function that is not deployed yet', async () => {
    const { api } = fakeClient([
      { error: missing('app_cover_status') },
      { error: missing('app_cover_set_focus', 'p_x, p_y') },
      { error: missing('app_cover_remove') },
      { error: missing('app_mod_cover_remove', 'p_member, p_reason') },
      { error: missing('app_boost_overview') },
      { error: missing('app_post_insights_detail', 'p_post') },
      { error: missing('app_my_top_posts', 'p_days') },
      { error: missing('app_my_tour_progress') },
      { error: missing('app_mark_tour_step', 'p_step, p_version') },
      { error: { code: 'P0001', message: 'invalid_request', details: '', hint: '' } },
    ])
    expect(await api.coverStatus()).toBeNull()
    expect(await api.setCoverFocus(0.5, 0.5)).toBeNull()
    expect(await api.removeCover()).toBeNull()
    expect(await api.modRemoveCover('m', 'reason')).toBeNull()
    expect(await api.boostOverview()).toBeNull()
    expect(await api.postInsightsDetail('p1')).toBeNull()
    expect(await api.myTopPosts()).toBeNull()
    expect(await api.myTourProgress()).toBeNull()
    expect(await api.markTourStep('v2', 'home')).toBeNull()
    // Any other refusal is an error, not "not deployed".
    await expect(api.markTourStep('V2!', 'home')).rejects.toBeInstanceOf(AppApiError)
  })

  it('reads viewer counts in batches of 100, real post ids only, keeping only counts of 5 or more (decision F3)', async () => {
    const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
    const ids = Array.from({ length: 150 }, (_, i) => id(i))
    const { api, calls } = fakeClient([
      { data: [{ post_id: id(1), viewers: 48 }, { post_id: id(2), viewers: 3 }, { post_id: id(3), viewers: 'x' }] },
      { data: [{ post_id: id(120), viewers: 5 }] },
    ])
    // The tour's example posts (not uuids) and duplicates are never sent.
    expect(await api.postViewerCounts([...ids, 'example-1', id(1)])).toEqual({ [id(1)]: 48, [id(120)]: 5 })
    expect(calls.map((c) => c.fn)).toEqual(['app_post_viewer_counts', 'app_post_viewer_counts'])
    expect((calls[0].args!.p_posts as string[]).length).toBe(100)
    expect((calls[1].args!.p_posts as string[]).length).toBe(50)
    const none = fakeClient([])
    expect(await none.api.postViewerCounts(['example-1'])).toEqual({})
    expect(none.calls).toHaveLength(0)
    const old = fakeClient([{ error: missing('app_post_viewer_counts', 'p_posts') }])
    expect(await old.api.postViewerCounts([id(1)])).toBeNull()
  })

  it('maps the cover status and sends the focal point to 3 places', async () => {
    const { api, calls } = fakeClient([
      { data: { enabled: false, width: 1500, height: 600, max_bytes: 307200, cover: null, changes_left_today: 10 } },
      { data: { enabled: true, width: 1500, height: 600, max_bytes: 307200, cover: { focal_x: 0.333, focal_y: 0.667, updated_at: '2026-12-01T10:00:00Z' }, changes_left_today: 9 } },
      { data: true },
      { data: false },
    ])
    expect(await api.coverStatus()).toEqual({ enabled: false, width: 1500, height: 600, maxBytes: 307200, cover: null, changesLeftToday: 10 })
    expect(await api.setCoverFocus(0.33333, 0.66666)).toEqual({
      enabled: true, width: 1500, height: 600, maxBytes: 307200, cover: { focalX: 0.333, focalY: 0.667, updatedAt: '2026-12-01T10:00:00Z' }, changesLeftToday: 9,
    })
    expect(calls[1]).toEqual({ fn: 'app_cover_set_focus', args: { p_x: 0.333, p_y: 0.667 } })
    expect(await api.removeCover()).toBe(true)
    expect(await api.modRemoveCover('m1', '  Graphic imagery  ')).toBe(false)
    expect(calls[3]).toEqual({ fn: 'app_mod_cover_remove', args: { p_member: 'm1', p_reason: 'Graphic imagery' } })
  })

  it('maps Boost your score from the server, with Like as earning nothing and limits only for earning actions', async () => {
    const { api, calls } = fakeClient([
      {
        data: {
          rule_version: 'gam2-v1', rewards_paused: false, time_zone: 'America/Toronto',
          actions: [
            { action: 'like', label: 'Like', earns: false, general: 0, clique: null, daily_limit: null, used_today: null, left_today: null },
            { action: 'save', label: 'Save', earns: true, general: 2, clique: 10, daily_limit: 5, used_today: 1, left_today: 4 },
          ],
          daily_issuance: { limit: 200, used_today: 2, left_today: 198 }, creator_daily_limit: 100,
          clique: { multiplier: 5, min_age_hours: 24, ready: 1, waiting: 2 }, video: { min_seconds: 10, required_share: 0.9 },
          share_requires_verification: true, duplicate_window_days: 7, comment_min_chars: 20,
          progress: { score: 2, qualifying_score: 2, qualification_target: 2500, meets_qualification_target: false, level: 1, level_name: 'Member',
                      next_level: 2, next_name: 'Connector', next_threshold: 100, remaining: 98, progress_pct: 2, today: 2, this_month: 2 },
          levels: [{ level: 1, name: 'Member', threshold: 0 }],
          recent: [{ action: 'save', points: 2, clique: false, status: 'recognized', created_at: '2026-12-01T10:00:00Z', creator_username: 'c', creator_display_name: 'C', post_id: 'p1' }],
        },
      },
    ])
    const b = await api.boostOverview()
    expect(calls[0].fn).toBe('app_boost_overview')
    expect(b?.actions[0]).toEqual({ action: 'like', label: 'Like', earns: false, general: 0, clique: null, dailyLimit: null, usedToday: null, leftToday: null })
    expect(b?.actions[1]).toEqual({ action: 'save', label: 'Save', earns: true, general: 2, clique: 10, dailyLimit: 5, usedToday: 1, leftToday: 4 })
    expect(b).toMatchObject({
      ruleVersion: 'gam2-v1', dailyIssuance: { limit: 200, usedToday: 2, leftToday: 198 }, creatorDailyLimit: 100,
      clique: { multiplier: 5, minAgeHours: 24, ready: 1, waiting: 2 }, video: { minSeconds: 10, requiredShare: 0.9 },
      commentMinChars: 20, duplicateWindowDays: 7, progress: { score: 2, qualificationTarget: 2500, levelName: 'Member', nextThreshold: 100 },
    })
    expect(b?.recent[0]).toEqual({ action: 'save', points: 2, clique: false, status: 'recognized', createdAt: '2026-12-01T10:00:00Z', creator: { username: 'c', displayName: 'C' }, postId: 'p1' })
  })

  it('maps Post Insights detail: suppressed means every figure null; unmeasured figures stay null, never 0', async () => {
    const { api, calls } = fakeClient([
      { data: { suppressed: true, threshold: 5, media_kind: null, overview: null, audience: null, attention: null, not_measured: ['total_views', 'repeat_viewing', 'viewing_time'] } },
      {
        data: {
          suppressed: false, threshold: 5, media_kind: 'video',
          overview: { unique_viewers: 6, engaged_viewers: 4, passive_viewers: 2, engagement_rate: 0.6667, likes: 2, comments: 1, saves: 1, reposts: 0,
                      share_taps: 1, sharers: 1, verified_shares: 0, share_link_visitors: 1, share_link_visitors_engaged: 0, total_views: null },
          audience: { existing_connection_viewers: 1, discovery_viewers: 5, clique_viewers: 0, general_viewers: 6, new_viewers: 5, returning_viewers: 1 },
          attention: { video: { estimate: true, suppressed: false, threshold: 5, sessions: 5, average_watch_ms: 6100, total_watch_ms: 30500, completion_rate: 0.4,
                                average_pct_watched: 0.61, retention: [1, 0.8] }, viewing_time: null },
          not_measured: ['total_views', 'repeat_viewing', 'viewing_time'],
        },
      },
    ])
    const s = await api.postInsightsDetail('p1')
    expect(calls[0]).toEqual({ fn: 'app_post_insights_detail', args: { p_post: 'p1' } })
    expect(s?.suppressed).toBe(true)
    expect(Object.values(s!.overview).every((v) => v === null)).toBe(true)
    expect(Object.values(s!.audience).every((v) => v === null)).toBe(true)
    expect(s?.attention).toEqual({ video: null, viewingTimeMs: null })
    const d = await api.postInsightsDetail('p1')
    expect(d?.overview).toMatchObject({ uniqueViewers: 6, engagedViewers: 4, likes: 2, reposts: 0, shareTaps: 1, verifiedShares: 0, totalViews: null })
    expect(d?.audience).toEqual({ existingConnectionViewers: 1, discoveryViewers: 5, cliqueViewers: 0, generalViewers: 6, newViewers: 5, returningViewers: 1 })
    expect(d?.attention.video).toMatchObject({ estimate: true, sessions: 5, averageWatchMs: 6100, completionRate: 0.4, retention: [1, 0.8] })
    expect(d?.attention.viewingTimeMs).toBeNull()
    expect(d?.notMeasured).toEqual(['total_views', 'repeat_viewing', 'viewing_time'])
  })

  it('maps thresholded top posts and tour progress', async () => {
    const { api, calls } = fakeClient([
      {
        data: {
          days: 30, threshold: 5, below_threshold: 3,
          posts: [{ id: 'p1', excerpt: 'E', topic: 'food', created_at: '2026-12-01T00:00:00Z', unique_viewers: 5, engaged_viewers: 2, engagement_rate: 0.4,
                    likes: 2, comments: 1, saves: 1, reposts: 0, share_taps: 1 }],
        },
      },
      { data: { tour_version: 'v2', tour_step: 'clique', tour_step_at: '2026-12-01T10:00:00Z', tour_completed_at: null, tour_dismissed_at: null } },
      { data: { tour_version: 'v2', tour_step: 'discover', tour_step_at: '2026-12-01T10:05:00Z', tour_completed_at: null, tour_dismissed_at: null } },
    ])
    expect(await api.myTopPosts(7)).toEqual({
      days: 30, threshold: 5, belowThreshold: 3,
      posts: [{ id: 'p1', excerpt: 'E', topic: 'food', createdAt: '2026-12-01T00:00:00Z', uniqueViewers: 5, engagedViewers: 2, engagementRate: 0.4,
                likes: 2, comments: 1, saves: 1, reposts: 0, shareTaps: 1 }],
    })
    expect(calls[0]).toEqual({ fn: 'app_my_top_posts', args: { p_days: 7 } })
    expect(await api.myTourProgress()).toEqual({ tourVersion: 'v2', tourStep: 'clique', tourStepAt: '2026-12-01T10:00:00Z', tourCompletedAt: null, tourDismissedAt: null })
    expect((await api.markTourStep('v2', 'discover'))?.tourStep).toBe('discover')
    expect(calls[2]).toEqual({ fn: 'app_mark_tour_step', args: { p_version: 'v2', p_step: 'discover' } })
  })

  it('leaves out top posts below the viewer threshold from the older creator insights (no figure below 5 reaches a screen)', async () => {
    const top = (id: string, views: number) => ({ id, excerpt: id, topic: null, views, comments: 0, saves: 0, reposts: 0, shares: 0 })
    const { api } = fakeClient([
      { data: { days: 30, attention: { followers: 0, new_followers: 0, new_followers_before: 0, sources: {}, reached: 0, posts: 3, top_posts: [top('a', 9), top('b', 5), top('c', 4)] }, retention: {}, money: {} } },
    ])
    expect((await api.creatorInsights(30))?.attention.top_posts.map((p) => p.id)).toEqual(['a', 'b'])
  })
})

describe('profile covers through the avatar function', () => {
  function coverClient(answer: { data?: unknown; status?: number; body?: unknown } | Error) {
    const calls: string[] = []
    const client = {
      functions: {
        async invoke(name: string) {
          calls.push(name)
          if (answer instanceof Error) return { data: null, error: answer }
          if (answer.status && answer.status >= 400) {
            return { data: null, error: { name: 'FunctionsHttpError', context: new Response(JSON.stringify(answer.body ?? {}), { status: answer.status }) } }
          }
          return { data: answer.data ?? null, error: null }
        },
      },
      storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: 'https://staging.example/storage/v1/object/public/profile-covers/x' } }) }) },
    }
    return { api: createSupabaseApi(client as unknown as SupabaseClient, 'u1'), calls }
  }

  it('links: a function without the cover routes, or any failure, is null (the default cover shows)', async () => {
    for (const answer of [{ status: 404, body: { error: 'not_found' } }, { status: 503, body: { error: 'unavailable' } }, new Error('Failed to fetch')]) {
      expect(await coverClient(answer).api.coverLinks(['c1'])).toBeNull()
    }
    expect(await coverClient({ data: {} }).api.coverLinks([])).toEqual({})
  })

  it('links: only signed cover links on the project, with their focal point', async () => {
    const { api, calls } = coverClient({
      data: {
        covers: {
          c1: { url: '/object/sign/profile-covers/c1/a.jpg?token=t', focalX: 0.25, focalY: 0.75, updatedAt: null },
          c2: { url: 'https://evil.example/x.jpg', focalX: 0.5, focalY: 0.5 },
          c3: { url: '/object/sign/avatars/c3/a.jpg', focalX: 0.5, focalY: 0.5 },
        },
      },
    })
    expect(await api.coverLinks(['c1', 'c2', 'c3', 'c1'])).toEqual({
      c1: { url: 'https://staging.example/storage/v1/object/sign/profile-covers/c1/a.jpg?token=t', focalX: 0.25, focalY: 0.75, updatedAt: null },
    })
    expect(calls).toEqual(['avatar/cover-links'])
  })

  it("upload: the switch off, the daily limit and a missing route say so in the cover's words", async () => {
    const code = async (answer: { status: number; body: unknown }) => {
      try {
        await coverClient(answer).api.uploadCover(new Blob(['x']))
        return 'ok'
      } catch (e) {
        return (e as AppApiError).code
      }
    }
    expect(await code({ status: 403, body: { error: 'covers_unavailable' } })).toBe('covers_unavailable')
    expect(await code({ status: 429, body: { error: 'rate_limited' } })).toBe('cover_limit')
    expect(await code({ status: 404, body: { error: 'not_found' } })).toBe('covers_unavailable')
    expect(await code({ status: 422, body: { error: 'wrong_size' } })).toBe('wrong_size')
    expect(await code({ status: 413, body: { error: 'too_large' } })).toBe('photo_too_large')
  })
})
