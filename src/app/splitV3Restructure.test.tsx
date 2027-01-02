// @vitest-environment jsdom
// My Split restructure (design_v3, founder concept v6, Dec 24): the title, the ring with "+N this week", "How you earn" as
// compact rows whose full cards open in a sheet, one quiet line of the existing disclaimer, and every other section in
// one "More" group, each row opening its exact existing content in place. Nothing reworded, every gate the page's own;
// with design_v3 off My Split is exactly as before.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { AppApi, ConnectionProgress, Features, MyConnections, MyQualification, PointsBySource, PointsEntry } from './api'
import { toMyConnections, toMyQualification } from './api'
import { AppApiProvider } from './AppApiContext'
import { ConnectionProvider } from './connection'
import { MEMBER_PROMISE } from './guideCopy'
import { resetRevisedEngineForTests } from './revisedEngine'
import { MySplitPage } from './split'
import { clearSessionCaches } from './sessionCaches'
import { weekPill, weekSummary } from './designV3Split'
import { progress } from '../test/splitJourneySample'

afterEach(() => {
  cleanup()
  clearSessionCaches()
  resetRevisedEngineForTests()
})

const css = readFileSync(join(__dirname, 'designV3.css'), 'utf8')
const BASE: Features = { ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true }
const V3: Partial<Features> = { splitJourney: true, designV2: true, designV3: true }

const TIERS = [
  { tier: 1, name: 'New connection', start_months: 1, multiplier: 1 },
  { tier: 2, name: 'Growing', start_months: 2, multiplier: 1.5 },
  { tier: 3, name: 'Connected', start_months: 4, multiplier: 2 },
  { tier: 4, name: 'Loyal', start_months: 8, multiplier: 2.5 },
  { tier: 5, name: 'Deep connection', start_months: 12, multiplier: 3.75 },
]
const rel = (over: Record<string, unknown> = {}) => ({
  creator_id: 'c-jordan',
  username: 'jordan',
  display_name: 'Jordan Lee',
  name: 'Jordan Lee',
  tier: 4,
  multiplier: 2.5,
  multiplier_milli: 2500,
  active_months: 8,
  credited_months: 7,
  earn_per_engagement: 2.5,
  period: { started_at: '2026-12-01T00:00:00Z', ends_at: '2026-12-31T00:00:00Z', active_days: 2, days_needed: 3 },
  next: { name: 'Deep connection', multiplier: 3.75, months_to_next: 4 },
  ...over,
})
const connections = (inForce: boolean): MyConnections =>
  toMyConnections({
    in_force: inForce,
    period_basis: 'rolling_30_days',
    period_days: 30,
    active_day_minimum: 3,
    base_points: 1,
    tiers: TIERS,
    relationships: [rel(), rel({ creator_id: 'c-sam', username: 'sam', display_name: 'Sam Okafor', name: 'Sam Okafor', tier: 1, multiplier: 1, multiplier_milli: 1000, next: { name: 'Growing', multiplier: 1.5, months_to_next: 1 } })],
    redeemable: false,
  })!
const qualification = (over: Record<string, unknown> = {}): MyQualification =>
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
    ...over,
  })!
const SOURCES: PointsBySource = {
  total: 140,
  audience: 120,
  creator: 20,
  other: 0,
  sources: [
    { key: 'clique_views', label: null, side: 'audience', points: 120 },
    { key: 'reaction_author_share', label: 'Your reactions (50/50 Split)', side: 'creator', points: 20 },
  ],
}

const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()
const entry = (id: number, points: number, h: number, status = 'confirmed'): PointsEntry => ({
  id,
  action: 'clique_view',
  points,
  redeemable: false,
  status,
  createdAt: hoursAgo(h),
  creator: { username: 'jordan', displayName: 'Jordan Lee' },
  postId: null,
})

type Opts = { features?: Partial<Features>; history?: PointsEntry[]; connections?: MyConnections | null; qualification?: MyQualification | null; sources?: PointsBySource | null }

