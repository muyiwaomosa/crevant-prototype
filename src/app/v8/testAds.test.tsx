// @vitest-environment jsdom
// Test ads in the feed (ad_test): in the real members area, where they go, what is counted, hiding one, the notice; nothing
// at all while off, on a database without them or for a member who can't be shown them; and the founder's results.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import axe from 'axe-core'
import { AuthProvider } from '../../auth/AuthProvider'
import MemberRoutes from '../MemberRoutes'
import { clearLoadCache } from '../loadCache'
import { clearSessionCaches } from '../sessionCaches'
import type { AdTestReport, AdTestState, AppApi, Features, Post } from '../api'
import { TEST_ADS } from '../testAds'
import { adPreviewKey } from './testAdPreview'

const ME = { id: '00000000-0000-4000-8000-000000000001', username: 'ada', displayName: 'Ada Okafor' }
const at = new Date().toISOString()
const author = { id: '00000000-0000-4000-8000-000000000101', username: 'priya', displayName: 'Priya Example' }
const posts = Array.from({ length: 12 }, (_, i) => ({ id: `p${i + 1}`, author, body: `Post number ${i + 1}`, createdAt: new Date(Date.now() - i * 3600_000).toISOString(), likeCount: 0, commentCount: 0, likedByMe: false, authorInMyClique: false, isMine: false }) as Post)
const ON = { designV2: true, designV3: true, adTest: true }

