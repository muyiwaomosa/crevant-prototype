// @vitest-environment jsdom
// The rules the app states are the rules that award points (founder, Jan 2, 2027). The live_points switch is on in member
// Production, but the engine behind it (20270129300000, 20270130000000) is held back there, so nothing it describes
// happens: viewers earn 4 CP per qualified view plus the weekly Boost, creators and reaction authors earn nothing.
// Each screen is checked on both databases: the engine installed (Staging) and held back (member Production), with the
// same switches. Also what shows while that is being found out, and when it can't be.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { AppApi, ConnectionProgress, Features } from './api'
import { createSupabaseApi } from './api'
import { AppApiProvider } from './AppApiContext'
import { ConnectionProvider } from './connection'
import { GuidePage } from './guideV2'
import { loadFeatures, peekFeatures, useFeatures, useFeaturesState } from './onboarding'
import { ReactionPointsNote } from './reactionIcon'
import { resetRevisedEngineForTests } from './revisedEngine'
import { clearSessionCaches } from './sessionCaches'
import { MySplitPage } from './split'
import { GUIDE_TOUR_STEPS } from './tour'
import { HeaderPoints } from './ux13Layout'
import { progress } from '../test/splitJourneySample'

/** What only the live engine does: its weekly steps, creators earning, a shared reaction. */
const LIVE_ONLY = /50\s*\/\s*50|4, 6, 8|6, 8, 10|15 CP|4–15|creator points|creators earn the same|as a creator, you earn|the creator earns/i
const SWITCHES: Partial<Features> = { livePoints: true, splitJourney: true, guideV2: true, reactionIdentity: true, reactions: true, cliqueLoyalty: true, legacyContentRetired: true }
const loyalty = { balance: 40, pending: 0, earningStatus: 'earning', earningStatusExplanation: '', today: null, activity: null, lifetime: 40, periodEligible: null, simulatedEarningsCents: null, basePoints: 4 }

function fakeApi(livePointsInstalled: () => Promise<boolean>, over: Partial<Features> = {}) {
  const base: Partial<AppApi> = {
    features: async () => ({ ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true, ...SWITCHES, ...over }) as Features,
    livePointsInstalled: vi.fn(livePointsInstalled),
    connectionProgress: async () => progress() as ConnectionProgress,
    pointsSchedule: async () => [{ action: 'qualified_referral', label: 'Qualified referral', general: 10, clique: null, dailyLimit: null }],
    myPointsHistory: async () => [],
    pointsActivity: async () => [],
    pointsBalance: async () => loyalty as never,
    relationships: async () => [],
    unseenCreators: async () => [],
    me: async () => ({ cliqueCount: 3, postCount: 0, followingCount: 0 }) as never,
  }
  return new Proxy(base, { get: (t, k: string) => (k in t ? t[k as keyof AppApi] : k === 'then' ? undefined : async () => null) }) as AppApi
}
const installed = async () => true
const heldBack = async () => false

function show(api: AppApi, path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppApiProvider api={api}>
        <ConnectionProvider>
          <HeaderPoints />
          <Routes>
            <Route path="/app/split" element={<MySplitPage />} />
            <Route path="/app/guide" element={<GuidePage fallback={<p>Not found</p>} />} />
            <Route path="/note" element={<ReactionPointsNote originalName="Ana" />} />
          </Routes>
        </ConnectionProvider>
      </AppApiProvider>
    </MemoryRouter>,
  )
}
const settle = (ms = 40) => act(() => new Promise((r) => setTimeout(r, ms)))

beforeEach(() => window.localStorage.clear())
afterEach(() => {
  cleanup()
  clearSessionCaches()
  resetRevisedEngineForTests()
  vi.useRealTimers()
})

