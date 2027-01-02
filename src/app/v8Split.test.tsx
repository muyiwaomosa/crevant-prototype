// @vitest-environment jsdom
// My Split and Community Champions under design_v3, the calmer look (founder approved, Dec 28, 2026): one cobalt card with
// a ring, a tinted row for each way to earn, More, and Champions as chips, a tinted podium, the member's own place and one quiet list. Other
// members' points rounded, the same markup in both skins (the skin is CSS only), and with design_v3 off both pages
// exactly as before.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { AppApi, ChampionsBoard, ChampionsPeriod, ChampionsPeriodBoard, ChampionsScope, ConnectionProgress, Features, PointsEntry } from './api'
import { toMyConnections, toMyQualification } from './api'
import { AppApiProvider } from './AppApiContext'
import { ChampionsPage } from './champions'
import { ConnectionProvider } from './connection'
import { resetRevisedEngineForTests } from './revisedEngine'
import { clearSessionCaches } from './sessionCaches'
import { MySplitPage } from './split'
import { PERSON_COLOURS } from './v8/person'
import { contrastRatio, mixHex } from './v8Colour'
import { progress } from '../test/splitJourneySample'

afterEach(() => {
  cleanup()
  clearSessionCaches()
  resetRevisedEngineForTests()
  document.documentElement.removeAttribute('data-theme')
})

const css = readFileSync(join(__dirname, 'v8', 'split.css'), 'utf8')
const BASE: Features = { ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true }
const SKINS = ['light', 'dark'] as const
const skin = (s: (typeof SKINS)[number]) => {
  if (s === 'dark') document.documentElement.setAttribute('data-theme', 'dark')
  else document.documentElement.removeAttribute('data-theme')
}
const settle = () => act(() => new Promise((r) => setTimeout(r, 30)))

// ---------------------------------------------------------------------------
// My Split

const TIERS = [
  { tier: 1, name: 'New connection', start_months: 1, multiplier: 1 },
  { tier: 5, name: 'Deep connection', start_months: 12, multiplier: 3.75 },
]
const connections = () =>
  toMyConnections({
    in_force: true,
    period_basis: 'rolling_30_days',
    period_days: 30,
    active_day_minimum: 3,
    base_points: 1,
    tiers: TIERS,
    relationships: [
      {
        creator_id: 'c-jordan',
        username: 'jordan',
        display_name: 'Jordan Lee',
        name: 'Jordan Lee',
        tier: 1,
        multiplier: 1,
        multiplier_milli: 1000,
        active_months: 1,
        credited_months: 1,
        earn_per_engagement: 1,
        period: { started_at: '2026-12-01T00:00:00Z', ends_at: '2026-12-31T00:00:00Z', active_days: 2, days_needed: 3 },
        next: { name: 'Deep connection', multiplier: 3.75, months_to_next: 4 },
      },
    ],
    redeemable: false,
  })!
const qualification = () =>
  toMyQualification({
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
    checks: { points: false, account_age: false, active_days: false, verified: true, policies: true, good_standing: true, integrity: true },
    qualified: false,
    in_force: true,
    redeemable: false,
    valuation: 'none',
  })!
const entry = (id: number, points: number, h: number): PointsEntry => ({
  id,
  action: 'clique_view',
  points,
  redeemable: false,
  status: 'confirmed',
  createdAt: new Date(Date.now() - h * 3600_000).toISOString(),
  creator: { username: 'jordan', displayName: 'Jordan Lee' },
  postId: null,
})

