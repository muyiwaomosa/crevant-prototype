// @vitest-environment jsdom
// SP-PRODUCT-005 (founder, Dec 19): My Split's points by source with progressive detail, the automatic refresh while
// My Split is open, and the Discover, Connect, Deepen framing (My Split and the guide tour's My Split stop).
// Hard rules: the creator return award (creators earn when a member outside their Clique returns to a different post)
// is NOT in force; it is never described as earning unless the server reports it (the creator_return source or
// capabilities.creator_return). Connect promises no points to anyone while it is absent. Points are exact to the
// thousandth, simulated, no cash value; never money.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { AppApi, ConnectionProgress, Features, MyConnections, PointsBySource } from './api'
import { toMyConnections, toPointsBySource } from './api'
import { AppApiProvider } from './AppApiContext'
import { ConnectionProvider, RECONCILE_MS } from './connection'
import { GUIDE_TOUR_COPY } from './guideCopy'
import { resetRevisedEngineForTests } from './revisedEngine'
import { MySplitPage } from './split'
import { clearSessionCaches } from './sessionCaches'
import { JourneyFraming } from './splitSources'
import { JOURNEY_FRAMING, JOURNEY_RETURN_LINE, RETURN_SOURCE_KEY, groupSources, multiplierSummary, returnReported } from './splitSourcesModel'
import { splitExample } from './splitJourneyFixtures'
import { GUIDE_TOUR_STEPS } from './tour'
import { fmtMultiplier } from './revisedEngine'
import { progress } from '../test/splitJourneySample'

const visibility = { value: 'visible' as DocumentVisibilityState }
Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility.value })

afterEach(() => {
  cleanup()
  clearSessionCaches()
  resetRevisedEngineForTests()
  vi.useRealTimers()
  visibility.value = 'visible'
})

const BASE: Features = { ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true }
const TIERS = [
  { tier: 1, name: 'New connection', start_months: 1, multiplier: 1 },
  { tier: 2, name: 'Growing', start_months: 2, multiplier: 1.5 },
  { tier: 3, name: 'Connected', start_months: 4, multiplier: 2 },
  { tier: 4, name: 'Loyal', start_months: 8, multiplier: 2.5 },
  { tier: 5, name: 'Deep connection', start_months: 12, multiplier: 3.75 },
]
const rel = (id: string, name: string, tier: number, multiplier: number) => ({
  creator_id: id,
  username: id,
  display_name: name,
  name,
  tier,
  multiplier,
  active_months: tier,
  credited_months: tier - 1,
  earn_per_engagement: multiplier,
  period: { started_at: null, ends_at: null, active_days: 3, days_needed: 0 },
  next: null,
})
function connections(inForce: boolean, rows = [rel('ana', 'Ana Ruiz', 5, 3.75), rel('jordan', 'Jordan Lee', 2, 1.5), rel('sam', 'Sam Okafor', 1, 1)]): MyConnections {
  return toMyConnections({ in_force: inForce, period_basis: 'rolling_30_days', period_days: 30, active_day_minimum: 3, base_points: 1, tiers: TIERS, relationships: rows })!
}

/** app_my_points_by_source's answer, parsed exactly as the app parses the server's JSON. */
const sourcesOf = (rows: Array<{ key: string; side: string; points: number; label?: string }>, extra: Record<string, unknown> = {}): PointsBySource =>
  toPointsBySource({ sources: rows.map((r) => ({ label: null, ...r })), ...extra })!

const REVISED = [
  { key: 'supporter', side: 'audience', points: 100.125 },
  { key: 'creator', side: 'creator', points: 30.5 },
  { key: 'reaction_author_share', side: 'creator', points: 12.25 },
  { key: 'reaction_original_share', side: 'creator', points: 7.375 },
  { key: 'qualified_referral', side: 'other', points: 10 },
]
const WITH_RETURN = [...REVISED, { key: RETURN_SOURCE_KEY, side: 'creator', points: 4 }]

type Opts = { features?: Partial<Features>; p?: ConnectionProgress | null; connections?: MyConnections | null; sources?: () => PointsBySource | null }

