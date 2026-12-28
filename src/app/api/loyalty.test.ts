import { describe, expect, it } from 'vitest'
import { AppApiError, createSupabaseApi } from '../api'
import {
  BOOST_STATUS_LABELS, LOYALTY_EXPLANATIONS, LOYALTY_RPCS, createLoyaltyApi, toLoyaltyAward, toLoyaltySummary, toPointsActivity, toPointsBalance,
} from './loyalty'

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
    expect(await api.balance()).toBeNull()
    expect(await api.activity()).toBeNull()
  })

  it('answers null while the clique_loyalty switch is off', async () => {
    const { client } = fakeClient([{ error: { code: 'P0001', message: 'not_available' } }, { data: { available: false } }, { data: { available: false } }])
    const api = createLoyaltyApi(client as never)
    expect(await api.award('p')).toBeNull()
    expect(await api.summary()).toBeNull()
    expect(await api.balance()).toBeNull()
  })

  it('shows base, bonus, total, boost status and progress exactly as the server confirmed them', async () => {
    const { client, calls } = fakeClient([
      { data: { post: 'p1', status: 'issued', awarded: true, pending: false, recorded: true, base: 4, bonus: 4, total: 8, pending_points: 0,
                reason: null, explanation_key: 'earned_with_points_boost', config_approved: false, replayed: false,
                boost: { status: 'boosted', multiplier: 2, bonus_mechanism: 'boosted_allocation', bonus_state: 'available', bonus_remaining: 2 },
                progress: { in_clique: true, credits: 4, status: 'boosted', multiplier: 2, next_status: null, credits_to_next: null, period_days: 7,
                            this_period: { eligible_posts: 3, enjoyed: 1, needed: 2, credited: false, ends_at: '2027-01-11T05:00:00Z' }, creator_quiet: false } } },
      { data: [{ source: 'clique_loyalty', id: 2, at: 't', award: 1, component: 'bonus', kind: 'recognized', state: 'recognized', points: 4, post: 'p1',
                 creator: 'c', creator_username: 'c1', rule_version: 'loyalty-v0', funding_class: 'unfunded_simulated',
                 financial_eligibility: 'simulated_not_redeemable', counts_in_balance: true, explanation_key: 'points_boost' }] },
    ])
    const api = createLoyaltyApi(client as never)
    expect(await api.award('p1')).toMatchObject({
      status: 'issued', base: 4, bonus: 4, total: 8, explanation: 'You earned Connection Points with a Points boost.',
      boost: { status: 'boosted', multiplier: 2, bonusRemaining: 2 },
      progress: { status: 'boosted', credits: 4, thisPeriod: { eligiblePosts: 3, enjoyed: 1, needed: 2 } },
    })
    expect(await api.activity('2027-01-01T00:00:00Z', 20)).toMatchObject([
      { source: 'clique_loyalty', id: 2, component: 'bonus', points: 4, explanation: 'Points boost', ruleVersion: 'loyalty-v0', countsInBalance: true },
    ])
    expect(calls).toEqual([
      { fn: 'app_loyalty_award', args: { p_post: 'p1' } },
      { fn: 'app_points_activity', args: { p_before: '2027-01-01T00:00:00Z', p_limit: 20 } },
    ])
  })

  it('says when the bonus is used up but base points are still earned, and when points are pending review', () => {
    expect(toLoyaltyAward({ post: 'p', status: 'issued', base: 4, bonus: 0, total: 4, explanation_key: 'bonus_used_up_still_earning_base',
                            boost: { status: 'boosted', bonus_state: 'used_up', bonus_remaining: 0 } })).toMatchObject({
      base: 4, bonus: 0, total: 4, explanation: 'Your Points boost for this creator is used up for now. You are still earning base points.',
    })
    expect(toLoyaltyAward({ post: 'p', status: 'pending_review', pending: true, base: 0, bonus: 0, total: 0, pending_points: 6,
                            reason: 'pending_review', explanation_key: 'points_pending_review' })).toMatchObject({
      status: 'pending_review', pending: true, total: 0, pendingPoints: 6, explanation: 'These points are under review and are not in your balance yet. This entry updates when the review ends.',
    })
    expect(toLoyaltyAward({ post: 'p', status: 'not_awarded', reason: 'clique_slot_cooling', explanation_key: 'next_available_clique_slot',
                            next_slot_at: '2027-01-20T00:00:00Z' })).toMatchObject({ nextSlotAt: '2027-01-20T00:00:00Z', total: 0 })
    expect(toLoyaltyAward({ post: 'p', status: 'refused', explanation_key: 'something_new' })?.explanation).toBe(LOYALTY_EXPLANATIONS.not_eligible)
  })

  it('reports a review as pending with its date, then released or declined, without naming any signal', () => {
    expect(toLoyaltyAward({ post: 'p', status: 'pending_review', pending: true, pending_points: 4, explanation_key: 'points_pending_review',
                            review: { status: 'pending', due_at: '2027-01-10T00:00:00Z' } })?.review).toEqual({ status: 'pending', dueAt: '2027-01-10T00:00:00Z' })
    expect(toLoyaltyAward({ post: 'p', status: 'issued', total: 4, review: { status: 'released', due_at: null } })?.review.status).toBe('released')
    expect(toLoyaltyAward({ post: 'p', status: 'rejected', explanation_key: 'points_not_confirmed', review: { status: 'declined' } })).toMatchObject({
      review: { status: 'declined' }, explanation: 'These points were not confirmed after review.',
    })
    expect(toLoyaltyAward({ post: 'p', status: 'not_awarded', reason: 'integrity_confirmed', explanation_key: 'not_earned_after_review' })?.review.status).toBe('none')
  })

  it('states an emergency earning pause as it is: nothing pending, points kept', () => {
    const paused = toLoyaltyAward({ post: 'p', status: 'not_awarded', reason: 'earning_paused', pending: false, pending_points: 0, explanation_key: 'earning_paused' })
    expect(paused).toMatchObject({ pending: false, pendingPoints: 0, total: 0, review: { status: 'none' } })
    expect(paused?.explanation).toMatch(/paused/)
    expect(paused?.explanation).toMatch(/nothing is waiting/)
    const s = toLoyaltySummary({ available: true, earning_status: 'bonus_paused', earning_status_explanation_key: 'bonus_paused_still_earning_base', points: {} })
    expect(s).toMatchObject({ earningStatus: 'bonus_paused' })
    expect(s?.earningStatusExplanation).toMatch(/still earning base points/)
    expect(toLoyaltySummary({ available: true, earning_status: 'something_else', points: {} })?.earningStatus).toBe('earning')
  })

  it('shows one balance over both ledgers, never redeemable, and Points activity explains every entry', async () => {
    const raw = {
      available: true, balance: 174, pending: 5, redeemable: true, valuation: 'none',
      sources: [
        { source: 'gam2-v1', confirmed: 60, pending: 5, rule_versions: ['gam2-v1'], funding_class: 'legacy_as_recorded', financial_eligibility: 'legacy_as_recorded_simulated' },
        { source: 'clique_loyalty', confirmed: 114, pending: 0, rule_versions: ['loyalty-v0'], funding_class: 'unfunded_simulated', financial_eligibility: 'simulated_not_redeemable' },
        { source: 'unknown', confirmed: 1 },
      ],
    }
    const b = toPointsBalance(raw)
    expect(b).toMatchObject({ balance: 174, pending: 5, redeemable: false })
    expect(b?.sources.map((x) => x.source)).toEqual(['gam2-v1', 'clique_loyalty'])
    expect(b?.sources.reduce((t, x) => t + x.confirmed, 0)).toBe(b?.balance)
    const act = toPointsActivity([
      { source: 'gam2-v1', id: 1, at: 't', component: 'like', kind: 'recognized', points: 3, rule_version: 'gam2-v1', funding_class: 'legacy_recognition',
        financial_eligibility: 'not_redeemable', counts_in_balance: true, explanation_key: 'earlier_connection_points' },
      { source: 'gam2-v1', id: 2, at: 't', component: 'comment', kind: 'settled', points: -6, counts_in_balance: false, explanation_key: 'points_settled_simulated' },
      { source: 'other', id: 3, points: 9 },
    ])
    expect(act.map((e) => e.explanation)).toEqual(['Connection Points from your earlier activity.', 'These points were settled in the simulation. Nothing was paid.'])
    expect(act.filter((e) => e.countsInBalance).reduce((t, e) => t + e.points, 0)).toBe(3)
    const { client, calls } = fakeClient([{ data: raw }])
    expect((await createLoyaltyApi(client as never).balance())?.balance).toBe(174)
    expect(calls).toEqual([{ fn: 'app_points_balance', args: undefined }])
  })

  it('app_points_balance: the consolidation fields, parsed defensively (absent on member Production today)', () => {
    const before = toPointsBalance({ available: true, balance: 174, pending: 5, sources: [] })
    expect(before).toMatchObject({ lifetime: null, periodEligible: null, simulatedEarningsCents: null, supporterQualificationRetired: false })
    const after = toPointsBalance({
      available: true, balance: 174, pending: 5, sources: [],
      lifetime: '2480', period_eligible: 312, simulated_earnings_cents: '1875', supporter_qualification: 'retired',
    })
    expect(after).toMatchObject({ balance: 174, lifetime: 2480, periodEligible: 312, simulatedEarningsCents: 1875, supporterQualificationRetired: true, redeemable: false })
    // Anything else is not a figure: never shown as one.
    const odd = toPointsBalance({ available: true, balance: 1, lifetime: -4, period_eligible: 'x', simulated_earnings_cents: null, supporter_qualification: 'yes' })
    expect(odd).toMatchObject({ lifetime: null, periodEligible: null, simulatedEarningsCents: null, supporterQualificationRetired: false })
  })

  it("shows EB2's weekly Points boost as its own entry beside the base points of the post that triggered it", () => {
    const act = toPointsActivity([
      { source: 'clique_loyalty', id: 11, at: 't', award: 5, component: 'bonus', kind: 'recognized', points: 4, post: 'p9', creator: 'c',
        creator_username: 'maya', rule_version: 'loyalty-eb2', counts_in_balance: true, explanation_key: 'weekly_points_boost',
        triggered_by: { kind: 'first_eligible_post_of_week', post: 'p9' } },
      { source: 'clique_loyalty', id: 10, at: 't', award: 5, component: 'base', kind: 'recognized', points: 4, post: 'p9', creator: 'c',
        creator_username: 'maya', rule_version: 'loyalty-eb2', counts_in_balance: true, explanation_key: 'base_points' },
    ])
    expect(act.map((e) => [e.component, e.points, e.explanation, e.triggeredByPost])).toEqual([
      ['bonus', 4, 'Points boost: you kept up with maya last week', 'p9'],
      ['base', 4, 'Base points', null],
    ])
    expect(toPointsActivity([{ source: 'clique_loyalty', id: 1, points: 4, explanation_key: 'weekly_points_boost' }])[0].explanation)
      .toBe('Points boost: you kept up with this creator last week')
  })

  it('explains SP-PRODUCT-005I creator-side entries in their own words (live_points)', () => {
    const act = toPointsActivity([
      { source: 'clique_loyalty', id: 21, points: 15, component: 'creator_share', explanation_key: 'creator_share_points' },
      { source: 'clique_loyalty', id: 22, points: 8, component: 'reaction_share', explanation_key: 'reaction_share_points' },
    ])
    expect(act.map((e) => [e.component, e.points, e.explanation])).toEqual([
      ['creator_share', 15, 'Connection Points from people enjoying your post'],
      ['reaction_share', 8, 'Connection Points from people enjoying your take'],
    ])
  })

  it('names Boost status as members see it: Connected, Boost, Boost Plus', () => {
    expect(BOOST_STATUS_LABELS).toEqual({ building: 'Connected', introductory: 'Boost', boosted: 'Boost Plus' })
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
