// @vitest-environment jsdom
// SP-PRODUCT-005H: the founder intelligence panel in Control Center. Founder only; aggregates only; every section
// labelled live or simulated; money only as the revised economy's simulated pool (CA$3 per 1,000 qualified
// engagements); multipliers pending the revised engine; fractional points kept; a period selector; nothing when the
// database has no dashboard, a clear note while the switch is off.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import { AppApiError, type AppApi } from './api'
import { AppApiProvider } from './AppApiContext'
import { FounderIntelligencePanel } from './founderIntelligence'
import { FOUNDER_INTELLIGENCE_ROW } from './founderIntelligence.fixture'
import { toFounderIntelligence, type FounderIntelligence } from './founderIntelligenceModel'

afterEach(() => cleanup())

function show(over: Partial<AppApi>, node: ReactNode = <FounderIntelligencePanel />) {
  const api = new Proxy(over, {
    get: (t, k: string) => (k in t ? t[k as keyof AppApi] : () => Promise.reject(new Error(`unexpected call: ${k}`))),
  }) as AppApi
  return render(
    <MemoryRouter>
      <AppApiProvider api={api}>{node}</AppApiProvider>
    </MemoryRouter>,
  )
}
const report = (over: Partial<FounderIntelligence> = {}): FounderIntelligence => ({ ...toFounderIntelligence(FOUNDER_INTELLIGENCE_ROW), ...over })