function fakeApi(o: Opts = {}) {
  const features = { ...BASE, ...o.features } as Features
  const myPointsBySource = vi.fn(async () => (o.sources ? o.sources() : null))
  const myPoints = vi.fn(async () => ({ recognized: 1200, redeemablePending: 0, redeemableApproved: 0, settled: 0, simulatedPointValueCents: 0, simulatedValueCents: 0 }))
  const connectionProgress = vi.fn(async () => (o.p === undefined ? progress() : o.p) as ConnectionProgress)
  const base: Partial<AppApi> = {
    features: async () => features,
    connectionProgress,
    pointsSchedule: async () => [{ action: 'qualified_referral', label: 'Qualified referral', general: 10, clique: null, dailyLimit: null }],
    myPointsHistory: async () => [],
    myPoints,
    earningRules: async () => null,
    loyaltySummary: async () => null,
    pointsBalance: async () => null,
    pointsActivity: async () => [],
    myPointsBySource,
    myAchievements: async () => null,
    myConnections: async () => (o.connections === undefined ? null : o.connections),
    myQualification: async () => null,
  }
  const api = new Proxy(base, { get: (t, k: string) => (k in t ? t[k as keyof AppApi] : k === 'then' ? undefined : async () => null) }) as AppApi
  return { api, myPointsBySource, myPoints, connectionProgress }
}

