// SP-PRODUCT-005 (20270129200000): the program switches, as the app reads them from app_features. Each is off unless
// the database names it and it is on, so member Production (which names none of them) keeps every package off.
import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createSupabaseApi } from './api'

function features(data: unknown) {
  const client = { rpc: async () => ({ data, error: null }) }
  return createSupabaseApi(client as unknown as SupabaseClient, 'u1').features()
}
const names = {
  livePoints: 'live_points',
  reactionPermanence: 'reaction_permanence',
  splitJourney: 'split_journey',
  championsPeriods: 'champions_periods',
  guideV2: 'guide_v2',
  founderIntelligence: 'founder_intelligence',
} as const

describe('SP-PRODUCT-005 program switches', () => {
  it('default off when app_features does not name them', async () => {
    const f = await features({ ads: true, activity_feed: true })
    for (const key of Object.keys(names)) expect(f?.[key as keyof typeof names], key).toBe(false)
  })

  it('default off when named off', async () => {
    const f = await features(Object.fromEntries(Object.values(names).map((n) => [n, false])))
    for (const key of Object.keys(names)) expect(f?.[key as keyof typeof names], key).toBe(false)
  })

  it('each maps from its own database name only', async () => {
    for (const [key, name] of Object.entries(names)) {
      const f = await features({ [name]: true })
      for (const other of Object.keys(names)) expect(f?.[other as keyof typeof names], `${name} -> ${other}`).toBe(other === key)
    }
  })

  it('only true turns one on', async () => {
    const f = await features(Object.fromEntries(Object.values(names).map((n) => [n, 'true'])))
    for (const key of Object.keys(names)) expect(f?.[key as keyof typeof names], key).toBe(false)
  })
})