describe('SP-PRODUCT-005H: the founder intelligence panel', () => {
  it('shows the headline figures, labelled by source, genuine activity apart', async () => {
    const founderIntelligence = vi.fn(async () => report())
    show({ founderIntelligence })
    expect(await screen.findByTestId('fi-issued-period')).toHaveProperty('textContent', '32')
    expect(founderIntelligence).toHaveBeenCalledWith(28)
    expect(screen.getByTestId('fi-issued-all').textContent).toBe('2,540')
    expect(screen.getByTestId('fi-label').textContent).toContain('no member is named')
    expect(screen.getByTestId('fi-label').textContent).toContain('founder, tester, sample and excluded accounts are counted apart')
    expect(screen.getByTestId('fi-sources').textContent).toContain('Live points engine: off, so creator and reaction figures come from the shadow simulation')
    expect(within(screen.getByTestId('fi-section-issuance')).getByText('Live engine')).toBeTruthy()
    expect(within(screen.getByTestId('fi-section-reactions')).getByText('Shadow simulation (superseded v3.1)')).toBeTruthy()
    expect(within(screen.getByTestId('fi-section-reactions')).queryByText('Live creator side')).toBeNull()
    expect(screen.getByTestId('fi-reactions-live').textContent).toContain('recorded only while the live points engine is on')
    expect(screen.getByTestId('fi-split').textContent).toContain('Supporters 30 CP (94%)')
    expect(screen.getByTestId('fi-sources-bars').textContent).toContain('Referrals10 CP · 31%')
    expect(screen.getByTestId('fi-qualification').textContent).toContain('1 of 8 genuine members (13%) have reached 2,500 CP (provisional threshold)')
    expect(screen.getByTestId('fi-bands').textContent).toContain('2,500 CP and over1 · 13%')
    expect(screen.getByTestId('fi-week-connections').textContent).toBe('5')
    expect(screen.getByTestId('fi-retention').textContent).toContain('1 of 2 members active in the previous period came back (50%)')
    expect(screen.getByTestId('fi-retention-multipliers').textContent).toBe('Relationships by multiplier and active months: Available when the revised engine lands.')
    expect(screen.queryByText(/CP a view/)).toBeNull()
    expect(screen.getByTestId('fi-candidates').textContent).toContain('500 CP (preferred candidate)1 members')
    expect(screen.getByTestId('fi-conc-all').textContent).toContain('top 1% 38% · top 10% 38% · Gini 0.28')
    expect(screen.getByTestId('fi-conc-shadow-creator').textContent).toContain('No points yet')
    expect(screen.getByTestId('fi-ring-holds').textContent).toBe('1')
    expect(screen.getByTestId('fi-holds-by-group').textContent).toContain('Genuine pilot members 1')
    expect(screen.getByTestId('fi-referrals').textContent).toContain('10 CP once per person who joins; nothing more for later activity')
    expect(screen.getByTestId('fi-referrals').textContent).toContain('Every award is 10 CP.')
    expect(screen.getByTestId('fi-groups').textContent).toContain('Founder · 4 CP this period1 accounts')
    // Charts carry their numbers as text for screen readers and on hover.
    expect(screen.getByTestId('fi-issuance-chart').getAttribute('aria-label')).toBe('Confirmed points per day')
    expect(screen.getByTestId('fi-issuance-chart').querySelector('[title="2026-12-18: 20 CP, 2,540 CP cumulative"]')).not.toBeNull()
  })

  it('reads the pilot against the revised economy: qualified engagements, the 50/50 split, multipliers pending', async () => {
    show({ founderIntelligence: vi.fn(async () => report()) })
    expect((await screen.findByTestId('fi-qe-period')).textContent).toBe('3')
    expect(screen.getByTestId('fi-qe-all').textContent).toBe('5')
    expect(screen.getByTestId('fi-cp-per-qe').textContent).toBe('10.6667')
    expect(screen.getByTestId('fi-creator-share').textContent).toBe('6% (50%)')
    expect(screen.getByTestId('fi-sides').textContent).toContain('Supporter side30 CP')
    expect(screen.getByTestId('fi-sides').textContent).toContain('Creator side2 CP')
    expect(screen.getByTestId('fi-multipliers-pending').textContent).toBe('Average multiplier and distribution: Available when the revised engine lands.')
    expect(screen.getByTestId('fi-engagements-chart').getAttribute('aria-label')).toBe('Qualified engagements per day')
    expect(within(screen.getByTestId('fi-section-economy')).getByText('Live engine')).toBeTruthy()
    // Fractional points keep their precision.
    expect(screen.getByTestId('fi-shadow-bars').textContent).toContain('Views5.5 CP')
  })

  it('counts the revised engine\'s components on their side, beside the earlier ones (20270130200000)', async () => {
    // The seeded case of supabase/tests-local/9997_sp005_dashboard_components.sql: earlier view, boost, creator_share,
    // reaction_share; revised supporter, creator and both reaction halves; a referral; legacy points.
    const r = report()
    const live = {
      ...r.allocations.live,
      bySource: {
        view: 4, boost: 4, creator_share: 4, reaction_share: 2, referral: 10, feedback_recognition: 0, legacy: 5,
        supporter: 7, creator: 3.5, reaction_author_share: 1.75, reaction_original_share: 0.75,
      },
      audienceMembers: 4,
      creatorMembers: 3,
      bothMembers: 1,
    }
    show({ founderIntelligence: vi.fn(async () => ({ ...r, allocations: { ...r.allocations, live } })) })
    // Supporters 4 + 4 + 7 + 10 = 25; creators 4 + 2 + 3.5 + 1.75 + 0.75 = 12; legacy points on neither side.
    expect((await screen.findByTestId('fi-split')).textContent).toContain('Supporters 25 CP (68%) to 4 members')
    expect(screen.getByTestId('fi-split').textContent).toContain('creators 12 CP (32%) to 3 members')
    expect(screen.getByTestId('fi-split').textContent).toContain('1 earned both ways')
    const bars = screen.getByTestId('fi-sources-bars').textContent ?? ''
    expect(bars).toContain('Supporter points (revised engine)7 CP')
    expect(bars).toContain('Creator points (revised engine)3.5 CP')
    expect(bars).toContain('Reaction author share (revised engine)1.75 CP')
    expect(bars).toContain('Reaction original share (revised engine)0.75 CP')
    expect(bars).toContain('Creator share4 CP')
    expect(bars).not.toMatch(/reaction_author_share|reaction_original_share/)
  })

  it('names the selected engine and says when the revised engine is in force (20270130200000)', async () => {
    const base = report()
    show({ founderIntelligence: vi.fn(async () => report({ economy: { ...base.economy, engine: 'revised', engineInForce: true } })) })
    expect((await screen.findByTestId('fi-sources')).textContent).toContain('Engine selected: the revised Connection Points engine (in force).')
    cleanup()
    show({ founderIntelligence: vi.fn(async () => report({ economy: { ...base.economy, engine: 'weekly_superseded', engineInForce: false } })) })
    const text = (await screen.findByTestId('fi-sources')).textContent ?? ''
    expect(text).toContain('Engine selected: the superseded weekly engine.')
    expect(text).not.toContain('(in force)')
    cleanup()
    // The answer before 20270130200000 ('pending'): no engine line.
    show({ founderIntelligence: vi.fn(async () => report()) })
    expect((await screen.findByTestId('fi-sources')).textContent).not.toContain('Engine selected')
  })

  it('says when revised awards exist but none is behind this period, and labels the revised attribution and holds', async () => {
    const base = report()
    show({
      founderIntelligence: vi.fn(async () =>
        report({
          economy: { ...base.economy, engine: 'revised', averageMultiplier: null, multiplierDistribution: [], pending: [] },
          retention: { ...base.retention, multipliers: [], multipliersPending: false },
          reactions: {
            ...base.reactions,
            live: { ...base.reactions.live, awards: 1, authorPoints: 0.5, originalPoints: 0, withheldPoints: 0.5, byAttribution: { original_state_unknown: 1 }, withheldByReason: { original_state_unknown: 0.5 } },
          },
        }),
      ),
    })
    expect((await screen.findByTestId('fi-multipliers-none')).textContent).toBe("No revised awards behind this period's qualified engagements yet.")
    expect(screen.queryByTestId('fi-multipliers-pending')).toBeNull()
    expect(screen.getByTestId('fi-retention-multipliers').textContent).toBe('Relationships by multiplier: no relationship had a revised award this period.')
    expect(screen.getByTestId('fi-attribution').textContent).toContain('Original state unknown (half withheld)')
  })

  it('shows the multipliers once the revised engine supplies them', async () => {
    const base = report()
    show({
      founderIntelligence: vi.fn(async () =>
        report({
          economy: { ...base.economy, engine: 'live', averageMultiplier: 1.875, multiplierDistribution: [{ multiplier: 1, count: 4 }, { multiplier: 3.75, count: 1 }] },
          retention: { ...base.retention, multipliers: [{ multiplier: 2.5, count: 2 }], multipliersPending: false },
        }),
      ),
    })
    expect((await screen.findByTestId('fi-average-multiplier')).textContent).toBe('Average multiplier 1.875×')
    expect(screen.getByTestId('fi-multiplier-bars').textContent).toContain('3.75×1 awards')
    expect(screen.queryByTestId('fi-multipliers-pending')).toBeNull()
    expect(screen.getByTestId('fi-retention-multipliers').textContent).toContain('2.5×2 relationships')
  })

  it('shows money only as the simulated pool per 1,000 qualified engagements, founder only, never redeemable', async () => {
    show({ founderIntelligence: vi.fn(async () => report()) })
    const ex = await screen.findByTestId('fi-exposure')
    expect(ex.textContent).toContain('$3.00 per 1,000 qualified engagements, both participants together (not per 1,000 CP)')
    expect(ex.textContent).toContain('3 qualified engagements this period fund $0.01 for 32 CP issued, so 1,000 CP would be worth $0.28 ($0.01 all time)')
    expect(ex.textContent).toContain('nothing is redeemable or paid, and members never see a money value.')
    expect(screen.getByTestId('fi-value-per-1000').textContent).toBe('$0.28')
    expect(screen.getByTestId('fi-outstanding').textContent).toBe('2,540 CP')
    expect(within(screen.getByTestId('fi-section-exposure')).getByText('Simulated pool')).toBeTruthy()
    expect(screen.getByText('Simulated reward pool (founder only)')).toBeTruthy()
    expect(ex.textContent).not.toContain('per 1,000 CP:')
  })

  it('changes period with the selector', async () => {
    const founderIntelligence = vi.fn(async (days: number) => report({ days, issuance: { ...report().issuance, bucket: days === 365 ? 'month' : 'day' } }))
    show({ founderIntelligence })
    await screen.findByTestId('fi-issued-period')
    const radios = within(screen.getByTestId('fi-period')).getAllByRole('radio')
    expect(radios.map((r) => r.textContent)).toEqual(['7 days', '28 days', '90 days', '12 months'])
    expect(radios[1].getAttribute('aria-checked')).toBe('true')
    fireEvent.click(radios[3])
    await waitFor(() => expect(founderIntelligence).toHaveBeenLastCalledWith(365))
    await waitFor(() => expect(screen.getByTestId('fi-issuance-chart').getAttribute('aria-label')).toBe('Confirmed points per month'))
    expect(within(screen.getByTestId('fi-period')).getAllByRole('radio')[3].getAttribute('aria-checked')).toBe('true')
  })

  it('shows live reaction shares with the withheld half once the live creator side has records', async () => {
    const base = report()
    show({
      founderIntelligence: vi.fn(async () =>
        report({
          sources: { ...base.sources, livePointsOn: true, liveShares: 3 },
          reactions: {
            ...base.reactions,
            live: { awards: 1, authorPoints: 2, originalPoints: 0, withheldPoints: 2, byAttribution: { original_removed_by_moderation: 1 }, withheldByReason: { original_removed_by_moderation: 2 } },
          },
        }),
      ),
    })
    expect((await screen.findByTestId('fi-reactions-live')).textContent).toContain('2 CP withheld (paid to nobody)')
    expect(screen.getByTestId('fi-attribution').textContent).toContain('Original removed by moderation (half withheld)')
    expect(within(screen.getByTestId('fi-section-reactions')).getByText('Live creator side')).toBeTruthy()
  })

  it('flags referral awards that are not 10 CP', async () => {
    const base = report()
    show({ founderIntelligence: vi.fn(async () => report({ referrals: { ...base.referrals, pointsValues: { '10': 3, '20': 1 } } })) })
    expect((await screen.findByTestId('fi-referrals')).textContent).toContain('1 awards are not 10 CP: check them.')
  })

  it('says how to turn it on while founder_intelligence is off, and shows no figures', async () => {
    show({ founderIntelligence: vi.fn(async () => 'off' as const) })
    expect((await screen.findByTestId('fi-off')).textContent).toContain('Turn on Founder intelligence in Operational switches')
    expect(screen.queryByTestId('fi-period')).toBeNull()
    expect(screen.queryByTestId('fi-section-issuance')).toBeNull()
  })

  it('renders nothing on a database without the dashboard, or without the client method', async () => {
    const { container } = show({ founderIntelligence: vi.fn(async () => null) })
    await waitFor(() => expect(container.textContent).toBe(''))
    cleanup()
    const second = show({ founderIntelligence: undefined })
    await waitFor(() => expect(second.container.textContent).toBe(''))
  })

  it('shows the error when the read fails (for example, not the founder)', async () => {
    show({ founderIntelligence: vi.fn(async () => Promise.reject(new AppApiError('not_founder'))) })
    expect((await screen.findByRole('alert')).textContent).toBe('Only the founder can see this.')
    expect(screen.queryByTestId('founder-intelligence-panel')).toBeNull()
  })
})
