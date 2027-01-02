// @vitest-environment jsdom
// SP-PRODUCT-005E (guide_v2): the interactive guide and earning awareness. Each requirement, and the switch off
// leaving everything as it was.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import type { AppApi, Features, Post } from './api'
import type { LoyaltyAward } from './api/loyalty'
import { AppApiProvider, ProfileProvider } from './AppApiContext'

// The shared points context and the polite toast, controlled per test.
const conn: { current: Record<string, unknown> | null } = { current: null }
const said: Array<[string, string]> = []
// Only what the guide's screens read (the real module would load the screens that read it first: a cycle).
vi.mock('./connection', () => ({ useConnection: () => conn.current, HowPointsWork: () => null }))
vi.mock('./recognition', async (orig) => ({ ...(await orig<typeof import('./recognition')>()), useSay: () => (t: string, d: string) => said.push([t, d]) }))

import {
  APPROVED_BOOST_PLUS_POINTS,
  APPROVED_BOOST_POINTS,
  LIVE_PROGRESSION,
  NOTHING_LINES,
  PILOT_NOTE,
  WHY_NO_POINTS_KEYS,
  awardFeedback,
  earnValues,
  earningGuide,
  earningSuggestions,
  reactionAttribution,
  whyNotDetail,
  type SuggestionInput,
} from './guideCopy'
import { APPROVED_BASE_POINTS, APPROVED_REFERRAL_POINTS, toastFeedback } from './loyaltyCopy'
import { explain } from './api/loyalty'
import { CliqueFirstUseTip, FirstUseTip, GuideEntry, GuideMoments, GuidePage, SplitFirstUseTip, WhyNoPoints, resetFirstUseTipForTests } from './guideV2'
import { GUIDE_TOUR_STEPS, GUIDE_TOUR_VERSION, TOUR_STEPS, TOUR_VERSION, TourProvider, HomeTourEntry, TourReplayRow, currentStep, currentStepFor, tourSteps, useTour } from './tour'
import { GuideReplays } from './guide'
import { LoyaltyCardLine } from './loyaltyReading'
import { readEducation } from './education'

const ME = { id: 'me-1', createdAt: '2026-12-01T00:00:00Z', username: 'ada', displayName: 'Ada Lovelace' }
const EDU = `splitpost.education.${ME.id}`

function fakeApi(features: Partial<Features> | null, over: Partial<AppApi> = {}): AppApi {
  return {
    livePointsInstalled: async () => true, // these databases have the engine
    features: vi.fn(async () => (features ? ({ ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true, ...features } as Features) : null)),
    me: vi.fn(async () => ({ cliqueCount: 0, postCount: 0, followingCount: 0 })),
    myMilestones: vi.fn(async () => ({ welcomeCompletedAt: null, tourCompletedAt: null, tourDismissedAt: null })),
    myTourProgress: vi.fn(async () => null),
    markTourStep: vi.fn(async () => undefined),
    markMilestone: vi.fn(async () => undefined),
    boostOverview: vi.fn(async () => null),
    earningRules: vi.fn(async () => null),
    ...over,
  } as unknown as AppApi
}

function Area({ api, children, path = '/app' }: { api: AppApi; children: ReactNode; path?: string }) {
  return (
    <MemoryRouter initialEntries={[path]}>
      <AppApiProvider api={api}>
        <ProfileProvider value={{ profile: ME, refresh: async () => undefined }}>{children}</ProfileProvider>
      </AppApiProvider>
    </MemoryRouter>
  )
}

const loyalty = (over: Record<string, unknown> = {}) => ({
  balance: 40,
  pending: 0,
  earningStatus: 'earning',
  earningStatusExplanation: '',
  today: null,
  activity: null,
  lifetime: null,
  periodEligible: null,
  simulatedEarningsCents: null,
  basePoints: 4,
  ...over,
})

function award(over: Partial<LoyaltyAward> = {}): LoyaltyAward {
  return {
    post: 'p1',
    status: 'issued',
    recorded: true,
    awarded: true,
    pending: false,
    base: 4,
    bonus: 0,
    total: 4,
    pendingPoints: 0,
    reason: null,
    explanationKey: 'earned_base_points',
    explanation: 'You earned Connection Points for this post.',
    boost: null,
    progress: null,
    review: { status: 'none', dueAt: null },
    nextSlotAt: null,
    configApproved: true,
    replayed: false,
    ...over,
  }
}

