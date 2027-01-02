// @vitest-environment jsdom
// Your path and active points (creator_path, active_points; 20270207000000): off means today's My Split, missing functions
// read as none, the steps and community in totals, the goal kept on the device, and points that move while the app is open.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createSupabaseApi, type ActivePoints, type AppApi, type ConnectionProgress, type CreatorPath, type Features } from './api'
import { AppApiProvider } from './AppApiContext'
import { ACTIVE_POLL_MS, gainBetween, lastMilestone, nextMilestone, useActivePoints, type ActiveMode } from './activePoints'
import { ConnectionProvider, withActivePoints, type LoyaltyAccount } from './connection'
import { clearSessionCaches } from './sessionCaches'
import { MySplitPage } from './split'
import { HeaderPoints } from './ux13Layout'
import { pathSteps, readPlan } from './v8/creatorPath'
import { createIdea } from './v8/createIdeas'
import { progress } from '../test/splitJourneySample'

afterEach(() => {
  cleanup()
  clearSessionCaches()
  window.localStorage.clear()
  vi.useRealTimers()
})

const points = (view: number, clique = 0, over: Partial<ActivePoints> = {}): ActivePoints => {
  const l = (each: number, aDay: number, p: number) => ({ each, aDay, points: p, times: p / each, today: p, timesToday: p / each })
  return { earning: true, total: view + clique, today: view + clique, kinds: { view: l(1, 500, view), clique: l(10, 5, clique), comment: l(2, 10, 0), return: l(2, 10, 0) }, ...over }
}
const path = (over: Partial<CreatorPath> = {}): CreatorPath => ({
  few: 5, postsThisWeek: 1, hasPosted: true, weeks: 3, weeksGoal: 4, regulars: null, regularsGoal: 25, supportersGoal: 10, followers: 48, newFollowers: 3, clique: 12, waiting: 2, waitingPost: 'p-1', ...over,
})
const BASE = { ads: false, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true, designV2: true, designV3: true, splitJourney: true, cliqueLoyalty: true } as Features
function api(features: Partial<Features>, over: Partial<AppApi> = {}): AppApi {
  const base: Partial<AppApi> = {
    features: async () => ({ ...BASE, ...features }),
    connectionProgress: async () => progress() as ConnectionProgress,
    pointsSchedule: async () => [],
    myPointsHistory: async () => [],
    relationships: async () => [],
    unseenCreators: async () => [],
    pointsBalance: (async () => ({ balance: 1200, pending: 0, lifetime: null, periodEligible: null, simulatedEarningsCents: null })) as never,
    pointsActivity: async () => [],
    creatorPath: async () => path(),
    activePoints: async () => points(40),
    ...over,
  }
  return new Proxy(base, { get: (t, k: string) => (k in t ? t[k as keyof AppApi] : k === 'then' ? undefined : async () => null) }) as AppApi
}
function Where() {
  const l = useLocation()
  return <output data-testid="where">{l.pathname + l.search}</output>
}
const open = (a: AppApi, at = '/app/split') =>
  render(
    <MemoryRouter initialEntries={[at]}>
      <AppApiProvider api={a}>
        <ConnectionProvider>
          <HeaderPoints quiet />
          <Where />
          <Routes>
            <Route path="/app/split" element={<MySplitPage />} />
            <Route path="*" element={<p>elsewhere</p>} />
          </Routes>
        </ConnectionProvider>
      </AppApiProvider>
    </MemoryRouter>,
  )

describe('the reads', () => {
  const client = (answer: unknown) => createSupabaseApi({ rpc: async () => answer } as unknown as SupabaseClient, 'me')
  it('a database without them, or a closed path, reads as none', async () => {
    const missing = (fn: string) => ({ data: null, error: { code: 'PGRST202', message: `Could not find the function public.${fn} without parameters in the schema cache` } })
    expect(await client(missing('app_active_points')).activePoints!()).toBeNull()
    expect(await client(missing('app_my_creator_path')).creatorPath!()).toBeNull()
    expect(await client({ data: null, error: { code: 'P0001', message: 'not_available' } }).creatorPath!()).toBeNull()
    expect(await client({ data: { available: false }, error: null }).activePoints!()).toBeNull()
  })
  it('the server’s own figures, and small numbers stay unknown', async () => {
    const a = await client({ data: { available: true, earning: true, total: 11, today: 1, kinds: { view: { each: 1, a_day: 500, points: 1, times: 1, today: 1, times_today: 1 }, clique: { each: 10, a_day: 5, points: 10, times: 1 } } }, error: null }).activePoints!()
    expect(a).toMatchObject({ earning: true, total: 11, today: 1, kinds: { view: { each: 1, aDay: 500, points: 1 }, clique: { points: 10, today: 0 }, comment: { points: 0 } } })
    const p = await client({ data: { available: true, few: 5, regulars: null, weeks: 2, weeks_goal: 4 }, error: null }).creatorPath!()
    expect(p).toMatchObject({ regulars: null, weeks: 2, weeksGoal: 4, waitingPost: null })
  })
})

