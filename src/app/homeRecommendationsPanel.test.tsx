// @vitest-environment jsdom
// SP-UX-002 v1.3 S5: the founder's Home recommendations panel in the Control Center.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { AppApi, HomeRecommendationsStatus } from './api'
import { AppApiProvider } from './AppApiContext'
import { HomeRecommendationsPanel } from './control'

afterEach(() => cleanup())

function show(over: Partial<AppApi>) {
  const api = new Proxy(over, {
    get: (t, k: string) => (k in t ? t[k as keyof AppApi] : () => Promise.reject(new Error(`unexpected call: ${k}`))),
  }) as AppApi
  return render(
    <MemoryRouter>
      <AppApiProvider api={api}>
        <HomeRecommendationsPanel />
      </AppApiProvider>
    </MemoryRouter>,
  )
}

const status = (over: Partial<HomeRecommendationsStatus> = {}): HomeRecommendationsStatus => ({
  switchOn: true,
  suspended: false,
  suspension: null,
  coverage: { status: 'ok', displacements: 0, measureHealthy: true, lastMeasured: '2026-12-09T09:00:00Z' },
  lastCheck: { at: '2026-12-09T10:47:00Z', measureHealthy: true, failsafeActed: false, reachState: 'insufficient_data' },
  reach: [
    { day: '2026-12-09', state: 'insufficient_data', activeMembers: 12, decline: null, short: [{ name: 'active_members', have: 12, need: 1000 }] },
    { day: '2026-12-08', state: 'normal', activeMembers: 12, decline: null, short: [] },
  ],
  alerts: [],
  beforeAfter: { activatedAt: null, members: 0, lower: 0, higher: 0 },
  ...over,
})

describe('SP-UX-002 v1.3 S5: Home recommendations panel', () => {
  it('shows suggestions on, the last fail-safe check and the latest reach state with the minimums that are short', async () => {
    show({ founderHomeRecommendations: vi.fn(async () => status()) })
    expect((await screen.findByTestId('home-recommendations-switch')).textContent).toBe('On')
    expect(screen.queryByTestId('home-recommendations-suspended')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByTestId('home-recommendations-check').textContent).toContain('measurement healthy')
    const reach = screen.getByTestId('home-recommendations-reach')
    expect(reach.textContent).toContain('2026-12-09')
    expect(reach.textContent).toContain('Not enough data yet')
    expect(within(reach).getByText('Active members: 12 of 1000 needed')).toBeTruthy()
    expect(screen.queryByTestId('home-recommendations-alerts')).toBeNull()
    // Reactivation stays the founder's existing switch: this panel has no switch of its own.
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('a suspension is shown as an alert with why, and the alerts newest first', async () => {
    show({
      founderHomeRecommendations: vi.fn(async () =>
        status({
          switchOn: false,
          suspended: true,
          suspension: { kind: 'failsafe', reason: 'Automatic suspension (failsafe): Home measurement is not healthy', at: '2026-12-09T10:47:00Z' },
          lastCheck: { at: '2026-12-09T10:47:00Z', measureHealthy: false, failsafeActed: true, reachState: 'insufficient_data' },
          alerts: [
            { kind: 'failsafe', reason: 'Home measurement is not healthy', at: '2026-12-09T10:47:00Z', suspended: true },
            { kind: 'reach_warning', reason: 'Reach lower than the comparison group', at: '2026-12-08T10:47:00Z', suspended: false },
          ],
        }),
      ),
    })
    expect((await screen.findByTestId('home-recommendations-switch')).textContent).toBe('Off (suspended)')
    const alert = screen.getByRole('alert')
    expect(within(alert).getByTestId('home-recommendations-suspended').textContent).toContain('switched off automatically')
    expect(alert.textContent).toContain('Home measurement is not healthy')
    expect(alert.textContent).toContain('Operational switches')
    expect(screen.getByTestId('home-recommendations-check').textContent).toContain('measurement unhealthy, suggestions switched off')
    const items = within(screen.getByTestId('home-recommendations-alerts')).getAllByRole('listitem')
    expect(items.map((li) => li.textContent)).toEqual([
      expect.stringContaining('Fail-safe (switched off). Home measurement is not healthy'),
      expect.stringContaining('Reach warning. Reach lower than the comparison group'),
    ])
  })

  it('shows the measures (AC-10-2): coverage by cohort, suggestion share, topic and tag taps, follows by source, topics per post', async () => {
    const days = vi.fn(async () => [
      { postedOn: '2026-12-01', cohort: 'established' as const, posts: 3, creators: 2, eligible: 40, served: 38, viewed: 20 },
      { postedOn: '2026-12-02', cohort: 'established' as const, posts: 1, creators: 1, eligible: 10, served: 10, viewed: 5 },
      { postedOn: '2026-12-02', cohort: 'new' as const, posts: 2, creators: 2, eligible: 8, served: 8, viewed: 6 },
    ])
    show({
      founderHomeRecommendations: vi.fn(async () =>
        status({
          measures: {
            days: 28,
            suggestionShare: { pages: 4, relationship: 90, interest: 8, popular: 2, share: 0.1 },
            topicTaps: { topic: 9, tag: 4 },
            followsBySource: { discover: 5, suggestion: 3 },
            topicsPerPost: { '0': 10, '1': 6, '2': 2, '3': 1 },
          },
        }),
      ),
      founderHomeMeasurement: days,
    })
    const m = await screen.findByTestId('home-measures')
    expect(days).toHaveBeenCalledWith(28)
    expect(m.textContent).toContain('Measures, last 28 days')
    const cov = await within(m).findByTestId('home-measures-coverage')
    expect(cov.textContent).toContain('Established creators: 4 posts, delivery 96%, reach 50% of 50 eligible')
    expect(cov.textContent).toContain('New creators: 2 posts, delivery 100%, reach 75% of 8 eligible')
    expect(within(m).getByTestId('home-measures-share').textContent).toContain('10%')
    expect(within(m).getByTestId('home-measures-share').textContent).toContain('8 from interests, 2 popular, 90 followed rows')
    expect(within(m).getByTestId('home-measures-taps').textContent).toContain('9 from topics, 4 from post tags')
    expect(within(m).getByTestId('home-measures-follows').textContent).toContain('Discover: 5, Home suggestions: 3')
    expect(within(m).getByTestId('home-measures-topics').textContent).toContain('none: 10, 1: 6, 2: 2, 3: 1')
  })

  it('renders nothing where the function is missing (null) or the method is absent', async () => {
    const missing = vi.fn(async () => null)
    const { container } = show({ founderHomeRecommendations: missing })
    await vi.waitFor(() => expect(missing).toHaveBeenCalled())
    await vi.waitFor(() => expect(container.textContent).toBe(''))
    cleanup()
    const absent = show({ founderHomeRecommendations: undefined })
    expect(absent.container.textContent).toBe('')
  })
})