const settle = () => act(async () => new Promise((r) => setTimeout(r, 0)))

beforeEach(() => {
  window.localStorage.clear()
  conn.current = null
  said.length = 0
  resetFirstUseTipForTests()
})
afterEach(() => cleanup())

// ---------------------------------------------------------------------------
describe('9. what earns and what earns nothing, for the engine in force', () => {
  it('today’s rules use the engine’s values, else the approved 4, +4 Boost, +10 Boost Plus and 10 per referral', () => {
    expect([APPROVED_BASE_POINTS, APPROVED_BOOST_POINTS, APPROVED_BOOST_PLUS_POINTS, APPROVED_REFERRAL_POINTS]).toEqual([4, 4, 10, 10])
    expect(earnValues({})).toEqual({ base: 4, boost: 4, boostPlus: 10, referral: 10 })
    const rules = { referralPoints: 12, loyalty: { basePoints: 5, periodicBonusIntro: 3, periodicBonusBoosted: 9 } } as never
    expect(earnValues({ rules })).toEqual({ base: 5, boost: 3, boostPlus: 9, referral: 12 })
    // The schedule's referral (what every referral display reads) wins over the rules row, as on My Split.
    expect(earnValues({ rules, referral: 10 }).referral).toBe(10)
    // A server with the weekly bonus off: no Boost line at all.
    const noBonus = { referralPoints: 10, loyalty: { basePoints: 4, periodicBonusIntro: null, periodicBonusBoosted: null } } as never
    expect(earnValues({ rules: noBonus })).toEqual({ base: 4, boost: null, boostPlus: null, referral: 10 })
    expect(earningGuide(false, earnValues({ rules: noBonus })).earns.map((r) => r.key)).toEqual(['view', 'invite'])
  })

  it('live_points off: viewers earn 4 per qualified view, Boost +4 and Boost Plus +10, referral 10 once; creators, reactions and engagement earn nothing', () => {
    const g = earningGuide(false, earnValues({}))
    const text = g.earns.map((r) => `${r.title} ${r.body} ${r.value}`).join(' | ')
    expect(g.earns.map((r) => r.key)).toEqual(['view', 'boost', 'invite'])
    expect(text).toContain('4 CP for each qualified view of a new post')
    expect(text).toContain('Boost adds 4 CP and Boost Plus 10 CP, once a week per creator')
    expect(text).toContain('10 CP once, when they qualify')
    expect(g.nothing).toEqual([NOTHING_LINES.creating, NOTHING_LINES.engagement, NOTHING_LINES.passive])
    expect(g.nothing.join(' ')).toMatch(/Publishing posts or reactions.*Reposts, likes, saves and comments.*Previews and scrolling/)
    expect(text).not.toMatch(/50\/50|creator side|15/)
    expect(g.note).toBe(PILOT_NOTE)
  })

  it('live_points on: progression 4, 6, 8, 10, 15 at weeks 1, 2, 4, 8, 12, an equal creator side, 50/50 reactions, referral 10 once, no weekly boosts', () => {
    expect(LIVE_PROGRESSION).toEqual([
      { weeks: 1, points: 4 },
      { weeks: 2, points: 6 },
      { weeks: 4, points: 8 },
      { weeks: 8, points: 10 },
      { weeks: 12, points: 15 },
    ])
    const g = earningGuide(true, earnValues({}))
    const text = g.earns.map((r) => `${r.title} ${r.body}`).join(' | ')
    expect(g.earns.map((r) => r.key)).toEqual(['view', 'create', 'react', 'invite'])
    expect(text).toContain('4, 6, 8, 10, 15 CP')
    expect(text).toContain('weeks 1, 2, 4, 8, 12')
    expect(text).toContain('The creator earns the same amount')
    expect(text).toContain('50/50')
    expect(text).toContain('10 CP once')
    expect(text).not.toMatch(/Boost/)
    expect(g.nothing).toEqual([NOTHING_LINES.engagement, NOTHING_LINES.passive])
    expect(g.note).toMatch(/no cash value and can’t be redeemed during the pilot/)
  })
})

