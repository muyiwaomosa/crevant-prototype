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
import type { AdTestReport, AppApi, Features, Post } from '../api'
import { TEST_ADS } from '../testAds'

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
    adTest: vi.fn(async (): Promise<{ hidden: string[] } | null> => ({ hidden: [] })),
    adTestSeen: vi.fn(async (_id: string, _ad: string, _slot: number) => {}),
    adTestMark: vi.fn(async (_id: string, _what: 'click' | 'pass' | 'hide') => {}),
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

  it('counts one as seen after half of it was up for a second, once, then as passed when they scroll on', async () => {
    const api = makeApi(ON)
    await open(api)
    await home()
    const [ad] = await screen.findAllByTestId('test-ad')
    await show(ad, 0.6)
    await wait(300)
    await show(ad, 0.2)
    await wait(1000)
    expect(api.adTestSeen).not.toHaveBeenCalled()
    await over(ad)
    expect(api.adTestMark).not.toHaveBeenCalled()
    await show(ad, 0.6)
    await wait(1100)
    await show(ad, 0.9)
    await wait(1100)
    expect(vi.mocked(api.adTestSeen).mock.calls).toEqual([[expect.stringMatching(/^[0-9a-f-]{36}$/), TEST_ADS[0].id, 1]])
    await over(ad)
    await over(ad)
    expect(vi.mocked(api.adTestMark).mock.calls).toEqual([[vi.mocked(api.adTestSeen).mock.calls[0][0], 'pass']])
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
    expect(api.adTestSeen).toHaveBeenCalledTimes(1)
    expect(vi.mocked(api.adTestMark).mock.calls).toEqual([[vi.mocked(api.adTestSeen).mock.calls[0][0], 'click']])
  })

  it('"Why am I seeing this?" explains and is not a tap', async () => {
    const api = makeApi(ON)
    await open(api)
    await home()
    fireEvent.click(within((await screen.findAllByTestId('test-ad'))[0]).getByRole('button', { name: 'Why am I seeing this?' }))
    expect((await screen.findByTestId('test-ad-about')).textContent).toContain('nothing about you chooses them')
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
    expect(vi.mocked(api.adTestMark).mock.calls[0][1]).toBe('hide')
    expect(screen.getAllByTestId('test-ad').map((a) => a.dataset.ad)).toEqual([TEST_ADS[1].id])
    cleanup()
    clearLoadCache()
    await open(makeApi(ON, { adTest: async () => ({ hidden: [TEST_ADS[0].id] }) }))
    await home()
    expect((await screen.findAllByTestId('test-ad')).map((a) => a.dataset.ad)).not.toContain(TEST_ADS[0].id)
  })

  it.each([
    ['the switch is off', { ...ON, adTest: false }, {}],
    ['the database lacks them, or this member can\'t be shown them', ON, { adTest: async () => null }],
    ['the look they were drawn for is off', { adTest: true }, {}],
    ['all of them were hidden', ON, { adTest: async () => ({ hidden: TEST_ADS.map((a) => a.id) }) }],
  ])('nothing shows when %s', async (_w, switches, extra) => {
    const api = makeApi(switches, extra)
    await open(api)
    await home()
    await wait(50)
    expect(screen.queryByTestId('test-ad')).toBeNull()
    expect(api.adTestSeen).not.toHaveBeenCalled()
  })
})

describe('the founder\'s results', () => {
  const report: AdTestReport = { on: true, since: at, members: 14, seen: 4000, clicks: 36, passed: 3520, hidden: 80, postViews: 20000, byAd: [{ ad: 'baking', seen: 4000, clicks: 36, hidden: 80 }] }
  it('shows what people did and what real ads would bring in', async () => {
    await open(makeApi(ON, { founderAdTest: async () => report }, true), '/app/control/ad-test')
    expect((await screen.findByTestId('ad-test-totals')).textContent).toBe('Ads seen4,000Clicks36Rate0.9%')
    expect(screen.getByTestId('ad-test-money').textContent).toContain('$10.00$2.00$1.00')
    expect(screen.getByTestId('ad-test-target').textContent).toBe('$50.00$10.00$5.00')
    expect(screen.getByTestId('ad-test-away').textContent).toBe('Kept scrolling after an ad88.0%Hid an ad2.0%')
    expect(screen.getByTestId('ad-test-each').textContent).toContain('Nettlewood Bakes')
    const r = await axe.run(screen.getByTestId('ad-test-results'), { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } })
    expect(r.violations.map((v) => v.id)).toEqual([])
  })
  it('says so when it is early, off or empty', async () => {
    await open(makeApi(ON, { founderAdTest: async () => ({ ...report, on: false, members: 2, seen: 12, clicks: 1, byAd: null }) }, true), '/app/control/ad-test')
    const page = await screen.findByTestId('ad-test-totals').then(() => screen.getByTestId('ad-test-results').textContent)
    expect(page).toContain('Early days')
    expect(page).toContain('Test ads are switched off')
    expect(page).toContain('at least 10 members')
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
