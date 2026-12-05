// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AuthProvider } from '../auth/AuthProvider'
import MemberRoutes from './MemberRoutes'
import type { AppApi, DiscoverPersonCard, DiscoverTopic, Features, FollowSource, Post, TieredPost } from './api'

/**
 * SP-UX-003 founder decision D7 (20270118100000): Discover's People cards,
 * the Topics grid and For you for a member without interests, against the
 * real members area with an in-memory data layer (every method not given
 * answers null, as a database without the function would).
 */

const ME = { id: '00000000-0000-4000-8000-000000000001', username: 'ada', displayName: 'Ada Okafor' }
const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()

const person = (n: number, over: Partial<DiscoverPersonCard> = {}): DiscoverPersonCard => ({
  id: `00000000-0000-4000-8000-0000000000${10 + n}`,
  username: `creator_${n}`,
  displayName: `Creator ${n}`,
  statement: null,
  statementSource: null,
  postingTopics: [],
  reason: 'new_to_explore',
  followedByMe: false,
  inMyClique: false,
  ...over,
})

const post = (id: string, body: string, reason: string, tier: 1 | 2 = 2, topic?: string): TieredPost => ({
  id,
  author: { id: `00000000-0000-4000-8000-0000000000${id}`, username: `c${id}`, displayName: `Creator ${id}` },
  body,
  createdAt: ago(3),
  likeCount: 0,
  commentCount: 0,
  likedByMe: false,
  authorInMyClique: false,
  isMine: false,
  media: null,
  topic,
  reason,
  tier,
})

const TOPICS: DiscoverTopic[] = [
  { id: 'int.food', label: 'Food & cooking', legacySlug: 'food', source: 'taxonomy' },
  { id: 'int.money', label: 'Money & business', legacySlug: 'money', source: 'taxonomy' },
  { id: 'int.career', label: 'Career', legacySlug: null, source: 'taxonomy' },
]

function makeApi(over: Partial<AppApi> = {}, interests: string[] = ['food']) {
  const follows: Array<{ id: string; source?: FollowSource }> = []
  const known: Partial<AppApi> = {
    accessState: async () => ({ status: 'active', expiresAt: null }),
    ownProfile: async () => ({ ...ME, createdAt: ago(48) }) as never,
    me: async () => ({ id: ME.id, username: ME.username, displayName: ME.displayName, complete: true, followingCount: 2, followerCount: 4, cliqueCount: 0, postCount: 1 }),
    myMilestones: async () => ({ welcomeCompletedAt: ago(40), tourCompletedAt: ago(40), tourDismissedAt: null }) as never,
    myDetails: async () => ({ identity: 'both', bio: null, followReason: null, topics: interests, onboarded: true }) as never,
    feedbackAccess: async () => ({ available: true, founder: false }),
    moderationAccess: async () => ({ available: true, moderator: false }),
    features: async () => ({ ads: false, sharing: true, videoPosts: false, videoPlayback: false, photos: true, rewards: true, goalDiscover: false }) as Features,
    topics: async () => [
      { slug: 'food', label: 'Food & cooking' },
      { slug: 'money', label: 'Money & business' },
    ],
    myNotices: async () => [],
    relationships: async () => [],
    following: async () => [],
    postMeta: async () => ({}),
    photoLinks: async () => ({}),
    avatarLinks: async () => ({}),
    coverLinks: async () => ({}),
    discoverEmptyReason: async () => null,
    discoverSettings: async () => null,
    follow: async (id: string, source?: FollowSource) => {
      follows.push({ id, source })
    },
    unfollow: async () => undefined,
    ...over,
  }
  const api = new Proxy(known, { get: (t, k: string) => (k in t ? t[k as keyof AppApi] : async () => null) }) as AppApi
  return { api, follows }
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
          <Route path="/app/u/:username" element={<p>profile</p>} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  )
}

afterEach(() => {
  cleanup()
  window.localStorage.clear()
  window.sessionStorage.clear()
})