describe('8. reaction attribution, simply', () => {
  it('off: a reaction is its author’s own post and neither creator earns; on: 50/50, all to the reaction author after a voluntary deletion, withheld while removed', () => {
    const off = reactionAttribution(false)
    expect([off.lead, ...off.lines].join(' ')).toMatch(/own post.*who reacted to whom.*don’t earn/)
    const on = reactionAttribution(true)
    const t = [on.lead, ...on.lines].join(' ')
    expect(t).toContain('50/50 between the reaction author and the original creator')
    expect(t).toContain('deleted the post or their account, the reaction author receives all of it')
    expect(t).toContain('removed by moderation, its creator’s half is withheld')
  })
})

describe('4. personalized earning suggestions', () => {
  const base: SuggestionInput = { live: false, values: earnValues({}), engine: true, earningStatus: 'earning', cliqueCount: 3, postCount: 2, creators: [], relationships: null }

  it('suggests nothing without the engine’s answer, and only the pause while earning is paused', () => {
    expect(earningSuggestions({ ...base, engine: false, cliqueCount: 0 })).toEqual([])
    expect(earningSuggestions({ ...base, earningStatus: 'earning_paused', cliqueCount: 0 }).map((s) => s.key)).toEqual(['paused'])
  })

  it('today’s rules: an empty Clique, the nearest Boost, then a referral; at most three, amounts from the rules', () => {
    const s = earningSuggestions({
      ...base,
      cliqueCount: 0,
      creators: [
        { name: 'Grace Hopper', status: 'building', earning: true, enjoyed: 1, needed: 3 },
        { name: 'Rosa Parks', status: 'building', earning: true, enjoyed: 2, needed: 3 },
        { name: 'Not earning', status: 'building', earning: false, enjoyed: 0, needed: 1 },
      ],
    })
    expect(s.map((x) => x.key)).toEqual(['clique', 'boost', 'invite'])
    expect(s[0].body).toBe('Their new posts earn you 4 CP per qualified view.')
    expect(s[1]).toMatchObject({ title: 'Keep up with Rosa', body: 'View 1 more new post this week to reach Boost (+4 CP a week).' })
    expect(s[2].body).toBe('10 CP once they qualify.')
  })

  it('no Boost suggestion when boosts are paused or the server has no weekly bonus', () => {
    const creators: SuggestionInput['creators'] = [{ name: 'Grace', status: 'building', earning: true, enjoyed: 0, needed: 2 }]
    expect(earningSuggestions({ ...base, creators, earningStatus: 'bonus_paused' }).map((s) => s.key)).toEqual(['invite'])
    expect(earningSuggestions({ ...base, creators, values: { ...base.values, boost: null, boostPlus: null } }).map((s) => s.key)).toEqual(['invite'])
  })

  it('live_points: the nearest progression step from the server, the creator side for a first post, never a Boost', () => {
    const s = earningSuggestions({
      ...base,
      live: true,
      postCount: 0,
      creators: [{ name: 'Grace', status: 'building', earning: true, enjoyed: 0, needed: 2 }],
      relationships: [
        { name: 'Grace Hopper', weeksToNext: 3, nextPointsPerRead: 10 },
        { name: 'Rosa Parks', weeksToNext: 1, nextPointsPerRead: 6 },
        { name: 'Top level', weeksToNext: null, nextPointsPerRead: null },
      ],
    })
    expect(s.map((x) => x.key)).toEqual(['progress', 'create', 'invite'])
    expect(s[0]).toMatchObject({ title: 'Stay connected with Rosa', body: '1 more active week to reach 6 CP per view.' })
    expect(earningSuggestions({ ...base, live: true, cliqueCount: 0 })[0].body).toBe('Their new posts earn you 4 CP per qualified view.')
  })
})

