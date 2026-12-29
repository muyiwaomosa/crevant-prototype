// @vitest-environment jsdom
// Phone notifications in the real members area: the offer once a post is up, the row in Settings, the page; and nothing
// at all while the switch is off, on a database without them, or for a member who can't have them yet.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import axe from 'axe-core'
import { AuthProvider } from '../../auth/AuthProvider'
import MemberRoutes from '../MemberRoutes'
import { clearLoadCache } from '../loadCache'
import { clearSessionCaches } from '../sessionCaches'
import { AppApiError, type AppApi, type Features, type PushState } from '../api'
import { notePublished, PUSH_ASK_KEY } from '../../push'
import { fakeBrowser, KEY, noBrowser } from '../../push.testkit'

const ME = { id: '00000000-0000-4000-8000-000000000001', username: 'ada', displayName: 'Ada Okafor' }
const at = new Date().toISOString()
const V3 = { designV2: true, designV3: true, visualFirst: true, pushNotifications: true }
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.1 Mobile/15E148 Safari/604.1'

function makeApi(switches: Partial<Features>, extra: Partial<AppApi> = {}) {
  let endpoint: string | null = null
  const state: PushState = { publicKey: KEY, thisDevice: false, choices: { reactions: true, comments: true, mentions: true, likes: true, follows: true, posts: false, quietHours: true, showWords: true } }
  const known = {
    accessState: async () => ({ status: 'active', expiresAt: null }),
    ownProfile: async () => ({ ...ME, createdAt: at }) as never,
    me: async () => ({ id: ME.id, username: ME.username, displayName: ME.displayName, complete: true, followingCount: 2, followerCount: 4, cliqueCount: 0, postCount: 1 }),
    myMilestones: async () => ({ welcomeCompletedAt: at, tourCompletedAt: at, tourDismissedAt: null }) as never,
    myDetails: async () => ({ identity: 'both', bio: null, followReason: null, topics: ['food'], onboarded: true }) as never,
    feedbackAccess: async () => ({ available: true, founder: false }),
    moderationAccess: async () => ({ available: true, moderator: false }),
    features: async () => ({ ads: false, sharing: true, photos: true, rewards: true, ...switches }) as Features,
    myNotices: async () => [], relationships: async () => [], unseenCreators: async () => [], following: async () => [], homeFeed: async () => [], homePriority: async () => [],
    avatarLinks: async () => ({}), photoLinks: async () => ({}), videoLinks: async () => ({}),
    pushState: vi.fn(async (e: string | null): Promise<PushState | null> => ({ ...state, thisDevice: e !== null && e === endpoint })),
    savePush: vi.fn(async (c: object) => void Object.assign(state.choices, c)),
    addPushDevice: vi.fn(async (d: { endpoint: string }) => void (endpoint = d.endpoint)),
    removePushDevice: vi.fn(async () => void (endpoint = null)),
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
  await act(async () => new Promise((r) => setTimeout(r, 30)))
}
const posted = async () => {
  act(() => notePublished())
  await act(async () => new Promise((r) => setTimeout(r, 1300)))
}
async function noViolations(el: Element) {
  const r = await axe.run(el, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } })
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' ')}`)).toEqual([])
}

beforeEach(() => window.localStorage.clear())
afterEach(() => {
  cleanup()
  clearLoadCache()
  clearSessionCaches()
  noBrowser()
  vi.restoreAllMocks()
})

describe('once a post is up', () => {
  it('offers them; one tap asks the phone, registers it, and it is never offered again', async () => {
    const b = fakeBrowser()
    const api = makeApi(V3)
    await open(api)
    expect(screen.queryByTestId('push-ask')).toBeNull()
    await posted()
    const sheet = screen.getByTestId('push-ask')
    expect(sheet.textContent).toContain('Your post is up')
    expect(within(sheet).getByRole('heading', { name: 'Know when someone reacts' })).toBeTruthy()
    expect(b.N.requestPermission).not.toHaveBeenCalled()
    await noViolations(sheet)
    fireEvent.click(screen.getByTestId('push-ask-yes'))
    await waitFor(() => expect(screen.queryByTestId('push-ask')).toBeNull())
    expect(api.addPushDevice).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('toast-region').textContent).toContain('Notifications are on')
    await posted()
    expect(screen.queryByTestId('push-ask')).toBeNull()
  })
  it('Not now is kept: the next post doesn’t ask, and the phone never did', async () => {
    const b = fakeBrowser()
    await open(makeApi(V3))
    await posted()
    fireEvent.click(screen.getByTestId('push-ask-later'))
    await posted()
    expect(screen.queryByTestId('push-ask')).toBeNull()
    expect(b.N.requestPermission).not.toHaveBeenCalled()
    expect(JSON.parse(window.localStorage.getItem(PUSH_ASK_KEY)!)).toMatchObject({ put: 1 })
  })
  it('on an iPhone that hasn’t put Splitpost on its home screen: that first, with the picture guide', async () => {
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(IPHONE)
    await open(makeApi(V3))
    await posted()
    expect(screen.getByTestId('push-ask').textContent).toContain('On iPhone, notifications only work once Splitpost is on your home screen.')
    fireEvent.click(screen.getByRole('button', { name: 'Show me how' }))
    expect(screen.queryByTestId('push-ask')).toBeNull()
    expect(screen.getByTestId('install-sheet').textContent).toContain('Add to Home Screen')
  })
  it.each([
    ['the switch is off', { ...V3, pushNotifications: false }, {}],
    ['this member can’t have them yet, or the database doesn’t know them', V3, { pushState: async () => null }],
    ['the look they were drawn for is off', { pushNotifications: true }, {}],
  ])('nothing when %s', async (_, switches, extra) => {
    fakeBrowser()
    await open(makeApi(switches, extra))
    await posted()
    expect(screen.queryByTestId('push-ask')).toBeNull()
  })
  it('nothing where the phone already refuses, or on a browser that can’t', async () => {
    fakeBrowser('denied', 'denied')
    const api = makeApi(V3)
    await open(api)
    await posted()
    expect(screen.queryByTestId('push-ask')).toBeNull()
    noBrowser()
    await posted()
    expect(screen.queryByTestId('push-ask')).toBeNull()
  })
})

describe('Settings', () => {
  it('the row leads to the page; this phone on and off; each choice saved by itself', async () => {
    const b = fakeBrowser()
    const api = makeApi(V3)
    await open(api, '/app/settings')
    fireEvent.click(within(await screen.findByTestId('settings-push')).getByRole('link'))
    const page = await screen.findByTestId('push-settings')
    await noViolations(page)
    const device = screen.getByTestId('push-device') as HTMLInputElement
    expect(device.checked).toBe(false)
    fireEvent.click(device)
    await waitFor(() => expect((screen.getByTestId('push-device') as HTMLInputElement).checked).toBe(true))
    expect(b.order[0]).toBe('ask')
    // On by default but for new posts, which are many.
    expect(within(page).getAllByRole('switch').map((s) => (s as HTMLInputElement).checked)).toEqual([true, true, true, true, true, true, false, true, true])
    fireEvent.click(screen.getByTestId('push-showWords'))
    await waitFor(() => expect(api.savePush).toHaveBeenCalledWith({ showWords: false }))
    fireEvent.click(screen.getByTestId('push-device'))
    await waitFor(() => expect((screen.getByTestId('push-device') as HTMLInputElement).checked).toBe(false))
    expect(api.removePushDevice).toHaveBeenCalled()
    expect(b.state.sub).toBeNull()
  })
  it('a choice that couldn’t be saved goes back, and says so', async () => {
    fakeBrowser()
    await open(makeApi(V3, { savePush: async () => Promise.reject(new AppApiError('not_available')) }), '/app/settings/notifications')
    fireEvent.click(await screen.findByTestId('push-likes'))
    await screen.findByRole('alert')
    expect((screen.getByTestId('push-likes') as HTMLInputElement).checked).toBe(true)
  })
  it('blocked by the phone: its own steps, and the choices wait', async () => {
    fakeBrowser('denied', 'denied')
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(IPHONE)
    await open(makeApi(V3), '/app/settings/notifications')
    const box = await screen.findByTestId('push-blocked')
    expect(box.textContent).toContain("in your iPhone's own settings")
    expect(within(box).getAllByRole('listitem').map((l) => l.textContent)).toEqual(['Open Settings, then Notifications', 'Tap Splitpost', 'Turn on Allow Notifications'])
    expect(screen.queryByTestId('push-device')).toBeNull()
    expect((screen.getByTestId('push-reactions') as HTMLInputElement).disabled).toBe(true)
  })
  it('no row and no page while they can’t be had', async () => {
    fakeBrowser()
    await open(makeApi(V3, { pushState: async () => null }), '/app/settings')
    expect(screen.queryByTestId('settings-push')).toBeNull()
    cleanup()
    clearLoadCache()
    clearSessionCaches()
    await open(makeApi({ ...V3, pushNotifications: false }), '/app/settings/notifications')
    expect(screen.queryByTestId('push-settings')).toBeNull()
  })
})
