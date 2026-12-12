// SP-PRODUCT-003 v3.1 Package A (20270126900000): the earning rules read, membership interest amounts, the founder's
// membership interest report and repost muting, as the app maps them, and how each degrades on a database without it.
import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { MEMBERSHIP_MAX_DOLLARS, MEMBERSHIP_PRESETS, createSupabaseApi, supportAmount, supportLabel, toEarningRules } from './api'
import { DOES_NOT_EARN, earnRules } from './earningRules'

type Answer = { data?: unknown; error?: unknown; throws?: boolean }
function fakeClient(answers: Answer[]) {
  const calls: Array<{ fn: string; args: Record<string, unknown> | undefined }> = []
  const client = {
    async rpc(fn: string, args?: Record<string, unknown>) {
      calls.push({ fn, args })
      const a = answers.shift()
      if (!a) throw new Error('unexpected extra call')
      if (a.throws) throw new Error('network down')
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

/** app_earning_rules as the local engine answers it (loyalty-v0, reading-v3, referral 10, content ad 40/20/40). */
const RULES_ROW = {
  rewards_paused: false,
  clique_loyalty: true,
  loyalty: {
    version: 'loyalty-v0',
    time_zone: 'America/Toronto',
    base_points: 4,
    periodic_bonus_intro: 2,
    periodic_bonus_boosted: 5,
    member_bonus_budget: 60,
    bonus_period_days: 7,
    consistency_period_days: 7,
    consistency_share: 0.5,
    consistency_min_latest_posts: 3,
    new_content_window_hours: 168,
    require_post_after_clique_join: true,
    max_earning_creators: 25,
    replacement_cooldown_hours: 336,
    review_hold_days: 7,
  },
  reading: {
    version: 'reading-v3',
    text_words_per_second: 5,
    text_floor_ms: 4000,
    text_cap_ms: 60000,
    photo_ms: 5000,
    photo_caption_time: true,
    video_required_share: 0.5,
    video_min_ms: 5000,
    video_cap_ms: 30000,
    visible_share: 0.6,
    viewport_share: 0.6,
    video_max_rate: 2,
  },
  referral: { points: 10 },
  content_ad_split: { creator_pct: 40, pool_pct: 20, splitpost_pct: 40 },
}

describe('Package A: membership interest amounts', () => {
  it('reads whole dollars from 1 to 500 and nothing else', () => {
    expect(MEMBERSHIP_PRESETS).toEqual([5, 10, 15, 25])
    expect(MEMBERSHIP_MAX_DOLLARS).toBe(500)
    expect(supportAmount('usd_3')).toBe(3)
    expect(supportAmount('usd_25')).toBe(25)
    expect(supportAmount('usd_500')).toBe(500)
    for (const bad of ['usd_501', 'usd_0', 'usd_05', 'usd_5.5', 'usd_', 'usd_-5', 'not_sure', 'eur_5', '', null, undefined]) expect(supportAmount(bad as never)).toBeNull()
  })

  it('labels amounts as a month, and not sure as such', () => {
    expect(supportLabel('usd_15')).toBe('$15 a month')
    expect(supportLabel('usd_120')).toBe('$120 a month')
    expect(supportLabel('not_sure')).toMatch(/not sure/i)
  })

  it('a custom amount reads back from the server as a choice', async () => {
    const { api } = fakeClient([{ data: [{ choice: 'usd_40' }] }, { data: [{ choice: 'usd_999' }] }])
    expect(await api.supportIntent('c1')).toBe('usd_40')
    // Anything the app can't read as an amount is never shown as one.
    expect(await api.supportIntent('c1')).toBeNull()
  })
})

describe('Package A: the earning rules read', () => {
  it('maps every number from the server', async () => {
    const { api, calls } = fakeClient([{ data: RULES_ROW }])
    const r = (await api.earningRules!())!
    expect(calls).toEqual([{ fn: 'app_earning_rules', args: undefined }])
    expect(r.rewardsPaused).toBe(false)
    expect(r.loyalty).toMatchObject({ version: 'loyalty-v0', basePoints: 4, periodicBonusIntro: 2, periodicBonusBoosted: 5, maxEarningCreators: 25, reviewHoldDays: 7 })
    expect(r.reading).toMatchObject({ version: 'reading-v3', textFloorMs: 4000, visibleShare: 0.6, videoMaxRate: 2 })
    expect(r.referralPoints).toBe(10)
    expect(r.contentAdSplit).toEqual({ creatorPct: 40, poolPct: 20, splitpostPct: 40 })
  })

  it('answers null on a database without it, and throws any other error', async () => {
    const { api } = fakeClient([{ error: missing('app_earning_rules') }, { error: { code: 'P0001', message: 'not_a_member' } }])
    expect(await api.earningRules!()).toBeNull()
    await expect(api.earningRules!()).rejects.toThrow()
  })

  it('states the rules in force from those numbers, and nothing about money per point', () => {
    const items = earnRules(toEarningRules(RULES_ROW))
    expect(items.map((i) => i.key)).toEqual(['clique_posts', 'boost', 'slots', 'qualified_view', 'referrals', 'reviews', 'creators'])
    const text = items.flatMap((i) => [i.title, i.value ?? '', ...i.body]).join(' ')
    expect(items[0].value).toBe('4')
    expect(text).toContain('in the 7 days before your view')
    expect(text).toContain('after that creator joined your Clique')
    expect(text).toContain('+2 points and at Boost Plus +5')
    expect(text).toContain('up to 60 bonus points a week')
    expect(text).toContain('Up to 25 creators')
    expect(text).toContain('cools down for 14 days')
    expect(text).toContain('At least 60% of the post')
    expect(text).toContain('at least 4 seconds and at most 60 seconds')
    expect(text).toContain("or the caption's reading time")
    expect(text).toContain('up to 2x speed')
    expect(items.find((i) => i.key === 'referrals')!.value).toBe('10')
    expect(text).toContain('40% to the creator, 20% to the fan pool and 40% to Splitpost')
    // The pilot's valuation assumption stays out of anything a member sees.
    expect(text).not.toMatch(/\$|CA\$|cents|1,000 CP|per point|redeem/i)
    expect(DOES_NOT_EARN).toMatch(/reposting/)
  })

  it('leaves out what the engine does not have (no bonus, no slots, no reading rules)', () => {
    const items = earnRules(
      toEarningRules({
        ...RULES_ROW,
        loyalty: { ...RULES_ROW.loyalty, periodic_bonus_intro: null, periodic_bonus_boosted: null, max_earning_creators: null, review_hold_days: null },
        reading: null,
      }),
    )
    expect(items.map((i) => i.key)).toEqual(['clique_posts', 'referrals', 'creators'])
  })
})

describe('Package A: membership interest measurement and the founder report', () => {
  it('a funnel step never reaches the member, even when it fails', async () => {
    const { api, calls } = fakeClient([{ error: missing('app_record_support_interest_step', 'p_creator, p_step') }, { throws: true }])
    await expect(api.recordSupportInterestStep!('c1', 'opened')).resolves.toBeUndefined()
    await expect(api.recordSupportInterestStep!('c1', 'confirmed')).resolves.toBeUndefined()
    expect(calls[0]).toEqual({ fn: 'app_record_support_interest_step', args: { p_creator: 'c1', p_step: 'opened' } })
  })

  it('maps the report and answers null on a database without it', async () => {
    const { api } = fakeClient([
      {
        data: {
          label: 'Membership interest only: non-binding, never a payment, pledge or revenue.',
          switch_on: true,
          confirmed_interest: 7,
          not_sure: 1,
          unique_members: 4,
          unique_creators: 3,
          hypothetical_monthly_dollars: 595,
          by_amount: [
            { amount: 5, count: 2 },
            { amount: 40, count: 1 },
          ],
          custom_amounts: 2,
          funnel_28d: { opened: { events: 9, members: 4 }, confirmed: { events: 7, members: 4 } },
        },
      },
      { error: missing('app_founder_membership_interest') },
    ])
    const r = (await api.founderMembershipInterest!())!
    expect(r).toMatchObject({ switchOn: true, confirmedInterest: 7, notSure: 1, uniqueMembers: 4, uniqueCreators: 3, hypotheticalMonthlyDollars: 595, customAmounts: 2 })
    expect(r.label).toMatch(/non-binding/)
    expect(r.byAmount).toEqual([
      { amount: 5, count: 2 },
      { amount: 40, count: 1 },
    ])
    expect(r.funnel28d.opened).toEqual({ events: 9, members: 4 })
    expect(await api.founderMembershipInterest!()).toBeNull()
  })
})

describe('Package A: repost muting', () => {
  it('calls the three functions with the member, and reads null on a database without them', async () => {
    const { api, calls } = fakeClient([{ data: null }, { data: null }, { data: true }, { error: missing('app_reposts_muted', 'p_member') }])
    await api.muteReposts!('m1')
    await api.unmuteReposts!('m1')
    expect(await api.repostsMuted!('m1')).toBe(true)
    expect(await api.repostsMuted!('m1')).toBeNull()
    expect(calls.map((c) => [c.fn, c.args])).toEqual([
      ['app_mute_reposts', { p_member: 'm1' }],
      ['app_unmute_reposts', { p_member: 'm1' }],
      ['app_reposts_muted', { p_member: 'm1' }],
      ['app_reposts_muted', { p_member: 'm1' }],
    ])
  })

  it('a refusal from the server reaches the member as an error', async () => {
    const { api } = fakeClient([{ error: { code: 'P0001', message: 'not_available' } }])
    await expect(api.muteReposts!('m1')).rejects.toThrow()
  })
})