describe('Discover People cards (D7)', () => {
  const cards = [
    person(1, {
      statement: 'A new recipe every week, tested on a budget.',
      statementSource: 'follow_reason',
      postingTopics: [
        { id: 'int.food', label: 'Food & cooking', legacySlug: 'food' },
        { id: 'int.money', label: 'Money & business', legacySlug: 'money' },
        { id: 'int.career', label: 'Career', legacySlug: null },
      ],
      reason: 'matches_interests',
    }),
    person(2, { statement: 'Hiking and slow travel.', statementSource: 'bio', reason: 'shares_interests' }),
    person(3),
  ]

  it('a 2, 3, then 4 across grid: cover, picture, name, at most two posting topics, the statement and the server reason; no follower counts', async () => {
    const asked: Array<[string | undefined, string | undefined]> = []
    const { api } = makeApi({
      discoverPeopleCards: async (q?: string, t?: string) => {
        asked.push([q, t])
        return cards
      },
    })
    renderAt('/app/discover?face=creators', api)
    const grid = await screen.findByTestId('people-grid')
    expect(grid.className).toMatch(/grid-cols-2/)
    expect(grid.className).toMatch(/md:grid-cols-3/)
    expect(grid.className).toMatch(/wide:grid-cols-4/)
    expect(asked).toEqual([['', undefined]])
    const rows = within(grid).getAllByTestId('person-row')
    expect(rows.map((r) => within(r).getByTestId('person-reason').textContent)).toEqual([
      'Matches your interests',
      'Shares topics you’re interested in',
      'Something new to explore',
    ])
    const first = within(rows[0])
    expect(first.getByTestId('member-cover')).toBeTruthy()
    expect(first.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Food & cooking', 'Money & business', '+1'])
    expect(first.getByTestId('person-statement').textContent).toBe('A new recipe every week, tested on a budget.')
    expect(first.getByTestId('person-statement').className).toMatch(/line-clamp-4/)
    expect(within(rows[1]).getByTestId('person-statement').dataset.source).toBe('bio')
    expect(within(rows[2]).queryByTestId('person-statement')).toBeNull()
    expect(within(rows[2]).queryByTestId('person-topics')).toBeNull()
    expect(grid.textContent).not.toMatch(/follower/i)
    expect(screen.queryByRole('link', { name: /view profile/i })).toBeNull()
  })

  it('Follow follows (source discover) without opening the profile; the card opens it', async () => {
    const { api, follows } = makeApi({ discoverPeopleCards: async () => cards })
    renderAt('/app/discover?face=creators', api)
    const row = within((await screen.findAllByTestId('person-row'))[0])
    fireEvent.click(row.getByRole('button', { name: 'Follow Creator 1' }))
    expect(await row.findByRole('button', { name: 'Following Creator 1, tap to unfollow' })).toBeTruthy()
    expect(follows).toEqual([{ id: cards[0].id, source: 'discover' }])
    expect(screen.queryByText('profile')).toBeNull()
    fireEvent.click(row.getByTestId('person-link'))
    expect(await screen.findByText('profile')).toBeTruthy()
  })

  it('a People search asks for cards with the words, and a follow from it records search', async () => {
    const asked: Array<string | undefined> = []
    const { api, follows } = makeApi({
      discoverPeopleCards: async (q?: string) => {
        asked.push(q)
        return q ? [cards[1]] : cards
      },
    })
    renderAt('/app/discover?face=creators', api)
    await screen.findByTestId('people-grid')
    fireEvent.change(screen.getByPlaceholderText('Find people.'), { target: { value: 'creator 2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    const results = within(await screen.findByRole('region', { name: 'People' }))
    fireEvent.click(await results.findByRole('button', { name: 'Follow Creator 2' }))
    await waitFor(() => expect(follows).toEqual([{ id: cards[1].id, source: 'search' }]))
    expect(asked).toEqual(['', 'creator 2'])
  })
})

describe('Discover Topics (D7)', () => {
  it('a searchable grid of the subjects with icons; a subject without a legacy topic shows its posts, whatever the member’s interests', async () => {
    const asked: string[] = []
    const { api } = makeApi(
      {
        discoverTopics: async () => TOPICS,
        discoverTopicPosts: async (t: DiscoverTopic) => {
          asked.push(t.id)
          return t.id === 'int.career' ? [post('21', 'Negotiating your first raise', 'In Career, the topic you chose')] : []
        },
      },
      ['food'],
    )
    renderAt('/app/discover?face=content', api)
    const grid = within(await screen.findByRole('list', { name: 'Topics' }))
    expect(grid.getAllByTestId('topic-card').map((b) => b.textContent)).toEqual(['Food & cooking', 'Money & business', 'Career'])
    expect(grid.getAllByTestId('topic-card').every((b) => b.querySelector('svg'))).toBe(true)
    // The search filters the grid as you type.
    fireEvent.change(screen.getByPlaceholderText('Find a topic.'), { target: { value: 'car' } })
    expect(within(screen.getByRole('list', { name: 'Topics' })).getAllByTestId('topic-card').map((b) => b.textContent)).toEqual(['Career'])
    fireEvent.click(screen.getByRole('button', { name: 'Career' }))
    expect(await screen.findByText('Negotiating your first raise')).toBeTruthy()
    expect(asked).toEqual(['int.career'])
    expect(screen.getByRole('heading', { name: 'Latest in Career' })).toBeTruthy()
    expect(screen.getAllByTestId('discover-reason').map((r) => r.textContent?.trim())).toEqual(['In Career, the topic you chose'])
    // No legacy topic, so no "People into" link (People narrows by legacy interest).
    expect(screen.queryByRole('link', { name: /People into/ })).toBeNull()
  })

  it('a link with a legacy slug opens its subject', async () => {
    const asked: string[] = []
    const { api } = makeApi({
      discoverTopics: async () => TOPICS,
      discoverTopicPosts: async (t: DiscoverTopic) => {
        asked.push(t.id)
        return []
      },
    })
    renderAt('/app/discover?face=content&topic=food', api)
    expect(await screen.findByRole('heading', { name: 'Nothing new in Food & cooking' })).toBeTruthy()
    expect(asked).toEqual(['int.food'])
    expect(screen.getByRole('link', { name: 'People into Food & cooking' }).getAttribute('href')).toBe('/app/discover?face=creators&interest=food')
  })

  it('a data layer without the D7 reads falls back to the legacy topics and their posts', async () => {
    const asked: Array<string | undefined> = []
    const { api } = makeApi({
      discoverTopics: undefined,
      discoverTopicPosts: undefined,
      discoverPosts: async (t?: string) => {
        asked.push(t)
        return [post('31', 'A budget tip', 'In Money & business, the topic you chose', 1, 'money') as Post]
      },
    })
    renderAt('/app/discover?face=content', api)
    const grid = within(await screen.findByRole('list', { name: 'Topics' }))
    fireEvent.click(grid.getByRole('button', { name: 'Money & business' }))
    expect(await screen.findByText('A budget tip')).toBeTruthy()
    expect(asked).toEqual(['money'])
  })
})

describe('For you for a member without interests (D7)', () => {
  it('every eligible post, uncategorized ones included, as post cards with their reasons; no divider, no creators rail', async () => {
    const feed = [
      post('41', 'A recipe', 'New on Splitpost, outside your interests: Food & cooking', 2, 'food'),
      post('42', 'Thoughts with no topic', 'New on Splitpost. Choose interests to tailor this'),
    ]
    const { api } = makeApi({ discoverFeed: async () => feed }, [])
    renderAt('/app/discover', api)
    expect(await screen.findByText('Thoughts with no topic')).toBeTruthy()
    expect(screen.getAllByTestId('post')).toHaveLength(2)
    expect(screen.getAllByTestId('discover-reason').map((r) => r.textContent?.trim())).toEqual([
      'New on Splitpost, outside your interests: Food & cooking',
      'New on Splitpost. Choose interests to tailor this',
    ])
    expect(screen.getByTestId('for-you-no-interests')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'New on Splitpost, outside your interests' })).toBeNull()
    expect(screen.queryByTestId('for-you-creators')).toBeNull()
    expect(screen.getAllByText('Discover what matters to you.')).toHaveLength(1)
  })
})
