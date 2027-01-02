// @vitest-environment jsdom
// SP-PRODUCT-005I revised (20270130000000): the guide's copy for the revised Connection Points engine. 1 CP per
// qualified engagement for the viewer and the creator, multipliers by relationship months, zero for likes, saves,
// reposts, comments, scrolling, autoplay, previews and duplicates, referrals 10 CP once, and no weekly Boost or
// 4 / 6 / 8 / 10 / 15 wording wherever the revised engine is in force (app_my_connections.in_force). Where it is not in
// force, or the server does not say, the earlier wording stays; with live_points off nothing implies a 50/50 split or
// that creators or reaction authors earn.
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import type { AppApi, Features, MyConnections } from './api'
import { toMyConnections } from './api'
import { AppApiProvider, ProfileProvider } from './AppApiContext'

const conn: { current: Record<string, unknown> | null } = { current: null }
vi.mock('./connection', () => ({ useConnection: () => conn.current, HowPointsWork: () => null }))

import {
  FIRST_USE,
  GUIDE_TOUR_COPY,
  MEMBER_PROMISE,
  REVISED_NOTHING_LINES,
  REVISED_TIERS,
  earnValues,
  earningGuide,
  earningSuggestions,
  multiplierList,
  reactionAttribution,
  revisedValues,
  type SuggestionInput,
} from './guideCopy'
import { CliqueFirstUseTip, GuidePage, resetFirstUseTipForTests } from './guideV2'
import { GUIDE_TOUR_STEPS } from './tour'
import { fmtMultiplier, fmtPoints, readMyConnections, resetRevisedEngineForTests } from './revisedEngine'

const ME = { id: 'me-2', createdAt: '2026-12-01T00:00:00Z', username: 'ada', displayName: 'Ada Lovelace' }
const SUPERSEDED = /Boost|each week|weekly|weeks? \d|4, 6|6, 8, 10|15 CP|4–15/i

function connections(inForce: boolean): MyConnections {
  return toMyConnections({
    in_force: inForce,
    period_basis: 'rolling_30_days',
    period_days: 30,
    active_day_minimum: 3,
    base_points: 1,
    tiers: [
      { tier: 1, name: 'New connection', start_months: 1, multiplier: 1 },
      { tier: 2, name: 'Growing', start_months: 2, multiplier: 1.5 },
      { tier: 3, name: 'Connected', start_months: 4, multiplier: 2 },
      { tier: 4, name: 'Loyal', start_months: 8, multiplier: 2.5 },
      { tier: 5, name: 'Deep connection', start_months: 12, multiplier: 3.75 },
    ],
    relationships: [
      {
        creator_id: 'c1',
        username: 'jordan',
        display_name: 'Jordan Lee',
        name: 'Jordan Lee',
        tier: 4,
        multiplier: 2.5,
        multiplier_milli: 2500,
        active_months: 8,
        credited_months: 7,
        earn_per_engagement: 2.5,
        period: { started_at: null, ends_at: null, active_days: 1, days_needed: 3 },
        next: { name: 'Deep connection', multiplier: 3.75, months_to_next: 4 },
      },
    ],
    redeemable: false,
  })!
}

function fakeApi(features: Partial<Features>, over: Partial<AppApi> = {}) {
  const myConnections = vi.fn(async () => connections(true))
  const api = {
    livePointsInstalled: async () => true, // these databases have the engine
    features: vi.fn(async () => ({ ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true, ...features }) as Features),
    me: vi.fn(async () => ({ cliqueCount: 3, postCount: 0, followingCount: 0 })),
    myMilestones: vi.fn(async () => ({ welcomeCompletedAt: null, tourCompletedAt: null, tourDismissedAt: null })),
    myTourProgress: vi.fn(async () => null),
    markTourStep: vi.fn(async () => undefined),
    markMilestone: vi.fn(async () => undefined),
    boostOverview: vi.fn(async () => null),
    earningRules: vi.fn(async () => null),
    myConnections,
    ...over,
  } as unknown as AppApi
  return { api, myConnections: (over.myConnections as typeof myConnections | undefined) ?? myConnections }
}

function Area({ api, children }: { api: AppApi; children: ReactNode }) {
  return (
    <MemoryRouter initialEntries={['/app/guide']}>
      <AppApiProvider api={api}>
        <ProfileProvider value={{ profile: ME, refresh: async () => undefined }}>{children}</ProfileProvider>
      </AppApiProvider>
    </MemoryRouter>
  )
}

const loyalty = { balance: 40, pending: 0, earningStatus: 'earning', earningStatusExplanation: '', today: null, activity: null, lifetime: null, periodEligible: null, simulatedEarningsCents: null, basePoints: 4 }
const settle = () => act(async () => new Promise((r) => setTimeout(r, 0)))

