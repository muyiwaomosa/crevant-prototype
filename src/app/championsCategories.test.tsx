// @vitest-environment jsdom
// SP-PRODUCT-005D leaderboard categories (20270130100000; founder decision Dec 18, 2026): Overall, Top Creators and Top
// Supporters on the Champions period board. Overall reads exactly as before (app_champions_period); the categories read
// app_champions_category; where that is missing or off, the page offers Overall only. One opt-in for every board.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { AppApi, ChampionsCategory, ChampionsPeriod, ChampionsPeriodBoard, ChampionsScope, Features } from './api'
import { AppApiProvider } from './AppApiContext'
import { ChampionsPage, readCategoryBoard } from './champions'
import { clearSessionCaches } from './sessionCaches'

afterEach(() => {
  cleanup()
  clearSessionCaches()
})

const BASE: Features = { ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true }
const ON = { ...BASE, communityChampions: true, championsPeriods: true } as Features

const overall = (scope: ChampionsScope): ChampionsPeriodBoard => ({
  scope,
  showInChampions: true,
  me: { position: 2, points: 2734, movement: null },
  rows: [
    { position: 1, displayName: 'Adaeze N.', points: 2740, movement: null, rising: false },
    { position: 2, displayName: 'You Me', points: 2734, movement: null, rising: false },
  ],
  rising: [],
})
const byCategory = (period: ChampionsPeriod, category: ChampionsCategory): ChampionsPeriodBoard =>
  category === 'creators'
    ? {
        scope: period,
        showInChampions: true,
        me: { position: 1, points: 1500, movement: 2 },
        rows: [
          { position: 1, displayName: 'You Me', points: 1500, movement: 2, rising: false },
          { position: 2, displayName: 'Priya S.', points: 1240, movement: null, rising: false },
        ],
        rising: [],
      }
    : {
        scope: period,
        showInChampions: true,
        me: { position: 3, points: 1234, movement: null },
        rows: [
          { position: 1, displayName: 'Adaeze N.', points: 1240, movement: 11, rising: true },
          { position: 2, displayName: 'Marcus H.', points: 1230, movement: null, rising: false },
          { position: 3, displayName: 'You Me', points: 1234, movement: null, rising: false },
        ],
        rising: [{ displayName: 'Adaeze N.', gained: 11 }],
      }

function fakeApi(o: { category?: ((p: ChampionsPeriod, c: ChampionsCategory) => ChampionsPeriodBoard | null) | null } = {}) {
  const spies = {
    championsPeriod: vi.fn(async (scope: ChampionsScope) => overall(scope)),
    champions: vi.fn(async (period: ChampionsPeriod) => ({ period, showInChampions: false, me: null, rows: [] })),
    championsCategory: vi.fn(async (p: ChampionsPeriod, c: ChampionsCategory) => (o.category === undefined ? byCategory(p, c) : o.category ? o.category(p, c) : null)),
  }
  const api = { features: async () => ON, setShowInChampions: async (show: boolean) => show, ...spies } as unknown as AppApi
  return { api, ...spies }
}

function renderPage(api: AppApi) {
  return render(
    <MemoryRouter initialEntries={['/app/split/champions']}>
      <AppApiProvider api={api}>
        <Routes>
          <Route path="/app/split/champions" element={<ChampionsPage />} />
        </Routes>
      </AppApiProvider>
    </MemoryRouter>,
  )
}

const tabs = () => within(screen.getByTestId('champions-categories')).getAllByRole('tab')