describe('5 and 6. award feedback and why a view earned nothing', () => {
  it('one wording on the toast and the card, the Boost apart; nothing for a replay or an award under review', () => {
    expect(awardFeedback(award(), 'Grace Hopper')).toEqual({ title: '+4 Connection Points', detail: 'For viewing Grace’s post · confirmed', card: '+4 Connection Points · confirmed' })
    expect(awardFeedback(award({ base: 4, bonus: 10, total: 14 }), null)).toMatchObject({ title: '+14 Connection Points', detail: 'For viewing a post from your Clique · 4 + 10 Boost · confirmed' })
    expect(awardFeedback(award({ replayed: true }))).toBeNull()
    expect(awardFeedback(award({ status: 'pending_review', awarded: false, pending: true }))).toBeNull()
    expect(awardFeedback(award({ awarded: false, total: 0, status: 'not_awarded' }))).toBeNull()
  })

  it('the reason comes from the server’s answer; every listed reason has engine wording', () => {
    expect(whyNotDetail(award())).toBeNull()
    expect(whyNotDetail(award({ awarded: false, total: 0, status: 'not_awarded', explanationKey: 'only_new_posts_are_eligible', explanation: '' }))).toBe(explain('only_new_posts_are_eligible'))
    expect(whyNotDetail(award({ awarded: false, total: 0, status: 'not_awarded', explanation: 'Server words.' }))).toBe('Server words.')
    expect(whyNotDetail(award({ awarded: false, pending: true, total: 0, status: 'pending_review' }))).toBeNull()
    for (const k of WHY_NO_POINTS_KEYS) expect(explain(k)).not.toBe(explain('not_eligible'))
  })

  it('the card’s reason opens to the full explanation and a link to the guide', () => {
    render(
      <MemoryRouter>
        <WhyNoPoints award={award({ awarded: false, total: 0, status: 'not_awarded', explanationKey: 'already_earned_for_this_post', explanation: '' })} short="Already earned" />
      </MemoryRouter>,
    )
    const toggle = screen.getByTestId('why-no-points-toggle')
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect((screen.getByTestId('why-no-points-detail') as HTMLElement).hidden).toBe(true)
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    const detail = screen.getByTestId('why-no-points-detail')
    expect(detail.hidden).toBe(false)
    expect(detail.textContent).toContain(explain('already_earned_for_this_post'))
    expect(within(detail).getByRole('link', { name: 'How points work' }).getAttribute('href')).toBe('/app/guide#why')
  })

  const post = { id: 'p1', isMine: false, authorInMyClique: true, author: { displayName: 'Grace Hopper' } } as unknown as Post
  it('switch off: the card line is exactly as before', async () => {
    conn.current = { loyalty: loyalty(), loyaltyAwards: new Map([['p1', award()]]) }
    render(<Area api={fakeApi({ guideV2: false })}><LoyaltyCardLine post={post} /></Area>)
    await settle()
    expect(screen.getByTestId('loyalty-card-line').textContent).toBe('+4 points · confirmed')
    cleanup()
    conn.current = { loyalty: loyalty(), loyaltyAwards: new Map([['p1', award({ awarded: false, total: 0, status: 'not_awarded', explanationKey: 'already_earned_for_this_post' })]]) }
    render(<Area api={fakeApi({ guideV2: false })}><LoyaltyCardLine post={post} /></Area>)
    await settle()
    expect(screen.getByTestId('loyalty-card-line').textContent).toBe('Already earned')
    expect(screen.queryByTestId('why-no-points')).toBeNull()
  })

  it('switch on: the toast’s wording on the card, and the reason expands', async () => {
    conn.current = { loyalty: loyalty(), loyaltyAwards: new Map([['p1', award()]]) }
    render(<Area api={fakeApi({ guideV2: true })}><LoyaltyCardLine post={post} /></Area>)
    await waitFor(() => expect(screen.getByTestId('loyalty-card-line').textContent).toBe('+4 Connection Points · confirmed'))
    cleanup()
    conn.current = { loyalty: loyalty(), loyaltyAwards: new Map([['p1', award({ awarded: false, total: 0, status: 'not_awarded', explanationKey: 'already_earned_for_this_post' })]]) }
    render(<Area api={fakeApi({ guideV2: true })}><LoyaltyCardLine post={post} /></Area>)
    expect(await screen.findByTestId('why-no-points')).toBeTruthy()
  })

  it('switch off: the toast keeps today’s words', () => {
    expect(toastFeedback(award(), 'Grace Hopper')).toEqual({ title: '+4 Connection Points', detail: 'For keeping up with Grace · confirmed' })
  })
})

