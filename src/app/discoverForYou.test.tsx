// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AuthProvider } from '../auth/AuthProvider'
import MemberRoutes from './MemberRoutes'
import type { AppApi, DiscoverForYou, DiscoverRankingSettings, Features, RankedDiscoverPost, TieredPost } from './api'
import { fetchDiscoverForYou } from './api/discoverRanking'

/**
 * SP-MVP-EXT-001 FR-01: For you as the intentional Discover ranking, behind
 * goal_discover, and the member's For you choices, against the real members
 * area with an in-memory data layer (every method not given answers null, as
 * a database without the function would).
 */

const ME = { id: '00000000-0000-4000-8000-000000000001', username: 'ada', displayName: 'Ada Okafor' }
const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()
const RANKING_CALLS = ['discoverForYou', 'discoverRankingSettings', 'setDiscoverRankingSettings', 'clearDiscoverRankingSettings']

const post = (id: string, text: string, kind: RankedDiscoverPost['explanation']['kind'] = 'interest'): RankedDiscoverPost => ({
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
  topic: 'leadership',
  tier: 1,
  source: kind === 'activity' ? 'behavioural' : 'declared_interest',
  signals: [],
  explanation: { kind, label: 'Leadership', text },
})
const tiered = (id: string): TieredPost => ({ ...post(id, ''), reason: "Because you're interested in Travel" })

const SETTINGS: DiscoverRankingSettings = { available: true, behavioural: false, behaviouralSince: null, perspectives: [], learned: [], updatedAt: null }

const node = (id: string, kind: string, label: string, sortOrder: number) => ({
  id, kind, parent: null, label, memberLabel: null, description: null, synonyms: [], sensitivity: 'standard', legacySlug: null, sortOrder,
})

type ForYouAnswer = DiscoverForYou | null | (() => Promise<DiscoverForYou | null>)

