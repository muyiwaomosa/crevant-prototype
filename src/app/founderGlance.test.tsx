// @vitest-environment jsdom
// SP-PRODUCT-005H dashboard glance: the top of the founder dashboard. Four verdicts, each with its status in words and a
// symbol, one number with its trend and a one-line reason; up to three items needing attention, each linking to its
// section; the overview sections below; genuine members only, every section badged and Connection Points marked
// simulated; growing, flat and needs-attention cases from isolated fixtures; nothing on a database without the glance;
// the report's own sections still there.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import { AppApiError, type AppApi } from './api'
import { AppApiProvider } from './AppApiContext'
import { FounderGlancePanel, trendText } from './founderGlance'
import { FOUNDER_GLANCE_ATTENTION_ROW, FOUNDER_GLANCE_FLAT_ROW, FOUNDER_GLANCE_ROW } from './founderGlance.fixture'
import { toFounderGlance } from './founderGlanceModel'
import { FounderIntelligencePanel } from './founderIntelligence'
import { FOUNDER_INTELLIGENCE_ROW } from './founderIntelligence.fixture'
import { toFounderIntelligence } from './founderIntelligenceModel'

afterEach(() => cleanup())

function show(over: Partial<AppApi>, node: ReactNode = <FounderGlancePanel days={28} />) {
  const api = new Proxy(over, {
    get: (t, k: string) => (k in t ? t[k as keyof AppApi] : () => Promise.reject(new Error(`unexpected call: ${k}`))),
  }) as AppApi
  return render(
    <MemoryRouter>
      <AppApiProvider api={api}>{node}</AppApiProvider>
    </MemoryRouter>,
  )
}