describe('My Split states the rules that award points', () => {
  for (const look of [{}, { designV2: true, designV3: true }] as Array<Partial<Features>>) {
    const name = look.designV3 ? 'the new design' : 'the earlier design'
    it(`the engine held back, the switch on: today's rules (${name})`, async () => {
      const { container } = show(fakeApi(heldBack, look), '/app/split')
      expect((await screen.findByTestId('split-journey')).dataset.livePoints).toBe('off')
      await settle()
      expect(screen.queryByTestId('split-live-rules')).toBeNull()
      expect(container.textContent).not.toMatch(LIVE_ONLY)
      expect(container.querySelector('[data-card="create"]')).toBeNull()
    })
    it(`the engine installed: its rules, as before (${name})`, async () => {
      const { container } = show(fakeApi(installed, look), '/app/split')
      expect((await screen.findByTestId('split-journey')).dataset.livePoints).toBe('on')
      await settle()
      expect(screen.getByTestId('split-live-rules').textContent).toMatch(LIVE_ONLY)
      expect(container.querySelector('[data-card="create"]')).not.toBeNull()
    })
  }
})

describe('the guide, the tour and the note before reacting follow the same answer', () => {
  it('held back: what earns today, and creators and reaction authors earn nothing', async () => {
    const api = fakeApi(heldBack)
    show(api, '/app/guide')
    const page = await screen.findByTestId('guide-page')
    expect(page.dataset.engine).toBe('current')
    await settle()
    expect(page.textContent).not.toMatch(LIVE_ONLY)
    expect(page.textContent).toContain('4 CP for each qualified view of a new post.')
    expect(page.textContent).toContain('creators and reaction authors don’t earn Connection Points')
    const stop = GUIDE_TOUR_STEPS.find((s) => s.key === 'split')!
    expect(stop.body({ schedule: null, progress: null, boost: null, livePoints: peekFeatures(api)?.livePoints })).not.toMatch(LIVE_ONLY)
    cleanup()
    show(fakeApi(heldBack), '/note')
    await settle()
    expect(screen.queryByTestId('reaction-points-note')).toBeNull()
  })
  it('installed: the live rules', async () => {
    show(fakeApi(installed), '/app/guide')
    const page = await screen.findByTestId('guide-page')
    expect(page.dataset.engine).toBe('live_points')
    expect(page.textContent).toMatch(LIVE_ONLY)
    cleanup()
    show(fakeApi(installed), '/note')
    expect(await screen.findByTestId('reaction-points-note')).toBeTruthy()
  })
})

describe('while it is being found out', () => {
  it('the other switches answer at once; the guide and My Split wait rather than name the wrong rules', async () => {
    let answer: (x: boolean) => void = () => undefined
    const api = fakeApi(() => new Promise<boolean>((ok) => (answer = ok)))
    expect(await loadFeatures(api)).toMatchObject({ guideV2: true, livePoints: false, livePointsPending: true })
    show(api, '/app/guide')
    await settle()
    expect(screen.queryByTestId('guide-page')).toBeNull()
    cleanup()
    const { container } = show(api, '/app/split')
    await settle()
    expect(screen.queryByTestId('split-journey')).toBeNull()
    expect(container.textContent).not.toMatch(LIVE_ONLY)
    await act(async () => answer(true))
    expect((await screen.findByTestId('split-journey')).dataset.livePoints).toBe('on')
  })
  it('a screen already open, and one opened later, both get the settled answer, asked for once', async () => {
    const api = fakeApi(installed)
    const Both = () => <p>{`${useFeaturesState()?.livePoints}|${useFeatures().livePoints}`}</p>
    const ui = (
      <AppApiProvider api={api}>
        <Both />
      </AppApiProvider>
    )
    render(ui)
    expect(await screen.findByText('true|true')).toBeTruthy()
    render(ui)
    await settle()
    expect(screen.getAllByText('true|true')).toHaveLength(2)
    expect(await loadFeatures(api)).toMatchObject({ livePoints: true, livePointsPending: false })
    expect(api.livePointsInstalled).toHaveBeenCalledTimes(1)
  })
  it('a failed check is tried three times, then today’s rules show and nothing waits', async () => {
    vi.useFakeTimers()
    const api = fakeApi(async () => Promise.reject(new Error('offline')))
    await loadFeatures(api)
    await vi.advanceTimersByTimeAsync(5000)
    expect(api.livePointsInstalled).toHaveBeenCalledTimes(3)
    expect(peekFeatures(api)).toMatchObject({ livePoints: false, livePointsPending: false })
  })
  it('the switch off: never asked', async () => {
    const api = fakeApi(installed, { livePoints: false })
    expect((await loadFeatures(api))?.livePoints).toBe(false)
    expect(api.livePointsInstalled).not.toHaveBeenCalled()
  })
})