describe('SP-PRODUCT-005D leaderboard categories', () => {
  it('Overall by default, read exactly as before; Top Creators and Top Supporters as labelled tabs', async () => {
    const f = fakeApi()
    renderPage(f.api)
    await screen.findByTestId('champions-categories')
    expect(tabs().map((t) => [t.textContent, t.getAttribute('aria-selected')])).toEqual([
      ['Overall', 'true'],
      ['Top Creators', 'false'],
      ['Top Supporters', 'false'],
    ])
    expect(screen.getByRole('tablist', { name: 'Leaderboard' })).toBeTruthy()
    const panel = screen.getByTestId('champions-board')
    expect(panel.getAttribute('role')).toBe('tabpanel')
    expect(panel.getAttribute('aria-labelledby')).toBe(tabs()[0].id)
    expect(tabs()[0].getAttribute('aria-controls')).toBe(panel.id)
    expect(f.championsPeriod).toHaveBeenCalledWith('week')
    expect(f.championsCategory).not.toHaveBeenCalled()
    expect(screen.getByTestId('champions-me').textContent).toContain('2,734 verified points this week')
    expect(within(screen.getByTestId('champions-periods')).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Weekly', 'Monthly', 'All-time', 'My Clique'])
  })

  it('Top Creators and Top Supporters: their own ranking, the member on both, own points exact and others approximate', async () => {
    const f = fakeApi()
    renderPage(f.api)
    await screen.findByTestId('champions-categories')
    fireEvent.click(screen.getByRole('tab', { name: 'Top Creators' }))
    await waitFor(() => expect(screen.getByTestId('champions-me').textContent).toContain('1,500 creator points this week'))
    expect(f.championsCategory).toHaveBeenLastCalledWith('week', 'creators')
    expect(screen.getByTestId('champions-board').getAttribute('data-category')).toBe('creators')
    expect(screen.getByTestId('champions-lede').textContent).toMatch(/^Ranked by creator points/)
    const points = within(screen.getByTestId('champions-list')).getAllByTestId('champions-row-points')
    expect(points.map((p) => p.getAttribute('data-exact'))).toEqual(['true', 'false'])
    // My Clique ranks on Overall only.
    expect(within(screen.getByTestId('champions-periods')).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Weekly', 'Monthly', 'All-time'])
    fireEvent.click(screen.getByRole('tab', { name: 'Top Supporters' }))
    await waitFor(() => expect(screen.getByTestId('champions-me').textContent).toContain('1,234 supporter points this week'))
    expect(screen.getByTestId('champions-rising').textContent).toBe('Rising this week: Adaeze N. (up 11)')
    fireEvent.click(screen.getByRole('tab', { name: 'Monthly' }))
    await waitFor(() => expect(f.championsCategory).toHaveBeenLastCalledWith('month', 'supporters'))
    fireEvent.click(screen.getByTestId('champions-how-toggle'))
    const how = screen.getByTestId('champions-how').textContent ?? ''
    expect(how).toContain('You can appear on both, and one choice covers every board.')
    expect(how).toContain('Referral points never count on any board')
    expect(how).not.toMatch(/approved referral points/)
    // The Counts line never says referral points (or weekly Boosts) count.
    const counts = screen.getByTestId('champions-counts').textContent ?? ''
    expect(counts).toMatch(/^Counts: /)
    expect(counts).not.toMatch(/referral/i)
    expect(counts).not.toMatch(/boost|weekly bonus/i)
  })

  it('arrow keys move between the categories; choosing a category from My Clique returns to Weekly', async () => {
    const f = fakeApi()
    renderPage(f.api)
    await screen.findByTestId('champions-categories')
    fireEvent.click(screen.getByRole('tab', { name: 'My Clique' }))
    await waitFor(() => expect(f.championsPeriod).toHaveBeenLastCalledWith('clique'))
    fireEvent.keyDown(screen.getByTestId('champions-categories'), { key: 'ArrowRight' })
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Top Creators' }).getAttribute('aria-selected')).toBe('true'))
    expect(screen.getByRole('tab', { name: 'Weekly' }).getAttribute('aria-selected')).toBe('true')
    expect(f.championsCategory).toHaveBeenLastCalledWith('week', 'creators')
    fireEvent.keyDown(screen.getByTestId('champions-categories'), { key: 'ArrowLeft' })
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Overall' }).getAttribute('aria-selected')).toBe('true'))
  })

  it('a clear empty state per category, from the member’s own choice only', async () => {
    const empty = (show: boolean) => (p: ChampionsPeriod) => ({ scope: p, showInChampions: show, me: null, rows: [], rising: [] })
    const f = fakeApi({ category: empty(true) })
    renderPage(f.api)
    await screen.findByTestId('champions-categories')
    fireEvent.click(screen.getByRole('tab', { name: 'Top Creators' }))
    await waitFor(() => expect(screen.getByTestId('champions-empty').getAttribute('data-category')).toBe('creators'))
    expect(screen.getByTestId('champions-empty').textContent).toBe(
      'Top Creators is warming up' +
        'You’re in. Top Creators this week shows once enough creators have joined. Post for your Clique: you earn creator points when members engage with your posts and reactions.',
    )
    expect(screen.getByTestId('champions-me').textContent).toContain('No creator points this week yet')
    fireEvent.click(screen.getByRole('tab', { name: 'Top Supporters' }))
    await waitFor(() => expect(screen.getByTestId('champions-empty').getAttribute('data-category')).toBe('supporters'))
    expect(screen.getByTestId('champions-empty').textContent).toBe(
      'Top Supporters is warming up' +
        'You’re in. Top Supporters this week shows once enough members have joined. View and react to posts from creators in your Clique to earn supporter points.',
    )
    cleanup()
    clearSessionCaches()
    const g = fakeApi({ category: empty(false) })
    renderPage(g.api)
    await screen.findByTestId('champions-categories')
    fireEvent.click(screen.getByRole('tab', { name: 'Top Supporters' }))
    await waitFor(() => expect(screen.getByTestId('champions-board').getAttribute('data-category')).toBe('supporters'))
    await waitFor(() => expect(screen.getByTestId('champions-empty').getAttribute('data-reason')).toBe('join'))
  })

  it('where app_champions_category is missing or off: Overall only, no category control', async () => {
    const f = fakeApi({ category: null })
    renderPage(f.api)
    await screen.findByTestId('champions-categories')
    fireEvent.click(screen.getByRole('tab', { name: 'Top Creators' }))
    await waitFor(() => expect(screen.queryByTestId('champions-categories')).toBeNull())
    expect(screen.getByTestId('champions-board').getAttribute('data-category')).toBe('overall')
    // Overall is read again (fresh, never cached) before it shows.
    await waitFor(() => expect(screen.getByTestId('champions-me').textContent).toContain('2,734 verified points this week'))
    expect(screen.getByTestId('champions-board').getAttribute('role')).toBeNull()
  })

  it('readCategoryBoard: Overall through the period board, categories through app_champions_category, never My Clique', async () => {
    const f = fakeApi()
    expect((await readCategoryBoard(f.api, 'clique', 'overall'))?.board.scope).toBe('clique')
    expect(await readCategoryBoard(f.api, 'clique', 'creators')).toBeNull()
    expect((await readCategoryBoard(f.api, 'all', 'supporters'))?.board.me?.points).toBe(1234)
    expect(f.championsCategory).toHaveBeenCalledTimes(1)
    const { championsCategory: _omit, ...older } = f.api as unknown as Record<string, unknown>
    void _omit
    expect(await readCategoryBoard(older as unknown as AppApi, 'week', 'creators')).toBeNull()
  })
})