function splitApi(features: Partial<Features> = {}): AppApi {
  const all = { ...BASE, splitJourney: true, designV2: true, designV3: true, livePoints: true, ...features } as Features
  const base: Partial<AppApi> = {
    livePointsInstalled: async () => true, // these databases have the engine
    features: async () => all,
    connectionProgress: async () => progress() as ConnectionProgress,
    pointsSchedule: async () => [{ action: 'qualified_referral', label: 'Qualified referral', general: 10, clique: null, dailyLimit: null }],
    myPointsHistory: async () => [entry(1, 5, 2), entry(2, 3, 30)],
    myPoints: async () => ({ recognized: 1200, redeemablePending: 0, redeemableApproved: 0, settled: 0, simulatedPointValueCents: 0, simulatedValueCents: 0 }),
    relationships: async () => [],
    unseenCreators: async () => [],
    boostOverview: (async () => ({ timeZone: 'America/Toronto' })) as never,
    myConnections: vi.fn(async () => connections()),
    myQualification: vi.fn(async () => qualification()),
  }
  return new Proxy(base, { get: (t, k: string) => (k in t ? t[k as keyof AppApi] : k === 'then' ? undefined : async () => null) }) as AppApi
}

function renderSplit(api: AppApi, at = '/app/split') {
  return render(
    <MemoryRouter initialEntries={[at]}>
      <AppApiProvider api={api}>
        <ConnectionProvider>
          <Routes>
            <Route path="/app/split" element={<MySplitPage />} />
            <Route path="*" element={<p>elsewhere</p>} />
          </Routes>
        </ConnectionProvider>
      </AppApiProvider>
    </MemoryRouter>,
  )
}

