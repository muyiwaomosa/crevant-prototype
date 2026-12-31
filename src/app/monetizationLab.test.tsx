// @vitest-environment jsdom
// The Monetization Lab: the money for each video length worked out right, and the founder's page over a real members area.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import axe from 'axe-core'
import { AuthProvider } from '../auth/AuthProvider'
import MemberRoutes from './MemberRoutes'
import type { AppApi, VideoLabBand, VideoLabReport, VideoLabSettings } from './api'
import { cadPerGb, labRow, videoMoney } from './monetizationLab'

const S: VideoLabSettings = { cpmCents: 600, fill: 100, creator: 50, watch: 50, usdPerGb: 0.09, cadPerUsd: 1.4426, rateDate: '2026-12-30' }
const none = (band: VideoLabBand['band']): VideoLabBand => ({ band, plays: 0, chosen: 0, watched: 0, watchedChosen: 0, bytes: 0, beforeAds: 0, breakAds: 0, videos: 0, fileBytes: 0, fileSeconds: 0 })

describe('the money', () => {
  it('turns US delivery prices into Canadian dollars', () => {
    expect(cadPerGb(S)).toBeCloseTo(0.129834, 6)
  })
  it('splits what ads bring in, takes delivery from Splitpost, and finds the CPM that just pays for it', () => {
    const m = videoMoney(2000, 100, S)
    expect(m).toMatchObject({ revenue: 12, creators: 6 })
    expect(m.cost).toBeCloseTo(12.9834, 4)
    expect(m.keeps).toBeCloseTo(-6.9834, 4)
    expect(m.breakEven).toBeCloseTo(12.9834, 4)
    // At that CPM Splitpost keeps exactly nothing.
    expect(videoMoney(2000, 100, { ...S, cpmCents: m.breakEven! * 100 }).keeps).toBeCloseTo(0, 6)
    // Half the chances filled: half the money, twice the CPM.
    expect(videoMoney(2000, 100, { ...S, fill: 50 }).breakEven).toBeCloseTo(2 * 12.9834, 4)
  })
  it('has no break even without an ad, or with nothing left for Splitpost', () => {
    expect(videoMoney(0, 1, S)).toMatchObject({ revenue: 0, breakEven: null })
    expect(videoMoney(1000, 1, { ...S, creator: 100 }).breakEven).toBeNull()
  })
  it('uses the guess until a length has enough plays', () => {
    // 15 minutes, half watched: one ad before, and half of the people at each of two breaks.
    const long = labRow(none(4), S)
    expect(long).toMatchObject({ measured: false, secondsEach: 450, ads: 2000 })
    expect(long.gb).toBeCloseTo(147.94, 2)
    expect(labRow(none(3), S).ads).toBe(1000)
    expect(labRow(none(2), S)).toMatchObject({ ads: 0, revenue: 0, breakEven: null })
    // Smaller files, where some are known.
    expect(labRow({ ...none(4), videos: 1, fileBytes: 125_000_000, fileSeconds: 1000 }, S).gb).toBeCloseTo(56.25, 2)
    const seen = labRow({ ...none(4), plays: 100, chosen: 60, watched: 30_000, bytes: 10e9, beforeAds: 50, breakAds: 30 }, S)
    expect(seen).toMatchObject({ measured: true, secondsEach: 300, gb: 100, ads: 800 })
  })
})

