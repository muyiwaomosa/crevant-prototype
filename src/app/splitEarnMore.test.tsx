// @vitest-environment jsdom
// SP-PRODUCT-005 UI corrections (founder review, Dec 19): My Split as a personal progress dashboard. "The stronger your
// connections, the more you earn": points and progress, "Earn more points" (Connect, Engage, Stay connected, Create,
// Invite, each with a direct action, only what the engine in force awards), "Your Clique" (picture, multiplier while in
// force, active months, the next milestone, a link to their posts). Three populated examples (new, progressing,
// established), the engine-off fallback, a 320 px-safe structure, and the Staging-only sample preview, which a
// Production build never shows.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { AppApi, ConnectionProgress, Features, MyConnections, MyQualification } from './api'
import { AppApiProvider } from './AppApiContext'
import { ConnectionProvider } from './connection'
import { resetRevisedEngineForTests } from './revisedEngine'
import { MySplitPage } from './split'
import { clearSessionCaches } from './sessionCaches'
import { progress } from '../test/splitJourneySample'
import { splitExample, type SplitExampleKey } from './splitJourneyFixtures'
import { cliqueMilestone, earnMoreCards } from './splitJourneyModel'
import { PREVIEW_BANNER, PREVIEW_MARKER } from './splitPreview'
import { revisedValues } from './guideCopy'

// The build flag, as a Staging build (true) or a Production build (false) compiles it in.
const flags = vi.hoisted(() => ({ staging: false }))
vi.mock('../build-flags', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../build-flags')>()),
  get STAGING_PREVIEW_BUILD() {
    return flags.staging
  },
}))

afterEach(() => {
  cleanup()
  clearSessionCaches()
  resetRevisedEngineForTests()
  flags.staging = false
})

const BASE: Features = { ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true }

