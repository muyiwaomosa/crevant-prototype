// @vitest-environment jsdom
// SP-PRODUCT-005 005D: the My Split journey (split_journey) and the Champions periods (champions_periods). With either
// switch off, My Split and the Champions board are exactly today's (and the new reads are never made).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import type { AppApi, ChampionsBoard, ChampionsPeriodBoard, ChampionsScope, ConnectionProgress, Features, MyMilestone, PointsBySource } from './api'
import type { LoyaltySummary, PointsBalance } from './api/loyalty'
import { AppApiProvider } from './AppApiContext'
import { ChampionsPage, pointsText } from './champions'
import { ConnectionProvider } from './connection'
import { MySplitPage } from './split'
import { clearSessionCaches } from './sessionCaches'
import { progress } from '../test/splitJourneySample'

afterEach(() => {
  cleanup()
  clearSessionCaches()
  vi.unstubAllGlobals()
})

const BASE: Features = { ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true }

type Opts = {
  features?: Partial<Features>
  p?: ConnectionProgress | null
  balance?: PointsBalance | null
  summary?: LoyaltySummary | null
  sources?: PointsBySource | null
  achievements?: MyMilestone[] | null
  period?: (scope: ChampionsScope) => ChampionsPeriodBoard | null
  today?: (period: 'week' | 'month' | 'all') => ChampionsBoard | null
}

function fakeApi(o: Opts = {}) {
  const features = { ...BASE, ...o.features } as Features
  const spies = {
    myPointsBySource: vi.fn(async () => o.sources ?? null),
    myAchievements: vi.fn(async () => o.achievements ?? null),
    championsPeriod: vi.fn(async (scope: ChampionsScope) => (o.period ? o.period(scope) : null)),
    champions: vi.fn(async (period: 'week' | 'month' | 'all') => (o.today ? o.today(period) : { period, showInChampions: false, me: null, rows: [] })),
  }
  const base: Partial<AppApi> = {
    features: async () => features,
    connectionProgress: async () => (o.p === undefined ? progress() : o.p) as ConnectionProgress,
    pointsSchedule: async () => [{ action: 'qualified_referral', label: 'Qualified referral', general: 10, clique: null, dailyLimit: null }],
    myPointsHistory: async () => [
      { id: 1, action: 'clique_view', points: 4, redeemable: false, status: 'recognized', createdAt: '2026-12-17T10:00:00Z', creator: { username: 'ana', displayName: 'Ana Ruiz' }, postId: 'p1' },
    ],
    myPoints: async () => ({ recognized: 1200, redeemablePending: 0, redeemableApproved: 0, settled: 0, simulatedPointValueCents: 0, simulatedValueCents: 0 }),
    earningRules: async () => null,
    loyaltySummary: async () => o.summary ?? null,
    pointsBalance: async () => o.balance ?? null,
    pointsActivity: async () => [],
    setShowInChampions: async (show: boolean) => show,
    ...spies,
  }
  const api = new Proxy(base, {
    // Everything else My Split reads answers nothing (an older server), like a database without those functions.
    get: (t, k: string) => (k in t ? t[k as keyof AppApi] : k === 'then' ? undefined : async () => null),
  }) as AppApi
  return { api, ...spies }
}

function Where() {
  const l = useLocation()
  return <span data-testid="where">{l.pathname + l.hash}</span>
}

function renderAt(api: AppApi, path = '/app/split') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppApiProvider api={api}>
        <ConnectionProvider>
          <Routes>
            <Route path="/app/split" element={<MySplitPage />} />
            <Route path="/app/split/champions" element={<ChampionsPage />} />
            <Route path="*" element={<p>elsewhere</p>} />
          </Routes>
          <Where />
        </ConnectionProvider>
      </AppApiProvider>
    </MemoryRouter>,
  )
}

const settle = () => new Promise((r) => setTimeout(r, 30))