function makeApi(switches: Partial<Features>, extra: Partial<AppApi> = {}, founder = false) {
  const known = {
    accessState: async () => ({ status: 'active', expiresAt: null }),
    ownProfile: async () => ({ ...ME, createdAt: at }) as never,
    me: async () => ({ id: ME.id, username: ME.username, displayName: ME.displayName, complete: true, followingCount: 2, followerCount: 4, cliqueCount: 0, postCount: 1 }),
    myMilestones: async () => ({ welcomeCompletedAt: at, tourCompletedAt: at, tourDismissedAt: null }) as never,
    myDetails: async () => ({ identity: 'both', bio: null, followReason: null, topics: ['food'], onboarded: true }) as never,
    feedbackAccess: async () => ({ available: true, founder }),
    moderationAccess: async () => ({ available: true, moderator: false }),
    features: async () => ({ ads: false, sharing: true, photos: true, rewards: true, ...switches }) as Features,
    myNotices: async () => [], relationships: async () => [], unseenCreators: async () => [], following: async () => [], homePriority: async () => [],
    homeFeed: async (before?: unknown) => (before ? [] : posts),
    avatarLinks: async () => ({}), photoLinks: async () => ({}), videoLinks: async () => ({}),
    adTest: vi.fn(async (): Promise<AdTestState | null> => ({ show: true, every: 5, hidden: [] })),
    adTestVisit: vi.fn(async (_id: string, _s: number) => {}),
    adTestShown: vi.fn(async (_id: string, _ad: string, _slot: number) => {}),
    adTestMark: vi.fn(async (_id: string, _what: 'view' | 'click' | 'pass' | 'stay' | 'hide') => {}),
    ...extra,
  }
  return new Proxy(known, { get: (t, k: string) => (k in t ? t[k as keyof typeof t] : async () => null) }) as unknown as AppApi & typeof known
}
const SESSION = { access_token: 't', refresh_token: 'r', user: { id: ME.id, email: 'ada@example.test' } }
const auth = { auth: { getSession: async () => ({ data: { session: SESSION }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } } as unknown as SupabaseClient
async function open(api: AppApi, path = '/app') {
  for (const k of [`splitpost.tour.${ME.id}`, `splitpost.welcome.${ME.id}`]) window.localStorage.setItem(k, 'seen')
  window.localStorage.setItem(`splitpost.first-steps.${ME.id}`, 'hidden')
  render(
    <AuthProvider client={auth}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/app/*" element={<MemberRoutes api={api} />} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  )
  await screen.findByTestId('member-bar')
}
const home = () => waitFor(() => expect(screen.getByTestId('home-feed').dataset.loaded).toBe('true'), { timeout: 3000 })
const wait = (ms: number) => act(async () => new Promise((r) => setTimeout(r, ms)))

/** The observers watching test ads: `show` says how much of one is on screen, `over` that it left over the top. */
type Entry = { isIntersecting: boolean; intersectionRatio: number; boundingClientRect: { height: number; bottom: number } }
let watchers: Array<{ el: Element; cb: (e: Entry[]) => void }> = []
const tell = (el: Element, e: Entry) => act(async () => watchers.filter((w) => w.el === el).forEach((w) => w.cb([e])))
const show = (el: Element, ratio: number) => tell(el, { isIntersecting: ratio > 0, intersectionRatio: ratio, boundingClientRect: { height: 400, bottom: 600 } })
const over = (el: Element) => tell(el, { isIntersecting: false, intersectionRatio: 0, boundingClientRect: { height: 400, bottom: -10 } })

beforeEach(() => {
  window.localStorage.clear()
  watchers = []
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(private cb: (e: Entry[]) => void) {}
      observe(el: Element) {
        watchers.push({ el, cb: this.cb })
      }
      unobserve() {}
      disconnect() {
        watchers = watchers.filter((w) => w.cb !== this.cb)
      }
      takeRecords() {
        return []
      }
    },
  )
  vi.spyOn(Math, 'random').mockReturnValue(0)
})
afterEach(() => {
  cleanup()
  clearLoadCache()
  clearSessionCaches()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("the founder's preview", () => {
  const settings = { every: 3, control: 0, cpmCents: 600, cpcCents: 50, creator: 50, fanPool: 0 }
  const report = async () => ({ settings }) as unknown as AdTestReport
  const NOT_YET: Partial<Features> = { ...ON, adTest: false }
  const nothingSent = (api: ReturnType<typeof makeApi>) => {
    for (const f of [api.adTestShown, api.adTestMark, api.adTestVisit]) expect(f).not.toHaveBeenCalled()
  }
  const turnOn = () => window.localStorage.setItem(adPreviewKey(ME.id), 'on')

  it.each([['off', NOT_YET], ['on', ON]] as const)('shows the real ads in the real places with the switch %s, and sends nothing whatever they do', async (_w, switches) => {
    turnOn()
    const api = makeApi(switches, { founderAdTest: report }, true)
    await open(api)
    await home()
    const ads = await screen.findAllByTestId('test-ad')
    expect(ads.map((a) => [a.dataset.slot, a.dataset.ad])).toEqual(TEST_ADS.slice(0, 3).map((a, i) => [String(i + 1), a.id]))
    await show(ads[0], 0.6)
    await wait(1100)
    await over(ads[0])
    fireEvent.click(within(ads[1]).getByRole('button', { name: TEST_ADS[1].button }))
    expect((await screen.findByTestId('test-ad-about')).textContent).toContain('This is your preview')
    fireEvent.click(within(ads[2]).getByRole('button', { name: /^Hide/ }))
    await waitFor(() => expect(screen.getAllByTestId('test-ad')).toHaveLength(2))
    cleanup()
    await wait(0)
    nothingSent(api)
    expect(api.adTest).not.toHaveBeenCalled()
  })

  it('does nothing for anyone else, even with the choice set on the device', async () => {
    turnOn()
    const founderAdTest = vi.fn(report)
    const api = makeApi(NOT_YET, { founderAdTest })
    await open(api)
    await home()
    await wait(50)
    expect(screen.queryByTestId('test-ad')).toBeNull()
    expect(founderAdTest).not.toHaveBeenCalled()
    cleanup()
    // A member who may be shown them still gets the counted ones.
    const member = makeApi(ON, { founderAdTest })
    await open(member)
    await home()
    expect(await screen.findAllByTestId('test-ad')).toHaveLength(2)
    expect(member.adTest).toHaveBeenCalled()
  })

  it('shows nothing when the database refuses, or while it has not said who this is', async () => {
    turnOn()
    const refused = makeApi(ON, { founderAdTest: async () => Promise.reject(new Error('founder_only')) }, true)
    await open(refused)
    await home()
    await wait(50)
    expect(screen.queryByTestId('test-ad')).toBeNull()
    nothingSent(refused)
    cleanup()
    const waiting = makeApi(ON, { founderAdTest: report, feedbackAccess: () => new Promise<never>(() => {}) }, true)
    await open(waiting)
    await home()
    await wait(50)
    expect(screen.queryByTestId('test-ad')).toBeNull()
    nothingSent(waiting)
  })

  it('is turned on and off in Control Center, for this account, changing no switch', async () => {
    const founderSetSwitch = vi.fn(async () => {})
    await open(makeApi(NOT_YET, { founderAdTest: report, founderSetSwitch }, true), '/app/control')
    const toggle = await screen.findByRole('switch', { name: 'Preview test ads' })
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByRole('link', { name: 'See them on Home' }))
    await home()
    expect(await screen.findAllByTestId('test-ad')).toHaveLength(3)
    cleanup()
    await open(makeApi(NOT_YET, { founderAdTest: report }, true), '/app/control')
    fireEvent.click(await screen.findByRole('switch', { name: 'Preview test ads' }))
    expect(window.localStorage.getItem(adPreviewKey(ME.id))).toBeNull()
    expect(founderSetSwitch).not.toHaveBeenCalled()
  })

  it('has no toggle for a member, or on a database without the test ads', async () => {
    await open(makeApi(ON, { founderAdTest: report }), '/app/control')
    await wait(50)
    expect(screen.queryByRole('switch', { name: 'Preview test ads' })).toBeNull()
    cleanup()
    await open(makeApi(ON, { founderAdTest: async () => null }, true), '/app/control')
    await screen.findByTestId('member-bar')
    await wait(50)
    expect(screen.queryByRole('switch', { name: 'Preview test ads' })).toBeNull()
  })
})

describe('test ads on Home', () => {
  it('one after every 5 posts, labelled, a different one each time, and every post still there', async () => {
    await open(makeApi(ON))
    await home()
    const ads = await screen.findAllByTestId('test-ad')
    expect(ads.map((a) => [a.dataset.slot, a.dataset.ad])).toEqual([['1', TEST_ADS[0].id], ['2', TEST_ADS[1].id]])
    for (const a of ads) expect(within(a).getByText('Test ad')).toBeTruthy()
    const order = [...document.querySelectorAll('[data-post-id], [data-testid="test-ad"]')].map((e) => (e as HTMLElement).dataset.postId ?? 'ad')
    expect([...new Set(order.filter((x) => x !== 'ad'))]).toEqual(posts.map((p) => p.id))
    expect(order.indexOf('ad')).toBeGreaterThan(order.indexOf('p5'))
    expect(order.indexOf('ad')).toBeLessThan(order.indexOf('p6'))
    const r = await axe.run(ads[0], { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } })
    expect(r.violations.map((v) => v.id)).toEqual([])
  })

  it('an impression as soon as it is on screen, viewable after half of it was up for a second, each once, then passed when they scroll on', async () => {
    const api = makeApi(ON)
    await open(api)
    await home()
    const [ad] = await screen.findAllByTestId('test-ad')
    expect(api.adTestShown).not.toHaveBeenCalled()
    await show(ad, 0.6)
    await wait(300)
    await show(ad, 0.2)
    await wait(1000)
    expect(vi.mocked(api.adTestShown).mock.calls).toEqual([[expect.stringMatching(/^[0-9a-f-]{36}$/), TEST_ADS[0].id, 1]])
    await over(ad)
    expect(api.adTestMark).not.toHaveBeenCalled()
    await show(ad, 0.6)
    await wait(1100)
    await show(ad, 0.9)
    await wait(1100)
    await over(ad)
    await over(ad)
    const id = vi.mocked(api.adTestShown).mock.calls[0][0]
    expect(vi.mocked(api.adTestMark).mock.calls).toEqual([[id, 'view'], [id, 'pass']])
    expect(api.adTestShown).toHaveBeenCalledTimes(1)
  })

  it('going to another screen from an ad in view is carrying on, not leaving', async () => {
    const api = makeApi(ON)
    await open(api)
    await home()
    const [ad] = await screen.findAllByTestId('test-ad')
    await show(ad, 0.6)
    await wait(1100)
    cleanup()
    await wait(0)
    expect(vi.mocked(api.adTestMark).mock.calls.map((c) => c[1])).toEqual(['view', 'stay'])
  })

  it('follows how often the founder set', async () => {
    await open(makeApi(ON, { adTest: async () => ({ show: true, every: 3, hidden: [] }) }))
    await home()
    expect(await screen.findAllByTestId('test-ad')).toHaveLength(3)
  })

  it('the ad free group sees none, and its visits are counted like everyone\'s', async () => {
    const api = makeApi(ON, { adTest: async () => ({ show: false, every: 5, hidden: [] }) })
    await open(api)
    await home()
    await wait(50)
    expect(screen.queryByTestId('test-ad')).toBeNull()
    expect(vi.mocked(api.adTestVisit).mock.calls).toEqual([[expect.stringMatching(/^[0-9a-f-]{36}$/), 0]])
  })

  it('a tap counts, says it was a test, and goes nowhere', async () => {
    const api = makeApi(ON)
    await open(api)
    await home()
    const [ad] = await screen.findAllByTestId('test-ad')
    fireEvent.click(within(ad).getByRole('button', { name: TEST_ADS[0].button }))
    const sheet = await screen.findByTestId('test-ad-about')
    expect(sheet.textContent).toContain('This was a test ad')
    expect(sheet.textContent).toContain('Nothing is for sale')
    expect(ad.querySelector('a')).toBeNull()
    await wait(0)
    expect(api.adTestShown).toHaveBeenCalledTimes(1)
    expect(vi.mocked(api.adTestMark).mock.calls).toEqual([[vi.mocked(api.adTestShown).mock.calls[0][0], 'click']])
  })

  it('"Why am I seeing this?" explains and is not a tap', async () => {
    const api = makeApi(ON)
    await open(api)
    await home()
    fireEvent.click(within((await screen.findAllByTestId('test-ad'))[0]).getByRole('button', { name: 'Why am I seeing this?' }))
    expect((await screen.findByTestId('test-ad-about')).textContent).toContain('Nothing about you chooses the ads')
    await wait(0)
    expect(api.adTestMark).not.toHaveBeenCalled()
  })

  it('a hidden ad goes at once, the others stay, and it is not shown next time', async () => {
    const api = makeApi(ON)
    await open(api)
    await home()
    const [ad] = await screen.findAllByTestId('test-ad')
    fireEvent.click(within(ad).getByRole('button', { name: /^Hide/ }))
    await wait(0)
    expect(vi.mocked(api.adTestMark).mock.calls.map((c) => c[1])).toEqual(['hide'])
    expect(screen.getAllByTestId('test-ad').map((a) => a.dataset.ad)).toEqual([TEST_ADS[1].id])
    cleanup()
    clearLoadCache()
    await open(makeApi(ON, { adTest: async () => ({ show: true, every: 5, hidden: [TEST_ADS[0].id] }) }))
    await home()
    expect((await screen.findAllByTestId('test-ad')).map((a) => a.dataset.ad)).not.toContain(TEST_ADS[0].id)
  })

  it.each([
    ['the switch is off', { ...ON, adTest: false }, {}],
    ['the database lacks them, or this member can\'t be shown them', ON, { adTest: async () => null }],
    ['the look they were drawn for is off', { adTest: true }, {}],
    ['all of them were hidden', ON, { adTest: async () => ({ show: true, every: 5, hidden: TEST_ADS.map((a) => a.id) }) }],
  ])('nothing shows when %s', async (_w, switches, extra) => {
    const api = makeApi(switches, extra)
    await open(api)
    await home()
    await wait(50)
    expect(screen.queryByTestId('test-ad')).toBeNull()
    if (_w !== 'all of them were hidden' && _w !== 'the look they were drawn for is off') expect(api.adTestVisit).not.toHaveBeenCalled()
    expect(api.adTestShown).not.toHaveBeenCalled()
  })
})

describe('the founder\'s results', () => {
  const g = { members: 20, visits: 60, seconds: 14700, actions: 30, views: 400, day1Due: 20, day1Back: 9, day7Due: 10, day7Back: 3 }
  const report: AdTestReport = {
    on: true, since: at, members: 20, shown: 4600, viewed: 4000, clicks: 40, passed: 3520, hidden: 80, settled: 3900, abandoned: 195, contentViews: 22000, contentViewsAds: 20000,
    byAd: [{ ad: 'baking', shown: 4600, viewed: 4000, clicks: 40, hidden: 80 }], groups: { ads: g, control: { ...g, seconds: 18000, day1Back: 12 } },
    settings: { every: 5, control: 10, cpmCents: 600, cpcCents: 50, creator: 50, fanPool: 0 }, everySince: at, controlSince: at,
  }
  const text = (id: string) => screen.getByTestId(id).textContent
  it('keeps what was measured apart from what is simulated', async () => {
    await open(makeApi(ON, { founderAdTest: async () => report }, true), '/app/control/ad-test')
    await screen.findByTestId('ad-test-totals')
    for (const id of ['ad-test-totals', 'ad-test-each', 'ad-test-away', 'ad-test-views', 'ad-test-groups']) expect(text(id)).toMatch(/^Measured/)
    expect(text('ad-test-money')).toMatch(/^Simulated/)
    expect(text('ad-test-totals')).toContain('screen4,600')
    expect(text('ad-test-totals')).toContain('for a second4,000')
    expect(text('ad-test-totals')).toContain('each member reached200.0')
    expect(text('ad-test-totals')).toContain('viewable impressions1.0%')
    expect(text('ad-test-each')).toContain('Nettlewood Bakes4,000401.0%2.0%')
    expect(text('ad-test-away')).toContain('Hid the ad2.0%')
    expect(text('ad-test-away')).toContain('of seeing the ad5.0%')
    expect(text('ad-test-views')).toContain('someone else22,000')
    expect(text('ad-test-groups')).toContain('Average visit4m 05s5m 00s')
    expect(text('ad-test-groups')).toContain('Came back the next day45.0%60.0%')
    const r = await axe.run(screen.getByTestId('ad-test-results'), { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } })
    expect(r.violations.map((v) => v.id)).toEqual([])
  })
  it('each price and the split move on their own, and are kept only when saved', async () => {
    const founderAdTestSave = vi.fn(async () => {})
    await open(makeApi(ON, { founderAdTest: async () => report, founderAdTestSave }, true), '/app/control/ad-test')
    const row = async (name: string) => (await within(await screen.findByTestId('ad-test-table')).findByRole('rowheader', { name })).closest('tr')!.textContent
    expect(await row('1,000 content views bring in')).toBe('1,000 content views bring inCA$1.20CA$1.00')
    expect(await row('Price needed for CA$10.00')).toBe('Price needed for CA$10.00CA$50.00CA$5.00')
    fireEvent.change(screen.getByLabelText('Per 1,000 ads (CPM)'), { target: { value: '10' } })
    expect(await row('1,000 content views bring in')).toBe('1,000 content views bring inCA$2.00CA$1.00')
    fireEvent.change(screen.getByLabelText('Creators, %'), { target: { value: '40' } })
    fireEvent.change(screen.getByLabelText('Fan pool, %'), { target: { value: '20' } })
    expect(await row('Fan pool, 20%')).toBe('Fan pool, 20%CA$0.40CA$0.20')
    expect(await row('Splitpost, 40%')).toBe('Splitpost, 40%CA$0.80CA$0.40')
    expect(founderAdTestSave).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Keep these numbers' }))
    await wait(0)
    expect(founderAdTestSave).toHaveBeenCalledWith({ ...report.settings, cpmCents: 1000, creator: 40, fanPool: 20 })
    fireEvent.change(screen.getByLabelText('Fan pool, %'), { target: { value: '70' } })
    expect(screen.getByRole('alert').textContent).toContain('more than 100%')
    expect(screen.queryByTestId('ad-test-table')).toBeNull()
  })
  it('how often and the ad free group are set here, within bounds', async () => {
    const founderAdTestSave = vi.fn(async () => {})
    await open(makeApi(ON, { founderAdTest: async () => report, founderAdTestSave }, true), '/app/control/ad-test')
    const form = within(await screen.findByTestId('ad-test-settings'))
    const save = form.getByRole<HTMLButtonElement>('button', { name: 'Save' })
    fireEvent.change(form.getByLabelText('One ad after this many posts'), { target: { value: '2' } })
    expect(save.disabled).toBe(true)
    fireEvent.change(form.getByLabelText('One ad after this many posts'), { target: { value: '8' } })
    fireEvent.change(form.getByLabelText('Members kept ad free, %'), { target: { value: '20' } })
    expect(form.getByRole('status').textContent).toContain('new comparison')
    fireEvent.click(save)
    await wait(0)
    expect(founderAdTestSave).toHaveBeenCalledWith({ ...report.settings, every: 8, control: 20 })
  })
  it('says so when it is early, off, without groups or empty', async () => {
    await open(makeApi(ON, { founderAdTest: async () => ({ ...report, on: false, members: 2, viewed: 12, clicks: 0, byAd: null, groups: null }) }, true), '/app/control/ad-test')
    await screen.findByTestId('ad-test-totals')
    expect(text('ad-test-results')).toContain('Early days')
    expect(text('ad-test-results')).toContain('Test ads are switched off')
    expect(text('ad-test-each')).toContain('at least 10 members')
    expect(text('ad-test-groups')).toContain('both groups have at least 10')
    cleanup()
    await open(makeApi(ON, { founderAdTest: async () => ({ ...report, contentViewsAds: 0, groups: null, settings: { ...report.settings, control: 0 } }) }, true), '/app/control/ad-test')
    await screen.findByTestId('ad-test-totals')
    expect(text('ad-test-groups')).toContain('no ad free group')
    expect(text('ad-test-money')).toContain('fills in once')
    cleanup()
    await open(makeApi(ON, { founderAdTest: async () => null }, true), '/app/control/ad-test')
    expect(await screen.findByText(/isn.t ready here yet/)).toBeTruthy()
  })
  it('is the founder\'s alone', async () => {
    const founderAdTest = vi.fn(async () => report)
    await open(makeApi(ON, { founderAdTest }), '/app/control/ad-test')
    expect(await screen.findByText('Only the founder can see this.')).toBeTruthy()
    expect(founderAdTest).not.toHaveBeenCalled()
  })
})