function makeApi(opts: { goalDiscover: boolean; forYou?: ForYouAnswer; settings?: DiscoverRankingSettings | null }) {
  const calls: string[] = []
  const saves: Array<{ behavioural: boolean; perspectives: string[] }> = []
  let clears = 0
  let current = opts.settings === undefined ? SETTINGS : opts.settings
  const tierFeed = [tiered('21'), tiered('22')]
  const items = opts.forYou && typeof opts.forYou === 'object' ? opts.forYou.items : []
  const known: Partial<AppApi> = {
    accessState: async () => ({ status: 'active', expiresAt: null }),
    ownProfile: async () => ({ ...ME, createdAt: ago(48) }) as never,
    me: async () => ({ id: ME.id, username: ME.username, displayName: ME.displayName, complete: true, followingCount: 2, followerCount: 4, cliqueCount: 0, postCount: 1 }),
    myMilestones: async () => ({ welcomeCompletedAt: ago(40), tourCompletedAt: ago(40), tourDismissedAt: null }) as never,
    myDetails: async () => ({ identity: 'both', bio: null, followReason: null, topics: ['food'], onboarded: true }) as never,
    feedbackAccess: async () => ({ available: true, founder: false }),
    moderationAccess: async () => ({ available: true, moderator: false }),
    features: async () => ({ ads: false, sharing: true, videoPosts: false, videoPlayback: false, photos: true, rewards: true, goalDiscover: opts.goalDiscover }) as Features,
    topics: async () => [{ slug: 'food', label: 'Food & cooking' }],
    myNotices: async () => [],
    relationships: async () => [],
    following: async () => [],
    postMeta: async () => ({}),
    photoLinks: async () => ({}),
    avatarLinks: async () => ({}),
    discoverFeed: async () => {
      calls.push('discoverFeed')
      return tierFeed
    },
    discoverEmptyReason: async () => null,
    discoverSettings: async () => null,
    discoverForYou: async () => {
      calls.push('discoverForYou')
      return typeof opts.forYou === 'function' ? opts.forYou() : (opts.forYou ?? null)
    },
    discoverRankingSettings: async () => {
      calls.push('discoverRankingSettings')
      return current
    },
    setDiscoverRankingSettings: async (c) => {
      calls.push('setDiscoverRankingSettings')
      saves.push(c)
      current = {
        ...(current as DiscoverRankingSettings),
        behavioural: c.behavioural,
        perspectives: c.perspectives.map((id) => ({ id, label: id === 'p-faith' ? 'Faith-based' : 'Practical' })),
        learned: c.behavioural ? ['Leadership'] : [],
      }
      return current
    },
    clearDiscoverRankingSettings: async () => {
      calls.push('clearDiscoverRankingSettings')
      clears++
      current = SETTINGS
      return current
    },
    memberPreferences: {
      taxonomy: async () => ({
        available: true,
        release: 'tx-0.2',
        mappings: [],
        nodes: [node('p-practical', 'perspective', 'Practical', 1), node('p-faith', 'perspective', 'Faith-based', 2), node('t-lead', 'topic', 'Leadership', 3)],
      }),
    } as never,
    post: async (id: string) => items.find((p) => p.id === id) ?? null,
  }
  const api = new Proxy(known, { get: (t, k: string) => (k in t ? t[k as keyof AppApi] : async () => null) }) as AppApi
  return { api, calls, saves, clearCount: () => clears }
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
const ranked = (list: RankedDiscoverPost[], mode: 'ranked' | 'fallback' = 'ranked'): DiscoverForYou => ({ available: true, mode, configVersion: 'dr-0.1', approved: false, items: list })

afterEach(() => {
  cleanup()
  window.localStorage.clear()
  window.sessionStorage.clear()
})

describe('Discover For you, ranked (FR-01, goal_discover)', () => {
  it("switch off: today's For you, and no ranking function is called", async () => {
    const { api, calls } = makeApi({ goalDiscover: false, forYou: ranked([post('11', "Because you're into Leadership")]) })
    renderAt('/app/discover', api)
    await waitFor(() => expect(screen.getAllByTestId('discover-post').length).toBe(2))
    expect(screen.getByTestId('for-you').dataset.version).toBe('tiers')
    await settle()
    expect(calls.filter((c) => RANKING_CALLS.includes(c))).toEqual([])
    expect(screen.queryByTestId('for-you-choices')).toBeNull()
  })

  it("switch on: the server's order, each post with its explanation, carried to the post", async () => {
    const list = [
      post('11', "Because you're into Leadership"),
      post('12', "Because you've enjoyed posts about Leadership", 'activity'),
      post('13', 'New creator in Money & business', 'new_creator'),
    ]
    const { api, calls } = makeApi({ goalDiscover: true, forYou: ranked(list) })
    renderAt('/app/discover', api)
    await waitFor(() => expect(screen.getAllByTestId('discover-post').length).toBe(3))
    const root = screen.getByTestId('for-you')
    expect(root.dataset.version).toBe('ranked')
    expect(root.dataset.mode).toBe('ranked')
    const tiles = screen.getAllByTestId('discover-post')
    expect(tiles.map((t) => t.dataset.reason)).toEqual(list.map((p) => p.explanation.text))
    expect(within(tiles[0]).getByTestId('discover-reason').textContent).toContain("Because you're into Leadership")
    const choices = screen.getByTestId('for-you-choices')
    expect(within(choices).getByRole('link', { name: 'Your Discover choices' }).getAttribute('href')).toBe('/app/settings/discover')
    expect(choices.textContent).toMatch(/never from likes, views or points/)
    expect(calls).not.toContain('discoverFeed')
    fireEvent.click(within(tiles[2]).getByTestId('post-permalink'))
    expect((await screen.findByTestId('post-discover-reason')).textContent).toContain('New creator in Money & business')
  })

  it('fallback mode: the posts with a prompt to choose interests', async () => {
    const { api } = makeApi({ goalDiscover: true, forYou: ranked([post('11', "Because you're interested in Travel", 'fallback')], 'fallback') })
    renderAt('/app/discover', api)
    await waitFor(() => expect(screen.getAllByTestId('discover-post').length).toBe(1))
    expect(screen.getByTestId('for-you').dataset.mode).toBe('fallback')
    expect(within(screen.getByTestId('for-you-fallback')).getByRole('link', { name: 'Choose your interests' }).getAttribute('href')).toBe('/app/profile?edit=1')
    expect(screen.getByTestId('for-you-choices').textContent).not.toMatch(/never from likes/)
  })

  it('ranked but empty: says so and offers topics', async () => {
    const { api } = makeApi({ goalDiscover: true, forYou: ranked([]) })
    renderAt('/app/discover', api)
    const empty = await screen.findByTestId('for-you-empty')
    fireEvent.click(within(empty).getByRole('button', { name: 'Browse topics' }))
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Topics' }).getAttribute('aria-selected')).toBe('true'))
  })

  it('an error offers a retry that loads again', async () => {
    let n = 0
    const { api } = makeApi({
      goalDiscover: true,
      forYou: async () => {
        if (n++ === 0) throw new Error('network')
        return ranked([post('11', "Because you're into Leadership")])
      },
    })
    renderAt('/app/discover', api)
    const failed = await screen.findByTestId('discover-error')
    fireEvent.click(within(failed).getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(screen.getAllByTestId('discover-post').length).toBe(1))
  })

  const unavailable: Array<[string, DiscoverForYou | null]> = [
    ['the function is missing (null)', null],
    ['the server says the switch is off', { available: false, mode: null, configVersion: null, approved: false, items: [] }],
  ]
  for (const [name, answer] of unavailable) {
    it(`switch on but ${name}: today's For you`, async () => {
      const { api, calls } = makeApi({ goalDiscover: true, forYou: answer })
      renderAt('/app/discover', api)
      await waitFor(() => expect(screen.getAllByTestId('discover-post').length).toBe(2))
      expect(screen.getByTestId('for-you').dataset.version).toBe('tiers')
      expect(calls).toContain('discoverFeed')
    })
  }

  it('the client answers null when app_discover_for_you is missing', async () => {
    const client = {
      rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.app_discover_for_you(p_limit) in the schema cache' } }),
    } as unknown as SupabaseClient
    expect(await fetchDiscoverForYou(client)).toBeNull()
  })
})

describe('For you choices in Settings, Discover and interests', () => {
  it('switch off: not shown and not read', async () => {
    const { api, calls } = makeApi({ goalDiscover: false })
    renderAt('/app/settings/discover', api)
    await screen.findByTestId('discover-settings-interests')
    await settle()
    expect(screen.queryByTestId('for-you-choices-settings')).toBeNull()
    expect(calls.filter((c) => RANKING_CALLS.includes(c))).toEqual([])
  })

  it('switch on: activity off by default; turning it on, choosing perspectives and clearing are saved', async () => {
    const { api, saves, clearCount } = makeApi({ goalDiscover: true })
    renderAt('/app/settings/discover', api)
    const toggle = (await screen.findByRole('switch', { name: 'Use my activity in For you' })) as HTMLInputElement
    expect(toggle.checked).toBe(false)
    expect(screen.queryByTestId('for-you-learned')).toBeNull()
    fireEvent.click(toggle)
    await waitFor(() => expect(saves).toEqual([{ behavioural: true, perspectives: [] }]))
    await waitFor(() => expect(screen.getByTestId('for-you-learned').textContent).toBe('Leadership'))
    // Perspectives come from the active taxonomy (perspective nodes only).
    const chips = await screen.findAllByTestId('for-you-perspective')
    expect(chips.map((c) => c.textContent)).toEqual(['Practical', 'Faith-based'])
    fireEvent.click(chips[1])
    await waitFor(() => expect(saves[1]).toEqual({ behavioural: true, perspectives: ['p-faith'] }))
    await waitFor(() => expect(screen.getAllByTestId('for-you-perspective')[1].getAttribute('aria-pressed')).toBe('true'))
    // Clearing asks first; Cancel changes nothing.
    fireEvent.click(screen.getByTestId('for-you-clear'))
    fireEvent.click(within(screen.getByTestId('for-you-clear-confirm')).getByRole('button', { name: 'Cancel' }))
    expect(clearCount()).toBe(0)
    fireEvent.click(screen.getByTestId('for-you-clear'))
    fireEvent.click(within(screen.getByTestId('for-you-clear-confirm')).getByRole('button', { name: 'Clear' }))
    await waitFor(() => expect(clearCount()).toBe(1))
    await waitFor(() => expect((screen.getByRole('switch', { name: 'Use my activity in For you' }) as HTMLInputElement).checked).toBe(false))
    expect(screen.getByTestId('for-you-cleared').textContent).toMatch(/interests only/)
  })

  it('switch on but the server says unavailable: nothing shown', async () => {
    const { api } = makeApi({ goalDiscover: true, settings: { ...SETTINGS, available: false } })
    renderAt('/app/settings/discover', api)
    await screen.findByTestId('discover-settings-interests')
    await settle()
    expect(screen.queryByTestId('for-you-choices-settings')).toBeNull()
  })
})