beforeEach(() => {
  window.localStorage.clear()
  conn.current = { loyalty, schedule: null, boost: null }
  resetFirstUseTipForTests()
  resetRevisedEngineForTests()
})
afterEach(() => cleanup())

describe('005I revised: the guide copy', () => {
  it('the adopted tiers, 1 CP base, 3 active days in 30, the founder’s promise word for word', () => {
    expect(REVISED_TIERS.map((t) => [t.name, t.startMonths, t.multiplier])).toEqual([
      ['New connection', 1, 1],
      ['Growing', 2, 1.5],
      ['Connected', 4, 2],
      ['Loyal', 8, 2.5],
      ['Deep connection', 12, 3.75],
    ])
    expect(revisedValues()).toMatchObject({ basePoints: 1, activeDays: 3, periodDays: 30 })
    expect(multiplierList(REVISED_TIERS)).toBe('1x, 1.5x, 2x, 2.5x and 3.75x')
    expect(MEMBER_PROMISE).toBe(
      'Create content. Earn points when people meaningfully engage with it. Support creators and earn points too. The deeper your connections, the greater your split.',
    )
    // The server's tiers win.
    expect(revisedValues({ basePoints: 2, activeDayMinimum: 4, periodDays: 28, tiers: [{ name: 'B', startMonths: 3, multiplier: 2 }, { name: 'A', startMonths: 1, multiplier: 1 }] })).toEqual({
      basePoints: 2,
      activeDays: 4,
      periodDays: 28,
      tiers: [
        { name: 'A', startMonths: 1, multiplier: 1 },
        { name: 'B', startMonths: 3, multiplier: 2 },
      ],
    })
  })

  it('in force: 1 CP each for viewer and creator, multipliers by months, 50/50 reactions, referral 10 once, zero for the rest, no weekly Boost', () => {
    const g = earningGuide(true, earnValues({}), revisedValues())
    const text = [...g.earns.map((r) => `${r.title} ${r.body} ${r.value}`), ...g.nothing, g.tiersNote ?? '', ...(g.tiers ?? []).map((t) => `${t.name} ${t.months} ${t.multiplier}`)].join(' | ')
    expect(g.earns.map((r) => r.key)).toEqual(['view', 'create', 'deepen', 'react', 'invite'])
    expect(g.earns[0].body).toBe('1 CP for each qualified engagement, multiplied by how long you’ve been connected with that creator.')
    expect(g.earns[1].body).toBe('You earn 1 CP too for each qualified engagement with your post, with the same multiplier.')
    expect(g.earns[2].body).toBe('Multipliers grow with active months: 1x, 1.5x, 2x, 2.5x and 3.75x.')
    expect(g.earns[3].body).toContain('50/50')
    expect(g.earns[4].body).toBe('10 CP once, when they qualify.')
    expect(g.nothing).toEqual(['Likes, saves, reposts and comments', 'Scrolling, autoplay and previews', 'Engaging with the same post again'])
    expect(Object.values(REVISED_NOTHING_LINES)).toEqual(g.nothing)
    expect(g.tiers).toEqual([
      { name: 'New connection', months: '1 month', multiplier: '1x' },
      { name: 'Growing', months: '2 to 3 months', multiplier: '1.5x' },
      { name: 'Connected', months: '4 to 7 months', multiplier: '2x' },
      { name: 'Loyal', months: '8 to 11 months', multiplier: '2.5x' },
      { name: 'Deep connection', months: '12+ months', multiplier: '3.75x' },
    ])
    expect(g.tiersNote).toBe('A month counts as active when you engage with that creator’s posts on at least 3 different days in 30 days. Quiet months pause your progress. They never take it away.')
    expect(text).not.toMatch(SUPERSEDED)
    expect(text).not.toMatch(/\$|CA\$|value per|redeemable/i)
    expect(g.note).toMatch(/no cash value and can’t be redeemed during the pilot/)
  })

  it('not in force (or unknown): the earlier wording, unchanged', () => {
    expect(earningGuide(true, earnValues({}), null)).toEqual(earningGuide(true, earnValues({})))
    expect(earningGuide(false, earnValues({}), null)).toEqual(earningGuide(false, earnValues({})))
    expect(earningGuide(true, earnValues({})).earns[0].body).toContain('4, 6, 8, 10, 15 CP')
  })

  it('live_points off: the revised figures can never turn on 50/50 or creator earning', () => {
    const g = earningGuide(false, earnValues({}), revisedValues())
    expect(g).toEqual(earningGuide(false, earnValues({})))
    expect(g.earns.map((r) => `${r.title} ${r.body} ${r.value}`).join(' ')).not.toMatch(/50\/50|creator side|creator earns/)
    expect(reactionAttribution(false, true)).toEqual(reactionAttribution(false))
    expect([reactionAttribution(false, true).lead, ...reactionAttribution(false, true).lines].join(' ')).toContain('don’t earn')
  })

  it('reactions in force: 50/50, the reaction author’s connection sets the multiplier, deletion and moderation as before', () => {
    const r = reactionAttribution(true, true)
    const t = [r.lead, ...r.lines].join(' ')
    expect(t).toContain('the creator side is shared 50/50 between the reaction author and the original creator')
    expect(t).toContain('Their connection with the reaction author sets the multiplier.')
    expect(t).toContain('deleted the post or their account, the reaction author receives all of it')
    expect(t).toContain('removed by moderation, its creator’s half is withheld')
    expect(t).not.toMatch(/views a reaction/)
  })

  it('first-use and tour copy in force say 1 CP and deepening connections, never each week', () => {
    expect(FIRST_USE.clique.revised()).toBe('Each qualified engagement with a new post from your Clique earns you 1 CP, up to 3.75x as your connection deepens.')
    expect(GUIDE_TOUR_COPY.split.revised).toBe('Engage with new posts from your Clique to earn, more as your connections deepen. Creators earn the same. Likes, comments and reposts don’t.')
    expect(`${FIRST_USE.clique.revised()} ${GUIDE_TOUR_COPY.split.revised}`).not.toMatch(SUPERSEDED)
    const split = GUIDE_TOUR_STEPS.find((s) => s.key === 'split')!
    expect(split.body({ schedule: null, progress: null, boost: null, livePoints: true, revisedInForce: true })).toBe(GUIDE_TOUR_COPY.split.revised)
    // Not in force: the earlier live wording; live_points off: today's, whatever the flag says.
    expect(split.body({ schedule: null, progress: null, boost: null, livePoints: true, revisedInForce: false })).toBe(GUIDE_TOUR_COPY.split.live)
    expect(split.body({ schedule: null, progress: null, boost: null, livePoints: false, revisedInForce: true })).toBe(GUIDE_TOUR_COPY.split.off)
  })
})

