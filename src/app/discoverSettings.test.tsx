// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AuthProvider } from '../auth/AuthProvider'
import MemberRoutes from './MemberRoutes'
import { toDiscoverSettings, type AppApi, type DiscoverSettings, type TieredPost } from './api'
import { isActivityReason } from './discoverSearch'

/**
 * SP-UX-002 M6: Settings, Discover and interests, and the Discover reason line
 * for posts chosen from the member's own activity, against the real members
 * area with a small in-memory data layer (every method not given answers null,
 * as a database without the function would).
 */

const ME = { id: '00000000-0000-4000-8000-000000000001', username: 'ada', displayName: 'Ada Okafor' }
const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()

type Calls = { personalised: boolean[]; resets: number }

function makeApi(settings: DiscoverSettings | null, over: Partial<AppApi> = {}) {
  const calls: Calls = { personalised: [], resets: 0 }
  let current = settings
  const known: Partial<AppApi> = {
    accessState: async () => ({ status: 'active', expiresAt: null }),
    ownProfile: async () => ({ ...ME, createdAt: ago(48) }) as never,
    me: async () => ({ id: ME.id, username: ME.username, displayName: ME.displayName, complete: true, followingCount: 2, followerCount: 4, cliqueCount: 0, postCount: 1 }),
    myMilestones: async () => ({ welcomeCompletedAt: ago(40), tourCompletedAt: ago(40), tourDismissedAt: null }) as never,
    myDetails: async () => ({ identity: 'both', bio: null, followReason: null, topics: ['food', 'music'], onboarded: true }) as never,
    feedbackAccess: async () => ({ available: true, founder: false }),
    moderationAccess: async () => ({ available: true, moderator: false }),
    features: async () => ({ ads: false, sharing: true, videoPosts: false, videoPlayback: false, photos: true, rewards: true }) as never,
    topics: async () => [
      { slug: 'food', label: 'Food & cooking' },
      { slug: 'music', label: 'Music' },
      { slug: 'travel', label: 'Travel' },
    ],
    myNotices: async () => [],
    relationships: async () => [],
    following: async () => [],
    postMeta: async () => ({}),
    photoLinks: async () => ({}),
    avatarLinks: async () => ({}),
    discoverSettings: async () => current,
    setDiscoverPersonalised: async (on: boolean) => {
      calls.personalised.push(on)
      current = { ...(current as DiscoverSettings), personalised: on, learnedTopics: [] }
      return current
    },
    resetDiscoverLearning: async () => {
      calls.resets++
      current = { ...(current as DiscoverSettings), learningResetAt: ago(0), learnedTopics: [] }
      return current
    },
    ...over,
  }
  const api = new Proxy(known, { get: (t, k: string) => (k in t ? t[k as keyof AppApi] : async () => null) }) as AppApi
  return { api, calls }
}