describe('SP-PRODUCT-005H: the founder dashboard at a glance', () => {
  it('shows four verdicts with a status in words, a number, its trend and a reason', async () => {
    const founderGlance = vi.fn(async () => toFounderGlance(FOUNDER_GLANCE_ROW))
    show({ founderGlance })
    expect(await screen.findByTestId('fi-glance')).toBeTruthy()
    expect(founderGlance).toHaveBeenCalledWith(28)
    expect(screen.getByTestId('fi-verdict-growing-status').textContent).toBe('✓On track')
    expect(screen.getByTestId('fi-verdict-growing-value').textContent).toBe('12')
    expect(screen.getByTestId('fi-verdict-growing-trend').textContent).toBe('▲ up 20% on 10 before')
    expect(screen.getByTestId('fi-verdict-growing-reason').textContent).toBe('New members up 20% on the previous period.')
    expect(screen.getByTestId('fi-verdict-growing-reason').querySelector('a')?.getAttribute('href')).toBe('#fi-section-acquisition')
    expect(screen.getByTestId('fi-verdict-healthy-value').textContent).toBe('60%')
    expect(screen.getByTestId('fi-verdict-healthy-trend').textContent).toBe('▲ up 15 pts on 45% before')
    expect(screen.getByTestId('fi-verdict-sustainable-value').textContent).toBe('620.5')
    expect(screen.getByTestId('fi-verdict-attention-status').textContent).toBe('!Watch')
    expect(screen.getByTestId('fi-verdict-attention-trend').textContent).toBe('▼ down 50% on 2 before')
    // Items link to their sections, which exist on the page.
    const items = screen.getByTestId('fi-attention-items')
    expect(within(items).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['#fi-section-signals', '#fi-section-waitlist'])
    for (const s of ['acquisition', 'active', 'engagement', 'points', 'cliques', 'signals', 'waitlist']) {
      expect(document.getElementById(`fi-section-${s}`)).not.toBeNull()
    }
    // Genuine figures, labelled; no other view to switch to.
    expect(within(screen.getByTestId('fi-section-points')).getByText('Genuine')).toBeTruthy()
    expect(within(screen.getByTestId('fi-section-points')).getByText('Simulated CP')).toBeTruthy()
    expect(screen.queryByTestId('fi-view')).toBeNull()
  })

  it('shows every area the founder evaluates', async () => {
    show({ founderGlance: vi.fn(async () => toFounderGlance(FOUNDER_GLANCE_ROW)) })
    await screen.findByTestId('fi-glance')
    expect(screen.getByTestId('fi-g-activation').textContent).toContain('9 of 12 new members (75%) did something within 7 days of joining')
    expect(screen.getByTestId('fi-g-activation').textContent).toContain('2 joined in the last 7 days and may still activate')
    expect(screen.getByTestId('fi-g-retention').textContent).toBe('60%')
    expect(screen.getByTestId('fi-g-retention-text').textContent).toContain('Weekly to monthly active: 60%')
    expect(screen.getByTestId('fi-g-creators').textContent).toBe('8 (6 before)')
    expect(screen.getByTestId('fi-g-cp').textContent).toBe('620.5 (500 before)')
    expect(screen.getByTestId('fi-g-journey').textContent).toContain('Reached 2,500 CP2 members')
    expect(screen.getByTestId('fi-g-exposure').textContent).toContain('Top 10% of earners hold 31% of this period\'s CP')
    expect(screen.getByTestId('fi-g-limits').textContent).toContain('31% of its platform ceiling (1,000; at least 1,000, or 3 times the trailing 28-day daily average)')
    expect(screen.getByTestId('fi-g-limits').textContent).toContain('alert floor 20 a day')
    expect(screen.getByTestId('fi-g-cliques-now').textContent).toBe('44 (38 before)')
    expect(screen.getByTestId('fi-g-cliques-multiplier').textContent).toContain('1.5×14 memberships')
    expect(screen.getByTestId('fi-g-cliques-multiplier').textContent).toContain('No award yet10 memberships')
    expect(screen.getByTestId('fi-g-ref-top').textContent).toBe('33%')
    expect(screen.getByTestId('fi-g-referrals').textContent).toContain('who it is is never shown')
    expect(screen.getByTestId('fi-g-wl-waiting').textContent).toBe('4')
    expect(screen.getByTestId('fi-g-wl-expiring').textContent).toBe('2')
    expect(screen.getByTestId('fi-g-wl-status').textContent).toContain('Awaiting your decision')
    expect(screen.getByTestId('fi-g-invitations').textContent).toContain('60% of invitations sent were accepted')
    expect(screen.getByTestId('fi-glance-label').textContent).toContain('Thresholds are proposals for you to confirm: retention on track from 40%, act below 25%')
    // Charts carry their numbers as text.
    expect(screen.getByTestId('fi-g-signups-chart').querySelector('[title="2026-12-18: 8 new members"]')).not.toBeNull()
  })

  it('shows a flat period as on track with nothing needing attention', async () => {
    show({ founderGlance: vi.fn(async () => toFounderGlance(FOUNDER_GLANCE_FLAT_ROW)) })
    await screen.findByTestId('fi-glance')
    for (const v of ['growing', 'healthy', 'sustainable', 'attention']) {
      expect(screen.getByTestId(`fi-verdict-${v}-status`).textContent).toBe('✓On track')
    }
    expect(screen.getByTestId('fi-verdict-growing-trend').textContent).toBe('Level with 10 before')
    expect(screen.getByTestId('fi-verdict-attention-reason').textContent).toBe('Nothing needs your attention.')
    expect(screen.queryByTestId('fi-attention-items')).toBeNull()
  })

  it('shows a period needing attention: Act verdicts, three items linking to their sections and the rest counted', async () => {
    show({ founderGlance: vi.fn(async () => toFounderGlance(FOUNDER_GLANCE_ATTENTION_ROW)) })
    await screen.findByTestId('fi-glance')
    for (const v of ['growing', 'healthy', 'sustainable', 'attention']) {
      expect(screen.getByTestId(`fi-verdict-${v}-status`).textContent).toBe('✕Act')
    }
    expect(screen.getByTestId('fi-verdict-growing-trend').textContent).toBe('▼ down 86% on 14 before')
    expect(screen.getByTestId('fi-verdict-healthy-trend').textContent).toBe('▼ down 25 pts on 45% before')
    const items = screen.getByTestId('fi-attention-items')
    expect(within(items).getAllByRole('listitem').map((li) => li.getAttribute('data-testid') ?? li.textContent)).toEqual([
      'fi-attention-signups_drop',
      'fi-attention-exposure_ceiling',
      'fi-attention-referral_suspicious',
      'and 1 more below',
    ])
    expect(within(items).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['#fi-section-acquisition', '#fi-section-points', '#fi-section-signals'])
    expect(screen.getByTestId('fi-g-limits').textContent).toContain('104% of its platform ceiling')
  })

  it('renders nothing without the glance or while off, and says when it failed', async () => {
    const { container, unmount } = show({ founderGlance: vi.fn(async () => null) })
    await vi.waitFor(() => expect(container.textContent).toBe(''))
    unmount()
    const off = show({ founderGlance: vi.fn(async () => 'off' as const) })
    await vi.waitFor(() => expect(off.container.textContent).toBe(''))
    off.unmount()
    show({ founderGlance: vi.fn(async () => Promise.reject(new AppApiError('not_founder'))) })
    expect(await screen.findByText('Only the founder can see this.')).toBeTruthy()
  })

  it('sits at the top of the founder dashboard, above the detailed genuine report, and follows the period', async () => {
    const founderGlance = vi.fn(async () => toFounderGlance(FOUNDER_GLANCE_ROW))
    const founderIntelligence = vi.fn(async () => toFounderIntelligence(FOUNDER_INTELLIGENCE_ROW))
    show({ founderGlance, founderIntelligence }, <FounderIntelligencePanel />)
    const glance = await screen.findByTestId('fi-glance')
    const report = screen.getByTestId('fi-report-title')
    expect(report.textContent).toBe('Detailed report: genuine pilot members')
    expect(glance.compareDocumentPosition(report) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByTestId('fi-issued-period').textContent).toBe('32')
    expect(screen.getByTestId('fi-label').textContent).toContain('founder, tester, sample and excluded accounts are counted apart.')
    fireEvent.click(within(screen.getByTestId('fi-period')).getByRole('radio', { name: '90 days' }))
    await vi.waitFor(() => expect(founderGlance).toHaveBeenLastCalledWith(90))
    expect(founderIntelligence).toHaveBeenLastCalledWith(90)
  })

  it('writes trends in words with an arrow, never colour alone', () => {
    const v = { status: 'watch' as const, metric: 'signups', reason: '', section: null }
    expect(trendText({ ...v, value: 8, previous: 10 })).toBe('▼ down 20% on 10 before')
    expect(trendText({ ...v, value: 10, previous: 10 })).toBe('Level with 10 before')
    expect(trendText({ ...v, value: 0, previous: 0 })).toBe('None before either')
    expect(trendText({ ...v, value: 3, previous: null })).toBe('No previous figure')
    expect(trendText({ ...v, metric: 'retention_rate', value: 0.3, previous: 0.4 })).toBe('▼ down 10 pts on 40% before')
  })
})