describe('005D switch off: My Split exactly as today', () => {
  it('shows today’s My Split and never makes the journey’s reads', async () => {
    const f = fakeApi({ features: { communityChampions: true, championsPeriods: true } })
    renderAt(f.api)
    expect(await screen.findByTestId('split-progression', {}, { timeout: 3000 }).catch(() => screen.findByTestId('split-basic'))).toBeTruthy()
    expect(screen.getByTestId('split-subtitle').textContent).toBe("Your points, how close you are to qualifying, and what you've earned.")
    expect(screen.getByTestId('split-boost')).toBeTruthy()
    expect(await screen.findByTestId('split-champions-entry')).toBeTruthy()
    await settle()
    expect(screen.queryByTestId('split-journey')).toBeNull()
    expect(screen.queryByTestId('split-ring')).toBeNull()
    expect(screen.queryByTestId('split-alongside')).toBeNull()
    expect(f.myPointsBySource).not.toHaveBeenCalled()
    expect(f.myAchievements).not.toHaveBeenCalled()
    expect(f.championsPeriod).not.toHaveBeenCalled()
  })
})

describe('005D switch on: the My Split journey', () => {
  it('answers where am I: the ring with its text equivalent, the balance and the level, from Member to Champion', async () => {
    const f = fakeApi({ features: { splitJourney: true } })
    renderAt(f.api)
    const hero = await screen.findByTestId('split-journey-hero')
    // SP-PRODUCT-005 UI corrections: the central message; the points are marked simulated; a bar shows how far to go.
    expect(screen.getByTestId('split-subtitle').textContent).toBe('The stronger your connections, the more you earn.')
    expect(within(hero).getByTestId('split-simulated').textContent).toBe('Simulated points. No cash value.')
    expect(within(hero).getByTestId('split-journey-simulated-chip').textContent).toBe('Simulated')
    const bar = within(hero).getByRole('progressbar', { name: 'Progress to Influencer' })
    expect(bar.getAttribute('aria-valuenow')).toBe('35')
    expect(bar.getAttribute('aria-valuetext')).toBe('1,200 Connection Points. 1,300 to Influencer, 35% of the way.')
    expect(within(hero).getByTestId('split-journey-balance').getAttribute('data-value')).toBe('1200')
    expect(within(hero).getByTestId('split-journey-level').textContent).toBe('Contributor')
    // Consolidation not applied and no one-currency economy: the ring measures the next level.
    const ring = within(hero).getByTestId('split-ring')
    expect(ring.getAttribute('aria-hidden')).toBe('true')
    expect(ring.getAttribute('data-pct')).toBe('35')
    expect(within(hero).getByTestId('split-journey-goal').textContent).toContain('1,300 CP to Influencer')
    expect(within(hero).getByTestId('split-ring-text').textContent!.trim()).toBe('1,200 Connection Points. 1,300 to Influencer, 35% of the way.')
    expect(within(hero).getByTestId('split-journey-today').textContent).toBe('+8 today')
    const levels = screen.getByTestId('split-journey-levels')
    expect(within(levels).getAllByTestId('split-level').map((l) => `${l.textContent}|${l.getAttribute('data-state')}`)).toEqual([
      'Member (reached)|reached',
      'Connector (reached)|reached',
      'Contributor (your level)|current',
      'Influencer (from 2,500 CP)|ahead',
      'Ambassador (from 10,000 CP)|ahead',
      'Champion (from 25,000 CP)|ahead',
    ])
    expect(within(levels).getByTestId('split-levels-next').textContent).toBe('Next: Influencer · 1,300 CP to go')
    expect(within(levels).getByRole('progressbar', { name: 'Progress to Influencer' }).getAttribute('aria-valuenow')).toBe('35')
    // No money anywhere on the journey.
    expect(screen.getByTestId('split-journey').textContent).not.toMatch(/\$|CA\$|USD/)
    // No tabs.
    expect(screen.queryByRole('tablist')).toBeNull()
  })

  it('with live_points on and no threshold from the server: no numeric goal, no progress bar, never an invented 500 or 2,500', async () => {
    const f = fakeApi({ features: { splitJourney: true, livePoints: true } })
    renderAt(f.api)
    const hero = await screen.findByTestId('split-journey-hero')
    expect(within(hero).getByTestId('split-journey-goal-pending').textContent).toBe('Your goal will appear here.')
    expect(within(hero).getByTestId('split-ring').getAttribute('data-pct')).toBe('0')
    expect(within(hero).getByTestId('split-ring-pct').textContent).toBe('')
    expect(within(hero).queryByRole('progressbar')).toBeNull()
    expect(within(hero).queryByTestId('split-journey-provisional')).toBeNull()
    expect(within(hero).getByTestId('split-journey-goal').textContent).not.toMatch(/\b(500|2,500)\b|to qualify/)
    expect(within(hero).getByTestId('split-ring-text').textContent).toContain('1,200 Connection Points. Your goal will appear here.')
  })

  it('with live_points on: qualification at the server’s threshold and the progression, reaction and creator steps', async () => {
    const f = fakeApi({ features: { splitJourney: true, livePoints: true }, p: progress({ qualificationTarget: 3000 }) })
    renderAt(f.api)
    const hero = await screen.findByTestId('split-journey-hero')
    expect(within(hero).getByTestId('split-ring').getAttribute('data-pct')).toBe('40')
    expect(within(hero).getByTestId('split-journey-goal').textContent).toContain('1,800 CP to qualify (1,200 of 3,000)')
    expect(within(hero).getByTestId('split-journey-provisional').textContent).toBe('The 3,000 threshold is provisional during the pilot.')
    const next = screen.getByTestId('split-earn-more')
    const actions = within(next).getAllByTestId('split-earn-card')
    expect(actions.map((a) => a.getAttribute('data-card'))).toEqual(['connect', 'engage', 'stay', 'create', 'invite'])
    // One primary call to action.
    expect(actions.filter((a) => a.getAttribute('data-primary') === 'true')).toHaveLength(1)
    expect(actions[1].textContent).toContain('Each qualified view of a new post from your Clique earns 4 CP.')
    expect(actions[2].textContent).toContain('rises to 6, 8, 10 and 15 CP')
    expect(actions[3].textContent).toContain('You earn creator points when members give your new posts qualified views.')
    expect(actions[4].textContent).toContain('Earn 10 CP per qualified referral, once, when your friend qualifies.')
    expect(within(hero).getByRole('progressbar', { name: 'Progress toward qualifying' }).getAttribute('aria-valuenow')).toBe('40')
    expect(within(next).getByTestId('split-next-zero').textContent).toContain('Likes, comments, saves, reposts')
    fireEvent.click(screen.getByText('How points work'))
    expect(screen.getByTestId('split-live-rules').textContent).toContain('10 CP once')
    expect(screen.queryByTestId('split-earn')).toBeNull()
  })

  it('with today’s Clique loyalty: the one balance, views of Clique posts, the closest Boost and referrals; nothing for creators', async () => {
    const f = fakeApi({
      features: { splitJourney: true, cliqueLoyalty: true, rewardsConsolidated: true },
      balance: { balance: 640, pending: 6, redeemable: false, lifetime: 700, periodEligible: 100, simulatedEarningsCents: 123, supporterQualificationRetired: true, sources: [] } as PointsBalance,
      summary: {
        points: { available: 640, pending: 6, base: 600, bonus: 40 },
        rewardsPaused: false,
        earningStatus: 'earning',
        earningStatusExplanation: '',
        earningStatusReviewBy: null,
        configVersion: 'l1',
        configApproved: true,
        basePoints: 4,
        creators: [
          { creator: 'a', username: 'ana', displayName: 'Ana Ruiz', earning: true, slotReason: null, nextSlotAt: null, bonusRemaining: null, progress: { status: 'building', thisPeriod: { enjoyed: 1, needed: 3 } } },
        ],
      } as unknown as LoyaltySummary,
    })
    renderAt(f.api)
    const hero = await screen.findByTestId('split-journey-hero')
    await waitFor(() => expect(within(hero).getByTestId('split-journey-balance').getAttribute('data-value')).toBe('700'))
    // Consolidated, live_points off: supporter qualification is retired, so the ring measures the next level.
    expect(within(hero).getByTestId('split-journey-goal').textContent).toContain('1,800 CP to Influencer')
    expect(within(hero).getByTestId('split-journey-pending').textContent).toContain('6 more points are being checked')
    // The simulated earnings stay off the journey: never money.
    expect(screen.getByTestId('split-journey').textContent).not.toContain('$1.23')
    // Today's rules: views of Clique posts, the closest Boost, referrals; no Create card (creators earn nothing today).
    await waitFor(() =>
      expect(within(screen.getByTestId('split-earn-more')).getAllByTestId('split-earn-card').map((a) => a.getAttribute('data-card'))).toEqual(['connect', 'engage', 'stay', 'invite']),
    )
    const [, engage, stay, invite] = within(screen.getByTestId('split-earn-more')).getAllByTestId('split-earn-card')
    expect(engage.textContent).toContain('4 CP for each new post from your Clique you give a qualified view.')
    expect(stay.textContent).toContain('Boost with Ana Ruiz: 2 more of their new posts this week.')
    expect(invite.textContent).toContain('Earn 10 CP per qualified referral.')
    expect(screen.getByTestId('split-earn-more').textContent).not.toMatch(/\d(\.\d+)?x\b|multiplier|creator points|Create/)
  })

  it('shows points by source (audience and creator) and achievements only when the server has them', async () => {
    const off = fakeApi({ features: { splitJourney: true } })
    renderAt(off.api)
    await screen.findByTestId('split-journey-hero')
    await settle()
    expect(off.myPointsBySource).toHaveBeenCalled()
    expect(off.myAchievements).toHaveBeenCalled()
    expect(screen.queryByTestId('split-journey-sources')).toBeNull()
    expect(screen.queryByTestId('split-journey-achievements')).toBeNull()
    cleanup()
    const on = fakeApi({
      features: { splitJourney: true },
      sources: {
        total: 200,
        audience: 120,
        creator: 70,
        other: 10,
        sources: [
          { key: 'clique_views', label: null, side: 'audience', points: 120 },
          { key: 'reaction_attribution', label: null, side: 'creator', points: 70 },
          { key: 'qualified_referral', label: null, side: 'other', points: 10 },
        ],
      },
      achievements: [
        { key: 'l2', title: 'Connector', kind: 'level', achievedAt: '2026-12-10T10:00:00Z', points: 100 },
        { key: 'q', title: 'Qualified', kind: 'qualification', achievedAt: null, points: 2500 },
      ],
    })
    renderAt(on.api)
    const sources = await screen.findByTestId('split-journey-sources')
    // SP-PRODUCT-005I revised hard rule: with live_points off no label says 50/50 (the reaction source is named plainly).
    expect(within(sources).getAllByTestId('split-sources-group').map((g) => `${g.getAttribute('data-group')}:${g.firstElementChild!.textContent}`)).toEqual([
      'supporter:Your Clique engagement120 CP',
      'reactions:Reactions70 CP',
      'referral:Referrals10 CP',
    ])
    expect(within(sources).getByTestId('split-sources-confirmed').textContent).toBe('200 CP confirmed')
    expect(sources.textContent).not.toMatch(/50\/50/)
    expect(within(sources).getByTestId('split-sources-sides').textContent).toBe('As audience120 CPAs creator70 CPOther10 CP')
    const ach = await screen.findByTestId('split-journey-achievements')
    expect(within(ach).getAllByTestId('split-achievement').map((a) => a.getAttribute('data-reached'))).toEqual(['true', 'false'])
    expect(ach.textContent).toContain('Next: Qualified · 2,500 CP')
  })

  it('shows the connection progression by creator', async () => {
    renderAt(fakeApi({ features: { splitJourney: true } }).api)
    const creators = await screen.findByTestId('split-journey-creators')
    expect(await within(creators).findByTestId('split-by-creator-table')).toBeTruthy()
    expect(within(creators).getByText('Ana Ruiz')).toBeTruthy()
  })

  it('the referral step opens Invite friends on the same page', async () => {
    renderAt(fakeApi({ features: { splitJourney: true } }).api)
    await screen.findByTestId('split-journey-hero')
    const referral = await screen.findByText('Invite a friend')
    fireEvent.click(referral)
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/app/split#referrals'))
    await waitFor(() => expect((screen.getByTestId('split-journey-referrals') as HTMLDetailsElement).open).toBe(true))
  })

  it('says nothing to earn while rewards are paused', async () => {
    renderAt(fakeApi({ features: { splitJourney: true, rewards: false } }).api)
    expect(await screen.findByTestId('split-next-paused')).toBeTruthy()
    expect(screen.queryByTestId('split-earn-more')).toBeNull()
  })

  it('respects reduced motion: the ring is drawn at once', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }))
    renderAt(fakeApi({ features: { splitJourney: true } }).api)
    const ring = await screen.findByTestId('split-ring')
    const arc = ring.querySelectorAll('circle')[1]
    const c = Number(arc.getAttribute('stroke-dasharray'))
    expect(Number(arc.getAttribute('stroke-dashoffset'))).toBeCloseTo(c * 0.65, 3)
  })
})