// ---------------------------------------------------------------------------
describe('1 and 10. one simplified tour', () => {
  it('off: the six stops and their saved places, unchanged', () => {
    expect(tourSteps(false)).toBe(TOUR_STEPS)
    expect(TOUR_STEPS.map((s) => s.key)).toEqual(['home', 'discover', 'connect', 'engage', 'points', 'split'])
    for (const [v, k] of [['interactive-2', 'points'], ['interactive-1', 'boost'], ['interactive-2', 'nope'], [GUIDE_TOUR_VERSION, 'split']] as const)
      expect(currentStepFor(false, v, k)).toBe(currentStep(v, k))
  })

  it('on: four stops (Home with the Clique, Discover, the practice post, Connection Points), and saved places of earlier tours resume there', () => {
    expect(tourSteps(true)).toBe(GUIDE_TOUR_STEPS)
    expect(GUIDE_TOUR_STEPS.map((s) => s.key)).toEqual(['home', 'discover', 'engage', 'split'])
    expect(GUIDE_TOUR_STEPS[2].demo).toBe('engage')
    expect(currentStepFor(true, TOUR_VERSION, 'connect')).toBe('home')
    expect(currentStepFor(true, TOUR_VERSION, 'points')).toBe('split')
    expect(currentStepFor(true, 'interactive-1', 'boost')).toBe('split')
    expect(currentStepFor(true, GUIDE_TOUR_VERSION, 'discover')).toBe('discover')
    expect(currentStepFor(true, GUIDE_TOUR_VERSION, 'connect')).toBeNull()
    const split = GUIDE_TOUR_STEPS[3]
    expect(split.body({ schedule: null, progress: null, boost: null })).toMatch(/Likes, comments and reposts don’t earn/)
    expect(split.body({ schedule: null, progress: null, boost: null, livePoints: true })).toMatch(/more each week you stay connected\. Creators earn the same/)
  })

  function Start() {
    const tour = useTour()
    return (
      <button type="button" onClick={tour?.start}>
        Start tour
      </button>
    )
  }

  it('off: no offer on Home, the tour has six stops and Settings still says Take the tour', async () => {
    const api = fakeApi({ guideV2: false })
    render(
      <Area api={api}>
        <TourProvider>
          <HomeTourEntry />
          <TourReplayRow />
          <Start />
        </TourProvider>
      </Area>,
    )
    await settle()
    expect(screen.queryByTestId('home-tour-entry')).toBeNull()
    expect(screen.getByTestId('settings-tour').textContent).toContain('Take the tour')
    fireEvent.click(screen.getByRole('button', { name: 'Start tour' }))
    expect(await screen.findByTestId('tour-live')).toBeTruthy()
    expect(screen.getByTestId('tour-live').textContent).toBe('Tour, stop 1 of 6: Home')
    expect(api.markTourStep).toHaveBeenCalledWith(TOUR_VERSION, 'home')
  })

  it('on: offered once on Home; Not now records it and it never comes back; Settings opens the guide', async () => {
    const api = fakeApi({ guideV2: true })
    const view = render(
      <Area api={api}>
        <TourProvider>
          <HomeTourEntry />
          <TourReplayRow />
        </TourProvider>
      </Area>,
    )
    const offer = await screen.findByTestId('home-tour-entry')
    expect(offer.getAttribute('data-state')).toBe('offer')
    expect(screen.getByTestId('settings-tour').getAttribute('href')).toBe('/app/guide')
    fireEvent.click(within(offer).getByRole('button', { name: 'Not now' }))
    expect(screen.queryByTestId('home-tour-entry')).toBeNull()
    await waitFor(() => expect(api.markMilestone).toHaveBeenCalledWith('tour_dismissed'))
    view.unmount()
    // The account remembers: the next visit offers nothing.
    const later = fakeApi({ guideV2: true }, { myMilestones: vi.fn(async () => ({ welcomeCompletedAt: null, tourCompletedAt: null, tourDismissedAt: '2026-12-18T10:00:00Z' })) } as never)
    render(
      <Area api={later}>
        <TourProvider>
          <HomeTourEntry />
        </TourProvider>
      </Area>,
    )
    await settle()
    await settle()
    expect(screen.queryByTestId('home-tour-entry')).toBeNull()
  })

  it('on: Start runs the four-stop tour and saves its place under the guide tour’s version', async () => {
    const api = fakeApi({ guideV2: true })
    render(
      <Area api={api}>
        <TourProvider>
          <HomeTourEntry />
        </TourProvider>
      </Area>,
    )
    fireEvent.click(within(await screen.findByTestId('home-tour-entry')).getByTestId('home-tour-start'))
    await waitFor(() => expect(screen.getByTestId('tour-live').textContent).toBe('Tour, stop 1 of 4: Home'))
    expect(api.markTourStep).toHaveBeenCalledWith(GUIDE_TOUR_VERSION, 'home')
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: 'Home' }))
    for (let i = 0; i < 3; i++) fireEvent.click(screen.getByTestId('tour-next'))
    expect(screen.getByTestId('tour-live').textContent).toBe('Tour, stop 4 of 4: Connection Points')
    fireEvent.click(screen.getByTestId('tour-next'))
    expect(screen.queryByTestId('app-tour')).toBeNull()
    await waitFor(() => expect(api.markMilestone).toHaveBeenCalledWith('tour_completed'))
  })
})

