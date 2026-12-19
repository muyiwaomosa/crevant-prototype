// @vitest-environment jsdom
// SP-PRODUCT-005I revised (20270130000000): the member UI of the revised Connection Points engine inside the
// split_journey My Split: "Your connections" (the My Split relationship display), the founder's member promise,
// qualification toward the server's threshold as progress only, the supporter and creator sides of the points, and
// the in_force on/off wording. Hard rules: never money; while live_points is off nothing implies a 50/50 split or that
// creators or reaction authors earn; where app_my_connections or app_my_qualification is missing or answers null
// (member Production), My Split is exactly the journey it is today.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { AppApi, ConnectionProgress, Features, MyConnections, MyQualification, PointsBySource } from './api'
import { toMyConnections, toMyQualification } from './api'
import { AppApiProvider } from './AppApiContext'
import { ConnectionProvider } from './connection'
import { MEMBER_PROMISE } from './guideCopy'
import { resetRevisedEngineForTests } from './revisedEngine'
import { MySplitPage } from './split'
import { clearSessionCaches } from './sessionCaches'
import { progress } from '../test/splitJourneySample'

afterEach(() => {
  cleanup()
  clearSessionCaches()
  resetRevisedEngineForTests()
})

const BASE: Features = { ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true }

const TIERS = [
  { tier: 1, name: 'New connection', start_months: 1, multiplier: 1 },
  { tier: 2, name: 'Growing', start_months: 2, multiplier: 1.5 },
  { tier: 3, name: 'Connected', start_months: 4, multiplier: 2 },
  { tier: 4, name: 'Loyal', start_months: 8, multiplier: 2.5 },
  { tier: 5, name: 'Deep connection', start_months: 12, multiplier: 3.75 },
]

function rel(over: Record<string, unknown> = {}) {
  return {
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
  }
}

/** app_my_connections' answer, parsed exactly as the app parses the server's JSON. */
function connections(inForce: boolean, relationships: Array<Record<string, unknown>> = [
  rel(),
  rel({ creator_id: 'c-ana', username: 'ana', display_name: 'Ana Ruiz', name: 'Ana Ruiz', tier: 5, multiplier: 3.75, multiplier_milli: 3750, active_months: 14, credited_months: 13, earn_per_engagement: 3.75, period: { started_at: null, ends_at: null, active_days: 3, days_needed: 3 }, next: null }),
  rel({ creator_id: 'c-sam', username: 'sam', display_name: 'Sam Okafor', name: 'Sam Okafor', tier: 1, multiplier: 1, multiplier_milli: 1000, active_months: 1, credited_months: 0, earn_per_engagement: 1, period: { started_at: null, ends_at: null, active_days: 0, days_needed: 3 }, next: { name: 'Growing', multiplier: 1.5, months_to_next: 1 } }),
]): MyConnections {
  return toMyConnections({ in_force: inForce, period_basis: 'rolling_30_days', period_days: 30, active_day_minimum: 3, base_points: 1, tiers: TIERS, relationships, redeemable: false })!
}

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
    checks: { points: false, account_age: false, active_days: false, verified: true, policies: true, good_standing: true, integrity: true },
    qualified: false,
    in_force: true,
    redeemable: false,
    valuation: 'none',
    ...over,
  })!
}

const REVISED_SOURCES: PointsBySource = {
  total: 160.5,
  audience: 100.5,
  creator: 50,
  other: 10,
  sources: [
    { key: 'supporter', label: 'Supporting creators', side: 'audience', points: 100.5 },
    { key: 'creator', label: 'Engagement with your posts', side: 'creator', points: 30 },
    { key: 'reaction_author_share', label: 'Your reactions (50/50 Split)', side: 'creator', points: 12.5 },
    { key: 'reaction_original_share', label: 'Reactions to your posts (50/50 Split)', side: 'creator', points: 7.5 },
    { key: 'qualified_referral', label: 'Referrals', side: 'other', points: 10 },
  ],
}

type Opts = {
  features?: Partial<Features>
  p?: ConnectionProgress | null
  connections?: MyConnections | null | 'missing' | 'throws'
  qualification?: MyQualification | null | 'missing' | 'throws'
  sources?: PointsBySource | null
}