const ME = { id: '00000000-0000-4000-8000-000000000001', username: 'ada', displayName: 'Ada Okafor' }
const at = new Date().toISOString()
const REPORT: VideoLabReport = {
  on: true, since: '2026-12-30', team: { plays: 3, watched: 60, bytes: 1e9 }, settings: S,
  bands: [{ ...none(1), plays: 40, chosen: 10, watched: 400, watchedChosen: 200, bytes: 2e8, videos: 8 }, none(2), { ...none(3), plays: 50, chosen: 50, watched: 9000, watchedChosen: 9000, bytes: 4e9, beforeAds: 50, breakAds: 10 }, none(4)],
}
function makeApi(report: VideoLabReport | null, founder: boolean) {
  const known = {
    accessState: async () => ({ status: 'active', expiresAt: null }),
    ownProfile: async () => ({ ...ME, createdAt: at }) as never,
    me: async () => ({ id: ME.id, username: ME.username, displayName: ME.displayName, complete: true, followingCount: 2, followerCount: 4, cliqueCount: 0, postCount: 1 }),
    myMilestones: async () => ({ welcomeCompletedAt: at, tourCompletedAt: at, tourDismissedAt: null }) as never,
    myDetails: async () => ({ identity: 'both', bio: null, followReason: null, topics: ['food'], onboarded: true }) as never,
    feedbackAccess: async () => ({ available: true, founder }),
    moderationAccess: async () => ({ available: true, moderator: false }),
    features: async () => ({ ads: false, designV2: true, designV3: true }) as never,
    founderVideoLab: vi.fn(async (_days: number) => report),
    founderVideoLabSave: vi.fn(async (_s: VideoLabSettings) => {}),
  }
  return new Proxy(known, { get: (t, k: string) => (k in t ? t[k as keyof typeof t] : async () => null) }) as unknown as AppApi & typeof known
}
const auth = { auth: { getSession: async () => ({ data: { session: { access_token: 't', refresh_token: 'r', user: { id: ME.id, email: 'ada@example.test' } } }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } } as unknown as SupabaseClient
function open(api: AppApi) {
  for (const k of [`splitpost.tour.${ME.id}`, `splitpost.welcome.${ME.id}`]) window.localStorage.setItem(k, 'seen')
  render(
    <AuthProvider client={auth}>
      <MemoryRouter initialEntries={['/app/control/monetization-lab']}>
        <Routes>
          <Route path="/app/*" element={<MemberRoutes api={api} />} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  )
}
beforeEach(() => window.localStorage.clear())
afterEach(cleanup)
const cells = (part: HTMLElement, name: string) => within(within(part).getByRole('rowheader', { name }).closest('tr')!).getAllByRole('cell').map((c) => c.textContent)

describe('the page', () => {
  it('compares the lengths, follows what is typed and saves it', async () => {
    const api = makeApi(REPORT, true)
    open(api)
    const thousand = await screen.findByTestId('lab-thousand')
    expect(thousand.textContent).toContain('Simulated')
    expect(screen.getByTestId('lab-watched').textContent).toContain('Measured')
    expect(cells(screen.getByTestId('lab-watched'), 'Watched, each play')).toEqual(['0:10', 'None', '3:00', 'None'])
    expect(cells(thousand, 'Based on')).toEqual(['Plays', 'A guess', 'Plays', 'A guess'])
    expect(cells(thousand, 'Break even CPM').slice(0, 2)).toEqual(['No ads', 'No ads'])
    // 50 plays, 60 chances, 80 GB for 1,000: $7.20 in, $3.60 each way, $10.39 of delivery.
    expect(cells(thousand, 'Ads bring in')[2]).toBe('$7.20')
    expect(cells(thousand, 'Creators, 50%')[2]).toBe('$3.60')
    expect(cells(thousand, 'Splitpost keeps')[2]).toBe('−$6.79')
    expect(screen.getByTestId('lab-conversion').textContent).toContain('US$0.09 × 1.4426 = CA$0.1298 for each GB.')
    // Everyone's data costs, the founder's too: 5.2 GB.
    expect(screen.getByTestId('lab-total').textContent).toContain('5.2 GB')
    fireEvent.change(screen.getByLabelText(/1,000 video ads pay/), { target: { value: '20' } })
    expect(cells(thousand, 'Splitpost keeps')[2]).toBe('$1.61')
    fireEvent.change(screen.getByLabelText(/One US dollar/), { target: { value: '9' } })
    expect(screen.getByRole('alert')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Keep these numbers' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByLabelText(/One US dollar/), { target: { value: '1.39' } })
    fireEvent.click(screen.getByRole('button', { name: 'Keep these numbers' }))
    await waitFor(() => expect(api.founderVideoLabSave).toHaveBeenCalledWith({ ...S, cpmCents: 2000, cadPerUsd: 1.39 }))
    const r = await axe.run(screen.getByTestId('monetization-lab'), { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } })
    expect(r.violations.map((x) => x.id)).toEqual([])
  })
  it('says so before the database has it, and shows a member nothing', async () => {
    open(makeApi(null, true))
    expect(await screen.findByText(/isn't ready here yet/)).toBeTruthy()
    cleanup()
    const api = makeApi(REPORT, false)
    open(api)
    expect(await screen.findByText('Only the founder can see this.')).toBeTruthy()
    expect(api.founderVideoLab).not.toHaveBeenCalled()
  })
})
