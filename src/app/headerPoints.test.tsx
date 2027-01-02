// @vitest-environment jsdom
// SP-PRODUCT-006A (design_v2, Signature): the header's Connection Points control. Its balance, today's points and its
// ring are exactly My Split's (journeyBalance, journeyGoal, ProgressRing over the same reads), so Home and My Split
// never disagree, with live_points off (Production) and on (Staging); with no goal from the server, or while points are
// paused, the ring has no fill and no milestone is invented.
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { AppApi, ConnectionProgress, Features, MyQualification } from './api'
import { toMyQualification } from './api'
import { AppApiProvider } from './AppApiContext'
import { ConnectionProvider } from './connection'
import { resetRevisedEngineForTests } from './revisedEngine'
import { MySplitPage } from './split'
import { clearSessionCaches } from './sessionCaches'
import { HeaderPoints } from './ux13Layout'
import { progress } from '../test/splitJourneySample'

afterEach(() => {
  cleanup()
  clearSessionCaches()
  resetRevisedEngineForTests()
})

const BASE: Features = { ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true, designV2: true, splitJourney: true }

function qualification(over: Record<string, unknown> = {}): MyQualification {
  return toMyQualification({
    threshold: 500,
    provisional: true,
    points: 120.5,
    points_milli: 120500,
    remaining: 379.5,
    progress: 0.241,
    reached_at: null,
    window: { days: 60, start: '2026-12-01', end: '2027-01-30', days_left: 42, points: 120.5, within_window_only: false },
    active_days: { have: 5, need: 8, in_days: 30 },
    account_age_days: 18,
    checks: { points: false },
    qualified: false,
    in_force: true,
    redeemable: false,
    valuation: 'none',
    ...over,
  })!
}

function fakeApi(o: { features?: Partial<Features>; p?: ConnectionProgress | null; qualification?: MyQualification | null } = {}) {
  const features = { ...BASE, ...o.features } as Features
  const base: Partial<AppApi> = {
    livePointsInstalled: async () => true, // these databases have the engine
    features: async () => features,
    connectionProgress: async () => (o.p === undefined ? progress() : o.p) as ConnectionProgress,
    pointsSchedule: async () => [{ action: 'qualified_referral', label: 'Qualified referral', general: 10, clique: null, dailyLimit: null }],
    myPointsHistory: async () => [],
    myPoints: async () => ({ recognized: 1200, redeemablePending: 0, redeemableApproved: 0, settled: 0, simulatedPointValueCents: 0, simulatedValueCents: 0 }),
    earningRules: async () => null,
    loyaltySummary: async () => null,
    pointsBalance: async () => null,
    pointsActivity: async () => [],
    myPointsBySource: async () => null,
    myAchievements: async () => null,
    myConnections: async () => null,
    myQualification: async () => o.qualification ?? null,
  }
  return new Proxy(base, { get: (t, k: string) => (k in t ? t[k as keyof AppApi] : k === 'then' ? undefined : async () => null) }) as AppApi
}

/** The header control beside My Split, as the members area shows them. */
function renderBoth(api: AppApi) {
  return render(
    <MemoryRouter initialEntries={['/app/split']}>
      <AppApiProvider api={api}>
        <ConnectionProvider>
          <HeaderPoints />
          <Routes>
            <Route path="/app/split" element={<MySplitPage />} />
          </Routes>
        </ConnectionProvider>
      </AppApiProvider>
    </MemoryRouter>,
  )
}

// SP-PRODUCT-007 Porcelain: a horizontal bar replaces the ring (same goal, same percentage). Cobalt (Dec 23, final): a
// 5px rounded mint bar on a translucent white track, 33vw wide on phones.
const ring = () => screen.getByTestId('header-points-bar')