// ---------------------------------------------------------------------------
describe('2. the permanent, replayable guide', () => {
  it('off: /app/guide is not found, My Split has no entry and Help keeps its two rows', async () => {
    const api = fakeApi({ guideV2: false })
    render(
      <Area api={api}>
        <TourProvider>
          <GuidePage fallback={<p>Not found</p>} />
          <GuideEntry />
          <GuideReplays />
        </TourProvider>
      </Area>,
    )
    expect(await screen.findByText('Not found')).toBeTruthy()
    expect(screen.queryByTestId('guide-page')).toBeNull()
    expect(screen.queryByTestId('guide-entry')).toBeNull()
    expect(screen.getByTestId('help-tour')).toBeTruthy()
    expect(screen.getByTestId('help-welcome')).toBeTruthy()
    expect(screen.queryByTestId('help-guide')).toBeNull()
  })

  it('on: one guide row on Help, the My Split entry with the next step, and the guide replays the tour', async () => {
    conn.current = { loyalty: loyalty(), schedule: null, boost: null }
    const api = fakeApi({ guideV2: true })
    render(
      <Area api={api}>
        <TourProvider>
          <GuideReplays />
          <GuideEntry />
          <GuidePage fallback={<p>Not found</p>} />
        </TourProvider>
      </Area>,
    )
    expect((await screen.findByTestId('help-guide')).getAttribute('href')).toBe('/app/guide')
    expect(screen.queryByTestId('help-tour')).toBeNull()
    await waitFor(() => expect(screen.getByTestId('guide-entry-hint').textContent).toBe('Next: Add a creator to your Clique'))
    expect(screen.getByTestId('guide-entry').getAttribute('href')).toBe('/app/guide')
    const page = await screen.findByTestId('guide-page')
    expect(page.getAttribute('data-engine')).toBe('current')
    expect(within(page).getByRole('heading', { level: 1, name: 'Splitpost guide' })).toBeTruthy()
    expect(within(page).getAllByTestId('guide-suggestion').map((s) => s.getAttribute('data-key'))).toEqual(['clique', 'invite'])
    expect(within(page).getAllByTestId('guide-earns-rule').map((s) => s.getAttribute('data-key'))).toEqual(['view', 'boost', 'invite'])
    expect(within(page).getAllByTestId('guide-nothing-line').map((l) => l.textContent)).toEqual(['Publishing posts or reactions', 'Reposts, likes, saves and comments', 'Previews and scrolling'])
    expect(within(page).getAllByTestId('guide-why-reason')).toHaveLength(WHY_NO_POINTS_KEYS.length)
    expect(within(page).getAllByTestId('guide-milestone').map((m) => m.getAttribute('data-reached'))).toEqual(['false', 'false', 'false', 'false'])
    fireEvent.click(within(page).getByTestId('guide-replay-tour'))
    await waitFor(() => expect(screen.getByTestId('tour-live').textContent).toBe('Tour, stop 1 of 4: Home'))
  })

  it('on with live_points: the guide explains the approved rules', async () => {
    conn.current = { loyalty: loyalty(), schedule: null, boost: null }
    render(
      <Area api={fakeApi({ guideV2: true, livePoints: true })}>
        <GuidePage fallback={<p>Not found</p>} />
      </Area>,
    )
    const page = await screen.findByTestId('guide-page')
    expect(page.getAttribute('data-engine')).toBe('live_points')
    expect(within(page).getAllByTestId('guide-earns-rule').map((s) => s.getAttribute('data-key'))).toEqual(['view', 'create', 'react', 'invite'])
    expect(within(page).getByTestId('guide-reactions-lead').textContent).toBe('A reaction credits both creators.')
    expect(page.textContent).not.toMatch(/Boost Plus/)
  })

  it('without the engine’s answer the guide makes no personal suggestion', async () => {
    conn.current = { loyalty: null, schedule: null, boost: null }
    render(
      <Area api={fakeApi({ guideV2: true })}>
        <GuidePage fallback={<p>Not found</p>} />
      </Area>,
    )
    await screen.findByTestId('guide-page')
    await settle()
    expect(screen.queryByTestId('guide-for-you')).toBeNull()
    expect(screen.queryByTestId('guide-milestones')).toBeNull()
  })
})