describe('005I revised: personalized suggestions in force', () => {
  const base: SuggestionInput = { live: true, values: earnValues({}), engine: true, earningStatus: 'earning', cliqueCount: 3, postCount: 0, creators: [], relationships: null }
  const revised = {
    values: revisedValues(),
    connections: [
      { name: 'Jordan Lee', monthsToNext: 4, nextMultiplier: 3.75 },
      { name: 'Sam Okafor', monthsToNext: 1, nextMultiplier: 1.5 },
      { name: 'Ana Ruiz', monthsToNext: null, nextMultiplier: null },
    ],
  }

  it('the closest next multiplier, the creator side for a first post, a referral; never a week or a Boost', () => {
    const s = earningSuggestions({ ...base, revised })
    expect(s.map((x) => x.key)).toEqual(['progress', 'create', 'invite'])
    expect(s[0]).toMatchObject({ title: 'Stay connected with Sam', body: '1 more active month to reach 1.5x.', to: '/app/split#connections' })
    expect(s[1].body).toBe('You earn points too when people meaningfully engage with it.')
    expect(s[2].body).toBe('10 CP once they qualify.')
    expect(s.map((x) => `${x.title} ${x.body}`).join(' ')).not.toMatch(SUPERSEDED)
    expect(earningSuggestions({ ...base, cliqueCount: 0, revised })[0].body).toBe('Their new posts earn you 1 CP per qualified engagement.')
  })

  it('needs live_points: with it off the revised input is ignored', () => {
    const off = { ...base, live: false, revised }
    expect(earningSuggestions(off)).toEqual(earningSuggestions({ ...off, revised: null }))
    expect(earningSuggestions(off).map((x) => x.body).join(' ')).not.toMatch(/creator|50\/50/)
  })

  it('paused or without the engine: as before', () => {
    expect(earningSuggestions({ ...base, engine: false, revised })).toEqual([])
    expect(earningSuggestions({ ...base, earningStatus: 'earning_paused', revised }).map((s) => s.key)).toEqual(['paused'])
  })
})