function fakeApi(o: Opts = {}) {
  const features = { ...BASE, ...o.features } as Features
  const conn = o.connections
  const qual = o.qualification
  const myConnections = vi.fn(async () => {
    if (conn === 'throws') throw new Error('network')
    return conn === undefined || conn === 'missing' ? null : conn
  })
  const myQualification = vi.fn(async () => {
    if (qual === 'throws') throw new Error('network')
    return qual === undefined || qual === 'missing' ? null : qual
  })
  const base: Partial<AppApi> = {
    features: async () => features,
    connectionProgress: async () => (o.p === undefined ? progress() : o.p) as ConnectionProgress,
    pointsSchedule: async () => [{ action: 'qualified_referral', label: 'Qualified referral', general: 10, clique: null, dailyLimit: null }],
    myPointsHistory: async () => [],
    myPoints: async () => ({ recognized: 1200, redeemablePending: 0, redeemableApproved: 0, settled: 0, simulatedPointValueCents: 0, simulatedValueCents: 0 }),
    earningRules: async () => null,
    loyaltySummary: async () => null,
    pointsBalance: async () => null,
    pointsActivity: async () => [],
    myPointsBySource: async () => o.sources ?? null,
    myAchievements: async () => null,
    // Member Production: the functions do not exist in the client's view of the server at all.
    myConnections: conn === 'missing' ? undefined : myConnections,
    myQualification: qual === 'missing' ? undefined : myQualification,
  }
  const api = new Proxy(base, {
    get: (t, k: string) => (k in t ? t[k as keyof AppApi] : k === 'then' ? undefined : async () => null),
  }) as AppApi
  return { api, myConnections, myQualification }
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

const settle = () => new Promise((r) => setTimeout(r, 30))
// SP-PRODUCT-005: the points by source breakdown, as group rows and the sub-rows of a group with several sources.
const groupRows = (el: HTMLElement) => within(el).getAllByTestId('split-sources-group').map((g) => `${g.getAttribute('data-group')}:${g.firstElementChild!.textContent}`)
const subRows = (el: HTMLElement) => Array.from(el.querySelectorAll('[data-testid="split-sources-group"] [data-source]')).map((d) => `${d.getAttribute('data-source')}:${d.textContent}`)
// SP-PRODUCT-005 UI corrections: "Earn more points" replaces the next-steps list (the cards, in order).
const earnCards = () => within(screen.getByTestId('split-earn-more')).getAllByTestId('split-earn-card')
const cardKeys = () => earnCards().map((c) => c.getAttribute('data-card'))
const NO_MONEY = /\$|CA\$|USD|\bcents?\b|per CP|value per|\bworth\b|payout|cash out|withdraw/i
const SUPERSEDED = /Boost|each week|week after week|weekly|4, 6, 8|6, 8, 10|15 CP/i

describe('SP-PRODUCT-005I revised in force: the My Split relationship display', () => {
  const on = () =>
    fakeApi({ features: { splitJourney: true, livePoints: true }, connections: connections(true), qualification: qualification(), sources: REVISED_SOURCES })

  it('shows each Clique creator with tier, multiplier, active months, this period’s active days and the next tier', async () => {
    renderAt(on().api)
    const section = await screen.findByTestId('split-connections')
    expect(section.getAttribute('data-in-force')).toBe('true')
    expect(section.id).toBe('connections')
    expect(within(section).getByRole('heading', { name: 'Your Clique' })).toBeTruthy()
    const rows = within(section).getAllByTestId('split-connection')
    expect(rows).toHaveLength(3)
    const [jordan, ana, sam] = rows
    expect(within(jordan).getByTestId('split-connection-name').textContent).toBe('Jordan Lee')
    expect(within(jordan).getByTestId('split-connection-tier').textContent).toBe('Loyal · 8 active months')
    expect(within(jordan).getByTestId('split-connection-multiplier').textContent).toBe('2.5x multiplier')
    expect(within(jordan).getByTestId('split-connection-earn').textContent).toBe('Earn 2.5 CP per qualified engagement.')
    expect(within(jordan).getByTestId('split-connection-period-text').textContent).toBe('2 of 3 active days this month')
    const bar = within(jordan).getByRole('progressbar', { name: 'Active days this period with Jordan Lee' })
    expect([bar.getAttribute('aria-valuenow'), bar.getAttribute('aria-valuemax')]).toEqual(['2', '3'])
    expect(within(jordan).getByTestId('split-connection-next').textContent).toBe('4 more active months to reach 3.75x.')
    expect(within(ana).getByTestId('split-connection-tier').textContent).toBe('Deep connection · 14 active months')
    expect(within(ana).getByTestId('split-connection-multiplier').textContent).toBe('3.75x multiplier')
    expect(within(ana).getByTestId('split-connection-period-text').textContent).toBe('This month counts toward your connection.')
    expect(within(ana).getByTestId('split-connection-next').textContent).toBe('You’ve reached the deepest connection.')
    expect(within(sam).getByTestId('split-connection-tier').textContent).toBe('New connection · 1 active month')
    expect(within(sam).getByTestId('split-connection-multiplier').textContent).toBe('1x multiplier')
    expect(within(sam).getByTestId('split-connection-next').textContent).toBe('1 more active month to reach 1.5x.')
    // SP-PRODUCT-005 UI corrections: each relationship's picture and a direct way to their posts.
    expect(within(jordan).getByTestId('split-connection-go').getAttribute('href')).toBe('/app/u/jordan')
    expect(within(jordan).getByTestId('split-connection-go').textContent).toBe('See Jordan’s posts')
    expect(within(ana).getByTestId('split-connection-go').getAttribute('href')).toBe('/app/u/ana')
  })

  it('shows the founder’s member promise word for word', async () => {
    renderAt(on().api)
    const promise = await screen.findByTestId('split-promise')
    expect(promise.textContent).toBe(
      'Create content. Earn points when people meaningfully engage with it. Support creators and earn points too. The deeper your connections, the greater your split.',
    )
    expect(MEMBER_PROMISE).toBe(promise.textContent)
  })

  it('qualification toward the provisional 500 CP as progress only, with the active-day check still short', async () => {
    renderAt(on().api)
    const hero = await screen.findByTestId('split-journey-hero')
    expect(within(hero).getByTestId('split-ring').getAttribute('data-pct')).toBe('24')
    expect(within(hero).getByTestId('split-journey-goal').textContent).toContain('379.5 CP to qualify (120.5 of 500)')
    expect(within(hero).getByTestId('split-journey-provisional').textContent).toBe('The 500 threshold is provisional during the pilot.')
    expect(within(hero).getByTestId('split-journey-active-days').textContent).toBe('Also needed: 8 active days in 30 (5 so far).')
    expect(within(hero).getByTestId('split-ring-text').textContent!.trim()).toBe('120.5 of 500 Connection Points toward qualifying, 24%. 379.5 to go.')
  })

  it('no provisional label when the server says the threshold is final; a reached threshold says so', async () => {
    renderAt(fakeApi({ features: { splitJourney: true, livePoints: true }, connections: connections(true), qualification: qualification({ provisional: false, points: 512, remaining: 0, progress: 1, reached_at: '2026-12-18T10:00:00Z', active_days: { have: 9, need: 8, in_days: 30 } }) }).api)
    const hero = await screen.findByTestId('split-journey-hero')
    expect(within(hero).getByTestId('split-ring').getAttribute('data-pct')).toBe('100')
    expect(within(hero).getByTestId('split-journey-goal').textContent).toContain('You’ve reached the 500 needed to qualify.')
    expect(within(hero).queryByTestId('split-journey-provisional')).toBeNull()
    expect(within(hero).queryByTestId('split-journey-active-days')).toBeNull()
  })

  it('points by source: the supporter and creator sides with the revised keys, the reaction shares named 50/50', async () => {
    renderAt(on().api)
    const sources = await screen.findByTestId('split-journey-sources')
    expect(within(sources).getByTestId('split-sources-sides').textContent).toBe('As a supporter100.5 CPAs a creator50 CPOther10 CP')
    // SP-PRODUCT-005: grouped in the breakdown; the reaction shares keep their 50/50 names as sub-rows.
    expect(groupRows(sources)).toEqual([
      'supporter:Your Clique engagement100.5 CP',
      'creator:Your audience’s Clique engagement30 CP',
      'reactions:Reaction shares20 CP',
      'referral:Referrals10 CP',
    ])
    expect(subRows(sources)).toEqual(['reaction_author_share:Your reactions (50/50 Split)12.5', 'reaction_original_share:Reactions to your posts (50/50 Split)7.5'])
  })

  it('Earn more points and How points work say the revised rules: 1 CP, multipliers by months, referral 10 once, never a weekly Boost', async () => {
    renderAt(on().api)
    const next = await screen.findByTestId('split-earn-more')
    expect(within(next).getByRole('heading', { name: 'Earn more points' })).toBeTruthy()
    expect(cardKeys()).toEqual(['connect', 'engage', 'stay', 'create', 'invite'])
    const [connect, engage, stay, create, invite] = earnCards()
    expect(engage.getAttribute('data-primary')).toBe('true')
    expect(earnCards().filter((c) => c.getAttribute('data-primary') === 'true')).toHaveLength(1)
    expect(connect.getAttribute('href')).toBe('/app/clique')
    expect(engage.textContent).toContain('Earn 1 CP for each qualified engagement with a new post from your Clique, multiplied by your connection with that creator.')
    expect(within(engage).getByTestId('split-earn-value').textContent).toBe('+1 CP')
    // Stay connected: the multipliers by active months, the active month rule and the closest next tier (Sam, 1.5x).
    expect(stay.textContent).toContain('Grow your multiplier through active months: 1x, 1.5x, 2x, 2.5x and 3.75x. A month is active when you engage on 3 different days in 30.')
    expect(stay.textContent).toContain('Next: Sam Okafor reaches 1.5x in 1 more active month.')
    expect(within(stay).getByTestId('split-earn-value').textContent).toBe('up to 3.75x')
    expect(stay.getAttribute('href')).toBe('/app/split#connections')
    expect(create.textContent).toContain('Earn when others meaningfully engage with your content: 1 CP for each qualified engagement, with the same multiplier.')
    expect(create.getAttribute('href')).toBe('/app/new')
    expect(invite.textContent).toContain('Earn 10 CP per qualified referral, once, when your friend qualifies.')
    expect(invite.getAttribute('href')).toBe('/app/split#referrals')
    expect(within(next).getByTestId('split-next-zero').textContent).toBe(
      'Likes, comments, saves, reposts, scrolling, autoplay, previews and repeat engagement with the same post don’t earn points.',
    )
    fireEvent.click(screen.getByText('How points work'))
    const rules = screen.getByTestId('split-revised-rules')
    expect(rules.textContent).toContain('earns you 1 CP. The creator earns 1 CP too.')
    expect(rules.textContent).toContain('1x, 1.5x, 2x, 2.5x and 3.75x, reaching 3.75x from 12 active months')
    expect(rules.textContent).toContain('at least 3 different days in 30 days')
    expect(rules.textContent).toContain('10 CP once')
    expect(rules.textContent).toContain('Likes, saves, reposts, comments, scrolling, autoplay, previews and repeat engagement with the same post earn nothing.')
    expect(screen.queryByTestId('split-live-rules')).toBeNull()
    expect(screen.getByTestId('split-journey').textContent).not.toMatch(SUPERSEDED)
  })

  it('never shows money, a value per CP or anything redeemable on the journey', async () => {
    renderAt(on().api)
    await screen.findByTestId('split-connections')
    await screen.findByTestId('split-journey-sources')
    const journey = screen.getByTestId('split-journey')
    expect(journey.textContent).not.toMatch(NO_MONEY)
    // The only mention of redemption is the pilot disclaimer inside How points work.
    fireEvent.click(screen.getByText('How points work'))
    expect(journey.textContent!.match(/redeem/gi)).toEqual(['redeem'])
    expect(journey.textContent).toContain('no cash value and can’t be redeemed')
  })

  it('a long Clique shows five, then all on request', async () => {
    const many = Array.from({ length: 7 }, (_, i) => rel({ creator_id: `c${i}`, name: `Creator ${i}`, display_name: `Creator ${i}` }))
    renderAt(fakeApi({ features: { splitJourney: true, livePoints: true }, connections: connections(true, many), qualification: qualification() }).api)
    const section = await screen.findByTestId('split-connections')
    expect(within(section).getAllByTestId('split-connection')).toHaveLength(5)
    const more = within(section).getByTestId('split-connections-more')
    expect(more.textContent).toBe('Show all 7')
    expect(more.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(more)
    expect(within(section).getAllByTestId('split-connection')).toHaveLength(7)
    expect(more.textContent).toBe('Show fewer')
  })

  it('an empty Clique: one link to add creators', async () => {
    renderAt(fakeApi({ features: { splitJourney: true, livePoints: true }, connections: connections(true, []), qualification: qualification() }).api)
    const empty = await screen.findByTestId('split-connections-empty')
    expect(empty.getAttribute('href')).toBe('/app/clique')
    expect(empty.textContent).toBe('Add creators to your Clique to start building connections.')
    // Connect leads while the Clique is empty.
    await waitFor(() => expect(earnCards()[0].getAttribute('data-primary')).toBe('true'))
    expect(earnCards()[0].getAttribute('data-card')).toBe('connect')
  })

  it('a 360 px-friendly structure: names truncate, chips never shrink, nothing has a fixed width wider than the screen', async () => {
    renderAt(on().api)
    const section = await screen.findByTestId('split-connections')
    for (const row of within(section).getAllByTestId('split-connection')) {
      const name = within(row).getByTestId('split-connection-name')
      expect(name.className).toContain('truncate')
      expect(name.parentElement!.className).toContain('min-w-0')
      expect(within(row).getByTestId('split-connection-multiplier').className).toContain('shrink-0')
      expect(within(row).getByTestId('split-connection-period').className).toContain('flex-wrap')
    }
    // No fixed widths or minimum widths above 360 px anywhere in the new sections.
    const html = section.outerHTML + screen.getByTestId('split-promise').outerHTML
    for (const m of html.matchAll(/(?:min-)?w-\[(\d+)px\]/g)) expect(Number(m[1])).toBeLessThanOrEqual(360)
    expect(html).not.toMatch(/\bw-screen\b|min-w-\[(?:[4-9]\d\d|\d{4,})px\]/)
    // Touch targets: the toggle and links are at least 44 px tall.
    renderAt(fakeApi({ features: { splitJourney: true, livePoints: true }, connections: connections(true, Array.from({ length: 6 }, (_, i) => rel({ creator_id: `x${i}` }))), qualification: qualification() }).api)
    const more = await screen.findByTestId('split-connections-more')
    expect(more.className).toMatch(/min-h-1[12]/)
  })
})

describe('SP-PRODUCT-005I revised not in force: the earlier wording, no multipliers', () => {
  it('live_points on with the superseded engine: connections without multipliers, no promise, the earlier steps and rules', async () => {
    renderAt(fakeApi({ features: { splitJourney: true, livePoints: true }, connections: connections(false), qualification: qualification({ in_force: false, threshold: 2500, remaining: 2379.5, progress: 0.048 }) }).api)
    const section = await screen.findByTestId('split-connections')
    expect(section.getAttribute('data-in-force')).toBe('false')
    expect(within(section).getByTestId('split-connections-sub').textContent).toBe('Connection multipliers aren’t in effect yet.')
    expect(within(section).queryAllByTestId('split-connection-multiplier')).toHaveLength(0)
    expect(within(section).queryAllByTestId('split-connection-earn')).toHaveLength(0)
    expect(within(section).getAllByTestId('split-connection-next')[0].textContent).toBe('4 more active months to reach Deep connection.')
    expect(section.textContent).not.toMatch(/\d(\.\d+)?x\b/)
    expect(screen.queryByTestId('split-promise')).toBeNull()
    expect(cardKeys()).toEqual(['connect', 'engage', 'stay', 'create', 'invite'])
    expect(earnCards()[2].textContent).toContain('rises to 6, 8, 10 and 15 CP')
    expect(screen.getByTestId('split-earn-more').textContent).not.toMatch(/\d(\.\d+)?x\b|multiplier/)
    fireEvent.click(screen.getByText('How points work'))
    expect(screen.getByTestId('split-live-rules')).toBeTruthy()
    expect(screen.queryByTestId('split-revised-rules')).toBeNull()
    expect(screen.getByTestId('split-journey').getAttribute('data-revised')).toBe('off')
  })

  it('live_points off: never a 50/50 split, never creators or reaction authors earning, no promise, no multipliers, no qualification', async () => {
    // Even a server that (wrongly) reports in_force while live_points is off cannot turn the revised wording on.
    const f = fakeApi({
      features: { splitJourney: true },
      connections: connections(true),
      qualification: qualification(),
      sources: {
        total: 140,
        audience: 120,
        creator: 20,
        other: 0,
        sources: [
          { key: 'clique_views', label: null, side: 'audience', points: 120 },
          { key: 'reaction_author_share', label: 'Your reactions (50/50 Split)', side: 'creator', points: 12 },
          { key: 'reaction_original_share', label: 'Reactions to your posts (50/50 Split)', side: 'creator', points: 4 },
          { key: 'mystery', label: 'Something (50/50 Split)', side: 'creator', points: 4 },
        ],
      },
    })
    renderAt(f.api)
    const section = await screen.findByTestId('split-connections')
    const sources = await screen.findByTestId('split-journey-sources')
    await settle()
    const journey = screen.getByTestId('split-journey')
    expect(journey.getAttribute('data-revised')).toBe('off')
    expect(screen.queryByTestId('split-promise')).toBeNull()
    expect(within(section).queryAllByTestId('split-connection-multiplier')).toHaveLength(0)
    expect(within(section).queryAllByTestId('split-connection-earn')).toHaveLength(0)
    expect(groupRows(sources)).toEqual(['supporter:Your Clique engagement120 CP', 'creator:Your audience’s Clique engagement4 CP', 'reactions:Reactions16 CP'])
    expect(subRows(sources)).toEqual(['reaction_author_share:Your reactions12', 'reaction_original_share:Reactions to your posts4'])
    // Today's labels for the sides.
    expect(within(sources).getByTestId('split-sources-sides').textContent).toBe('As audience120 CPAs creator20 CP')
    fireEvent.click(screen.getByText('How points work'))
    expect(journey.textContent).not.toMatch(/50\/50|50 \/ 50/)
    expect(journey.textContent).not.toMatch(/creators? earns?|reaction (authors?|creators?) earns?|you earn creator|earn points too|Create content\./i)
    expect(journey.textContent).not.toMatch(NO_MONEY)
    // The ring is today's (the next level), not the revised qualification.
    expect(within(screen.getByTestId('split-journey-hero')).getByTestId('split-journey-goal').textContent).toContain('1,300 CP to Influencer')
    expect(screen.queryByTestId('split-journey-active-days')).toBeNull()
  })
})

describe('SP-PRODUCT-005I revised absent (member Production): My Split is today’s journey', () => {
  async function todayJourney(o: Opts) {
    const f = fakeApi({ features: { splitJourney: true, livePoints: true }, ...o })
    renderAt(f.api)
    const hero = await screen.findByTestId('split-journey-hero')
    await settle()
    expect(screen.queryByTestId('split-connections')).toBeNull()
    expect(screen.queryByTestId('split-promise')).toBeNull()
    expect(screen.getByTestId('split-journey').getAttribute('data-revised')).toBe('off')
    // Exactly today's live_points journey and its earlier steps. The server sends no threshold here, so no numeric goal
    // is shown (the client never supplies 500 or 2,500 of its own).
    expect(within(hero).getByTestId('split-journey-goal-pending').textContent).toBe('Your goal will appear here.')
    expect(within(hero).getByTestId('split-ring').getAttribute('data-pct')).toBe('0')
    expect(within(hero).queryByTestId('split-journey-provisional')).toBeNull()
    expect(within(hero).queryByRole('progressbar')).toBeNull()
    expect(within(hero).queryByTestId('split-journey-active-days')).toBeNull()
    expect(cardKeys()).toEqual(['connect', 'engage', 'stay', 'create', 'invite'])
    expect(screen.getByTestId('split-earn-more').textContent).not.toMatch(/\d(\.\d+)?x\b|multiplier/)
    return f
  }

  it('both reads answer null', async () => {
    const f = await todayJourney({ connections: null, qualification: null })
    expect(f.myConnections).toHaveBeenCalled()
    expect(f.myQualification).toHaveBeenCalled()
  })

  it('both functions are missing from the client', async () => {
    const f = await todayJourney({ connections: 'missing', qualification: 'missing' })
    expect(f.myConnections).not.toHaveBeenCalled()
    expect(f.myQualification).not.toHaveBeenCalled()
  })

  it('both reads fail', async () => {
    await todayJourney({ connections: 'throws', qualification: 'throws' })
  })

  it('only the qualification answers: the ring uses it, still no connections or promise', async () => {
    renderAt(fakeApi({ features: { splitJourney: true, livePoints: true }, connections: null, qualification: qualification() }).api)
    const hero = await screen.findByTestId('split-journey-hero')
    expect(within(hero).getByTestId('split-journey-goal').textContent).toContain('(120.5 of 500)')
    expect(screen.queryByTestId('split-connections')).toBeNull()
    expect(screen.queryByTestId('split-promise')).toBeNull()
  })

  it('split_journey off: neither read is made and My Split is today’s', async () => {
    const f = fakeApi({ features: { livePoints: true }, connections: connections(true), qualification: qualification() })
    renderAt(f.api)
    expect(await screen.findByTestId('split-subtitle')).toBeTruthy()
    await settle()
    expect(screen.queryByTestId('split-journey')).toBeNull()
    expect(screen.queryByTestId('split-connections')).toBeNull()
    expect(f.myConnections).not.toHaveBeenCalled()
    expect(f.myQualification).not.toHaveBeenCalled()
  })
})