// ---------------------------------------------------------------------------
describe('3. contextual first-use explanations, each once, in one store', () => {
  it('off: no tip', async () => {
    conn.current = { loyalty: loyalty(), schedule: null }
    render(
      <Area api={fakeApi({ guideV2: false })}>
        <CliqueFirstUseTip />
        <SplitFirstUseTip />
      </Area>,
    )
    await settle()
    expect(screen.queryByTestId('first-use-clique')).toBeNull()
    expect(screen.queryByTestId('first-use-split')).toBeNull()
    expect(readEducation(ME.id).seen).toEqual({})
  })

  it('on: the Clique tip shows once, is recorded in the shared education store, and never again', async () => {
    conn.current = { loyalty: loyalty(), schedule: null }
    const api = fakeApi({ guideV2: true })
    const view = render(
      <Area api={api}>
        <CliqueFirstUseTip />
      </Area>,
    )
    const tip = await screen.findByTestId('first-use-clique')
    expect(tip.getAttribute('role')).toBe('note')
    expect(tip.textContent).toContain('New posts from your Clique earn you 4 CP per qualified view.')
    expect(JSON.parse(window.localStorage.getItem(EDU)!).seen['guide.tip.clique']).toBeTruthy()
    // Focus is never moved by a tip.
    expect(document.activeElement).toBe(document.body)
    fireEvent.click(screen.getByTestId('first-use-clique-dismiss'))
    expect(screen.queryByTestId('first-use-clique')).toBeNull()
    view.unmount()
    render(
      <Area api={api}>
        <CliqueFirstUseTip />
      </Area>,
    )
    await settle()
    expect(screen.queryByTestId('first-use-clique')).toBeNull()
  })

  it('one tip at a time: the second waits for a later visit', async () => {
    render(
      <Area api={fakeApi({ guideV2: true })}>
        <FirstUseTip item="a">First</FirstUseTip>
        <FirstUseTip item="b">Second</FirstUseTip>
      </Area>,
    )
    expect(await screen.findByTestId('first-use-a')).toBeTruthy()
    expect(screen.queryByTestId('first-use-b')).toBeNull()
  })

  it('a tip the completed tour already said is recorded without showing; nothing shows while the tour is open', async () => {
    const api = fakeApi({ guideV2: true }, { myMilestones: vi.fn(async () => ({ welcomeCompletedAt: null, tourCompletedAt: '2026-12-01T00:00:00Z', tourDismissedAt: null })) } as never)
    render(
      <Area api={api}>
        <TourProvider>
          <SplitFirstUseTip />
        </TourProvider>
      </Area>,
    )
    await waitFor(() => expect(readEducation(ME.id).seen).toHaveProperty(['guide.tip.split']))
    expect(screen.queryByTestId('first-use-split')).toBeNull()
    cleanup()
    window.localStorage.clear()
    resetFirstUseTipForTests()
    function OpenTour() {
      const tour = useTour()
      return (
        <button type="button" onClick={tour?.start}>
          Open
        </button>
      )
    }
    render(
      <Area api={fakeApi({ guideV2: true })}>
        <TourProvider>
          <OpenTour />
          <FirstUseTip item="later">Later</FirstUseTip>
        </TourProvider>
      </Area>,
    )
    // Opened before the tip's first chance: it waits.
    fireEvent.click(screen.getByRole('button', { name: 'Open' }))
    await settle()
    expect(screen.queryByTestId('first-use-later')).toBeNull()
  })

  it('the React icon’s own tip is not repeated after the tour’s practice stop explained it (on only)', async () => {
    function Go() {
      const tour = useTour()
      return (
        <button type="button" onClick={() => tour?.go(tour.steps.findIndex((x) => x.key === 'engage'))}>
          Practice stop
        </button>
      )
    }
    const KEY = `splitpost.tip.reaction_icon.${ME.id}`
    for (const guideV2 of [false, true]) {
      window.localStorage.clear()
      conn.current = { loyalty: null, boost: null }
      render(
        <Area api={fakeApi({ guideV2 })}>
          <TourProvider>
            <Go />
            <GuideMoments />
          </TourProvider>
        </Area>,
      )
      await settle()
      fireEvent.click(screen.getByRole('button', { name: 'Practice stop' }))
      await settle()
      expect(screen.getByTestId('app-tour').getAttribute('data-stop')).toBe('engage')
      expect(window.localStorage.getItem(KEY)).toBe(guideV2 ? 'seen' : null)
      cleanup()
    }
  })

  it('shares the record with the education moments, so neither overwrites the other', async () => {
    window.localStorage.setItem(EDU, JSON.stringify({ v: 1, firstDay: '2026-12-01', seen: { first_follow: '2026-12-02T00:00:00Z' } }))
    render(
      <Area api={fakeApi({ guideV2: true })}>
        <FirstUseTip item="x">X</FirstUseTip>
      </Area>,
    )
    await screen.findByTestId('first-use-x')
    const seen = readEducation(ME.id).seen as Record<string, string>
    expect(seen.first_follow).toBe('2026-12-02T00:00:00Z')
    expect(seen['guide.tip.x']).toBeTruthy()
  })
})