const SESSION = { access_token: 't', refresh_token: 'r', user: { id: ME.id, email: 'ada@example.test' } }
const auth = {
  auth: {
    getSession: async () => ({ data: { session: SESSION }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
  },
} as unknown as SupabaseClient

function renderAt(path: string, api: AppApi) {
  for (const k of [`splitpost.tour.${ME.id}`, `splitpost.welcome.${ME.id}`]) window.localStorage.setItem(k, 'seen')
  window.localStorage.setItem(`splitpost.first-steps.${ME.id}`, 'hidden')
  return render(
    <AuthProvider client={auth}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/app/*" element={<MemberRoutes api={api} />} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  )
}

const settle = () => act(() => new Promise((r) => setTimeout(r, 30)))
const ON: DiscoverSettings = { available: true, personalised: true, learningResetAt: null, learnedTopics: ['Travel', 'Music'] }

afterEach(() => {
  cleanup()
  window.localStorage.clear()
})

describe('Settings, Discover and interests (SP-UX-002 M6)', () => {
  it('maps the server answer, defaulting to on with nothing learned', () => {
    expect(toDiscoverSettings({ available: true, personalised: false, learning_reset_at: '2026-12-02T10:00:00Z', learned_topics: ['Travel', 3] })).toEqual({
      available: true,
      personalised: false,
      learningResetAt: '2026-12-02T10:00:00Z',
      learnedTopics: ['Travel'],
    })
    expect(toDiscoverSettings(null)).toEqual({ available: false, personalised: true, learningResetAt: null, learnedTopics: [] })
  })

  it('Settings lists Discover and interests', async () => {
    renderAt('/app/settings', makeApi(null).api)
    const list = await screen.findByTestId('settings-list')
    expect(within(list).getByRole('link', { name: /Discover and interests/ }).getAttribute('href')).toBe('/app/settings/discover')
  })

  const cases: Array<[string, DiscoverSettings | null]> = [
    ['before the migration', null],
    ['while the discover_affinity switch is off', { ...ON, available: false, learnedTopics: [] }],
  ]
  for (const [name, settings] of cases) {
    it(`${name}: only the interests and the way to edit them, no activity controls`, async () => {
      renderAt('/app/settings/discover', makeApi(settings).api)
      const interests = await screen.findByTestId('discover-settings-interests')
      await waitFor(() => expect(within(interests).getByText('Food & cooking')).toBeTruthy())
      expect(within(interests).getByText('Music')).toBeTruthy()
      // Edited here, in place (founder directive A: interests are personalization, not part of Edit profile).
      expect(screen.getByTestId('discover-settings-edit-interests').tagName).toBe('BUTTON')
      expect(within(interests).getByText(/aren’t shown on your profile/)).toBeTruthy()
      await settle()
      expect(screen.queryByTestId('discover-settings-activity')).toBeNull()
      expect(screen.queryByText(/Use my activity/)).toBeNull()
      expect(screen.queryByText(/Reset what Discover has learned/)).toBeNull()
    })
  }

  it('while the switch is on: the activity switch, what was learned, and reset with a confirmation', async () => {
    const { api, calls } = makeApi(ON)
    renderAt('/app/settings/discover', api)
    const toggle = (await screen.findByRole('switch', { name: 'Use my activity to improve Discover' })) as HTMLInputElement
    expect(toggle.checked).toBe(true)
    expect(screen.getByTestId('discover-settings-learned').textContent).toBe('Travel, Music')
    expect(screen.getByText(/Health, faith and family topics are never learned/)).toBeTruthy()
    // Reset asks first; Cancel changes nothing.
    fireEvent.click(screen.getByTestId('discover-settings-reset'))
    fireEvent.click(within(screen.getByTestId('discover-settings-reset-confirm')).getByRole('button', { name: 'Cancel' }))
    expect(calls.resets).toBe(0)
    fireEvent.click(screen.getByTestId('discover-settings-reset'))
    fireEvent.click(within(screen.getByTestId('discover-settings-reset-confirm')).getByRole('button', { name: 'Reset' }))
    await waitFor(() => expect(calls.resets).toBe(1))
    await waitFor(() => expect(screen.getByTestId('discover-settings-learned').textContent).toBe('Nothing yet'))
    expect(screen.getByTestId('discover-settings-reset-done').textContent).toMatch(/start learning again/)
    // Off: saved, and shown off.
    fireEvent.click(toggle)
    await waitFor(() => expect(calls.personalised).toEqual([false]))
    await waitFor(() => expect((screen.getByRole('switch', { name: 'Use my activity to improve Discover' }) as HTMLInputElement).checked).toBe(false))
  })
})

describe('the Discover reason line (SP-UX-002 M6)', () => {
  const tiered = (id: string, reason: string, tier: 1 | 2 = 1): TieredPost => ({
    id,
    author: { id: `00000000-0000-4000-8000-0000000000${id}`, username: `c${id}`, displayName: `Creator ${id}` },
    body: `Post ${id}`,
    createdAt: ago(3),
    likeCount: 0,
    commentCount: 0,
    likedByMe: false,
    authorInMyClique: false,
    isMine: false,
    media: null,
    topic: 'travel',
    reason,
    tier,
  })

  it('recognises only the activity reason', () => {
    expect(isActivityReason("Because you've engaged with posts about Travel")).toBe(true)
    expect(isActivityReason("Because you're interested in Travel")).toBe(false)
    expect(isActivityReason("Because you've enjoyed posts about Travel")).toBe(true)
    expect(isActivityReason("Because you're into Travel")).toBe(false)
    expect(isActivityReason(null)).toBe(false)
  })

  it('a post chosen from your activity says why and links to the settings; others keep their reason only', async () => {
    const feed = [tiered('11', "Because you're interested in Food & cooking"), tiered('12', "Because you've engaged with posts about Travel")]
    const api = makeApi(ON, { discoverFeed: async () => feed, discoverEmptyReason: async () => null, post: async (id: string) => feed.find((p) => p.id === id) ?? null }).api
    // For you shows the post cards (SP-UX-003); each carries the server's reason to the post it opens.
    renderAt('/app/discover', api)
    await waitFor(() => expect(screen.getAllByTestId('discover-post').length).toBe(2))
    expect(screen.getAllByTestId('discover-post').map((tile) => tile.dataset.reason)).toEqual(feed.map((p) => p.reason))
    fireEvent.click(within(screen.getAllByTestId('discover-post')[0]).getByTestId('post-permalink'))
    const declared = await screen.findByTestId('post-discover-reason')
    expect(declared.textContent).toBe("Because you're interested in Food & cooking")
    expect(within(declared).queryByTestId('discover-reason-why')).toBeNull()
    cleanup()
    renderAt('/app/discover', api)
    await waitFor(() => expect(screen.getAllByTestId('discover-post').length).toBe(2))
    fireEvent.click(within(screen.getAllByTestId('discover-post')[1]).getByTestId('post-permalink'))
    const activity = await screen.findByTestId('post-discover-reason')
    expect(activity.textContent).toContain("Because you've engaged with posts about Travel")
    expect(within(activity).getByRole('link', { name: 'Why am I seeing this?' }).getAttribute('href')).toBe('/app/settings/discover')
  })
})