describe('livePointsInstalled: what the database says', () => {
  const ask = (answer: { data?: unknown; error?: unknown }) => {
    const rpc = vi.fn(async () => ({ data: answer.data ?? null, error: answer.error ?? null }))
    return { rpc, installed: createSupabaseApi({ rpc } as unknown as SupabaseClient, 'u1').livePointsInstalled!() }
  }
  it('installed when its function answers, even with My Split’s journey switched off', async () => {
    const r = ask({ data: { threshold: 500 } })
    expect(await r.installed).toBe(true)
    expect(r.rpc).toHaveBeenCalledWith('app_my_qualification')
    expect(await ask({ error: { code: 'P0001', message: 'not_available', details: '', hint: '' } }).installed).toBe(true)
  })
  it('held back when the function does not exist', async () => {
    const message = 'Could not find the function public.app_my_qualification without parameters in the schema cache'
    expect(await ask({ error: { code: 'PGRST202', message, details: '', hint: null } }).installed).toBe(false)
  })
  it('no answer either way on any other failure', async () => {
    await expect(ask({ error: { code: '42501', message: 'permission denied', details: '', hint: null } }).installed).rejects.toBeTruthy()
    await expect(ask({ error: { code: '', message: 'TypeError: Failed to fetch', details: '', hint: '' } }).installed).rejects.toBeTruthy()
  })
})

describe('while active points count, nothing says that comments or creators earn nothing', () => {
  const line = (each: number, aDay: number) => ({ each, aDay, points: 0, times: 0, today: 0, timesToday: 0 })
  const active = { earning: true, total: 0, today: 0, kinds: { view: line(1, 500), clique: line(10, 5), comment: line(2, 10), return: line(2, 10) } }
  const on = (earning: boolean) => {
    const api = fakeApi(heldBack, { activePoints: earning, activePointsAvailable: true })
    api.activePoints = async () => ({ ...active, earning })
    return api
  }
  it('the guide lists the four ways with the server\u2019s figures', async () => {
    show(on(true), '/app/guide')
    const page = await screen.findByTestId('guide-page')
    await screen.findByText('Leave a real comment')
    for (const t of ['1 CP for each new person who sees a post of yours.', '10 CP for each creator you add, once.', '2 CP for a real comment', '2 CP for seeing something new']) expect(page.textContent).toContain(t)
    expect(page.textContent).toContain('4 CP for each qualified view of a new post.')
    expect(page.textContent).toContain('Reposts, likes and saves')
    expect(page.textContent).not.toMatch(/saves and comments|reaction authors don\u2019t earn/)
    expect(page.textContent).not.toMatch(LIVE_ONLY)
  })
  it('switched off again: today\u2019s guide', async () => {
    show(on(false), '/app/guide')
    const page = await screen.findByTestId('guide-page')
    await settle()
    expect(screen.queryByText('Leave a real comment')).toBeNull()
    expect(page.textContent).toContain('Reposts, likes, saves and comments')
  })
  it('the tour\u2019s last stop follows', () => {
    const stop = GUIDE_TOUR_STEPS.find((s) => s.key === 'split')!
    const f = { schedule: null, progress: null, boost: null, livePoints: false }
    expect(stop.body({ ...f, activePoints: true })).toMatch(/when people see your posts/)
    expect(stop.body(f)).toMatch(/comments and reposts don\u2019t earn/)
  })
})
