import { describe, expect, it } from 'vitest'
import { AppApiError, createSupabaseApi } from '../api'
import { LOYALTY_EXPLANATIONS, LOYALTY_RPCS, createLoyaltyApi, toLoyaltyAward, toLoyaltySummary } from './loyalty'

type Answer = { data?: unknown; error?: { code?: string; message?: string; details?: string } }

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
  return { client, calls }
}

const missing = (fn: string): Answer => ({
  error: { code: 'PGRST202', message: `Could not find the function public.${fn}(p_post) in the schema cache` },
})

describe('Clique loyalty calls (20270110000000, ahead of member Production)', () => {
  it('functions ahead of member Production degrade when missing: every call answers null', async () => {
    const { client } = fakeClient(LOYALTY_RPCS.map((fn) => missing(fn)))
    const api = createLoyaltyApi(client as never)
    expect(await api.award('p')).toBeNull()
    expect(await api.summary()).toBeNull()
    expect(await api.activity()).toBeNull()
  })

  it('answers null while the clique_loyalty switch is off', async () => {
    const { client } = fakeClient([{ error: { code: 'P0001', message: 'not_available' } }, { data: { available: false } }])
    const api = createLoyaltyApi(client as never)
    expect(await api.award('p')).toBeNull()
    expect(await api.summary()).toBeNull()
  })

  it('shows base, bonus, total, boost status and progress exactly as the server confirmed them', async () => {
    const { client, calls } = fakeClient([
      { data: { post: 'p1', status: 'issued', awarded: true, pending: false, recorded: true, base: 4, bonus: 4, total: 8, pending_points: 0,
                reason: null, explanation_key: 'earned_with_points_boost', config_approved: false, replayed: false,
                boost: { status: 'boosted', multiplier: 2, bonus_mechanism: 'boosted_allocation', bonus_state: 'available', bonus_remaining: 2 },
                progress: { in_clique: true, credits: 4, status: 'boosted', multiplier: 2, next_status: null, credits_to_next: null, period_days: 7,
                            this_period: { eligible_posts: 3, enjoyed: 1, needed: 2, credited: false, ends_at: '2027-01-11T05:00:00Z' }, creator_quiet: false } } },
      { data: [{ id: 2, at: 't', award: 1, component: 'bonus', kind: 'recognized', state: 'issued', points: 4, post: 'p1', creator: 'c', creator_username: 'c1', explanation_key: 'points_boost' }] },
    ])
    const api = createLoyaltyApi(client as never)
    expect(await api.award('p1')).toMatchObject({
      status: 'issued', base: 4, bonus: 4, total: 8, explanation: 'You earned Connection Points with a Points boost.',
      boost: { status: 'boosted', multiplier: 2, bonusRemaining: 2 },
      progress: { status: 'boosted', credits: 4, thisPeriod: { eligiblePosts: 3, enjoyed: 1, needed: 2 } },
    })
    expect(await api.activity(10, 20)).toMatchObject([{ id: 2, component: 'bonus', points: 4, explanation: 'Points boost' }])
    expect(calls).toEqual([
      { fn: 'app_loyalty_award', args: { p_post: 'p1' } },
      { fn: 'app_loyalty_activity', args: { p_before: 10, p_limit: 20 } },
    ])
  })

  it('says when the bonus is used up but base points are still earned, and when points are pending review', () => {
    expect(toLoyaltyAward({ post: 'p', status: 'issued', base: 4, bonus: 0, total: 4, explanation_key: 'bonus_used_up_still_earning_base',
                            boost: { status: 'boosted', bonus_state: 'used_up', bonus_remaining: 0 } })).toMatchObject({
      base: 4, bonus: 0, total: 4, explanation: 'Your Points boost for this creator is used up for now. You are still earning base points.',
    })
    expect(toLoyaltyAward({ post: 'p', status: 'pending_review', pending: true, base: 0, bonus: 0, total: 0, pending_points: 6,
                            reason: 'pending_review', explanation_key: 'points_pending_review' })).toMatchObject({
      status: 'pending_review', pending: true, total: 0, pendingPoints: 6, explanation: 'These points are pending review.',
    })
    expect(toLoyaltyAward({ post: 'p', status: 'not_awarded', reason: 'clique_slot_cooling', explanation_key: 'next_available_clique_slot',
                            next_slot_at: '2027-01-20T00:00:00Z' })).toMatchObject({ nextSlotAt: '2027-01-20T00:00:00Z', total: 0 })
    expect(toLoyaltyAward({ post: 'p', status: 'refused', explanation_key: 'something_new' })?.explanation).toBe(LOYALTY_EXPLANATIONS.not_eligible)
  })

  it('maps the summary and throws other errors', async () => {
    expect(toLoyaltySummary({ available: true, rewards_paused: false, config_version: 'loyalty-v0', config_approved: false,
                              points: { available: 12, pending: 6, base: 8, bonus: 4 },
                              creators: [{ creator: 'c', username: 'c1', slot: { earning: false, reason: 'clique_slot_cooling', next_slot_at: 'x' }, bonus_remaining: 1 }] }))
      .toMatchObject({ points: { available: 12, pending: 6 }, configApproved: false, creators: [{ earning: false, nextSlotAt: 'x', bonusRemaining: 1 }] })
    const { client } = fakeClient([{ error: { code: 'P0001', message: 'invalid_request' } }])
    await expect(createLoyaltyApi(client as never).award('p')).rejects.toBeInstanceOf(AppApiError)
  })

  it('clique_loyalty is read from app_features, off when absent', async () => {
    const on = fakeClient([{ data: { clique_loyalty: true } }])
    expect((await createSupabaseApi(on.client as never, 'u').features())?.cliqueLoyalty).toBe(true)
    const absent = fakeClient([{ data: { ads: true } }])
    expect((await createSupabaseApi(absent.client as never, 'u').features())?.cliqueLoyalty).toBe(false)
  })
})
