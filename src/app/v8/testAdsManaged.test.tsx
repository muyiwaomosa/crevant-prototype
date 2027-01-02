// @vitest-environment jsdom
// The founder's test ad campaigns (20270204000000) in the real members area: a real business's ad opens its website in a new tab and
// tells it nothing, Discover, fair turns, the founder's preview, and Control Center's Ad campaigns page.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import axe from 'axe-core'
import { AuthProvider } from '../../auth/AuthProvider'
import MemberRoutes from '../MemberRoutes'
import { clearLoadCache } from '../loadCache'
import { clearSessionCaches } from '../sessionCaches'
import type { AdCampaign, AdCampaignDraft, AdCampaigns, AdTestState, AppApi, Features, Post } from '../api'
import type { TestAdCopy } from '../testAds'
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

const PESA: TestAdCopy = { id: 'pesa_family', name: 'pesa', line: 'Send money to friends and family.', button: 'Visit pesa.co', image: 'https://files.test/pesa/family.webp', alt: 'Two people laughing', url: 'https://www.pesa.co/' }
const PESA2: TestAdCopy = { ...PESA, id: 'pesa_wallet', line: 'Hold multiple currencies.' }
const MADE: TestAdCopy = { id: 'walks', name: 'Hollowfern Trails', line: 'Guided weekend walks', button: 'See the walks', image: '/media/x.jpg', alt: 'A trail' }
const managed = (extra: Partial<AdTestState> = {}) => ({ adTest: vi.fn(async (): Promise<AdTestState | null> => ({ show: true, every: 5, hidden: [], discover: false, ads: [PESA, PESA2, MADE], ...extra })) })

describe('a real business in a test ad', () => {
  it('opens its website in a new tab, tells it nothing, says it is independent, and counts the tap once', async () => {
    const api = makeApi(ON, managed())
    await open(api)
    await home()
    const [ad] = await screen.findAllByTestId('test-ad')
    expect(within(ad).getByText('Test ad')).toBeTruthy()
    expect(within(ad).getByText('Independent test ad. Not sponsored or endorsed by pesa.')).toBeTruthy()
    const link = within(ad).getByRole('link', { name: 'Visit pesa.co (opens in a new tab)' })
    for (const a of ad.querySelectorAll('a')) {
      expect(a.getAttribute('href')).toBe('https://www.pesa.co/')
      expect([a.target, a.rel, a.getAttribute('referrerpolicy')]).toEqual(['_blank', 'noopener noreferrer', 'no-referrer'])
    }
    fireEvent.click(link)
    await wait(0)
    expect(screen.queryByTestId('test-ad-about')).toBeNull()
    expect(vi.mocked(api.adTestShown).mock.calls).toEqual([[expect.any(String), 'pesa_family', 1, 'home']])
    expect(vi.mocked(api.adTestMark).mock.calls.map((c) => c[1])).toEqual(['click'])
    // Still on Home, with the feed as it was.
    expect(screen.getByTestId('home-feed')).toBeTruthy()
    const r = await axe.run(ad, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } })
    expect(r.violations.map((v) => v.id)).toEqual([])
    fireEvent.click(within(ad).getByRole('button', { name: 'Why am I seeing this?' }))
    const why = await screen.findByTestId('test-ad-about')
    expect(why.textContent).toContain('pesa is a real business, but it isn\u2019t paying Splitpost'.replace('\u2019', "'"))
    expect(why.textContent).toContain('has its own privacy rules')
  })

  it('the next visit starts with the ad after the last one seen', async () => {
    const api = makeApi(ON, managed())
    await open(api)
    await home()
    const ads = await screen.findAllByTestId('test-ad')
    expect(ads.map((a) => a.dataset.ad)).toEqual(['pesa_family', 'pesa_wallet'])
    await show(ads[0], 0.6)
    await act(async () => void fireEvent.click(screen.getAllByRole('link', { name: 'Discover' })[0]))
    await waitFor(() => expect(screen.queryByTestId('home-feed')).toBeNull())
    await act(async () => void fireEvent.click(screen.getAllByRole('link', { name: 'Home' })[0]))
    await home()
    expect((await screen.findAllByTestId('test-ad')).map((a) => a.dataset.ad)).toEqual(['pesa_wallet', 'walks'])
  })
})

const topics = new Proxy({}, { get: () => async () => null }) as never
const DISCOVER = { ...ON, ux13Discover: true }
const feed = { discoverFeed: async () => posts.map((p) => ({ ...p, tier: 1 as const })), ux13Topics: topics }