function renderAt(api: AppApi, path = '/app/split') {
  return render(
    <MemoryRouter initialEntries={[path]}>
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

const settle = () => new Promise((r) => setTimeout(r, 30))
const groupRows = (el: HTMLElement) => within(el).getAllByTestId('split-sources-group').map((g) => `${g.getAttribute('data-group')}:${g.firstElementChild!.textContent}`)
const subRows = (el: HTMLElement) => Array.from(el.querySelectorAll('[data-testid="split-sources-group"] [data-source]')).map((d) => `${d.getAttribute('data-source')}:${d.textContent}`)
const RETURN_WORDS = /return(s|ing)? to (a )?different post|come back to a different post|people returning|creator earns points too/i
const NO_MONEY = /\$|CA\$|USD|\bcents?\b|per CP|value per|\bworth\b|payout|cash out|withdraw/i

describe('the model: grouping, the return award only when reported, multipliers', () => {
  it('groups the revised sources; no return group while the server does not report it', () => {
    const data = sourcesOf(REVISED)
    expect(data.returnAward).toBe(false)
    expect(returnReported(data)).toBe(false)
    const g = groupSources(data, { livePoints: true, inForce: true })
    expect(g.map((x) => [x.key, x.points])).toEqual([
      ['supporter', 100.125],
      ['creator', 30.5],
      ['reactions', 19.625],
      ['referral', 10],
    ])
    expect(g.find((x) => x.key === 'reactions')!.items.map((i) => i.label)).toEqual(['Your reactions (50/50 Split)', 'Reactions to your posts (50/50 Split)'])
  })

  it('the return group leads once the server sends the creator_return source, or reports the capability (then at 0 CP)', () => {
    const withSource = sourcesOf(WITH_RETURN)
    expect(withSource.returnAward).toBe(true)
    expect(groupSources(withSource, { livePoints: true, inForce: true })[0]).toMatchObject({ key: 'return', label: 'People returning to your posts', points: 4 })
    const capability = sourcesOf(REVISED, { capabilities: { creator_return: true } })
    expect(capability.returnAward).toBe(true)
    expect(groupSources(capability, { livePoints: true, inForce: true })[0]).toMatchObject({ key: 'return', points: 0, items: [] })
    // Anything else in capabilities is not the award.
    expect(sourcesOf(REVISED, { capabilities: { creator_return: 'yes', other: true } }).returnAward).toBe(false)
  })

  it('with live_points off, or where the split is pending (the sample preview), the reaction split is not named', () => {
    const data = sourcesOf(REVISED)
    for (const o of [{ livePoints: false, inForce: false }, { livePoints: true, inForce: true, reactionSplit: false }]) {
      const r = groupSources(data, o).find((x) => x.key === 'reactions')!
      expect(r.label).toBe('Reactions')
      expect(r.detail).toBe('Points recorded for reactions.')
      expect(r.items.map((i) => i.label).join(' ')).not.toMatch(/50\s*\/\s*50/)
    }
  })

  it('sums stay exact to the thousandth', () => {
    const g = groupSources(sourcesOf([{ key: 'supporter', side: 'audience', points: 0.1 }, { key: 'clique_views', side: 'audience', points: 0.2 }]), { livePoints: true, inForce: true })
    expect(g[0].points).toBe(0.3)
  })

  it('summarises the multipliers already shown per creator', () => {
    const rows = connections(true).relationships
    expect(multiplierSummary(rows, fmtMultiplier)).toBe('From 1x to 3.75x across your 3 creators. Highest: Ana Ruiz.')
    expect(multiplierSummary(rows.slice(0, 1), fmtMultiplier)).toBe('Your multiplier with Ana Ruiz is 3.75x.')
    expect(multiplierSummary(connections(true, [rel('a', 'A', 1, 1), rel('b', 'B', 1, 1)]).relationships, fmtMultiplier)).toBe('1x with each of your 2 creators.')
    expect(multiplierSummary([], fmtMultiplier)).toBeNull()
  })
})

describe('points by source on My Split', () => {
  it('engine off (live_points off): minimal first, the breakdown folded, no multipliers, no return award, no 50/50', async () => {
    renderAt(fakeApi({ features: { splitJourney: true }, connections: connections(false), sources: () => sourcesOf(REVISED) }).api)
    const s = await screen.findByTestId('split-journey-sources')
    expect(within(s).getByRole('heading', { name: 'Where your points came from' })).toBeTruthy()
    expect(within(s).getByTestId('split-sources-confirmed').textContent).toBe('160.25 CP confirmed')
    expect(within(s).getByTestId('split-sources-sides').textContent).toBe('As audience100.125 CPAs creator50.125 CPOther10 CP')
    const more = within(s).getByTestId('split-sources-more') as HTMLDetailsElement
    expect(more.tagName).toBe('DETAILS')
    expect(more.open).toBe(false)
    expect(within(more).getByText('See the full breakdown')).toBeTruthy()
    expect(groupRows(s)).toEqual([
      'supporter:Your Clique engagement100.125 CP',
      'creator:Your audience’s Clique engagement30.5 CP',
      'reactions:Reactions19.625 CP',
      'referral:Referrals10 CP',
    ])
    expect(subRows(s)).toEqual(['reaction_author_share:Your reactions12.25', 'reaction_original_share:Reactions to your posts7.375'])
    expect(within(s).queryByTestId('split-sources-multipliers')).toBeNull()
    expect(s.textContent).not.toMatch(/50\s*\/\s*50/)
    expect(s.textContent).not.toMatch(RETURN_WORDS)
    expect(s.textContent).not.toMatch(NO_MONEY)
    expect(within(s).getByTestId('split-sources-note').textContent).toBe('Points being checked count once they’re confirmed. Simulated points. No cash value.')
  })

  it('revised in force, no return source: the revised groups, the 50/50 shares, the multiplier summary; nothing about returns', async () => {
    renderAt(fakeApi({ features: { splitJourney: true, livePoints: true }, connections: connections(true), sources: () => sourcesOf(REVISED) }).api)
    const s = await screen.findByTestId('split-journey-sources')
    await waitFor(() => expect(screen.getByTestId('split-journey').getAttribute('data-revised')).toBe('in-force'))
    expect(within(s).getByTestId('split-sources-sides').textContent).toBe('As a supporter100.125 CPAs a creator50.125 CPOther10 CP')
    expect(groupRows(s)).toEqual([
      'supporter:Your Clique engagement100.125 CP',
      'creator:Your audience’s Clique engagement30.5 CP',
      'reactions:Reaction shares19.625 CP',
      'referral:Referrals10 CP',
    ])
    expect(subRows(s)).toEqual(['reaction_author_share:Your reactions (50/50 Split)12.25', 'reaction_original_share:Reactions to your posts (50/50 Split)7.375'])
    const m = within(s).getByTestId('split-sources-multipliers')
    expect(m.textContent).toContain('Your Clique multipliers')
    expect(m.textContent).toContain('From 1x to 3.75x across your 3 creators. Highest: Ana Ruiz.')
    expect(within(m).getByTestId('split-sources-multipliers-link').getAttribute('href')).toBe('#connections')
    expect(screen.getByTestId('split-journey').textContent).not.toMatch(RETURN_WORDS)
    expect(screen.queryByTestId('journey-framing-return')).toBeNull()
  })

  it('revised in force with the return source reported: its group leads and the framing says so', async () => {
    renderAt(fakeApi({ features: { splitJourney: true, livePoints: true }, connections: connections(true), sources: () => sourcesOf(WITH_RETURN) }).api)
    const s = await screen.findByTestId('split-journey-sources')
    await waitFor(() => expect(screen.getByTestId('journey-framing-return').textContent).toBe(JOURNEY_RETURN_LINE))
    expect(groupRows(s)[0]).toBe('return:People returning to your posts4 CP')
    expect(within(s).getAllByTestId('split-sources-group')[0].textContent).toContain('Members outside your Clique who came back to a different post of yours.')
    expect(within(s).getByTestId('split-sources-confirmed').textContent).toBe('164.25 CP confirmed')
  })

  it('a return source reported while live_points is off shows as history only: the framing promises nothing', async () => {
    renderAt(fakeApi({ features: { splitJourney: true }, connections: connections(false), sources: () => sourcesOf(WITH_RETURN) }).api)
    const s = await screen.findByTestId('split-journey-sources')
    await settle()
    expect(groupRows(s)[0]).toBe('return:People returning to your posts4 CP')
    expect(screen.queryByTestId('journey-framing-return')).toBeNull()
  })

  it('pending vs confirmed: confirmed from the sources, being checked from the balance’s pending part', async () => {
    renderAt(fakeApi({ features: { splitJourney: true, livePoints: true }, p: progress({ onHold: 6.5 }), connections: connections(true), sources: () => sourcesOf(REVISED) }).api)
    const s = await screen.findByTestId('split-journey-sources')
    expect(within(s).getByTestId('split-sources-pending').textContent).toBe('6.5 CP being checked')
    const states = within(s).getByTestId('split-sources-states')
    expect(within(states).getAllByRole('term').map((t) => t.textContent)).toEqual(['Confirmed', 'Being checked'])
    expect(states.querySelector('[data-state="confirmed"] dd')!.textContent).toBe('160.25 CP')
    expect(states.querySelector('[data-state="pending"] dd')!.textContent).toBe('6.5 CP')
  })

  it('nothing pending: no pending line in the main view; the breakdown says 0 being checked', async () => {
    renderAt(fakeApi({ features: { splitJourney: true, livePoints: true }, connections: connections(true), sources: () => sourcesOf(REVISED) }).api)
    const s = await screen.findByTestId('split-journey-sources')
    expect(within(s).queryByTestId('split-sources-pending')).toBeNull()
    expect(s.querySelector('[data-state="pending"] dd')!.textContent).toBe('0 CP')
  })

  it('no section without confirmed points and without the return award (as before)', async () => {
    renderAt(fakeApi({ features: { splitJourney: true }, sources: () => sourcesOf([]) }).api)
    await screen.findByTestId('split-journey-hero')
    await settle()
    expect(screen.queryByTestId('split-journey-sources')).toBeNull()
  })
})

describe('Discover, Connect, Deepen', () => {
  it('the copy, word for word, and Connect promises no points', () => {
    expect(JOURNEY_FRAMING.map((s) => `${s.title}: ${s.body}`)).toEqual([
      'Discover: Find creators you enjoy.',
      'Connect: Return to their content and build a relationship.',
      'Deepen: Add them to your Clique and earn more through consistent engagement.',
    ])
    expect(JOURNEY_FRAMING[1].body).not.toMatch(/earn|point|CP/i)
    expect(JOURNEY_FRAMING).toBe(GUIDE_TOUR_COPY.split.framing)
    // Plain punctuation: no dashes used as punctuation.
    for (const s of [...JOURNEY_FRAMING.map((x) => x.body), JOURNEY_RETURN_LINE]) expect(s).not.toMatch(/\s[-–—]\s|—|–/)
  })

  it('on My Split under the central message, in every engine state', async () => {
    renderAt(fakeApi({ features: { splitJourney: true }, sources: () => null }).api)
    const f = await screen.findByTestId('journey-framing')
    expect(within(f).getByRole('heading', { name: 'Discover, connect, deepen' })).toBeTruthy()
    expect(within(f).getAllByRole('listitem').map((li) => li.getAttribute('data-step'))).toEqual(['discover', 'connect', 'deepen'])
    expect(screen.getByTestId('split-subtitle').textContent).toBe('The stronger your connections, the more you earn.')
    expect(f.textContent).not.toMatch(RETURN_WORDS)
  })

  it('the guide tour’s My Split stop shows the steps compactly, without the return line', () => {
    const stop = GUIDE_TOUR_STEPS.find((s) => s.key === 'split')!
    expect(stop.framing).toBe(true)
    expect(GUIDE_TOUR_STEPS.filter((s) => s.framing).map((s) => s.key)).toEqual(['split'])
    render(<JourneyFraming compact />)
    const f = screen.getByTestId('journey-framing')
    expect(within(f).getByRole('list', { name: 'Discover, connect, deepen' })).toBeTruthy()
    expect(f.textContent).toBe('1DiscoverFind creators you enjoy.2ConnectReturn to their content and build a relationship.3DeepenAdd them to your Clique and earn more through consistent engagement.')
  })
})

describe('automatic refresh while My Split is open', () => {
  // Only the interval and the clock are faked; promises and the test library's waits stay real.
  const fake = () => vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })

  it('reads the balance and sources again every minute while visible, not while hidden, and when the member comes back', async () => {
    fake()
    let total = 100
    const f = fakeApi({ features: { splitJourney: true, livePoints: true }, connections: connections(true), sources: () => sourcesOf([{ key: 'supporter', side: 'audience', points: total }]) })
    renderAt(f.api)
    const s = await screen.findByTestId('split-journey-sources')
    expect(within(s).getByTestId('split-sources-confirmed').textContent).toBe('100 CP confirmed')
    const reads = () => f.myPointsBySource.mock.calls.length
    const balanceReads = () => f.myPoints.mock.calls.length
    const progressReads = () => f.connectionProgress.mock.calls.length
    await settle()
    const r0 = reads()
    const b0 = balanceReads()
    const p0 = progressReads()

    // A minute while visible: sources, the balance and the shared progress read again, without leaving My Split.
    total = 101.5
    await act(async () => {
      vi.advanceTimersByTime(RECONCILE_MS)
    })
    await waitFor(() => expect(within(screen.getByTestId('split-journey-sources')).getByTestId('split-sources-confirmed').textContent).toBe('101.5 CP confirmed'))
    expect(reads()).toBe(r0 + 1)
    expect(balanceReads()).toBeGreaterThan(b0)
    expect(progressReads()).toBeGreaterThan(p0)

    // Hidden: the minute passes without a read.
    visibility.value = 'hidden'
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
      vi.advanceTimersByTime(RECONCILE_MS * 3)
    })
    await settle()
    expect(reads()).toBe(r0 + 1)

    // Back to the tab: read at once.
    visibility.value = 'visible'
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await waitFor(() => expect(reads()).toBe(r0 + 2))

    // Window focus within 20 seconds of the last read: not again; after it, again.
    await act(async () => {
      vi.advanceTimersByTime(5_000)
      window.dispatchEvent(new Event('focus'))
    })
    await settle()
    expect(reads()).toBe(r0 + 2)
    await act(async () => {
      vi.advanceTimersByTime(20_000)
      window.dispatchEvent(new Event('focus'))
    })
    await waitFor(() => expect(reads()).toBe(r0 + 3))
  })

  it('says a change politely without moving focus; nothing on the first read; a failed refresh keeps what is shown', async () => {
    fake()
    let total = 100
    let fail = false
    const f = fakeApi({
      features: { splitJourney: true, livePoints: true },
      connections: connections(true),
      sources: () => {
        if (fail) throw new Error('network')
        return sourcesOf([{ key: 'supporter', side: 'audience', points: total }])
      },
    })
    renderAt(f.api)
    await screen.findByTestId('split-journey-sources')
    await settle()
    const live = screen.getByTestId('split-points-live')
    expect(live.getAttribute('aria-live')).toBe('polite')
    expect(live.getAttribute('role')).toBe('status')
    expect(live.textContent).toBe('')
    const button = within(screen.getByTestId('split-journey-sources')).getByText('See the full breakdown').closest('summary')!
    button.focus()
    fireEvent.click(button)
    expect(document.activeElement).toBe(button)

    total = 104.25
    await act(async () => {
      vi.advanceTimersByTime(RECONCILE_MS)
    })
    await waitFor(() => expect(screen.getByTestId('split-points-live').textContent).toBe('Your points were updated. 1,200 CP.'))
    expect(document.activeElement).toBe(button)
    expect((screen.getByTestId('split-sources-more') as HTMLDetailsElement).open).toBe(true)

    fail = true
    await act(async () => {
      vi.advanceTimersByTime(RECONCILE_MS)
    })
    await settle()
    expect(within(screen.getByTestId('split-journey-sources')).getByTestId('split-sources-confirmed').textContent).toBe('104.25 CP confirmed')
  })
})