function fakeApi(o: Opts = {}): AppApi {
  const features = { ...BASE, ...V3, ...o.features } as Features
  const base: Partial<AppApi> = {
    livePointsInstalled: async () => true, // these databases have the engine
    features: async () => features,
    connectionProgress: async () => progress() as ConnectionProgress,
    pointsSchedule: async () => [{ action: 'qualified_referral', label: 'Qualified referral', general: 10, clique: null, dailyLimit: null }],
    myPointsHistory: async () => o.history ?? [],
    myPoints: async () => ({ recognized: 1200, redeemablePending: 0, redeemableApproved: 0, settled: 0, simulatedPointValueCents: 0, simulatedValueCents: 0 }),
    earningRules: async () => null,
    loyaltySummary: async () => null,
    pointsBalance: async () => null,
    pointsActivity: async () => [],
    myPointsBySource: async () => o.sources ?? null,
    myAchievements: async () => null,
    relationships: async () => [],
    unseenCreators: async () => [],
    boostOverview: (async () => ({ timeZone: 'America/Toronto' })) as never,
    myConnections: vi.fn(async () => (o.connections === undefined ? null : o.connections)),
    myQualification: vi.fn(async () => (o.qualification === undefined ? null : o.qualification)),
  }
  return new Proxy(base, { get: (t, k: string) => (k in t ? t[k as keyof AppApi] : k === 'then' ? undefined : async () => null) }) as AppApi
}