describe('005D: who is progressing alongside me', () => {
  const PERIOD = (scope: ChampionsScope): ChampionsPeriodBoard => ({
    scope,
    showInChampions: true,
    me: { position: 3, points: 36, movement: 2 },
    rows: [
      { position: 1, displayName: 'Adaeze N.', points: 212, movement: 4, rising: true },
      { position: 2, displayName: 'Marcus H.', points: 188, movement: -1, rising: false },
      { position: 3, displayName: 'You Me', points: 36, movement: 2, rising: false },
    ],
    rising: [{ displayName: 'Adaeze N.', gained: 4 }],
  })

  it('on My Split: this week’s place, movement, the top three and the rising members, with one link to the board', async () => {
    const f = fakeApi({ features: { splitJourney: true, communityChampions: true, championsPeriods: true }, period: PERIOD })
    renderAt(f.api)
    const card = await screen.findByTestId('split-alongside')
    expect(within(card).getByTestId('split-alongside-me').textContent).toContain('You’re #3 with 36 verified points')
    expect(within(card).getByTestId('split-alongside-movement').textContent).toBe('2Up 2 places since last week')
    expect(within(card).getByTestId('split-alongside-rising').textContent).toBe('Rising: Adaeze N. (up 4)')
    expect(within(card).getByTestId('split-alongside-link').getAttribute('href')).toBe('/app/split/champions')
    expect(f.championsPeriod).toHaveBeenCalledWith('week')
  })

  it('nothing while Community Champions is off', async () => {
    const f = fakeApi({ features: { splitJourney: true }, period: PERIOD })
    renderAt(f.api)
    await screen.findByTestId('split-journey-hero')
    await settle()
    expect(screen.queryByTestId('split-alongside')).toBeNull()
    expect(f.championsPeriod).not.toHaveBeenCalled()
    expect(f.champions).not.toHaveBeenCalled()
  })
})