describe('a 320 px-safe structure', () => {
  it('rows shrink and wrap; no fixed widths; touch targets at least 44 px', async () => {
    renderAt(fakeApi({ features: { splitJourney: true, livePoints: true }, p: progress({ onHold: 6.5 }), connections: connections(true), sources: () => sourcesOf(WITH_RETURN) }).api)
    const s = await screen.findByTestId('split-journey-sources')
    await screen.findByTestId('journey-framing-return')
    expect(within(s).getByTestId('split-sources-status').className).toContain('flex-wrap')
    expect(within(s).getByTestId('split-sources-sides').className).toContain('flex-wrap')
    for (const g of within(s).getAllByTestId('split-sources-group')) {
      const [label, value] = Array.from(g.firstElementChild!.children)
      expect(label.className).toContain('min-w-0')
      expect(value.className).toContain('shrink-0')
      expect(g.className).not.toMatch(/truncate|whitespace-nowrap/)
    }
    expect(within(s).getByText('See the full breakdown').closest('summary')!.className).toMatch(/min-h-11/)
    expect(within(s).getByTestId('split-sources-multipliers-link').className).toMatch(/min-h-11/)
    for (const step of within(screen.getByTestId('journey-framing')).getAllByRole('listitem')) expect(step.className).toContain('min-w-0')
    const html = s.outerHTML + screen.getByTestId('journey-framing').outerHTML
    for (const m of html.matchAll(/(?:min-)?w-\[(\d+)px\]/g)) expect(Number(m[1])).toBeLessThanOrEqual(320)
    expect(html).not.toMatch(/\bw-screen\b|grid-cols-|whitespace-nowrap/)
  })
})

describe('the sample examples carry source breakdowns (Staging-only preview)', () => {
  it('each example’s confirmed sources add up to its balance exactly, with the revised keys only and no return award', () => {
    for (const k of ['new', 'progressing', 'established'] as const) {
      const x = splitExample(k)
      expect(x.sources.total).toBe(x.balance)
      expect(x.sources.returnAward).toBe(false)
      for (const s of x.sources.sources) expect(['supporter', 'creator', 'reaction_author_share', 'reaction_original_share', 'qualified_referral']).toContain(s.key)
    }
    expect(splitExample('progressing').pending).toBe(6.5)
    expect(splitExample('established').pending).toBe(12.75)
  })
})