describe('test ads on Discover', () => {
  const discover = async (api: AppApi) => {
    await open(api, '/app/discover')
    await screen.findByTestId('discover-for-you')
  }
  it('one after full rows, at least five posts apart, with every post still there once, counted as Discover', async () => {
    const api = makeApi(DISCOVER, { ...managed({ discover: true }), ...feed })
    await discover(api)
    const ads = await screen.findAllByTestId('test-ad')
    expect(ads).toHaveLength(1)
    const order = [...screen.getByTestId('discover-grid').querySelectorAll('[data-testid="mosaic-tile"], [data-testid="test-ad"]')].map((e) => (e as HTMLElement).dataset.testid)
    expect(order.indexOf('test-ad')).toBe(6)
    expect(order.filter((x) => x === 'mosaic-tile')).toHaveLength(12)
    await show(ads[0], 0.6)
    await wait(0)
    expect(vi.mocked(api.adTestShown).mock.calls[0][3]).toBe('discover')
  })
  it('none unless the founder turned it on there and the notice covers it', async () => {
    await discover(makeApi(DISCOVER, { ...managed(), ...feed }))
    await wait(50)
    expect(screen.queryByTestId('test-ad')).toBeNull()
    cleanup()
    // A database without campaigns has none there either.
    await discover(makeApi(DISCOVER, feed))
    await wait(50)
    expect(screen.queryByTestId('test-ad')).toBeNull()
  })
})

// The founder's side.
const campaign = (over: Partial<AdCampaign> = {}): AdCampaign => ({ ad: 'pesa_family', advertiser: 'A2', name: 'pesa', madeUp: false, headline: 'Support your family from abroad.', body: 'Send money.', cta: 'Visit pesa.co', url: 'https://www.pesa.co/', image: 'pesa/family.webp', imageAlt: 'Two people', video: '', enabled: false, imageReady: true, videoReady: false, copy: PESA, ...over })
const admin = (over: Partial<AdCampaigns> = {}): AdCampaigns => ({
  discover: false,
  advertisers: [{ id: 'A1', name: 'Hollowfern Trails', madeUp: true, permission: null, permissionAt: null }, { id: 'A2', name: 'pesa', madeUp: false, permission: null, permissionAt: null }],
  campaigns: [campaign({ ad: 'walks', advertiser: 'A1', name: 'Hollowfern Trails', madeUp: true, headline: 'Guided weekend walks', url: '', enabled: true, copy: MADE }), campaign()],
  files: [{ path: 'pesa/family.webp', type: 'image/webp' }, { path: 'pesa/family.mp4', type: 'video/mp4' }],
  results: [],
  ...over,
})
const report = async () => ({ settings: { every: 5, control: 0, cpmCents: 600, cpcCents: 50, creator: 50, fanPool: 0 } }) as never

describe('the founder\'s preview', () => {
  it('shows what is on and the real ads still waiting for permission, on Home and Discover, and counts nothing', async () => {
    window.localStorage.setItem(adPreviewKey(ME.id), 'on')
    const api = makeApi({ ...DISCOVER, adTest: false }, { founderAdTest: report, founderAdCampaigns: async () => admin(), ...feed }, true)
    await open(api)
    await home()
    const ads = await screen.findAllByTestId('test-ad')
    expect(ads.map((a) => a.dataset.ad)).toEqual(['walks', 'pesa_family'])
    fireEvent.click(within(ads[1]).getByRole('link', { name: /Visit pesa.co/ }))
    await show(ads[1], 0.6)
    cleanup()
    await open(api, '/app/discover')
    expect(await screen.findAllByTestId('test-ad')).toHaveLength(1)
    expect(api.adTestShown).not.toHaveBeenCalled()
    expect(api.adTestMark).not.toHaveBeenCalled()
  })
})