describe('005I revised: the guide page and the Clique tip follow app_my_connections.in_force', () => {
  it('in force: the revised rules, the tiers and the reaction multiplier; no weekly Boost or 4 to 15 anywhere', async () => {
    const f = fakeApi({ guideV2: true, livePoints: true, splitJourney: true })
    render(
      <Area api={f.api}>
        <GuidePage fallback={<p>Not found</p>} />
      </Area>,
    )
    const page = await screen.findByTestId('guide-page')
    expect(page.getAttribute('data-engine')).toBe('revised')
    expect(within(page).getAllByTestId('guide-earns-rule').map((s) => s.getAttribute('data-key'))).toEqual(['view', 'create', 'deepen', 'react', 'invite'])
    const tiers = within(page).getByTestId('guide-tiers')
    expect(within(tiers).getAllByTestId('guide-tier').map((t) => t.textContent)).toEqual([
      'New connection · 1 month1x',
      'Growing · 2 to 3 months1.5x',
      'Connected · 4 to 7 months2x',
      'Loyal · 8 to 11 months2.5x',
      'Deep connection · 12+ months3.75x',
    ])
    expect(within(page).getAllByTestId('guide-nothing-line').map((l) => l.textContent)).toEqual(['Likes, saves, reposts and comments', 'Scrolling, autoplay and previews', 'Engaging with the same post again'])
    expect(within(page).getAllByTestId('guide-reactions-line').map((l) => l.textContent)).toContain('Their connection with the reaction author sets the multiplier.')
    await settle()
    expect(page.textContent).not.toMatch(SUPERSEDED)
    expect(page.textContent).not.toMatch(/\$|CA\$|value per/)
    expect(f.myConnections).toHaveBeenCalled()
  })

  it('live_points on but not in force: the earlier live wording', async () => {
    const f = fakeApi({ guideV2: true, livePoints: true, splitJourney: true }, { myConnections: vi.fn(async () => connections(false)) })
    render(
      <Area api={f.api}>
        <GuidePage fallback={<p>Not found</p>} />
      </Area>,
    )
    const page = await screen.findByTestId('guide-page')
    expect(page.getAttribute('data-engine')).toBe('live_points')
    expect(within(page).getAllByTestId('guide-earns-rule').map((s) => s.getAttribute('data-key'))).toEqual(['view', 'create', 'react', 'invite'])
    expect(within(page).queryByTestId('guide-tiers')).toBeNull()
  })

  // Where the engine itself is missing (member Production): pointsRulesInstalled.test.tsx.
  it('installed, but app_my_connections missing or null, or split_journey off: the earlier live wording, nothing new read', async () => {
    for (const over of [{ myConnections: undefined }, { myConnections: vi.fn(async () => null) }, { myConnections: vi.fn(async () => Promise.reject(new Error('x'))) }] as Array<Partial<AppApi>>) {
      resetRevisedEngineForTests()
      const f = fakeApi({ guideV2: true, livePoints: true, splitJourney: true }, over)
      render(
        <Area api={f.api}>
          <GuidePage fallback={<p>Not found</p>} />
        </Area>,
      )
      const page = await screen.findByTestId('guide-page')
      expect(page.getAttribute('data-engine')).toBe('live_points')
      cleanup()
    }
    const off = fakeApi({ guideV2: true, livePoints: true })
    render(
      <Area api={off.api}>
        <GuidePage fallback={<p>Not found</p>} />
      </Area>,
    )
    expect((await screen.findByTestId('guide-page')).getAttribute('data-engine')).toBe('live_points')
    await settle()
    expect(off.myConnections).not.toHaveBeenCalled()
  })

  it('live_points off: today’s guide even when the server says in force, and the read is never made', async () => {
    const f = fakeApi({ guideV2: true, splitJourney: true })
    render(
      <Area api={f.api}>
        <GuidePage fallback={<p>Not found</p>} />
      </Area>,
    )
    const page = await screen.findByTestId('guide-page')
    await settle()
    expect(page.getAttribute('data-engine')).toBe('current')
    expect(page.textContent).not.toMatch(/50\/50|creator side|creators earn the same|creator earns|earn points too|Create content\./)
    expect(f.myConnections).not.toHaveBeenCalled()
  })

  it('the Clique tip in force says the revised rules', async () => {
    render(
      <Area api={fakeApi({ guideV2: true, livePoints: true, splitJourney: true }).api}>
        <CliqueFirstUseTip />
      </Area>,
    )
    const tip = await screen.findByTestId('first-use-clique')
    expect(tip.textContent).toContain('earns you 1 CP, up to 3.75x as your connection deepens.')
    expect(tip.textContent).not.toMatch(SUPERSEDED)
  })
})

describe('005I revised: the shared read', () => {
  it('one read while in flight, null where missing or failing; points and multipliers formatted without money', async () => {
    const one = vi.fn(async () => connections(true))
    const api = { myConnections: one } as unknown as AppApi
    const [a, b] = await Promise.all([readMyConnections(api), readMyConnections(api)])
    expect(a).toBe(b)
    expect(one).toHaveBeenCalledTimes(1)
    expect(await readMyConnections({} as AppApi)).toBeNull()
    expect(await readMyConnections({ myConnections: async () => Promise.reject(new Error('down')) } as unknown as AppApi)).toBeNull()
    expect([fmtMultiplier(1), fmtMultiplier(1.5), fmtMultiplier(3.75)]).toEqual(['1x', '1.5x', '3.75x'])
    expect([fmtPoints(1200), fmtPoints(1.875), fmtPoints(0.5)]).toEqual(['1,200', '1.875', '0.5'])
  })
})