function fakeApi(o: { features?: Partial<Features>; connections?: MyConnections | null; qualification?: MyQualification | null; p?: ConnectionProgress | null } = {}) {
  const features = { ...BASE, ...o.features } as Features
  const myConnections = vi.fn(async () => o.connections ?? null)
  const myQualification = vi.fn(async () => o.qualification ?? null)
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
    myPointsBySource: async () => null,
    myAchievements: async () => null,
    myConnections,
    myQualification,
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

const live = (k: SplitExampleKey) => fakeApi({ features: { splitJourney: true, livePoints: true }, connections: splitExample(k).connections, qualification: splitExample(k).qualification })
const cards = () => within(screen.getByTestId('split-earn-more')).getAllByTestId('split-earn-card')
const keys = () => cards().map((c) => c.getAttribute('data-card'))
const settle = () => new Promise((r) => setTimeout(r, 30))

describe('the real engine values the cards use (20270130000000, 20270129400000)', () => {
  it('base 1 CP; 1x, 1.5x, 2x, 2.5x, 3.75x from 1, 2, 4, 8, 12 active months; 3 days in 30; referral 10 CP once; qualification 500 CP provisional', () => {
    const c = splitExample('progressing').connections
    const v = revisedValues(c)
    expect(v.basePoints).toBe(1)
    expect(v.tiers.map((t) => [t.startMonths, t.multiplier])).toEqual([[1, 1], [2, 1.5], [4, 2], [8, 2.5], [12, 3.75]])
    expect([v.activeDays, v.periodDays]).toEqual([3, 30])
    expect(splitExample('progressing').qualification.threshold).toBe(500)
    expect(splitExample('progressing').qualification.provisional).toBe(true)
    const invite = earnMoreCards({ engine: 'revised', paused: false, cliqueSize: 3, revised: { ...v, next: null } }).find((x) => x.key === 'invite')!
    expect(invite.detail).toBe('Earn 10 CP per qualified referral, once, when your friend qualifies.')
  })

  it('the next milestone says the multiplier only while in force', () => {
    expect(cliqueMilestone({ name: 'Growing', multiplier: 1.5, monthsToNext: 1 }, true)).toBe('1 more active month to reach 1.5x.')
    expect(cliqueMilestone({ name: 'Growing', multiplier: 1.5, monthsToNext: 1 }, false)).toBe('1 more active month to reach Growing.')
    expect(cliqueMilestone(null, true)).toBe('You’ve reached the deepest connection.')
  })
})

describe('three populated members, the revised engine in force (live path)', () => {
  it('a new member: no Clique yet, Connect leads, nothing earned yet, 500 CP to qualify', async () => {
    renderAt(live('new').api)
    const hero = await screen.findByTestId('split-journey-hero')
    await waitFor(() => expect(screen.getByTestId('split-journey').getAttribute('data-revised')).toBe('in-force'))
    expect(within(hero).getByTestId('split-journey-goal').textContent).toContain('500 CP to qualify (0 of 500)')
    expect(within(hero).getByRole('progressbar', { name: 'Progress toward qualifying' }).getAttribute('aria-valuenow')).toBe('0')
    expect(keys()).toEqual(['connect', 'engage', 'stay', 'create', 'invite'])
    expect(cards()[0].getAttribute('data-primary')).toBe('true')
    expect(within(cards()[0]).getByTestId('split-earn-action').textContent).toBe('Build your Clique')
    // No closest next tier yet: Stay connected explains the multipliers only.
    expect(cards()[2].textContent).not.toContain('Next:')
    expect((await screen.findByTestId('split-connections-empty')).getAttribute('href')).toBe('/app/clique')
  })

  it('a progressing member: three connections at 2x, 1.5x and 1x, partway to qualifying, the closest next tier suggested', async () => {
    renderAt(live('progressing').api)
    const section = await screen.findByTestId('split-connections')
    const hero = screen.getByTestId('split-journey-hero')
    expect(within(hero).getByTestId('split-journey-goal').textContent).toContain('313.5 CP to qualify (186.5 of 500)')
    expect(within(hero).getByTestId('split-journey-active-days').textContent).toBe('Also needed: 8 active days in 30 (5 so far).')
    expect(cards()[1].getAttribute('data-primary')).toBe('true')
    expect(cards()[2].textContent).toContain('Next: Jordan Ellis reaches 2x in 1 more active month.')
    const rows = within(section).getAllByTestId('split-connection')
    expect(rows.map((r) => within(r).getByTestId('split-connection-multiplier').textContent)).toEqual(['2x multiplier', '1.5x multiplier', '1x multiplier'])
    expect(rows.map((r) => within(r).getByTestId('split-connection-tier').textContent)).toEqual(['Connected · 5 active months', 'Growing · 3 active months', 'New connection · 1 active month'])
    expect(rows.map((r) => within(r).getByTestId('split-connection-next').textContent)).toEqual([
      '3 more active months to reach 2.5x.',
      '1 more active month to reach 2x.',
      '1 more active month to reach 1.5x.',
    ])
    // days_needed is the days still needed (the server's meaning): Maya's month counts, Jordan has 2 of 3.
    expect(within(rows[0]).getByTestId('split-connection-period-text').textContent).toBe('This month counts toward your connection.')
    expect(within(rows[1]).getByTestId('split-connection-period-text').textContent).toBe('2 of 3 active days this month')
    expect(within(rows[0]).getByTestId('split-connection-go').getAttribute('href')).toBe('/app/u/sample_maya')
  })

  it('an established member: many connections up to 3.75x, past qualification, five shown first', async () => {
    renderAt(live('established').api)
    const section = await screen.findByTestId('split-connections')
    const hero = screen.getByTestId('split-journey-hero')
    expect(within(hero).getByTestId('split-journey-goal').textContent).toContain('You’ve reached the 500 needed to qualify.')
    const rows = within(section).getAllByTestId('split-connection')
    expect(rows).toHaveLength(5)
    expect(within(rows[0]).getByTestId('split-connection-multiplier').textContent).toBe('3.75x multiplier')
    expect(within(rows[0]).getByTestId('split-connection-next').textContent).toBe('You’ve reached the deepest connection.')
    expect(within(section).getByTestId('split-connections-more').textContent).toBe('Show all 8')
  })
})

describe('the engine-off fallback: never multipliers, CA$ or revised rates when they are not in force', () => {
  it('live_points off (the server reporting in_force cannot turn it on): today’s simpler cards, no Create card, no multipliers', async () => {
    renderAt(fakeApi({ features: { splitJourney: true, cliqueLoyalty: true }, connections: splitExample('established').connections, qualification: splitExample('established').qualification }).api)
    await screen.findByTestId('split-connections')
    await settle()
    expect(screen.getByTestId('split-journey').getAttribute('data-revised')).toBe('off')
    expect(keys()).not.toContain('create')
    const earn = screen.getByTestId('split-earn-more')
    expect(earn.textContent).not.toMatch(/\d(\.\d+)?x\b|multiplier|CA\$|\$|creator points|50\/50/)
    expect(within(screen.getByTestId('split-connections')).queryAllByTestId('split-connection-multiplier')).toHaveLength(0)
    expect(screen.getByTestId('split-journey').textContent).not.toMatch(/\d(\.\d+)?x\b/)
    // The points are still marked simulated.
    expect(screen.getByTestId('split-simulated').textContent).toBe('Simulated points. No cash value.')
  })
})

describe('a 320 px-safe structure (no fixed widths, wrapping text, nothing that cannot shrink)', () => {
  it('the cards and the Clique rows shrink and wrap; values and actions never push the row wider', async () => {
    renderAt(live('established').api)
    const section = await screen.findByTestId('split-connections')
    for (const c of cards()) {
      // One column: the explanation and the action take the card's full width (no icon or chevron column eats it).
      expect(c.className.split(/\s+/)).toContain('grid')
      expect(c.className).not.toMatch(/grid-cols-|\bw-\[|min-w-\[/)
      expect(within(c).getByTestId('split-earn-action').className).not.toMatch(/truncate|whitespace-nowrap/)
      expect(within(c).getByTestId('split-earn-detail').className).not.toMatch(/truncate|whitespace-nowrap/)
      expect(within(c).getByTestId('split-earn-title').parentElement!.className).toContain('flex-wrap')
    }
    for (const row of within(section).getAllByTestId('split-connection')) {
      expect(within(row).getByTestId('split-connection-name').className).toContain('truncate')
      // The tier and active months wrap rather than being cut short ("Deep connection · 14 active months" at 320px).
      expect(within(row).getByTestId('split-connection-tier').className).not.toMatch(/truncate|whitespace-nowrap/)
      expect(within(row).getByTestId('split-connection-go').parentElement!.className).toContain('flex-wrap')
      expect(within(row).getByTestId('split-connection-go').className).toMatch(/min-h-11/)
    }
    const html = screen.getByTestId('split-journey').outerHTML
    for (const m of html.matchAll(/(?:min-)?w-\[(\d+)px\]/g)) expect(Number(m[1])).toBeLessThanOrEqual(320)
    expect(html).not.toMatch(/\bw-screen\b|whitespace-nowrap[^"]*split-earn/)
  })
})

describe('the Staging-only sample preview', () => {
  it('a Production build never shows it: no link, and ?preview= does nothing', async () => {
    flags.staging = false
    renderAt(fakeApi({ features: { splitJourney: true } }).api, '/app/split?preview=established')
    await screen.findByTestId('split-journey-hero')
    await settle()
    expect(screen.queryByTestId('split-preview-banner')).toBeNull()
    expect(screen.queryByTestId('split-preview-link')).toBeNull()
    expect(screen.getByTestId('split-journey').getAttribute('data-live-points')).toBe('off')
    expect(document.body.innerHTML).not.toContain(PREVIEW_MARKER)
    expect(document.body.textContent).not.toContain(PREVIEW_BANNER)
  })

  it('a Staging build, the revised engine not in force: a link on My Split; the preview under its persistent banner with the three examples', async () => {
    flags.staging = true
    renderAt(fakeApi({ features: { splitJourney: true } }).api)
    const link = await screen.findByTestId('split-preview-link')
    expect(link.getAttribute('href')).toBe('/app/split?preview=progressing')
    expect(link.textContent).toContain('Preview the new My Split')
    cleanup()
    renderAt(fakeApi({ features: { splitJourney: true } }).api, '/app/split?preview=progressing')
    const banner = await screen.findByTestId('split-preview-banner')
    expect(within(banner).getByText(PREVIEW_BANNER)).toBeTruthy()
    expect(banner.getAttribute('role')).toBe('note')
    expect(banner.className).toContain('sticky')
    expect(within(banner).getAllByTestId('split-preview-example').map((a) => `${a.textContent}|${a.getAttribute('aria-current')}`)).toEqual([
      'New member|null',
      'Progressing member|page',
      'Established member|null',
    ])
    const journey = screen.getByTestId('split-journey')
    expect(journey.getAttribute('data-live-points')).toBe('preview')
    expect(journey.getAttribute('data-example')).toBe('progressing')
    expect(within(journey).getAllByTestId('split-connection-multiplier').map((m) => m.textContent)).toEqual(['2x multiplier', '1.5x multiplier', '1x multiplier'])
    expect(within(journey).getByTestId('split-journey-balance').getAttribute('data-value')).toBe('186.5')
    expect(screen.getByTestId('split-promise')).toBeTruthy()
    // SP-PRODUCT-005: the new sections with the sample's sources (no creator return award: it is not in force).
    expect(within(journey).getByTestId('journey-framing')).toBeTruthy()
    const sources = within(journey).getByTestId('split-journey-sources')
    expect(within(sources).getByTestId('split-sources-confirmed').textContent).toBe('186.5 CP confirmed')
    expect(within(sources).getByTestId('split-sources-pending').textContent).toBe('6.5 CP being checked')
    expect(within(sources).getAllByTestId('split-sources-group').map((g) => g.getAttribute('data-group'))).toEqual(['supporter', 'creator', 'reactions', 'referral'])
    expect(within(sources).getByTestId('split-sources-multipliers').textContent).toContain('From 1x to 2x across your 3 creators. Highest: Maya Chen.')
    expect(screen.queryByTestId('journey-framing-return')).toBeNull()
    expect(journey.textContent).not.toMatch(/different post|people returning/i)
    // The reaction split is pending: the preview never states it.
    expect(journey.textContent).not.toMatch(/50\s*\/\s*50|Shared between the original creator/)
    expect(journey.textContent).not.toMatch(/\$|CA\$/)
  })

  it('a Staging build never replaces the live path: with the revised engine in force, no link and ?preview= is ignored', async () => {
    flags.staging = true
    renderAt(live('progressing').api, '/app/split?preview=established')
    await screen.findByTestId('split-connections')
    await waitFor(() => expect(screen.getByTestId('split-journey').getAttribute('data-revised')).toBe('in-force'))
    expect(screen.queryByTestId('split-preview-banner')).toBeNull()
    expect(screen.queryByTestId('split-preview-link')).toBeNull()
  })

  it('an unknown example does nothing', async () => {
    flags.staging = true
    renderAt(fakeApi({ features: { splitJourney: true } }).api, '/app/split?preview=everyone')
    await screen.findByTestId('split-journey-hero')
    await settle()
    expect(screen.queryByTestId('split-preview-banner')).toBeNull()
  })
})
