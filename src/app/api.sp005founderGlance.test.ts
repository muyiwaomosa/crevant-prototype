// SP-PRODUCT-005H dashboard glance: the founder's verdicts and overview (app_founder_glance, 20270130300000), as the app
// reads them, and how they degrade on a database without them (member Production, and Staging before the migration):
// null, so the dashboard shows no glance and the rest of it is unchanged. not_available (founder_intelligence off)
// reads as 'off'; any other error, such as not_founder, is still a failure.
import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AppApiError, createSupabaseApi } from './api'
import { FOUNDER_GLANCE_ATTENTION_ROW, FOUNDER_GLANCE_FLAT_ROW, FOUNDER_GLANCE_ROW } from './founderGlance.fixture'
import { change, share, toFounderGlance, toGlance } from './founderGlanceModel'

type Answer = { data?: unknown; error?: unknown }
function fakeClient(answers: Answer[]) {
  const calls: { fn: string; args: unknown }[] = []
  const client = {
    async rpc(fn: string, args?: unknown) {
      calls.push({ fn, args })
      const a = answers.shift()
      if (!a) throw new Error('unexpected extra call')
      return { data: a.data ?? null, error: a.error ?? null }
    },
  }
  return { api: createSupabaseApi(client as unknown as SupabaseClient, 'u1'), calls }
}
const missing = (fn: string, params = '') => ({ code: 'PGRST202', message: `Could not find the function public.${fn}(${params}) in the schema cache`, details: '', hint: null })