function renderAt(api: AppApi, path = '/app/split') {
  return render(
    <MemoryRouter initialEntries={[path]}>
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
const settle = () => act(() => new Promise((r) => setTimeout(r, 30)))
const inForce = () => fakeApi({ features: { livePoints: true }, connections: connections(true), qualification: qualification(), sources: SOURCES, history: [entry(1, 5, 2), entry(2, 3, 30), entry(3, 7, 24 * 10), entry(4, 4, 5, 'pending_review')] })
const moreKeys = () => screen.getAllByTestId('v3-split-more-item').filter((li) => !li.hidden).map((li) => li.dataset.key)
const moreRow = (key: string) => screen.getAllByTestId('v3-split-more-row').find((b) => b.dataset.key === key)!
const morePanel = (key: string) => screen.getAllByTestId('v3-split-more-panel').find((p) => p.dataset.key === key)!

describe('My Split restructure (design_v3): the top', () => {
  it('the title and one line, the ring (no tick) with the balance and Connection Points, Simulated, and +N this week from the member’s own points', async () => {
    renderAt(inForce())
    const hero = await screen.findByTestId('v3-split-hero')
    expect(screen.getByRole('heading', { level: 1, name: 'My Split' })).toBeTruthy()
    expect(screen.getByTestId('v3-split-subtitle').textContent).toBe('Points for showing up for your Clique.')
    expect(within(hero).getByTestId('v3-split-ring-svg')).toBeTruthy()
    expect(hero.querySelector('.lucide-check, [data-lucide="check"]')).toBeNull()
    expect(within(hero).getByRole('heading', { level: 2 }).textContent).toBe('Connection Points')
    expect(within(hero).getByTestId('v3-split-simulated').textContent).toBe('Simulated')
    // The week: the two confirmed entries in the last seven days (5 + 3); the pending one and the older one are not counted.
    await waitFor(() => expect(within(hero).getByTestId('v3-split-week-pill').textContent).toBe('+8 this week'))
    expect(hero.textContent).not.toMatch(/\$|cash|earn|guarantee|payout|paid/i)
    // The shell header shows the balance: the page's title does not repeat it.
    expect(screen.getByTestId('v3-split-head').textContent).not.toMatch(/CP|\d/)
  })

  it('the pill says This week: 0 with nothing this week, and is never invented without the member’s entries', () => {
    expect(weekPill(weekSummary([]))).toBe('This week: 0')
    expect(weekPill(null)).toBeNull()
    expect(weekPill({ confirmed: 1240.5, pending: 0, days: 1, creators: 1 })).toBe('+1,240.5 this week')
  })
})

describe('My Split restructure (design_v3): How you earn', () => {
  it('one compact row per earn card, gated as today; each opens its full card in a sheet, word for word, and focus returns to the row', async () => {
    renderAt(inForce())
    const earn = await screen.findByTestId('v3-split-earn')
    expect(within(earn).getByRole('heading', { level: 2, name: 'How you earn' })).toBeTruthy()
    const rows = await within(earn).findAllByTestId('v3-split-earn-row')
    expect(rows.map((r) => r.dataset.card)).toEqual(['connect', 'engage', 'stay', 'create', 'invite'])
    // Today's long cards are not on the page any more.
    expect(screen.queryByTestId('split-earn-more')).toBeNull()
    const expected: Record<string, string> = {
      engage: 'Earn 1 CP for each qualified engagement with a new post from your Clique, multiplied by your connection with that creator.',
      invite: 'Earn 10 CP per qualified referral, once, when your friend qualifies.',
    }
    for (const row of rows) {
      expect(row.tagName).toBe('BUTTON')
      expect(row.getAttribute('aria-haspopup')).toBe('dialog')
      const name = row.querySelector('.sp3-earn-row-title')!.textContent!
      const line = row.querySelector('.sp3-earn-line')!.textContent!
      row.focus()
      fireEvent.click(row)
      const sheet = await screen.findByTestId('v3-split-earn-sheet')
      expect(sheet.getAttribute('aria-label')).toBe(name.split(' · ')[0])
      const card = within(sheet).getByTestId('split-earn-card')
      expect(card.dataset.card).toBe(row.dataset.card)
      // The row's line is the card's own words; the sheet holds them in full, with the card's action.
      expect(within(card).getByTestId('split-earn-detail').textContent).toBe(line)
      if (expected[row.dataset.card!]) expect(line).toBe(expected[row.dataset.card!])
      expect(within(card).getByTestId('split-earn-action').getAttribute('href')).toMatch(/^\/app/)
      fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }))
      await waitFor(() => expect(screen.queryByTestId('v3-split-earn-sheet')).toBeNull())
      expect(document.activeElement).toBe(row)
    }
    const stay = rows.find((r) => r.dataset.card === 'stay')!
    fireEvent.click(stay)
    const sheet = await screen.findByTestId('v3-split-earn-sheet')
    expect(within(sheet).getByTestId('split-earn-value').textContent).toBe('up to 3.75x')
    expect(within(sheet).getByTestId('split-earn-detail').textContent).toContain('Next: Sam Okafor reaches 1.5x in 1 more active month.')
  })

  it('the existing disclaimer, verbatim, small and muted under the rows', async () => {
    renderAt(inForce())
    const line = await screen.findByTestId('v3-split-disclaimer')
    await waitFor(() => expect(within(line).getByTestId('split-next-zero')).toBeTruthy())
    expect(within(line).getByTestId('split-next-zero').textContent).toBe('Likes, comments, saves, reposts, scrolling, autoplay, previews and repeat engagement with the same post don’t earn points.')
    expect(within(line).getByTestId('v3-split-disclaimer-simulated').textContent).toBe('Simulated points. No cash value.')
    expect(css).toMatch(/\.sp3-split-disclaimer \{[^}]*font: 400 13px/)
    expect(css).toMatch(/\.sp3-split-disclaimer \{[^}]*color: var\(--sp3-ink2\)/)
  })

  it('Rules opens How points work in More (the rules and, in force, the promise word for word)', async () => {
    renderAt(inForce())
    const rules = await screen.findByTestId('v3-split-rules')
    expect(rules.textContent).toBe('Rules')
    await screen.findByTestId('split-connections')
    expect(moreRow('how-points-work').getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(rules)
    await waitFor(() => expect(moreRow('how-points-work').getAttribute('aria-expanded')).toBe('true'))
    expect(morePanel('how-points-work').hidden).toBe(false)
    const panel = morePanel('how-points-work')
    expect(within(panel).getByTestId('split-revised-rules')).toBeTruthy()
    expect(within(panel).getByTestId('split-promise').textContent).toBe(MEMBER_PROMISE)
    await waitFor(() => expect(document.activeElement).toBe(moreRow('how-points-work')))
  })
})