describe('SP-PRODUCT-006A and 007 header Connection Points', () => {
  it('live_points off: the balance and the next level, the same goal and percentage as My Split, linking to My Split; today stays in My Split, not the header', async () => {
    renderBoth(fakeApi())
    const link = await screen.findByTestId('header-points')
    await waitFor(() => expect(link.getAttribute('data-goal')).toBe('level'))
    expect(link.getAttribute('href')).toBe('/app/split')
    expect(link.getAttribute('data-tour')).toBe('score')
    expect(screen.getByTestId('header-points-balance').textContent).toBe('1,200 CP')
    expect(screen.getByTestId('header-points-balance').getAttribute('data-value')).toBe('1200')
    // SP-PRODUCT-007 Cobalt: no "+N today" in the header (not drawn, not in its name); My Split keeps today's points.
    expect(screen.queryByTestId('header-points-today')).toBeNull()
    expect(screen.getByTestId('header-points').textContent).not.toMatch(/today/)
    // (My Split's own daily figures are checked where they are drawn: splitJourney.test.tsx's "+8 today" and
    // splitSnapshot.test.tsx's Today's breakdown, both unchanged.)
    // The bar: 5px, rounded, the whole track 33vw on phones, mint progress on a translucent white track (tokens only).
    expect(ring().className).toMatch(/\bh-\[5px\]/)
    expect(ring().className).toMatch(/\brounded-full\b/)
    expect(ring().className).toMatch(/\bw-\[33vw\]/)
    expect(ring().className).toMatch(/\bbg-header-track\b/)
    expect((ring().firstElementChild as HTMLElement).className).toMatch(/\bbg-header-progress\b/)
    expect((ring().firstElementChild as HTMLElement).className).toMatch(/\brounded-full\b/)
    // The balance: the larger serif in the header's white.
    expect(screen.getByTestId('header-points-balance').className).toMatch(/\bfont-display\b/)
    expect(screen.getByTestId('header-points-balance').className).toMatch(/\btext-title-lg\b/)
    expect(link.className).toMatch(/\btext-on-header\b/)
    // My Split's milestone bar (SP-PRODUCT-007G snapshot, design_v2) and the header's ring agree.
    const split = await screen.findByTestId('split-snapshot-bar')
    await waitFor(() => expect(ring().getAttribute('data-progress')).toBe(split.getAttribute('data-pct')))
    expect(screen.getByTestId('split-snapshot').getAttribute('data-goal')).toBe(link.getAttribute('data-goal'))
    // The balance shows once, in the header: the snapshot and the page do not repeat it.
    expect(screen.queryByTestId('split-snapshot-balance')).toBeNull()
    expect(screen.queryByTestId('split-journey-balance')).toBeNull()
    expect(ring().getAttribute('data-pct')).toBe(split.getAttribute('data-pct'))
    expect((ring().firstElementChild as HTMLElement).style.width).toBe(`${split.getAttribute('data-pct')}%`)
    // No ring in the header any more.
    expect(screen.queryByTestId('header-ring')).toBeNull()
    expect(screen.queryByTestId('header-points-ring')).toBeNull()
    // Its name says it all in words, simulated and not money.
    const name = link.getAttribute('aria-label')!
    // WCAG 2.5.3: the name starts with the visible text.
    expect(name.startsWith(`${screen.getByTestId('header-points-balance').textContent},`)).toBe(true)
    expect(name).toContain('1,200 Connection Points.')
    expect(name).toContain('to Influencer')
    expect(name).not.toContain('today')
    expect(name).toContain('Simulated points, no cash value. Open My Split')
    expect(name).not.toMatch(/\$|cents|worth/)
  })

  it('live_points on: the server’s provisional qualification threshold drives the bar, exactly as My Split; no number is invented without one', async () => {
    renderBoth(fakeApi({ features: { livePoints: true }, qualification: qualification() }))
    const link = await screen.findByTestId('header-points')
    await waitFor(() => expect(link.getAttribute('data-goal')).toBe('qualify'))
    const split = await screen.findByTestId('split-snapshot-bar')
    await waitFor(() => expect(ring().getAttribute('data-progress')).toBe('24'))
    expect(split.getAttribute('data-pct')).toBe('24')
    expect(screen.getByTestId('split-journey-goal').textContent).toContain('to qualify')
    expect(link.getAttribute('aria-label')).toContain('of 500 Connection Points toward qualifying, 24%')
    cleanup()
    clearSessionCaches()
    resetRevisedEngineForTests()
    // No threshold from the server: the qualification goal is pending; the balance shows with no ring fill.
    renderBoth(fakeApi({ features: { livePoints: true }, qualification: null }))
    const pending = await screen.findByTestId('header-points')
    await waitFor(() => expect(pending.getAttribute('data-goal')).toBe('qualify-pending'))
    expect(ring().hasAttribute('data-progress')).toBe(false)
    expect(ring().getAttribute('data-pct')).toBe('0')
    expect((ring().firstElementChild as HTMLElement).style.width).toBe('0%')
    // My Split invents no number either: no bar, the pending goal line.
    await screen.findByTestId('split-journey-goal-pending')
    expect(screen.queryByTestId('split-snapshot-bar')).toBeNull()
    expect(screen.getByTestId('header-points-balance').textContent).toBe('1,200 CP')
  })

  it('with no level ahead (kind none) or while points are paused, no bar fill; paused says so beside the balance', async () => {
    const top = progress({ score: 999999, nextLevel: null, nextName: null, nextThreshold: null, remaining: null })
    renderBoth(fakeApi({ p: top }))
    const link = await screen.findByTestId('header-points')
    await waitFor(() => expect(link.getAttribute('data-goal')).toBe('none'))
    expect(ring().hasAttribute('data-progress')).toBe(false)
    cleanup()
    clearSessionCaches()
    renderBoth(fakeApi({ features: { rewards: false } }))
    const paused = await screen.findByTestId('header-points')
    await waitFor(() => expect(paused.getAttribute('data-paused')).toBe('true'))
    expect(ring().hasAttribute('data-progress')).toBe(false)
    expect(screen.getByTestId('header-points-paused').textContent).toBe('Points paused')
    expect(paused.getAttribute('aria-label')!.startsWith('1,200 CP Points paused,')).toBe(true)
    expect(paused.getAttribute('aria-label')).toContain('Points are paused right now.')
    // My Split's snapshot agrees: paused, no bar, no next action.
    expect(await screen.findByTestId('split-snapshot-paused')).toBeTruthy()
    expect(screen.queryByTestId('split-snapshot-bar')).toBeNull()
    expect(screen.queryByTestId('split-snapshot-action')).toBeNull()
  })

  it('shows nothing while the points are unavailable', async () => {
    renderBoth(fakeApi({ p: null }))
    await screen.findByTestId('split-journey')
    expect(screen.queryByTestId('header-points')).toBeNull()
  })
})