describe('SP-PRODUCT-005H: app_founder_glance', () => {
  it('asks for the chosen period and maps the verdicts and every section', async () => {
    const { api, calls } = fakeClient([{ data: FOUNDER_GLANCE_ROW }])
    const r = await api.founderGlance!(90)
    expect(calls).toEqual([{ fn: 'app_founder_glance', args: { p_days: 90 } }])
    if (!r || r === 'off') throw new Error('expected a glance')
    expect(Object.keys(r).sort()).toEqual(['days', 'generatedAt', 'genuine', 'label', 'limits'])
    expect(r.limits).toMatchObject({ platformFloor: 1000, creatorAlertFloor: 20, peakShare: 0.31, peakDay: '2026-12-18', todayLimit: 1000 })
    const g = r.genuine
    expect(g.glance.growing).toEqual({ status: 'on_track', metric: 'signups', value: 12, previous: 10, reason: 'New members up 20% on the previous period.', section: 'acquisition' })
    expect(g.glance.healthy).toMatchObject({ metric: 'retention_rate', value: 0.6, previous: 0.45, section: 'active' })
    expect(g.glance.attention.total).toBe(2)
    expect(g.glance.attention.items[1]).toEqual({ key: 'waitlist_waiting', status: 'watch', section: 'waitlist', text: '4 applications have waited over 14 days for your decision.' })
    expect(g.glance.thresholds).toMatchObject({ retention_act: 0.25, platform_floor: 1000, creator_alert_floor: 20 })
    expect(g.acquisition).toMatchObject({ signupsPeriod: 12, signupsPrevious: 10, byRoute: { invitation: 5, referral: 6, other: 1 } })
    expect(g.activation).toEqual({ windowDays: 7, newPeriod: 12, activatedPeriod: 9, newPrevious: 10, activatedPrevious: 6, stillInWindow: 2 })
    expect(g.activity).toMatchObject({ activePeriod: 30, retained: 15, activePrevious: 25, weeklyActive: 18, monthlyActive: 30 })
    expect(g.engagement).toMatchObject({ creatorsPeriod: 8, supportersPeriod: 26, bothPeriod: 5, qualifiedEngagementsPeriod: 310 })
    // Fractional simulated CP is kept.
    expect(g.points).toMatchObject({ issuedPeriod: 620.5, issuedAllTime: 2400.125, bySide: { supporter: 310.25, creator: 310.25, other: 0 }, valuePer1000CpCents: 149.88 })
    expect(g.points.qualification).toEqual({ threshold: 2500, members: 40, reached: 2, halfway: 6, started: 26, none: 6, medianBalance: 410 })
    expect(g.cliques).toMatchObject({ membershipsNow: 44, membershipsAtStart: 38, joinedPeriod: 9, leftPeriod: 3, byMultiplier: { '1': 20, '1.5': 14, none: 10 } })
    expect(g.cliques.byAge[4]).toEqual({ fromDays: 365, toDays: null, memberships: 0 })
    expect(g.referrals).toMatchObject({ joinedPeriod: 6, topReferrerShare: 0.3333, lockstepFlagsPeriod: 0 })
    expect(g.signals).toMatchObject({ flagsPeriod: 1, openHolds: 1, overdueHolds: 0 })
    expect(g.waitlist.applications).toMatchObject({ total: 120, period: 30, waiting: 4, byDecision: { pending: 80, approved: 35, declined: 5 }, expiringSoon: 2, expiringDays: 7 })
    expect(g.waitlist.invitations).toMatchObject({ sentPeriod: 20, acceptedPeriod: 12, waiting: 3, acceptanceRate: 0.6 })
  })

  it('maps the flat and needs-attention cases', () => {
    const flat = toFounderGlance(FOUNDER_GLANCE_FLAT_ROW).genuine.glance
    expect([flat.growing.status, flat.healthy.status, flat.sustainable.status, flat.attention.status]).toEqual(['on_track', 'on_track', 'on_track', 'on_track'])
    expect(change(flat.growing.value, flat.growing.previous)).toBe(0)
    expect(flat.attention.items).toEqual([])
    const bad = toFounderGlance(FOUNDER_GLANCE_ATTENTION_ROW)
    expect([bad.genuine.glance.growing.status, bad.genuine.glance.healthy.status, bad.genuine.glance.sustainable.status]).toEqual(['act', 'act', 'act'])
    expect(bad.genuine.glance.attention.total).toBe(4)
    expect(bad.genuine.glance.attention.items.map((i) => i.section)).toEqual(['acquisition', 'points', 'signals'])
    expect(bad.limits.peakShare).toBe(1.04)
  })

  it('degrades: missing is null, switched off is off, anything else throws', async () => {
    const { api } = fakeClient([
      { error: missing('app_founder_glance', 'p_days') },
      { error: { code: 'P0001', message: 'not_available', details: '', hint: '' } },
      { error: { code: 'P0001', message: 'not_founder', details: 'Only the founder can do this.', hint: '' } },
      { error: missing('app_something_else') },
    ])
    expect(await api.founderGlance!(28)).toBeNull()
    expect(await api.founderGlance!(28)).toBe('off')
    await expect(api.founderGlance!(28)).rejects.toMatchObject({ code: 'not_founder' })
    await expect(api.founderGlance!(28)).rejects.toBeInstanceOf(AppApiError)
  })

  it('reads an empty or partial answer as zeros and watch, never as a crash', () => {
    const r = toFounderGlance({ days: 7, genuine: { glance: { growing: { status: 'bad', section: 'nowhere', value: 'x' } } } })
    expect(r.genuine.glance.growing).toEqual({ status: 'watch', metric: '', value: null, previous: null, reason: '', section: null })
    expect(r.genuine.acquisition.series).toEqual([])
    expect(r.genuine.points.top10Share).toBeNull()
    expect(r.genuine.activation.windowDays).toBe(7)
    expect(r.limits.platformFloor).toBeNull()
    // At most three attention items, whatever arrives.
    const many = toGlance({ attention: { total: 5, items: [1, 2, 3, 4, 5].map((i) => ({ key: `k${i}`, status: 'act', section: 'signals', text: 't' })) } })
    expect(many.attention.items).toHaveLength(3)
    expect(many.attention.total).toBe(5)
  })

  it('computes changes and shares only with a base', () => {
    expect(change(12, 10)).toBeCloseTo(0.2)
    expect(change(5, 0)).toBeNull()
    expect(change(null, 3)).toBeNull()
    expect(share(1, 4)).toBe(0.25)
    expect(share(1, 0)).toBeNull()
  })
})