describe('the numbers', () => {
  it('round numbers to aim for', () => {
    expect([0, 49, 50, 100, 249, 250, 500, 999, 1000, 2500, 5000].map(nextMilestone)).toEqual([50, 50, 100, 250, 250, 500, 1000, 1000, 2500, 5000, 10000])
    expect([0, 49, 50, 120, 2600].map(lastMilestone)).toEqual([0, 0, 50, 100, 2500])
  })
  it('a gain says what grew and the round number passed; nothing for no change or a correction', () => {
    expect(gainBetween(points(98), points(101, 10), 1)).toEqual({ id: 1, points: 13, away: false, milestone: 100, kinds: { view: 3, clique: 10 } })
    expect(gainBetween(points(10), points(12), 1)!.milestone).toBeNull()
    expect(gainBetween(points(10), points(10), 1)).toBeNull()
    expect(gainBetween(points(10), points(8), 1)).toBeNull()
  })
  it('the balance includes them and says how much', () => {
    const l = { balance: 1200, lifetime: 1300, today: null, pending: 0 } as unknown as LoyaltyAccount
    expect(withActivePoints(l, points(40))).toMatchObject({ balance: 1240, lifetime: 1340, today: 40, active: 40 })
    expect(withActivePoints(l, null)).toBe(l)
  })
  it('trust counts only after showing up, and the last three steps are always planned', () => {
    const states = (p: Partial<CreatorPath>) => pathSteps(path(p)).map((s) => s.state)
    expect(states({ weeks: 3, regulars: 40 })).toEqual(['now', 'ahead', 'planned', 'planned', 'planned'])
    expect(states({ weeks: 4, regulars: 14 })).toEqual(['done', 'now', 'planned', 'planned', 'planned'])
    expect(states({ weeks: 4, regulars: 25 })).toEqual(['done', 'done', 'planned', 'planned', 'planned'])
  })
  it('only known ideas', () => {
    expect(createIdea('question')!.label).toBe('Ask a question')
    for (const k of [null, 'nope', 'toString', '__proto__']) expect(createIdea(k)).toBeNull()
  })
})

describe('My Split', () => {
  it('both off: no Your path, no live points, the balance as it was, and neither is read', async () => {
    const a = api({}, { creatorPath: vi.fn(async () => path()), activePoints: vi.fn(async () => points(40)) })
    open(a)
    await waitFor(() => expect(screen.getByTestId('header-points-balance').dataset.value).toBe('1200'))
    await screen.findByTestId('split-journey')
    expect(screen.queryByTestId('split-views')).toBeNull()
    expect(screen.queryByTestId('creator-path')).toBeNull()
    expect(screen.queryByTestId('live-points')).toBeNull()
    expect(a.creatorPath).not.toHaveBeenCalled()
    expect(a.activePoints).not.toHaveBeenCalled()
  })

  it('Your path opens first; the goal and rhythm are kept on the device; then this week', async () => {
    open(api({ creatorPath: true }))
    const hero = await screen.findByTestId('creator-path-hero')
    expect(hero.textContent).toContain('Step 1 of 5')
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Your path', 'Your points'])
    const plan = screen.getByTestId('creator-path-plan')
    expect(within(plan).getByTestId('creator-path-example').textContent).toBe('CA$4,000 is about 800 people at CA$5 a month. An example, not a promise.')
    fireEvent.click(within(plan).getByRole('radio', { name: /CA\$2,000/ }))
    fireEvent.click(within(plan).getByRole('radio', { name: /3 times/ }))
    fireEvent.click(within(plan).getByRole('button', { name: 'Start my path' }))
    const week = await screen.findByTestId('creator-path-week')
    expect(within(week).getByTestId('creator-path-posts').textContent).toContain('Share 2 more posts')
    expect(within(week).getByTestId('creator-path-replies').textContent).toContain('Reply to 2 comments')
    expect(within(week).getByRole('link', { name: /Reply to 2 comments/ }).getAttribute('href')).toBe('/app/post/p-1')
    expect(within(week).getByRole('link', { name: /Welcome your new followers/ }).getAttribute('href')).toBe('/app/new?idea=welcome')
    expect(screen.getByTestId('creator-path-goal').textContent).toContain('CA$2,000')
  })

  it('small numbers are never exact, planned steps carry no amount, and nobody is named', async () => {
    open(api({ creatorPath: true }))
    expect((await screen.findByTestId('creator-path-community')).textContent).toContain('Under 5')
    const steps = screen.getAllByTestId('creator-path-step')
    for (const s of steps.slice(2)) {
      expect(s.textContent).toContain('Planned')
      expect(s.textContent).not.toMatch(/\$/)
    }
  })

  it('a link to a section of Your points, and Champions, still open theirs', async () => {
    open(api({ creatorPath: true, communityChampions: true }), '/app/split#invite')
    await screen.findByTestId('split-view-tab-path')
    expect(screen.getByTestId('split-view-tab-points').getAttribute('aria-selected')).toBe('true')
    fireEvent.click(screen.getByTestId('split-view-tab-path'))
    await screen.findByTestId('creator-path')
  })

  it('a failed read offers another try', async () => {
    const read = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(path())
    open(api({ creatorPath: true }, { creatorPath: read }))
    fireEvent.click(within(await screen.findByTestId('creator-path-failed')).getByRole('button', { name: 'Try again' }))
    await screen.findByTestId('creator-path')
  })

  it('live points: in the balance, each way to earn with its own rule', async () => {
    open(api({ activePoints: true, activePointsAvailable: true }))
    const card = await screen.findByTestId('live-points')
    expect(card.textContent).toContain('Live points')
    expect(card.textContent).toContain('Simulated')
    expect(card.textContent).toContain('No cash value')
    expect(within(card).getAllByTestId('live-points-line').map((l) => l.dataset.kind)).toEqual(['view', 'clique', 'comment', 'return'])
    expect(within(card).getByTestId('live-points-next').textContent).toBe('10 more to reach 50')
    await waitFor(() => expect(screen.getByTestId('header-points-balance').dataset.value).toBe('1240'))
    expect(screen.queryByTestId('header-points-gain')).toBeNull()
  })

  it('switched off after earning: what was earned stays, and it says nothing new counts', async () => {
    open(api({ activePointsAvailable: true }, { activePoints: async () => points(40, 0, { earning: false, today: 0 }) }))
    const card = await screen.findByTestId('live-points')
    expect(card.dataset.earning).toBe('false')
    expect(within(card).getByTestId('live-points-today').textContent).toBe('Nothing new is counting right now. The points you have stay.')
  })
})

