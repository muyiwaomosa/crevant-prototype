// @vitest-environment jsdom
// SP-PRODUCT-007G (Porcelain, design_v2): the My Split snapshot. The milestone and a thin bar, one next action only when
// exactly calculable, and today's points per Clique member by the points day's zone; no balance repeated under the
// header; new member, empty Clique, no new posts, goal reached and paused. With design_v2 off, My Split is unchanged.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { AppApi, ConnectionProgress, EarningRules, Features, PointsEntry, Relationship, UnseenCreator } from './api'
import { toMyQualification } from './api'
import type { PointsActivityEntry, PointsBalance } from './api/loyalty'
import { AppApiProvider } from './AppApiContext'
import { ConnectionProvider } from './connection'
import { MySplitPage } from './split'
import { clearSessionCaches } from './sessionCaches'
import { resetRevisedEngineForTests } from './revisedEngine'
import { progress } from '../test/splitJourneySample'

// 17:00 UTC is noon in Toronto, the points day's zone in these tests.
const NOW = new Date('2026-12-18T17:00:00Z')
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})
afterEach(() => {
  cleanup()
  clearSessionCaches()
  resetRevisedEngineForTests()
  vi.useRealTimers()
})

const BASE: Features = { ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true, designV2: true, splitJourney: true }

const RULES = (over: Partial<NonNullable<EarningRules['loyalty']>> = {}): EarningRules => ({
  rewardsPaused: false,
  cliqueLoyalty: true,
  loyalty: {
    version: 'l1',
    basePoints: 4,
    timeZone: 'America/Toronto',
    periodicBonusIntro: null,
    periodicBonusBoosted: null,
    memberBonusBudget: null,
    bonusPeriodDays: 7,
    consistencyPeriodDays: 7,
    consistencyShare: 0.5,
    consistencyMinLatestPosts: 2,
    newContentWindowHours: 72,
    requirePostAfterCliqueJoin: true,
    maxEarningCreators: 25,
    replacementCooldownHours: null,
    reviewHoldDays: null,
    ...over,
  },
  reading: null,
  referralPoints: 10,
  contentAdSplit: { creatorPct: 40, poolPct: 20, splitpostPct: 40 },
})

const rel = (id: string, username: string, displayName: string, inMyClique = true): Relationship =>
  ({ id, username, displayName, followedAt: '2026-11-01T00:00:00Z', inMyClique, cliqueAddedAt: '2026-11-01T00:00:00Z', activeSupporter: false, muted: false, supportChoice: null, latestPostAt: null }) as unknown as Relationship
const CLIQUE = [rel('u1', 'maya', 'Maya James'), rel('u2', 'jordan', 'Jordan Lee'), rel('u3', 'ava', 'Ava Park'), rel('u9', 'fol', 'Only Followed', false)]
const unseen = (id: string, username: string, displayName: string, n: number): UnseenCreator => ({ id, username, displayName, inMyClique: true, unseenCount: n, latestUnseenAt: '2026-12-18T15:00:00Z' })

let seq = 0
const act = (over: Partial<PointsActivityEntry>): PointsActivityEntry => ({
  source: 'clique_loyalty',
  id: ++seq,
  at: '2026-12-18T15:00:00Z',
  award: seq,
  component: 'base',
  kind: 'award',
  state: 'issued',
  points: 4,
  post: `p${seq}`,
  creator: 'u1',
  creatorUsername: 'maya',
  ruleVersion: 'l1',
  fundingClass: 'simulated',
  financialEligibility: 'none',
  countsInBalance: true,
  explanationKey: 'earned_base_points',
  explanation: 'You earned Connection Points for this post.',
  triggeredByPost: null,
  ...over,
})
const balance = (b: number, pending = 0): PointsBalance => ({ balance: b, pending, redeemable: false, lifetime: null, periodEligible: null, simulatedEarningsCents: null, supporterQualificationRetired: false, sources: [] })

type Opts = {
  features?: Partial<Features>
  p?: ConnectionProgress | null
  rules?: EarningRules | null
  balance?: PointsBalance | null
  activity?: PointsActivityEntry[]
  history?: PointsEntry[]
  relationships?: Relationship[] | null
  unseen?: UnseenCreator[]
  zone?: string | null
  qualification?: unknown
}

