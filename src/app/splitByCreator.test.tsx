// @vitest-environment jsdom
// SP-PRODUCT-004 (founder decision, Dec 15): My Split's per creator breakdown. Every figure is a sum of points the
// server already recorded; the pilot's levels show only while the pilot preview is on.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { toPilotSplit, type AppApi, type Features, type PointsEntry } from './api'
import { AppApiProvider } from './AppApiContext'
import { clearLoadCache } from './loadCache'
import { recentByCreator, recentSources } from './pointsLabels'
import { CreatorBreakdownPanel } from './splitByCreator'
import { PILOT_SAMPLE } from '../test/pilotSplitSample'

afterEach(() => {
  cleanup()
  clearLoadCache()
})

let id = 0
const entry = (over: Partial<PointsEntry>): PointsEntry => ({
  id: ++id,
  action: 'save',
  points: 5,
  redeemable: false,
  status: 'confirmed',
  createdAt: '2026-12-10T12:00:00Z',
  creator: null,
  postId: null,
  ...over,
})
const ana = { username: 'ana', displayName: 'Ana Ruiz' }
const cam = { username: 'cam', displayName: 'Cam Lee' }
const rows = () => [
  entry({ creator: ana, points: 5 }),
  entry({ creator: cam, points: 20, action: 'comment' }),
  entry({ creator: ana, points: 10, action: 'share' }),
  entry({ creator: ana, points: 50, status: 'pending_review' }),
  entry({ creator: cam, points: 7, status: 'rejected' }),
  entry({ creator: null, points: 10, action: 'qualified_referral' }),
]

function show(features: Partial<Features>, data: PointsEntry[] | undefined, myPilotSplit = vi.fn(async () => toPilotSplit(PILOT_SAMPLE))) {
  const api = new Proxy(
    { features: vi.fn(async () => ({ ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true, ...features }) as Features), myPilotSplit },
    { get: (t, k: string) => (k in t ? t[k as keyof typeof t] : () => Promise.reject(new Error(`unexpected call: ${k}`))) },
  ) as unknown as AppApi
  render(
    <MemoryRouter>
      <AppApiProvider api={api}>
        <CreatorBreakdownPanel rows={data} />
      </AppApiProvider>
    </MemoryRouter>,
  )
  return myPilotSplit
}

describe('My Split by creator', () => {
  it('groups counted points by creator, with the same exclusions as Where your points came from', () => {
    const r = rows()
    const by = recentByCreator(r)
    expect(by.map((c) => [c.displayName, c.points, c.entries.length])).toEqual([
      ['Cam Lee', 20, 1],
      ['Ana Ruiz', 15, 2],
    ])
    // The creator totals never exceed what the sources panel counts (it also counts points with no creator).
    const sources = recentSources(r).reduce((n, s) => n + s.points, 0)
    expect(by.reduce((n, c) => n + c.points, 0)).toBe(sources - 10)
  })

  it('shows a table with a total and each creator history, without pilot levels while the pilot is off', async () => {
    const pilot = show({}, rows())
    const table = await screen.findByTestId('split-by-creator-table')
    const body = within(table).getAllByTestId('split-by-creator-row')
    expect(body.map((r) => r.textContent)).toEqual([expect.stringMatching(/^Cam Lee1 entry.*20$/), expect.stringMatching(/^Ana Ruiz2 entries.*15$/)])
    expect(screen.getByTestId('split-by-creator-total').textContent).toBe('35')
    expect(within(body[1]).getByTestId('split-by-creator-history').querySelectorAll('li')).toHaveLength(2)
    expect(within(body[0]).getByRole('link', { name: 'Cam Lee' }).getAttribute('href')).toBe('/app/u/cam')
    expect(screen.queryByTestId('split-by-creator-level')).toBeNull()
    expect(screen.getByTestId('split-by-creator-note').textContent).toMatch(/^Recent: your latest activity only/)
    expect(screen.getByTestId('split-by-creator-note').textContent).not.toMatch(/Pilot/)
    expect(pilot).not.toHaveBeenCalled()
  })

  it('adds the pilot level where the pilot preview has one, and says it is a simulation', async () => {
    show({ pilotSplit: true, pilotSplitAvailable: true }, rows())
    await waitFor(() => expect(screen.getAllByTestId('split-by-creator-level')).toHaveLength(2))
    const levels = screen.getAllByTestId('split-by-creator-level').map((l) => l.textContent)
    expect(levels).toEqual([' · Pilot level: Champion', ' · Pilot level: Growing'])
    expect(screen.getByTestId('split-by-creator-note').textContent).toMatch(/a simulation: nothing there is paid or redeemable/)
  })

  it('says plainly when no creator has points yet, and waits while the history loads', async () => {
    show({}, [entry({ creator: null })])
    expect(await screen.findByTestId('split-by-creator-empty')).toBeTruthy()
    cleanup()
    show({}, undefined)
    expect(screen.queryByTestId('split-by-creator')).toBeNull()
  })
})
