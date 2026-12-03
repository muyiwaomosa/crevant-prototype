import { describe, expect, it } from 'vitest'
import { toLoyaltySummary } from './api/loyalty'
import { BOOST_STATUS_HINTS, toBoostView } from './boostStatus'
import { boostCounts } from './connection'

// SP-MVP-EXT-001 round 3 (stream L): three Boost statuses per Clique creator, read from app_loyalty_summary.
describe('Boost status view', () => {
  const raw = (creators: unknown[]) => ({
    available: true,
    points: { available: 12, pending: 0, base: 8, bonus: 4 },
    earning_status: 'earning_paused',
    earning_status_explanation_key: 'earning_paused',
    earning_status_review_by: '2027-01-20T12:00:00Z',
    config_version: 'loyalty-eb2',
    config_approved: false,
    creators,
  })

  it('maps each Clique creator to Connected, Boost or Boost Plus; a creator with no progress is Connected', () => {
    const v = toBoostView(
      toLoyaltySummary(
        raw([
          { creator: 'a', display_name: 'A', slot: { earning: true }, progress: { status: 'boosted', this_period: { enjoyed: 1, needed: 2 } } },
          { creator: 'b', username: 'bee', slot: { earning: true }, progress: { status: 'introductory' } },
          { creator: 'c', slot: { earning: false, next_slot_at: '2027-01-20T00:00:00Z' }, progress: null },
        ]),
      ),
    )!
    expect([...v.byCreator.entries()]).toEqual([
      ['a', 'boosted'],
      ['b', 'introductory'],
      ['c', 'building'],
    ])
    expect(v.creators.map((c) => c.name)).toEqual(['A', 'bee', 'A Clique creator'])
    expect(v.creators[0]).toMatchObject({ enjoyed: 1, needed: 2 })
    expect(v.creators[2]).toMatchObject({ earning: false, nextSlotAt: '2027-01-20T00:00:00Z' })
    // The actual status of the emergency controls is passed on in the founder's words.
    expect(v.earningStatus).toBe('earning_paused')
    expect(v.earningStatusExplanation).toMatch(/Earning is paused for now/)
    expect(v.earningStatusReviewBy).toBe('2027-01-20T12:00:00Z')
    expect(boostCounts(v)).toBe('1 Boost Plus, 1 Boost')
  })

  it('is null while the switch is off or the function is missing (the levels stay)', () => {
    expect(toBoostView(null)).toBeNull()
    expect(toBoostView(toLoyaltySummary({ available: false }))).toBeNull()
  })

  it('says Connected with nothing boosted, and never shows a value (the configuration is not approved)', () => {
    expect(boostCounts(toBoostView(toLoyaltySummary(raw([{ creator: 'a', progress: { status: 'building' } }])))!)).toBe('Connected')
    for (const hint of Object.values(BOOST_STATUS_HINTS)) expect(hint).not.toMatch(/\d|\$|level/i)
  })
})