describe('005D: the Champions board periods', () => {
  const board = (scope: ChampionsScope): ChampionsPeriodBoard => ({
    scope,
    showInChampions: true,
    me: { position: 2, points: 70, movement: scope === 'week' ? 1 : -2 },
    rows: [
      { position: 1, displayName: 'Adaeze N.', points: 80, movement: 3, rising: true },
      { position: 2, displayName: 'You Me', points: 70, movement: scope === 'week' ? 1 : -2, rising: false },
    ],
    rising: [{ displayName: 'Adaeze N.', gained: 3 }],
  })

  it('Weekly by default, then Monthly, All-time and My Clique, with the member’s movement and the rising members', async () => {
    const f = fakeApi({ features: { communityChampions: true, championsPeriods: true }, period: board })
    renderAt(f.api, '/app/split/champions')
    const page = await screen.findByTestId('champions-page')
    expect(page.getAttribute('data-periods')).toBe('true')
    await waitFor(() => expect(within(screen.getByTestId('champions-periods')).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Weekly', 'Monthly', 'All-time', 'My Clique']))
    expect(screen.getByRole('tab', { name: 'Weekly' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByTestId('champions-me-movement').textContent).toBe('1Up 1 place since last week')
    expect(screen.getByTestId('champions-rising').textContent).toBe('Rising this week: Adaeze N. (up 3)')
    expect(within(screen.getByTestId('champions-list')).getByTestId('champions-row-rising').textContent).toBe('Rising')
    fireEvent.click(screen.getByRole('tab', { name: 'Monthly' }))
    await waitFor(() => expect(screen.getByTestId('champions-me-movement').textContent).toBe('2Down 2 places since last month'))
    fireEvent.click(screen.getByRole('tab', { name: 'My Clique' }))
    await waitFor(() => expect(f.championsPeriod).toHaveBeenLastCalledWith('clique'))
    expect(screen.getByText(/earned in your Clique this week\. Recognition only, no prizes\./)).toBeTruthy()
    // Arrow keys move between the views.
    fireEvent.keyDown(screen.getByTestId('champions-periods'), { key: 'ArrowRight' })
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Weekly' }).getAttribute('aria-selected')).toBe('true'))
    // Still opt-in and prize-free.
    expect(screen.getByRole('switch', { name: 'Show me on the Splitpost leaderboard' }).getAttribute('aria-checked')).toBe('true')
    expect(page.textContent).not.toMatch(/\$|prize money|reward/i)
  })

  it('founder-approved copy (Dec 18): My Clique is the creators in your own Clique only, and the switch says what others see', async () => {
    const f = fakeApi({ features: { communityChampions: true, championsPeriods: true }, period: board })
    renderAt(f.api, '/app/split/champions')
    await screen.findByTestId('champions-me-movement')
    expect(screen.getByTestId('champions-show-detail').textContent).toBe(
      'Let other members see your display name, ranking, approximate Connection Points and progress. Your private activity and Clique membership stay private. You can turn this off anytime.',
    )
    fireEvent.click(screen.getByTestId('champions-how-toggle'))
    const how = screen.getByTestId('champions-how').textContent ?? ''
    expect(how).toContain('My Clique ranks you with the creators in your own Clique only, and only those who chose to appear.')
    expect(how).not.toMatch(/members who share them/)
  })

  it('with champions_periods off the switch shows the same founder-approved copy, and no My Clique line', async () => {
    const f = fakeApi({ features: { communityChampions: true }, period: board })
    renderAt(f.api, '/app/split/champions')
    await screen.findByTestId('champions-me')
    expect(screen.getByRole('switch', { name: 'Show me on the Splitpost leaderboard' })).toBeTruthy()
    expect(screen.getByTestId('champions-show-detail').textContent).toBe(
      'Let other members see your display name, ranking, approximate Connection Points and progress. Your private activity and Clique membership stay private. You can turn this off anytime.',
    )
    fireEvent.click(screen.getByTestId('champions-how-toggle'))
    expect(screen.getByTestId('champions-how').textContent).not.toMatch(/My Clique/)
  })

  it('falls back to today’s board where app_champions_period is missing, without My Clique', async () => {
    const f = fakeApi({
      features: { communityChampions: true, championsPeriods: true },
      period: () => null,
      today: (period) => ({ period, showInChampions: false, me: null, rows: [{ position: 1, displayName: 'Adaeze N.', points: 80 }] }),
    })
    renderAt(f.api, '/app/split/champions')
    expect(await screen.findByText('Adaeze N.')).toBeTruthy()
    expect(within(screen.getByTestId('champions-periods')).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Weekly', 'Monthly', 'All-time'])
    expect(f.champions).toHaveBeenCalledWith('week')
    expect(screen.queryByTestId('champions-me-movement')).toBeNull()
    expect(screen.getByTestId('champions-me').textContent).toContain('You’re hidden from rankings')
  })

  it('with champions_periods off: today’s board, and app_champions_period is never read', async () => {
    const f = fakeApi({ features: { communityChampions: true }, period: board })
    renderAt(f.api, '/app/split/champions')
    const page = await screen.findByTestId('champions-page')
    await screen.findByTestId('champions-me')
    expect(page.getAttribute('data-periods')).toBeNull()
    expect(within(screen.getByTestId('champions-periods')).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Weekly', 'Monthly', 'All-time'])
    expect(f.championsPeriod).not.toHaveBeenCalled()
    expect(f.champions).toHaveBeenCalledWith('week')
  })
})

describe('005D founder decisions (Dec 18): approximate points and the empty states', () => {
  const rounded = (scope: ChampionsScope): ChampionsPeriodBoard => ({
    scope,
    showInChampions: true,
    me: { position: 2, points: 1237, movement: null },
    rows: [
      { position: 1, displayName: 'Adaeze N.', points: 1240, movement: null, rising: false },
      { position: 2, displayName: 'You Me', points: 1237, movement: null, rising: false },
      { position: 3, displayName: 'Marcus H.', points: 1230, movement: null, rising: false },
      { position: 4, displayName: 'Priya S.', points: 0, movement: null, rising: false },
    ],
    rising: [],
  })
  const empty =
    (show: boolean) =>
    (scope: ChampionsScope): ChampionsPeriodBoard => ({ scope, showInChampions: show, me: null, rows: [], rising: [] })

  it('words the points: exact, approximate and under 10', () => {
    expect(pointsText(1237, true)).toEqual({ visible: '1,237 CP', spoken: '1,237 Connection Points' })
    expect(pointsText(1230, false)).toEqual({ visible: '≈ 1,230 CP', spoken: 'about 1,230 Connection Points' })
    expect(pointsText(0, false)).toEqual({ visible: 'Under 10 CP', spoken: 'under 10 Connection Points' })
  })

  it('other members’ points show as approximate, the member’s own row exact, with words for screen readers', async () => {
    const f = fakeApi({ features: { communityChampions: true, championsPeriods: true }, period: rounded })
    renderAt(f.api, '/app/split/champions')
    const list = await screen.findByTestId('champions-list')
    const points = within(list).getAllByTestId('champions-row-points')
    expect(points.map((p) => [p.textContent, p.getAttribute('data-exact')])).toEqual([
      ['≈ 1,240 CPabout 1,240 Connection Points', 'false'],
      ['1,237 CP1,237 Connection Points', 'true'],
      ['≈ 1,230 CPabout 1,230 Connection Points', 'false'],
      ['Under 10 CPunder 10 Connection Points', 'false'],
    ])
    // The visible part is hidden from screen readers, which hear the words instead.
    expect(points[0].querySelector('[aria-hidden="true"]')?.textContent).toBe('≈ 1,240 CP')
    expect(points[0].querySelector('.sr-only')?.textContent).toBe('about 1,240 Connection Points')
    expect(list.textContent).not.toMatch(/≈ 0/)
    expect(screen.getByTestId('champions-me').textContent).toContain('1,237 verified points this week')
    fireEvent.click(screen.getByTestId('champions-how-toggle'))
    expect(screen.getByTestId('champions-how').textContent).toContain(
      'Other members’ points are shown rounded to the nearest 10 (≈). Your own are exact. Places always use the exact points.',
    )
  })

  it('a member who has not joined sees no own row marked exact, and the top three on My Split read as approximate', async () => {
    const f = fakeApi({
      features: { splitJourney: true, communityChampions: true, championsPeriods: true },
      period: (scope) => ({ ...rounded(scope), showInChampions: false, me: null }),
    })
    renderAt(f.api)
    const top = await screen.findByTestId('split-alongside-top')
    expect(within(top).getAllByTestId('champions-row-points').map((p) => p.getAttribute('data-exact'))).toEqual(['false', 'false', 'false'])
    expect(top.textContent).toContain('≈ 1,240 CP')
    expect(top.textContent).toContain('≈ 1,237 CP')
  })

  it('empty board, not joined: explains how to take part, never why others are missing', async () => {
    const f = fakeApi({ features: { communityChampions: true, championsPeriods: true }, period: empty(false) })
    renderAt(f.api, '/app/split/champions')
    const e = await screen.findByTestId('champions-empty')
    expect(e.getAttribute('data-reason')).toBe('join')
    expect(e.textContent).toBe(
      'Your place is waiting' +
        // Referral points count on no board (founder decision Dec 18, 2026; 20270130100000), so the invitation to take part
        // no longer suggests inviting friends.
        'Turn on “Show me on the Splitpost leaderboard” below, then earn Connection Points by viewing posts from your Clique and sharing posts worth a view. The board fills in as members join.',
    )
    expect(screen.queryByTestId('champions-list')).toBeNull()
    expect(screen.getByRole('switch', { name: 'Show me on the Splitpost leaderboard' }).getAttribute('aria-checked')).toBe('false')
  })

  it('empty board, joined: not enough members yet; and My Clique explains its own minimum', async () => {
    const f = fakeApi({ features: { communityChampions: true, championsPeriods: true }, period: empty(true) })
    renderAt(f.api, '/app/split/champions')
    const e = await screen.findByTestId('champions-empty')
    expect(e.getAttribute('data-reason')).toBe('few')
    expect(e.textContent).toBe('The board is warming upYou’re in. The ranking this week shows once enough members have joined. Keep earning Connection Points to start near the top.')
    fireEvent.click(screen.getByRole('tab', { name: 'My Clique' }))
    await waitFor(() => expect(screen.getByTestId('champions-empty').getAttribute('data-reason')).toBe('clique'))
    expect(screen.getByTestId('champions-empty').textContent).toBe(
      'Your Clique board is on its way' +
        'My Clique ranks you with the creators in your own Clique who chose to appear. It shows once enough of them have joined. Keep earning Connection Points in the meantime.',
    )
    expect(screen.getByTestId('champions-empty').textContent).not.toMatch(/blocked|hidden|privacy|accepted/i)
  })

  it('today’s board (champions_periods off) words the points the same way', async () => {
    const f = fakeApi({
      features: { communityChampions: true },
      today: (period) => ({
        period,
        showInChampions: true,
        me: { position: 2, points: 36 },
        rows: [
          { position: 1, displayName: 'Adaeze N.', points: 210 },
          { position: 2, displayName: 'You Me', points: 36 },
          { position: 3, displayName: 'Marcus H.', points: 0 },
        ],
      }),
    })
    renderAt(f.api, '/app/split/champions')
    const list = await screen.findByTestId('champions-list')
    expect(within(list).getAllByTestId('champions-row-points').map((p) => p.textContent)).toEqual([
      '≈ 210 CPabout 210 Connection Points',
      '36 CP36 Connection Points',
      'Under 10 CPunder 10 Connection Points',
    ])
  })

  it('today’s board (champions_periods off) has the same empty state', async () => {
    const f = fakeApi({ features: { communityChampions: true }, today: (period) => ({ period, showInChampions: false, me: null, rows: [] }) })
    renderAt(f.api, '/app/split/champions')
    const e = await screen.findByTestId('champions-empty')
    expect(e.getAttribute('data-reason')).toBe('join')
  })
})