// ---------------------------------------------------------------------------
describe('7. milestone celebrations, once each', () => {
  function Moments({ api }: { api: AppApi }) {
    return (
      <Area api={api}>
        <GuideMoments />
      </Area>
    )
  }

  it('off: nothing is said or recorded', async () => {
    conn.current = { loyalty: loyalty({ balance: 600 }), boost: null }
    render(<Moments api={fakeApi({ guideV2: false })} />)
    await settle()
    expect(said).toEqual([])
    expect(window.localStorage.getItem(EDU)).toBeNull()
  })

  it('on: what was reached before is recorded silently; a milestone crossed later is celebrated once', async () => {
    conn.current = { loyalty: loyalty({ balance: 120 }), boost: null }
    const api = fakeApi({ guideV2: true })
    const view = render(<Moments api={api} />)
    await waitFor(() => expect(readEducation(ME.id).seen).toHaveProperty(['guide.milestones.cp']))
    expect(said).toEqual([])
    conn.current = { loyalty: loyalty({ balance: 520 }), boost: null }
    view.rerender(<Moments api={api} />)
    await waitFor(() => expect(said).toEqual([['500 Connection Points', 'Milestone reached. Thanks for staying connected.']]))
    view.rerender(<Moments api={api} />)
    conn.current = { loyalty: loyalty({ balance: 530 }), boost: null }
    view.rerender(<Moments api={api} />)
    await settle()
    expect(said).toHaveLength(1)
    // Lifetime, where the server sends it, is the figure (settlement never lowers it).
    conn.current = { loyalty: loyalty({ balance: 10, lifetime: 1000 }), boost: null }
    view.rerender(<Moments api={api} />)
    await waitFor(() => expect(said.at(-1)?.[0]).toBe('1,000 Connection Points'))
  })

  it('on, today’s rules: reaching Boost Plus with a creator is celebrated once', async () => {
    const boost = (status: string) => ({ creators: [{ creator: 'c1', name: 'Grace Hopper', status, earning: true, enjoyed: null, needed: null }] })
    conn.current = { loyalty: loyalty(), boost: boost('building') }
    const api = fakeApi({ guideV2: true })
    const view = render(<Moments api={api} />)
    await waitFor(() => expect(readEducation(ME.id).seen).toHaveProperty(['guide.milestones.boost']))
    conn.current = { loyalty: loyalty(), boost: boost('boosted') }
    view.rerender(<Moments api={api} />)
    await waitFor(() => expect(said).toEqual([['Boost Plus', 'You reached Boost Plus with Grace.']]))
    view.unmount()
    render(<Moments api={api} />)
    await settle()
    expect(said).toHaveLength(1)
  })
})