function fakeApi(o: Opts = {}) {
  const features = { ...BASE, ...o.features } as Features
  const spies = {
    connectionProgress: vi.fn(async () => (o.p === undefined ? progress() : o.p) as ConnectionProgress),
    relationships: vi.fn(async () => (o.relationships === undefined ? CLIQUE : o.relationships)),
    unseenCreators: vi.fn(async () => o.unseen ?? []),
    boostOverview: vi.fn(async () => (o.zone === null ? null : ({ timeZone: o.zone ?? 'America/Toronto' } as never))),
  }
  const base: Partial<AppApi> = {
    livePointsInstalled: async () => true, // these databases have the engine
    features: async () => features,
    pointsSchedule: async () => [{ action: 'qualified_referral', label: 'Qualified referral', general: 10, clique: null, dailyLimit: null }],
    myPointsHistory: async () => o.history ?? [],
    myPoints: async () => ({ recognized: 1200, redeemablePending: 0, redeemableApproved: 0, settled: 0, simulatedPointValueCents: 0, simulatedValueCents: 0 }),
    earningRules: async () => (o.rules === undefined ? null : o.rules),
    loyaltySummary: async () => null,
    pointsBalance: async () => o.balance ?? null,
    pointsActivity: async () => o.activity ?? [],
    myQualification: async () => (o.qualification ? toMyQualification(o.qualification) : null),
    ...spies,
  }
  const api = new Proxy(base, { get: (t, k: string) => (k in t ? t[k as keyof AppApi] : k === 'then' ? undefined : async () => null) }) as AppApi
  return { api, ...spies }
}

function renderAt(api: AppApi) {
  return render(
    <MemoryRouter initialEntries={['/app/split']}>
      <AppApiProvider api={api}>
        <ConnectionProvider>
          <Routes>
            <Route path="/app/split" element={<MySplitPage />} />
          </Routes>
        </ConnectionProvider>
      </AppApiProvider>
    </MemoryRouter>,
  )
}

/** Today's engine: Clique loyalty on, live_points off, the server's base and no weekly bonus. */
const TODAY: Opts = { features: { cliqueLoyalty: true }, rules: RULES(), balance: balance(900, 8) }