describe('My Split restructure (design_v3): More', () => {
  it('one row per section shown today, each opening its exact content in place', async () => {
    renderAt(inForce())
    await screen.findByTestId('split-connections')
    await screen.findByTestId('split-journey-sources')
    await settle()
    expect(moreKeys()).toEqual(['connection', 'today', 'week', 'connections', 'levels', 'sources', 'creators', 'activity', 'referrals', 'how-points-work'])
    const content: Record<string, string> = {
      connection: 'split-snapshot',
      today: 'split-snapshot-today',
      week: 'v3-split-week',
      connections: 'split-connections',
      levels: 'split-journey-levels',
      sources: 'split-journey-sources',
      creators: 'split-by-creator',
      activity: 'split-journey-activity',
      referrals: 'split-referrals-section',
      'how-points-work': 'split-journey-how',
    }
    for (const key of moreKeys()) {
      const row = moreRow(key!)
      const panel = morePanel(key!)
      expect(row.getAttribute('aria-controls')).toBe(panel.id)
      expect(row.getAttribute('aria-expanded')).toBe('false')
      expect(panel.hidden).toBe(true)
      expect(within(panel).getByTestId(content[key!])).toBeTruthy()
      fireEvent.click(row)
      expect(row.getAttribute('aria-expanded')).toBe('true')
      expect(panel.hidden).toBe(false)
      // Opening one closes the one before.
      expect(screen.getAllByTestId('v3-split-more-row').filter((b) => b.getAttribute('aria-expanded') === 'true')).toEqual([row])
      fireEvent.click(row)
      expect(panel.hidden).toBe(true)
      expect(document.activeElement === row || document.body.contains(row)).toBe(true)
    }
    // Each row: its name and one short status from the page's own figures.
    expect(moreRow('connection').textContent).toBe('Qualifying120.5 of 500 to qualify')
    expect(moreRow('connections').textContent).toBe('Your Clique2 connections')
    expect(moreRow('levels').textContent).toMatch(/^Your journey.+, next .+$/)
    expect(moreRow('week').textContent).toBe('This week2 active days · 0 creators')
    // The milestone keeps its words: the qualifying line, the provisional threshold's label and the simulated line.
    const snap = within(morePanel('connection')).getByTestId('split-snapshot')
    expect(within(snap).getByTestId('split-snapshot-labels').textContent).toContain('Simulated points. No cash value.')
  })

  it('a link to a section inside More (History, #connections, #referrals) opens its row', async () => {
    renderAt(inForce(), '/app/split#referrals')
    await screen.findByTestId('split-connections')
    await waitFor(() => expect(moreRow('referrals').getAttribute('aria-expanded')).toBe('true'))
    expect(morePanel('referrals').hidden).toBe(false)
  })

  it('a section that draws nothing has no row (no achievements, no sources, Champions off)', async () => {
    renderAt(fakeApi({ features: { livePoints: true }, connections: connections(true), qualification: qualification(), sources: null }))
    await screen.findByTestId('split-connections')
    await settle()
    expect(moreKeys()).not.toContain('sources')
    expect(moreKeys()).not.toContain('achievements')
    expect(moreKeys()).not.toContain('alongside')
  })
})