describe('v8 My Split (design_v3)', () => {
  for (const s of SKINS) {
    it(`${s}: the card (Simulated, this week, the balance in the ring, what comes next), then every way to earn in its own tint`, async () => {
      skin(s)
      renderSplit(splitApi())
      const hero = await screen.findByTestId('v3-split-hero')
      await waitFor(() => expect(within(hero).getByTestId('v3-split-week-pill').textContent).toBe('+8 this week'))
      expect(within(hero).getByTestId('v3-split-simulated').textContent).toBe('Simulated')
      expect(within(hero).getByTestId('v3-split-ring').textContent).toBe('1,200Connection Points')
      // The status is the More row's own line, word for word.
      expect(within(hero).getByTestId('v3-split-hero-status').textContent).toBe('120.5 of 500 to qualify')
      const row = screen.getAllByTestId('v3-split-more-row').find((b) => b.dataset.key === 'connection')!
      expect(row.textContent).toContain('120.5 of 500 to qualify')
      expect(hero.textContent).not.toMatch(/\$|cash|earn|guarantee|payout|paid/i)
      const rows = screen.getAllByTestId('v3-split-earn-row')
      expect(rows.map((r) => r.dataset.card)).toEqual(['connect', 'engage', 'stay', 'create', 'invite'])
      expect(rows.map((r) => r.querySelector('.sp3-earn-row-title')!.textContent)).toEqual(['Connect', 'Engage · +1 CP', 'Stay connected · up to 3.75x', 'Create', 'Invite · +10 CP'])
      expect(new Set(rows.map((r) => r.style.getPropertyValue('--pt'))).size).toBe(5)
      fireEvent.click(rows[1])
      const card = within(await screen.findByTestId('v3-split-earn-sheet')).getByTestId('split-earn-card')
      expect(card.dataset.card).toBe('engage')
      expect(card.style.getPropertyValue('--pt')).toBe(rows[1].style.getPropertyValue('--pt'))
      expect(within(card).getByTestId('split-earn-value').textContent).toBe('+1 CP')
      expect(within(card).getByTestId('split-earn-detail').textContent).toBe(rows[1].querySelector('.sp3-earn-line')!.textContent)
      expect(screen.getByTestId('v3-split-disclaimer-simulated').textContent).toBe('Simulated points. No cash value.')
    })
  }

  it('paused: no status on the card, today’s paused lines, no rows', async () => {
    renderSplit(splitApi({ rewards: false }))
    const hero = await screen.findByTestId('v3-split-hero')
    await screen.findByTestId('split-next-paused')
    expect(within(hero).queryByTestId('v3-split-hero-status')).toBeNull()
    expect(hero.textContent).toContain('Earning is paused right now.')
    expect(screen.queryAllByTestId('v3-split-earn-row')).toHaveLength(0)
  })

  it('design_v3 off: none of the v8 pieces', async () => {
    renderSplit(splitApi({ designV3: false }))
    await screen.findByTestId('split-journey')
    await settle()
    expect(screen.queryByTestId('v3-split-hero')).toBeNull()
    expect(document.querySelector('.v8s-tile, .v8s-card-status')).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// Community Champions

const NAMES = ['Imani O.', 'Benny L.', 'Noor H.', 'Ayo A.', 'You Me']
const periodBoard = (scope: ChampionsScope): ChampionsPeriodBoard => ({
  scope,
  showInChampions: true,
  me: { position: 5, points: 1234, movement: 1 },
  rows: NAMES.map((displayName, i) => ({ position: i + 1, displayName, points: i === 4 ? 1234 : 1680 - i * 110, movement: null, rising: false })),
  rising: [],
})
const todayBoard = (period: ChampionsPeriod): ChampionsBoard => {
  const b = periodBoard(period)
  return { period, showInChampions: true, me: { position: 5, points: 1234 }, rows: b.rows.map(({ position, displayName, points }) => ({ position, displayName, points })) }
}

function champsApi(o: { v3?: boolean; periods?: boolean; board?: (s: ChampionsScope) => ChampionsPeriodBoard | null; fail?: boolean } = {}): AppApi {
  const features = { ...BASE, communityChampions: true, championsPeriods: o.periods !== false, designV2: true, designV3: o.v3 !== false } as Features
  return {
    livePointsInstalled: async () => true, // these databases have the engine
    features: async () => features,
    champions: async (p: ChampionsPeriod) => {
      if (o.fail) throw new Error('nope')
      return todayBoard(p)
    },
    championsPeriod: async (s: ChampionsScope) => {
      if (o.fail) throw new Error('nope')
      return o.board ? o.board(s) : periodBoard(s)
    },
    setShowInChampions: async (show: boolean) => show,
  } as unknown as AppApi
}

function renderChamps(api: AppApi) {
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

describe('v8 Community Champions (design_v3)', () => {
  for (const s of SKINS)
    for (const periods of [true, false])
      it(`${s}, ${periods ? 'with' : 'without'} periods: the title, the period chips, the top three on a podium, their own place, then the rest, points rounded`, async () => {
        skin(s)
        renderChamps(champsApi({ periods }))
        const list = await screen.findByTestId('champions-list')
        const page = screen.getByTestId('champions-page')
        expect(page.classList.contains('v8-champs')).toBe(true)
        expect(screen.getByTestId('v8-champions-head')).toBeTruthy()
        expect(screen.getByRole('heading', { level: 1, name: 'Community Champions' }).classList.contains('v8-title')).toBe(true)
        expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy()
        const tabs = screen.getByRole('tablist', { name: 'Ranking period' })
        expect(within(tabs).getAllByRole('tab').map((t) => t.textContent)).toEqual(periods ? ['This week', 'This month', 'All time', 'My Clique'] : ['This week', 'This month', 'All time'])
        expect(within(tabs).getByRole('tab', { name: 'This week' }).getAttribute('aria-selected')).toBe('true')
        // In place order (what a screen reader hears): the podium, the member's own place, the rest counting on from four.
        const lists = within(list).getAllByRole('list')
        expect(lists).toHaveLength(2)
        expect((lists[1] as HTMLOListElement).start).toBe(4)
        const me = within(list).getByTestId('champions-me')
        expect(lists[0].compareDocumentPosition(me) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(me.compareDocumentPosition(lists[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(me.textContent).toContain('#5')
        const items = within(list).getAllByRole('listitem')
        expect(items.map((li) => li.dataset.place ?? null)).toEqual(['1', '2', '3', null, null])
        expect(items.slice(0, 3).every((li) => li.classList.contains('v8c-pod'))).toBe(true)
        expect(items.slice(3).every((li) => li.classList.contains('v8c-row') && !li.classList.contains('v8c-pod'))).toBe(true)
        expect(items.map((li) => li.textContent!.trim().match(/^\d+/)?.[0])).toEqual(['1', '2', '3', '4', '5'])
        const peds = within(list).getAllByTestId('v8-champions-pedestal')
        expect(peds.map((p) => p.textContent)).toEqual(['1', '2', '3'])
        for (const p of peds) expect(p.getAttribute('aria-hidden')).toBe('true')
        // Other members rounded and approximate; the member's own exact.
        const pts = within(list).getAllByTestId('champions-row-points')
        expect(pts.slice(0, 4).map((p) => p.querySelector('[aria-hidden]')!.textContent)).toEqual(['≈ 1,680 CP', '≈ 1,570 CP', '≈ 1,460 CP', '≈ 1,350 CP'])
        expect(pts[4].dataset.exact).toBe('true')
        expect(pts[4].querySelector('[aria-hidden]')!.textContent).toBe('1,234 CP')
        // The lede and the choice to appear, word for word.
        expect(page.textContent).toContain('Ranked by verified Connection Points earned this week. Recognition only, no prizes.')
        expect(screen.getByRole('switch', { name: 'Show me on the Splitpost leaderboard' })).toBeTruthy()
        fireEvent.click(within(tabs).getByRole('tab', { name: 'All time' }))
        await waitFor(() => expect(within(tabs).getByRole('tab', { name: 'All time' }).getAttribute('aria-selected')).toBe('true'))
        await waitFor(() => expect(page.textContent).toContain('since launch'))
      })

  it('fewer than three: the places present stand on the podium; one row stands alone', async () => {
    renderChamps(champsApi({ board: (sc) => ({ ...periodBoard(sc), me: null, rows: periodBoard(sc).rows.slice(0, 2) }) }))
    const list = await screen.findByTestId('champions-list')
    expect(within(list).getAllByRole('listitem').map((li) => li.dataset.place)).toEqual(['1', '2'])
  })

  it('empty, error and hidden states still show, in the v8 page', async () => {
    renderChamps(champsApi({ board: (sc) => ({ ...periodBoard(sc), showInChampions: false, me: null, rows: [] }) }))
    const empty = await screen.findByTestId('champions-empty')
    expect(empty.classList.contains('v8c-empty')).toBe(true)
    expect(screen.getByTestId('champions-me').textContent).toContain('You’re hidden from rankings')
    cleanup()
    renderChamps(champsApi({ fail: true }))
    expect(await screen.findByText('We couldn’t load the ranking. Please try again.')).toBeTruthy()
    expect(screen.getByTestId('champions-page').classList.contains('v8-champs')).toBe(true)
  })

  it('design_v3 off: today’s head, tabs and rows, no podium', async () => {
    renderChamps(champsApi({ v3: false }))
    const list = await screen.findByTestId('champions-list')
    expect(screen.getByTestId('champions-page').classList.contains('v8-champs')).toBe(false)
    expect(screen.queryByTestId('v8-champions-head')).toBeNull()
    expect(screen.getByRole('heading', { level: 1, name: 'Community Champions' }).className).toBe('font-display text-wordmark font-extrabold text-brand-900')
    expect(screen.getByRole('tablist', { name: 'Ranking period' }).className).toBe('flex gap-1 rounded-full bg-ink-100 p-1')
    expect(list.className).toBe('overflow-hidden rounded-card border border-card-edge bg-card')
    expect(within(list).queryAllByTestId('v8-champions-pedestal')).toHaveLength(0)
    expect(within(list).getAllByRole('listitem').some((li) => li.dataset.place)).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// v8.2: Community Champions as My Split's own view ("Your points" | "Champions"), design_v3 only, while
// community_champions is on and the board read exists. The same board, opt-in and privacy as /app/split/champions.

function splitChampsApi(o: { on?: boolean; read?: boolean; v3?: boolean; journey?: boolean; periods?: boolean; board?: (s: ChampionsScope) => ChampionsPeriodBoard; wording?: string | null } = {}) {
  const writes: string[] = []
  const api = splitApi({ communityChampions: o.on !== false, championsPeriods: o.periods !== false, designV3: o.v3 !== false, splitJourney: o.journey !== false, ...(o.periods === false ? { livePoints: false } : {}) })
  const extra: Record<string, unknown> = {
    champions: o.read === false ? undefined : async (p: ChampionsPeriod) => todayBoard(p),
    championsPeriod: async (sc: ChampionsScope) => (o.board ? o.board(sc) : periodBoard(sc)),
    championsOptIn: async () => ({ optInWording: '2026-12-25', myOptInWording: o.wording === undefined ? '2026-12-25' : o.wording, showInChampions: true }),
    setShowInChampions: async (show: boolean, wording?: string) => {
      writes.push(`show:${show}:${wording ?? ''}`)
      return show
    },
  }
  const wrapped = new Proxy(api as unknown as Record<string, unknown>, {
    get: (t, k: string) => (k in extra ? extra[k] : t[k]),
  }) as unknown as AppApi
  return { api: wrapped, writes }
}

describe('v8.2 My Split: Champions as its own view', () => {
  for (const s of SKINS)
    for (const journey of [false, true])
      it(`${s}, split_journey ${journey ? 'on' : 'off'}: "Your points" | "Champions" at the top; Champions opens the full board in place, no Back, no repeated entry card`, async () => {
        skin(s)
        const { api, writes } = splitChampsApi({ journey })
        renderSplit(api)
        const views = await screen.findByRole('tablist', { name: 'My Split' })
        expect(views.classList.contains('v8-seg')).toBe(true)
        const tabs = within(views).getAllByRole('tab')
        expect(tabs.map((t) => [t.textContent, t.getAttribute('aria-selected')])).toEqual([
          ['Your points', 'true'],
          ['Champions', 'false'],
        ])
        // The tablist sits before the page itself, which stays My Split's own (only the board's entry card is gone).
        expect(views.compareDocumentPosition(screen.getByTestId('split-v3')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(screen.getByTestId('split-view-points').hidden).toBe(false)
        await settle()
        expect(screen.queryByTestId('split-champions-entry')).toBeNull()
        expect(screen.queryByTestId('champions-page')).toBeNull()
        fireEvent.click(within(views).getByRole('tab', { name: 'Champions' }))
        await screen.findByTestId('champions-list')
        const page = screen.getByTestId('champions-page')
        expect(screen.getByTestId('split-view-points').hidden).toBe(true)
        expect(within(views).getByRole('tab', { name: 'Champions' }).getAttribute('aria-selected')).toBe('true')
        expect(screen.getByTestId('split-view-champions').contains(page)).toBe(true)
        // Outside .sp3-split-page (whose restyling is for My Split's own sections).
        expect(page.closest('.sp3-split-page')).toBeNull()
        expect(page.classList.contains('v8-champs')).toBe(true)
        expect(screen.getByTestId('v8-champions-head').dataset.embedded).toBe('true')
        expect(within(page).queryByRole('button', { name: 'Back' })).toBeNull()
        expect(within(page).getByRole('heading', { level: 1, name: 'Community Champions' })).toBeTruthy()
        const list = within(page).getByTestId('champions-list')
        expect(within(list).getAllByRole('listitem').map((li) => li.dataset.place ?? null)).toEqual(['1', '2', '3', null, null])
        // Other members rounded, the member's own exact (the board's own privacy).
        expect(within(list).getAllByTestId('champions-row-points')[0].querySelector('[aria-hidden]')!.textContent).toBe('≈ 1,680 CP')
        // The opt-in, word for word (the wording the server reports as current), and a choice is saved as on the board.
        expect(within(page).getByTestId('champions-show-detail').textContent).toBe(
          'Let other members see your display name, profile photo, main interest, ranking, approximate Connection Points and progress. Your private activity and Clique membership stay private. You can turn this off anytime.',
        )
        fireEvent.click(within(page).getByRole('switch', { name: 'Show me on the Splitpost leaderboard' }))
        await waitFor(() => expect(writes).toEqual(['show:false:']))
        // Back to the points: the same page, as it was.
        fireEvent.click(within(views).getByRole('tab', { name: 'Your points' }))
        await waitFor(() => expect(screen.queryByTestId('champions-page')).toBeNull())
        expect(screen.getByTestId('split-view-points').hidden).toBe(false)
      })

  it("member Production's switches (champions_periods and live_points off): today's board only, no movement, Rising, My Clique or categories", async () => {
    // The period read would answer with movement and a riser: with champions_periods off it must never be read.
    const board = (sc: ChampionsScope): ChampionsPeriodBoard => ({
      ...periodBoard(sc),
      me: { position: 5, points: 1234, movement: 3 },
      rows: periodBoard(sc).rows.map((r, i) => ({ ...r, movement: i === 1 ? 2 : i === 2 ? -1 : null, rising: i === 1 })),
      rising: [{ displayName: 'Benny L.', gained: 2 }],
    })
    for (const joined of [true, false]) {
      const { api } = splitChampsApi({ periods: false, journey: false, board })
      const today = api.champions!
      const wrapped = new Proxy(api as unknown as Record<string, unknown>, {
        get: (t, k: string) => (k === 'champions' ? async (p: ChampionsPeriod) => ({ ...(await today(p))!, ...(joined ? {} : { showInChampions: false, me: null, rows: [] }) }) : t[k]),
      }) as unknown as AppApi
      renderSplit(wrapped, '/app/split?view=champions')
      const page = await screen.findByTestId('champions-page')
      await waitFor(() => expect(within(page).queryByTestId(joined ? 'champions-list' : 'champions-empty')).toBeTruthy())
      expect(page.dataset.periods).toBeUndefined()
      expect(within(page).getAllByRole('tab').map((t) => t.textContent)).toEqual(['This week', 'This month', 'All time'])
      expect(within(page).queryByTestId('champions-categories')).toBeNull()
      expect(page.textContent).not.toMatch(/Rising|My Clique|Top Creators|Top Supporters/)
      expect(page.querySelectorAll('[data-testid*="movement"], .lucide-arrow-up, .lucide-arrow-down')).toHaveLength(0)
      if (!joined) expect(within(page).getByTestId('champions-empty').dataset.reason).toBe('join')
      cleanup()
      clearSessionCaches()
    }
  })

  it('?view=champions opens the board directly; arrow keys move between the views', async () => {
    const { api } = splitChampsApi()
    renderSplit(api, '/app/split?view=champions')
    expect(await screen.findByTestId('champions-page')).toBeTruthy()
    const champs = screen.getByRole('tab', { name: 'Champions' })
    fireEvent.keyDown(champs, { key: 'ArrowLeft' })
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Your points' }).getAttribute('aria-selected')).toBe('true'))
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Your points' }))
  })

  it('a member shown under the earlier wording is offered "Turn on again to show your photo", which records the current wording', async () => {
    const { api, writes } = splitChampsApi({ wording: null })
    renderSplit(api, '/app/split?view=champions')
    const again = await screen.findByTestId('champions-reoptin')
    expect(again.textContent).toBe('Turn on again to show your photo')
    fireEvent.click(again)
    await waitFor(() => expect(writes).toEqual(['show:true:2026-12-25']))
  })

  it('nobody has opted in yet: the empty board says how to join, and nothing else about other members', async () => {
    const { api } = splitChampsApi({ board: (sc) => ({ ...periodBoard(sc), showInChampions: false, me: null, rows: [], rising: [] }) })
    renderSplit(api, '/app/split?view=champions')
    const empty = await screen.findByTestId('champions-empty')
    expect(empty.dataset.reason).toBe('join')
    expect(empty.textContent).toContain('Your place is waiting')
    expect(empty.textContent).toContain('Turn on “Show me on the Splitpost leaderboard” below')
    expect(screen.queryByTestId('champions-list')).toBeNull()
  })

  for (const [name, o] of [
    ['community_champions off', { on: false }],
    ['the board read missing', { read: false }],
  ] as const)
    it(`${name}: no views, no board, nothing at all (even with ?view=champions)`, async () => {
      const { api } = splitChampsApi(o)
      renderSplit(api, '/app/split?view=champions')
      await screen.findByTestId('split-v3')
      await settle()
      expect(screen.queryByRole('tablist', { name: 'My Split' })).toBeNull()
      expect(screen.queryByTestId('champions-page')).toBeNull()
      expect(screen.queryByTestId('split-champions-entry')).toBeNull()
    })

  it('design_v3 off: no views; the classic My Split keeps its Community Champions entry card', async () => {
    const { api } = splitChampsApi({ v3: false, journey: false })
    renderSplit(api)
    expect(await screen.findByTestId('split-champions-entry')).toBeTruthy()
    expect(screen.queryByRole('tablist', { name: 'My Split' })).toBeNull()
    expect(screen.queryByTestId('split-v3')).toBeNull()
  })

  it('the views add no box of their own', () => {
    expect(css).toMatch(/\.sp3-split-view:not\(\[hidden\]\) \{\s*display: contents;/)
  })
})

// ---------------------------------------------------------------------------
// The stylesheet

/** Every selector in the file, @media blocks included. */
function selectors(source: string): string[] {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, '')
  const out: string[] = []
  const re = /([^{}]+)\{/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    const sel = m[1].trim()
    if (!sel || sel.startsWith('@')) continue
    out.push(...sel.split(/,(?![^(]*\))/).map((x) => x.trim()))
  }
  return out
}

describe('v8/split.css', () => {
  it('only matches while design_v3 is on: every selector starts with :root[data-design-v3]', () => {
    const all = selectors(css)
    expect(all.length).toBeGreaterThan(80)
    for (const sel of all) expect(sel.startsWith(':root[data-design-v3]'), sel).toBe(true)
  })

  it('both skins: the ways to earn, the podium, the chips and the member’s place have their dark values; reduced motion turns the press off', () => {
    for (const k of ['.sp3-earn-row', '.sp3-earn-tile', '.v8s-tile', '.sp3-earn-paused', '.v8c-me', '.v8c-switch', '.v8c-ped', '.v8c-av', ".v8c-periods > button[aria-selected='true']"])
      expect(selectors(css).some((x) => x.startsWith(":root[data-design-v3][data-theme='dark']") && x.includes(k)), k).toBe(true)
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*\.sp3-earn-row:active \{\s*transform: none;/)
  })

  // The colours the file pairs (foundation tokens, designV8.css; people's colours, person.ts), AA: 4.5:1 for text, 3:1 for
  // large text and icons.
  const NAVY = '#101A36'
  const WHITE = '#FFFFFF'
  const DARK_CARD = '#1C4680'
  const pairs: Array<[string, string, string, number]> = [
    ['card: white on cobalt', WHITE, '#2447A6', 4.5],
    ['ring: saffron on cobalt', '#FFC233', '#2447A6', 3],
    ['chip: navy on the quiet surface', NAVY, '#F3F4F8', 4.5],
    ['me: the place in cobalt', '#2447A6', '#E4EBFC', 4.5],
    ['me: the quiet line', '#4A5270', '#E4EBFC', 4.5],
    ['me: moved up', '#1F6B5D', '#E4EBFC', 4.5],
    ['dark me: white', WHITE, mixHex(DARK_CARD, '#5B8BFF', 0.26), 4.5],
    ['list points: cobalt on the quiet surface', '#2447A6', '#F3F4F8', 4.5],
    ['paused: navy on the saffron tint', NAVY, '#FFF3D1', 4.5],
    ['dark paused: white on the saffron tint over the ground', WHITE, mixHex('#123566', '#FFC233', 0.16), 4.5],
    ...PERSON_COLOURS.flatMap((c): Array<[string, string, string, number]> => [
      [`${c.name}: navy on its tint`, NAVY, c.tint, 4.5],
      [`${c.name}: its ink on its tint`, c.ink, c.tint, 4.5],
      [`dark ${c.name}: white on a way to earn`, WHITE, mixHex(DARK_CARD, c.ring, 0.26), 4.5],
      [`dark ${c.name}: white on the podium (large)`, WHITE, mixHex(DARK_CARD, c.ring, 0.34), 3],
      [`dark ${c.name}: white initials (large)`, WHITE, mixHex(DARK_CARD, c.ring, 0.4), 3],
    ]),
  ]
  for (const [name, fg, bg, min] of pairs)
    it(`contrast: ${name}`, () => {
      expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(min)
    })
})