describe('007G snapshot on the journey (design_v2 and split_journey on)', () => {
  it('leads the page in place of the ring hero: the milestone, a thin bar, labels; the balance is not repeated under the header', async () => {
    const f = fakeApi(TODAY)
    renderAt(f.api)
    const snap = await screen.findByTestId('split-snapshot')
    expect(snap.id).toBe('connection')
    expect(screen.queryByTestId('split-journey-hero')).toBeNull()
    expect(screen.queryByTestId('split-ring')).toBeNull()
    expect(within(snap).queryByTestId('split-snapshot-balance')).toBeNull()
    expect(screen.queryByTestId('split-journey-balance')).toBeNull()
    // 900 confirmed: Contributor (500) toward Influencer (2,500).
    await waitFor(() => expect(within(snap).getByTestId('split-snapshot-target').getAttribute('data-value')).toBe('2500'))
    const bar = within(snap).getByRole('progressbar', { name: 'Progress to Influencer' })
    expect(bar.getAttribute('aria-valuenow')).toBe('20')
    expect(bar.getAttribute('aria-valuetext')).toBe('900 Connection Points. 1,600 to Influencer, 20% of the way.')
    expect(within(snap).getByTestId('split-journey-goal').textContent).toContain('1,600 CP to Influencer')
    expect(within(snap).getByTestId('split-snapshot-labels').textContent).toContain('Simulated points. No cash value.')
    expect(within(snap).getByTestId('split-snapshot-pending').textContent).toBe(' 8 CP pending, not counted yet.')
    // History, guide, referrals and levels stay below.
    expect(screen.getByTestId('split-journey-activity')).toBeTruthy()
    expect(screen.getByTestId('split-journey-referrals')).toBeTruthy()
    expect(screen.getByTestId('split-journey-levels')).toBeTruthy()
    expect(snap.textContent).not.toMatch(/\$|CA\$|USD|cents/)
  })

  it('one next action, exactly calculated under today’s engine: views to the milestone at the server’s base, with the creators who posted', async () => {
    const f = fakeApi({ ...TODAY, unseen: [unseen('u1', 'maya', 'Maya James', 2), unseen('u3', 'ava', 'Ava Park', 1)] })
    renderAt(f.api)
    const action = await screen.findByTestId('split-snapshot-action')
    expect(action.getAttribute('data-kind')).toBe('views')
    expect(action.getAttribute('data-views')).toBe('400')
    expect(within(action).getByText('400 more qualified views')).toBeTruthy()
    expect(within(action).getByTestId('split-snapshot-action-detail').textContent).toBe('4 CP each · 1,600 CP total')
    expect(within(action).getByTestId('split-snapshot-fresh').textContent).toBe('MJMayaAPAva')
    expect(within(action).getByTestId('split-snapshot-action-link').getAttribute('href')).toBe('/app')
  })

  it('no next action under a weekly bonus, the revised multipliers or live_points; no new posts: says so', async () => {
    renderAt(fakeApi({ ...TODAY, rules: RULES({ periodicBonusIntro: 10, periodicBonusBoosted: 20 }) }).api)
    await screen.findByTestId('split-snapshot-target')
    await new Promise((r) => setTimeout(r, 30))
    expect(screen.queryByTestId('split-snapshot-action')).toBeNull()
    cleanup()
    renderAt(fakeApi({ ...TODAY, features: { cliqueLoyalty: true, livePoints: true } }).api)
    await screen.findByTestId('split-snapshot')
    await new Promise((r) => setTimeout(r, 30))
    expect(screen.queryByTestId('split-snapshot-action')).toBeNull()
    cleanup()
    renderAt(fakeApi({ ...TODAY, unseen: [] }).api)
    const action = await screen.findByTestId('split-snapshot-action')
    expect(within(action).getByTestId('split-snapshot-no-posts')).toBeTruthy()
    expect(within(action).queryByTestId('split-snapshot-action-link')).toBeNull()
  })

  it('today’s breakdown per Clique member from the server’s entries of the points day (Toronto), pending marked, others left out', async () => {
    const activity = [
      act({ creator: 'u1', creatorUsername: 'maya' }),
      act({ creator: 'u1', creatorUsername: 'maya' }),
      act({ creator: 'u2', creatorUsername: 'jordan' }),
      act({ creator: 'u2', creatorUsername: 'jordan', state: 'pending_review', countsInBalance: false }),
      act({ creator: 'u3', creatorUsername: 'ava', state: 'rejected', countsInBalance: false }),
      act({ creator: 'u9', creatorUsername: 'fol' }), // followed, not in the Clique
      act({ creator: 'u3', creatorUsername: 'ava', at: '2026-12-18T04:30:00Z' }), // 23:30 yesterday in Toronto
    ]
    renderAt(fakeApi({ ...TODAY, activity }).api)
    const today = await screen.findByTestId('split-snapshot-today')
    await waitFor(() => expect(within(today).getAllByTestId('split-snapshot-today-row')).toHaveLength(2))
    const rows = within(today).getAllByTestId('split-snapshot-today-row')
    expect(rows.map((r) => [r.getAttribute('data-member'), r.getAttribute('data-confirmed'), r.getAttribute('data-pending')])).toEqual([
      ['maya', '8', '0'],
      ['jordan', '4', '4'],
    ])
    expect(rows[0].textContent).toContain('2 posts')
    expect(rows[0].textContent).toContain('+8 CP')
    expect(within(rows[1]).getByTestId('split-snapshot-today-pending').textContent).toBe('+4 pending')
    expect(within(today).getByTestId('split-snapshot-day').textContent).toContain('Toronto time')
    expect(within(today).getByTestId('split-snapshot-history').getAttribute('href')).toBe('/app/split#activity')
  })

  it('states: an empty Clique (build it first), a new member (welcome), nothing yet today', async () => {
    renderAt(fakeApi({ ...TODAY, relationships: [rel('u9', 'fol', 'Only Followed', false)], balance: balance(0) }).api)
    const action = await screen.findByTestId('split-snapshot-action')
    expect(action.getAttribute('data-kind')).toBe('clique')
    expect(within(action).getByRole('link', { name: /Build your Clique/ }).getAttribute('href')).toBe('/app/clique')
    expect(await screen.findByTestId('split-snapshot-today-empty-clique')).toBeTruthy()
    expect(await screen.findByTestId('split-snapshot-new')).toBeTruthy()
    cleanup()
    renderAt(fakeApi(TODAY).api)
    expect(await screen.findByTestId('split-snapshot-today-empty')).toBeTruthy()
    expect(screen.queryByTestId('split-snapshot-new')).toBeNull()
  })

  it('goal reached: qualification at the server’s threshold, full bar, no next action', async () => {
    const reached = {
      threshold: 500, provisional: true, points: 520, points_milli: 520000, remaining: 0, progress: 1, reached_at: '2026-12-17T10:00:00Z',
      window: { days: 60, start: '2026-12-01', end: '2027-01-30', days_left: 42, points: 520, within_window_only: false },
      active_days: { have: 8, need: 8, in_days: 30 }, account_age_days: 18, checks: { points: true }, qualified: true, in_force: true, redeemable: false, valuation: 'none',
    }
    renderAt(fakeApi({ features: { livePoints: true }, qualification: reached }).api)
    const snap = await screen.findByTestId('split-snapshot')
    await waitFor(() => expect(snap.getAttribute('data-goal')).toBe('qualify'))
    expect(within(snap).getByText('Goal reached')).toBeTruthy()
    expect(within(snap).getByTestId('split-snapshot-bar').getAttribute('data-pct')).toBe('100')
    expect(within(snap).getByTestId('split-journey-goal').textContent).toContain('You’ve reached the 500 needed to qualify.')
    expect(within(snap).queryByTestId('split-snapshot-action')).toBeNull()
  })

  it('paused: says so, no bar and no next action', async () => {
    renderAt(fakeApi({ ...TODAY, features: { cliqueLoyalty: true, rewards: false } }).api)
    const snap = await screen.findByTestId('split-snapshot')
    await waitFor(() => expect(snap.getAttribute('data-paused')).toBe('true'))
    expect(within(snap).getByTestId('split-snapshot-paused')).toBeTruthy()
    expect(within(snap).queryByTestId('split-snapshot-bar')).toBeNull()
    expect(within(snap).queryByTestId('split-snapshot-action')).toBeNull()
  })

  it('refreshes the points when the page opens (on return), beyond the provider’s own first read', async () => {
    const f = fakeApi(TODAY)
    renderAt(f.api)
    await screen.findByTestId('split-snapshot')
    await waitFor(() => expect(f.connectionProgress.mock.calls.length).toBeGreaterThanOrEqual(2))
  })
})