describe('My Split restructure (design_v3): gates and accessibility', () => {
  it('live_points off: no multipliers, no 50/50, no promise and no revised wording anywhere, the rows included', async () => {
    renderAt(fakeApi({ connections: connections(true), qualification: qualification(), sources: SOURCES }))
    await screen.findByTestId('split-connections')
    await screen.findByTestId('split-journey-sources')
    await settle()
    const journey = screen.getByTestId('split-journey')
    expect(journey.getAttribute('data-revised')).toBe('off')
    expect(screen.queryByTestId('split-promise')).toBeNull()
    expect(screen.queryAllByTestId('split-connection-multiplier')).toHaveLength(0)
    expect(journey.textContent).not.toMatch(/50\/50|50 \/ 50/)
    expect(journey.textContent).not.toMatch(/creators? earns?|reaction (authors?|creators?) earns?|you earn creator|earn points too|Create content\./i)
    expect(journey.textContent).not.toMatch(/\d(\.\d+)?x\b|multiplies/)
    // The non-earning line is live_points' own: not shown with it off, as today.
    expect(screen.queryByTestId('split-next-zero')).toBeNull()
    expect(screen.getByTestId('v3-split-disclaimer-simulated').textContent).toBe('Simulated points. No cash value.')
  })

  it('paused: the rows give way to today’s paused line', async () => {
    renderAt(fakeApi({ features: { livePoints: true, rewards: false }, connections: connections(true), qualification: qualification() }))
    const paused = await screen.findByTestId('split-next-paused')
    expect(paused.textContent).toBe('Earning is paused right now. Points you already have are never touched by a pause.')
    expect(within(screen.getByTestId('v3-split-earn')).queryAllByTestId('v3-split-earn-row')).toHaveLength(0)
    expect(screen.queryByTestId('split-next-zero')).toBeNull()
  })

  it('rows are named buttons, 44px or more, with a visible focus ring; the muted words are AA on the card and the ground', async () => {
    renderAt(inForce())
    await screen.findAllByTestId('v3-split-earn-row')
    for (const b of [...screen.getAllByTestId('v3-split-earn-row'), ...screen.getAllByTestId('v3-split-more-row'), screen.getByTestId('v3-split-rules')]) {
      expect(b.tagName).toBe('BUTTON')
      expect(b.textContent!.trim().length).toBeGreaterThan(0)
    }
    const rule = (sel: string) => {
      const i = css.indexOf(`${sel} {`)
      expect(i, sel).toBeGreaterThan(-1)
      return css.slice(i, css.indexOf('}', i))
    }
    expect(rule('.sp3-earn-row,\n.sp3-more-row')).toMatch(/min-height: (4[4-9]|[5-9]\d)px/)
    expect(rule('.sp3-more-row')).toMatch(/min-height: (4[4-9]|[5-9]\d)px/)
    const look = readFileSync(join(process.cwd(), 'src/app/v8/split.css'), 'utf8')
    expect(look).toMatch(/\.sp3-earn-rules \{[^}]*min-height: 44px;[^}]*color: var\(--v8-link\)/)
    expect(look).toMatch(/:is\(\.sp3-earn-list \.sp3-earn-row, \.sp3-earn-rules\):focus-visible \{[^}]*outline: 2px solid/)
    expect(look).toMatch(/\.sp3-more-row:focus-visible \{[^}]*outline: 2px solid/)
    // Words take the AA tokens (tested for contrast in designV3.test.tsx): ink on the card, ink2 for the lines.
    expect(rule('.sp3-more-status')).toMatch(/color: var\(--sp3-ink2\)/)
    // The ring's track is quiet (no tick, no apricot).
    expect(css.slice(css.indexOf('My Split restructure'))).not.toMatch(/apricot|#f5a|#e8a/i)
  })
})

describe('My Split restructure: design_v3 off is exactly as before', () => {
  it('no title line, no ring, no rows, no More group; Earn more points and the folds as today', async () => {
    renderAt(fakeApi({ features: { designV3: false, livePoints: true }, connections: connections(true), qualification: qualification() }))
    await screen.findByTestId('split-earn-more')
    for (const id of ['v3-split-head', 'v3-split-hero', 'v3-split-earn', 'v3-split-more', 'v3-split-disclaimer']) expect(screen.queryByTestId(id), id).toBeNull()
    expect(screen.getByTestId('split-subtitle').textContent).toBe('The stronger your connections, the more you earn.')
    expect(screen.getByTestId('split-journey-more')).toBeTruthy()
    expect(screen.getByTestId('split-snapshot')).toBeTruthy()
  })
})