describe('Ad campaigns in Control Center', () => {
  const page = async (state: AdCampaigns, extra: Partial<AppApi> = {}, founder = true) => {
    const calls = { save: vi.fn(async (_: AdCampaignDraft) => 'x'), adv: vi.fn(async (_: unknown) => 'x'), discover: vi.fn(async (_: boolean) => {}) }
    await open(makeApi(ON, { founderAdCampaigns: async () => state, founderAdCampaignSave: calls.save, founderAdAdvertiserSave: calls.adv, founderAdDiscover: calls.discover, ...extra }, founder), '/app/control/ad-campaigns')
    return calls
  }
  it('keeps a real business\'s ads off until its permission is recorded, then lets each be turned on', async () => {
    const calls = await page(admin())
    const toggle = await screen.findByRole('switch', { name: 'Support your family from abroad.' })
    expect((toggle as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Edit pesa' }))
    fireEvent.change(screen.getByLabelText('Its permission'), { target: { value: 'Someone at pesa, by email, Jan 4' } })
    fireEvent.click(within(screen.getByTestId('ad-advertiser-form')).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.adv).toHaveBeenCalledWith({ id: 'A2', name: 'pesa', madeUp: false, permission: 'Someone at pesa, by email, Jan 4' }))
    cleanup()
    const allowed = admin()
    allowed.advertisers[1] = { ...allowed.advertisers[1], permission: 'Someone at pesa, by email, Jan 4', permissionAt: at }
    const next = await page(allowed)
    fireEvent.click(await screen.findByRole('switch', { name: 'Support your family from abroad.' }))
    await waitFor(() => expect(next.save).toHaveBeenCalledWith(expect.objectContaining({ ad: 'pesa_family', enabled: true, url: 'https://www.pesa.co/' })))
  })
  it('adds an ad off, refuses an address that could carry something, and turns Discover on by itself', async () => {
    const calls = await page(admin())
    fireEvent.click(await screen.findByRole('switch', { name: 'Also on Discover' }))
    await waitFor(() => expect(calls.discover).toHaveBeenCalledWith(true))
    fireEvent.click(await screen.findByRole('button', { name: 'Add an ad for pesa' }))
    const form = within(screen.getByTestId('ad-campaign-form'))
    const type = (label: string, value: string) => fireEvent.change(form.getByLabelText(label), { target: { value } })
    type('Headline', 'Money without borders.')
    type('Button', 'Visit pesa.co')
    type('Web address', 'https://www.pesa.co/?ref=ada')
    type('Picture', 'pesa/family.webp')
    type('What the picture shows', 'Two people')
    expect(form.getByRole('alert')).toBeTruthy()
    expect((form.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true)
    type('Web address', 'https://www.pesa.co/')
    fireEvent.click(form.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.save).toHaveBeenCalledWith({ ad: null, advertiser: 'A2', headline: 'Money without borders.', body: '', cta: 'Visit pesa.co', url: 'https://www.pesa.co/', image: 'pesa/family.webp', imageAlt: 'Two people', video: '', enabled: false }))
  })
  it('uploads a picture or video, refuses the wrong kind or size, and says when it fails', async () => {
    const send = vi.fn(async (_: File) => 'uploads/new.webp')
    const calls = await page(admin(), { founderAdFile: send })
    fireEvent.click(await screen.findByRole('button', { name: 'Add an ad for pesa' }))
    const form = within(screen.getByTestId('ad-campaign-form'))
    const choose = (label: string, file: File) => fireEvent.change(form.getByLabelText(label), { target: { files: [file] } })
    choose('Upload a video', new File(['x'], 'a.mov', { type: 'video/quicktime' }))
    expect(await form.findByText('Choose an MP4 video.')).toBeTruthy()
    const big = new File(['x'], 'a.webp', { type: 'image/webp' })
    Object.defineProperty(big, 'size', { value: 9e6 })
    choose('Upload a picture', big)
    expect(await form.findByText(/over 8 MB/)).toBeTruthy()
    expect(send).not.toHaveBeenCalled()
    choose('Upload a picture', new File(['x'], 'a.webp', { type: 'image/webp' }))
    expect(await form.findByText('Uploaded. Save to use it.')).toBeTruthy()
    expect((form.getByLabelText('Picture') as HTMLSelectElement).value).toBe('uploads/new.webp')
    const { AppApiError } = await import('../api')
    send.mockRejectedValueOnce(new AppApiError('storage_unavailable'))
    choose('Upload a video', new File(['x'], 'a.mp4', { type: 'video/mp4' }))
    expect(await form.findByText(/couldn't be uploaded/)).toBeTruthy()
    expect(calls.save).not.toHaveBeenCalled()
  })
  it('compares each ad on Home and Discover, best click rate first, and passes the accessibility check', async () => {
    await page(admin({ results: [{ ad: 'walks', place: 'home', shown: 120, viewed: 100, clicks: 1, hidden: 2, members: 20 }, { ad: 'pesa_family', place: 'discover', shown: 60, viewed: 50, clicks: 2, hidden: 0, members: 10 }] }))
    const rows = within(await screen.findByTestId('ad-campaign-results')).getAllByRole('row').slice(1).map((r) => r.textContent)
    expect(rows[0]).toBe('pesa: Support your family from abroad.Discover, 10 members, 5.0 times each5024.0%0.0%')
    expect(rows[1]).toBe('Hollowfern Trails: Guided weekend walksHome, 20 members, 5.0 times each10011.0%2.0%')
    const r = await axe.run(screen.getByTestId('ad-campaigns'), { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } })
    expect(r.violations.map((v) => v.id)).toEqual([])
  })
  it('is the founder\'s only, says when the database has none, and says why a save was refused', async () => {
    await page(admin(), {}, false)
    expect(await screen.findByText('Only the founder can see this.')).toBeTruthy()
    cleanup()
    await page(admin(), { founderAdCampaigns: async () => null })
    expect(await screen.findByText("Ad campaigns aren't ready here yet.")).toBeTruthy()
    cleanup()
    const { AppApiError } = await import('../api')
    await page(admin(), { founderAdDiscover: async () => Promise.reject(new AppApiError('ad_file_missing')) })
    fireEvent.click(await screen.findByRole('switch', { name: 'Also on Discover' }))
    expect(await screen.findByText(/The ad's picture isn't there yet/)).toBeTruthy()
  })
})