describe('007G snapshot on the classic page and without design_v2', () => {
  it('classic My Split (split_journey off) with design_v2: the snapshot on top, the page below, the history’s creators by username, the rules’ zone', async () => {
    const history: PointsEntry[] = [
      { id: 3, action: 'meaningful_comment', points: 5, redeemable: false, status: 'recognized', createdAt: '2026-12-18T16:00:00Z', creator: { username: 'ava', displayName: 'Ava Park' }, postId: 'p3' },
      { id: 2, action: 'save', points: 2, redeemable: false, status: 'pending_review', createdAt: '2026-12-18T15:00:00Z', creator: { username: 'ava', displayName: 'Ava Park' }, postId: 'p4' },
      { id: 1, action: 'save', points: 2, redeemable: false, status: 'recognized', createdAt: '2026-12-17T15:00:00Z', creator: { username: 'maya', displayName: 'Maya James' }, postId: 'p1' },
    ]
    const f = fakeApi({ features: { splitJourney: false }, history })
    renderAt(f.api)
    const snap = await screen.findByTestId('split-snapshot')
    expect(snap.id).toBe('')
    expect(screen.queryByTestId('split-journey')).toBeNull()
    // The earlier per-action schedule: no "N more" is guessed.
    await screen.findByTestId('split-snapshot-target')
    expect(screen.queryByTestId('split-snapshot-action')).toBeNull()
    await waitFor(() => expect(within(snap).getAllByTestId('split-snapshot-today-row')).toHaveLength(1))
    const row = within(snap).getByTestId('split-snapshot-today-row')
    expect([row.getAttribute('data-member'), row.getAttribute('data-confirmed'), row.getAttribute('data-pending')]).toEqual(['ava', '5', '2'])
    expect(f.boostOverview).toHaveBeenCalled()
  })

  it('no points day zone from the server: no breakdown, never a guessed day', async () => {
    renderAt(fakeApi({ features: { splitJourney: false }, zone: null }).api)
    await screen.findByTestId('split-snapshot-target')
    await new Promise((r) => setTimeout(r, 30))
    expect(screen.queryByTestId('split-snapshot-today')).toBeNull()
  })

  it('design_v2 off: My Split is unchanged (the ring hero; no snapshot, no extra reads)', async () => {
    const f = fakeApi({ features: { designV2: false } })
    renderAt(f.api)
    expect(await screen.findByTestId('split-journey-hero')).toBeTruthy()
    await new Promise((r) => setTimeout(r, 30))
    expect(screen.queryByTestId('split-snapshot')).toBeNull()
    expect(f.unseenCreators).not.toHaveBeenCalled()
    expect(f.boostOverview).not.toHaveBeenCalled()
    cleanup()
    const c = fakeApi({ features: { designV2: false, splitJourney: false } })
    renderAt(c.api)
    await screen.findByTestId('split-subtitle')
    await new Promise((r) => setTimeout(r, 30))
    expect(screen.queryByTestId('split-snapshot')).toBeNull()
  })
})