describe('kept up to date while the app is open', () => {
  function Probe({ a, mode, member = 'me' }: { a: AppApi; mode: ActiveMode; member?: string }) {
    const { active, gain } = useActivePoints(a, member, mode)
    return <output data-testid="probe">{JSON.stringify({ total: active?.total ?? null, gain: gain && { points: gain.points, away: gain.away, milestone: gain.milestone } })}</output>
  }
  const shown = () => JSON.parse(screen.getByTestId('probe').textContent!)
  const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

  it('reads again every few seconds and says what arrived, then lets it go', async () => {
    vi.useFakeTimers()
    const read = vi.fn().mockResolvedValueOnce(points(40)).mockResolvedValue(points(51))
    render(<Probe a={api({}, { activePoints: read })} mode="live" />)
    await pass(0)
    expect(shown()).toEqual({ total: 40, gain: null })
    await pass(ACTIVE_POLL_MS)
    expect(shown()).toEqual({ total: 51, gain: { points: 11, away: false, milestone: 50 } })
    await pass(9_000)
    expect(shown().gain).toBeNull()
  })

  it('says what came in while away, once', async () => {
    vi.useFakeTimers()
    window.localStorage.setItem('splitpost.active.me', '30')
    render(<Probe a={api({}, { activePoints: async () => points(40) })} mode="live" />)
    await pass(0)
    expect(shown().gain).toEqual({ points: 10, away: true, milestone: null })
    expect(window.localStorage.getItem('splitpost.active.me')).toBe('40')
  })

  it('stops while the app is out of sight, reads once when nothing counts, never when off', async () => {
    vi.useFakeTimers()
    const read = vi.fn(async () => points(40))
    const a = api({}, { activePoints: read })
    const view = render(<Probe a={a} mode="off" />)
    await pass(60_000)
    expect(read).toHaveBeenCalledTimes(0)
    view.rerender(<Probe a={a} mode="once" />)
    await pass(60_000)
    expect(read).toHaveBeenCalledTimes(1)
    view.rerender(<Probe a={a} mode="live" />)
    await pass(0)
    const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    const before = read.mock.calls.length
    await pass(120_000)
    expect(read.mock.calls.length).toBe(before)
    state.mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    await pass(0)
    expect(read.mock.calls.length).toBe(before + 1)
    state.mockRestore()
  })

  it('a failed read keeps the last total and waits longer', async () => {
    vi.useFakeTimers()
    const read = vi.fn().mockResolvedValueOnce(points(40)).mockRejectedValue(new Error('offline'))
    render(<Probe a={api({}, { activePoints: read })} mode="live" />)
    await pass(ACTIVE_POLL_MS)
    expect(shown().total).toBe(40)
    expect(read).toHaveBeenCalledTimes(2)
    await pass(ACTIVE_POLL_MS)
    expect(read).toHaveBeenCalledTimes(2)
    await pass(ACTIVE_POLL_MS)
    expect(read).toHaveBeenCalledTimes(3)
  })
})

it('a plan that is not one of the choices is ignored', () => {
  window.localStorage.setItem('splitpost.path.me', '{"goal":1,"rhythm":9}')
  expect(readPlan('me')).toBeNull()
  window.localStorage.setItem('splitpost.path.me', '{"goal":6000,"rhythm":1}')
  expect(readPlan('me')).toEqual({ goal: 6000, rhythm: 1 })
  window.localStorage.setItem('splitpost.path.me', 'nonsense')
  expect(readPlan('me')).toBeNull()
})
