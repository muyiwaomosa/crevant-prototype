// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AuthProvider } from '../auth/AuthProvider'
import MemberRoutes from './MemberRoutes'
import { clearLoadCache } from './loadCache'
import { ThreeTopicPicker, type PostCategory } from './content'
import type { AppApi, DiscoverTopic, Features, Member, PostLabelOptions, Post } from './api'
import type { MyInterests, TopicCatalog, Ux13TopicsApi } from './api/ux13Topics'
import { PostTags } from './postTopics'

/**
 * SP-UX-002 v1.3 S4: My Interests (ux13_my_interests), Discover, See All, the one search and the topic pages
 * (ux13_discover), and the composer's three topics (ux13_three_topics), against the real members area with an
 * in-memory data layer. Each switch off: exactly as before.
 */

const ME = { id: '00000000-0000-4000-8000-000000000001', username: 'ada', displayName: 'Ada Okafor' }
const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()
const CREATOR = { id: '00000000-0000-4000-8000-000000000021', username: 'grace', displayName: 'Grace Mensah' }

const post = (id: string, body: string, author = CREATOR, topic?: string): Post => ({
  id,
  author,
  body,
  createdAt: ago(3),
  likeCount: 0,
  commentCount: 0,
  likedByMe: false,
  authorInMyClique: false,
  isMine: author.id === ME.id,
  media: null,
  topic,
})

const member = (who: { id: string; username: string; displayName: string }): Member => ({
  ...who,
  postCount: 1,
  followerCount: 3,
  followingCount: 2,
  followedByMe: false,
  inMyClique: false,
  isMe: who.id === ME.id,
})

const TOPICS: DiscoverTopic[] = [
  { id: 'int.food', label: 'Food & cooking', legacySlug: 'food', source: 'taxonomy' },
  { id: 'int.money', label: 'Money & business', legacySlug: 'money', source: 'taxonomy' },
]

type Over = Partial<AppApi>
function makeApi(switches: Partial<Features>, over: Over = {}) {
  const calls: Record<string, number> = {}
  const count = (k: string) => (calls[k] = (calls[k] ?? 0) + 1)
  const known: Partial<AppApi> = {
    accessState: async () => ({ status: 'active', expiresAt: null }),
    ownProfile: async () => ({ ...ME, createdAt: ago(48) }) as never,
    me: async () => ({ id: ME.id, username: ME.username, displayName: ME.displayName, complete: true, followingCount: 2, followerCount: 4, cliqueCount: 0, postCount: 1 }),
    myMilestones: async () => ({ welcomeCompletedAt: ago(40), tourCompletedAt: ago(40), tourDismissedAt: null }) as never,
    myDetails: async () => ({ identity: 'both', bio: null, followReason: null, topics: ['food'], onboarded: true }) as never,
    feedbackAccess: async () => ({ available: true, founder: false }),
    moderationAccess: async () => ({ available: true, moderator: false }),
    features: async () => ({ ads: false, sharing: true, videoPosts: false, videoPlayback: false, photos: true, rewards: true, ...switches }) as Features,
    topics: async () => [
      { slug: 'food', label: 'Food & cooking' },
      { slug: 'money', label: 'Money & business' },
    ],
    myNotices: async () => [],
    relationships: async () => [],
    unseenCreators: async () => [],
    following: async () => [],
    postMeta: async () => ({}),
    photoLinks: async () => ({}),
    avatarLinks: async () => ({}),
    coverLinks: async () => ({}),
    discoverEmptyReason: async () => null,
    discoverSettings: async () => null,
    discoverFeed: async () => [],
    homeFeed: async () => {
      count('homeFeed')
      return [post('p1', 'A post on Home')]
    },
    homePriority: async () => [],
    discoverTopics: async () => {
      count('discoverTopics')
      return TOPICS
    },
    discoverTopicPosts: async (t: DiscoverTopic) => {
      count('discoverTopicPosts')
      return [post('t1', `A post about ${t.label}`, CREATOR, t.legacySlug ?? undefined)]
    },
    discoverPeopleCards: async (q?: string) => {
      count('discoverPeopleCards')
      return q
        ? [{ ...CREATOR, statement: null, statementSource: null, postingTopics: [], reason: 'new_to_explore', followedByMe: false, inMyClique: false }]
        : []
    },
    searchPosts: async () => [],
    member: async (u: string) => {
      count('member')
      return u === ME.username ? member(ME) : u === CREATOR.username ? member(CREATOR) : null
    },
    memberPosts: async (id: string) => {
      count('memberPosts')
      return id === CREATOR.id ? [post('g1', 'Grace on her choir')] : []
    },
    memberDetails: async () => null,
    memberWebsite: async () => null,
    memberShares: async () => [],
    post: async (id: string) => post(id, `The post ${id}`),
    comments: async () => [],
    noteOpen: async () => undefined,
    noteSearch: async () => undefined,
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

let here = ''
function Probe() {
  const l = useLocation()
  here = l.pathname + l.search
  return null
}

type Entry = string | { pathname: string; state: unknown }
function renderAt(path: Entry | Entry[], api: AppApi) {
  for (const k of [`splitpost.tour.${ME.id}`, `splitpost.welcome.${ME.id}`]) window.localStorage.setItem(k, 'seen')
  window.localStorage.setItem(`splitpost.first-steps.${ME.id}`, 'hidden')
  const entries = Array.isArray(path) ? path : [path]
  return render(
    <AuthProvider client={auth}>
      <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
        <Probe />
        <Routes>
          <Route path="/app/*" element={<MemberRoutes api={api} />} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  )
}


void (null as unknown as DiscoverTopic | Member)

const CATALOG: TopicCatalog = {
  available: true,
  interests: [
    {
      id: 'int.food',
      label: 'Food & cooking',
      sensitivity: 'standard',
      synonyms: [],
      description: null,
      legacySlug: 'food',
      topics: [
        { id: 'top.recipes', label: 'Recipes', sensitivity: 'standard', synonyms: [] },
        { id: 'top.african', label: 'African cuisine', sensitivity: 'standard', synonyms: ['jollof'] },
      ],
    },
    {
      id: 'int.faith',
      label: 'Faith',
      sensitivity: 'high',
      synonyms: [],
      description: null,
      legacySlug: null,
      topics: [{ id: 'top.prayer', label: 'Prayer', sensitivity: 'high', synonyms: [] }],
    },
  ],
}

function topicsApi(mine: MyInterests = { available: true, nodes: [], suggestionsOn: true }) {
  const saved: Array<{ nodes: string[]; consent: boolean | undefined; suggestionsOn: boolean | null | undefined }> = []
  let state = mine
  const t: Ux13TopicsApi = {
    topicCatalog: async () => CATALOG,
    myInterests: async () => state,
    setMyInterests: async (nodes, consent, suggestionsOn) => {
      saved.push({ nodes, consent, suggestionsOn })
      state = { available: true, nodes: nodes.map((id) => ({ id, consented: !!consent })), suggestionsOn: suggestionsOn ?? state.suggestionsOn }
      return state
    },
    topicPosts: async (node) => (node === 'top.recipes' ? [post('r1', 'My jollof recipe')] : []),
    popularPosts: async () => [post('pop1', 'A popular post')],
    discoverCreators: async (cohort) =>
      [
        { ...CREATOR, statement: null, statementSource: null, postingTopics: [], reason: 'new_to_explore' as const, followedByMe: false, inMyClique: false, isNewCreator: true },
        { id: '00000000-0000-4000-8000-000000000022', username: 'kofi', displayName: 'Kofi Asante', statement: null, statementSource: null, postingTopics: [], reason: 'new_to_explore' as const, followedByMe: false, inMyClique: false, isNewCreator: false },
      ].filter((c) => !cohort || (cohort === 'new') === c.isNewCreator),
    searchAll: async (q) => ({
      creators: q === 'grace' ? [{ ...CREATOR, followedByMe: false, inMyClique: false }] : [],
      topics: q === 'grace' ? [] : [{ id: 'top.recipes', kind: 'topic', label: 'Recipes', interest: 'int.food', interestLabel: 'Food & cooking' }],
      posts: [],
    }),
  }
  return { t, saved }
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  clearLoadCache()
  window.localStorage.clear()
  window.sessionStorage.clear()
})

describe('switches off: exactly as before', () => {
  it('Discover keeps its tabs; My Interests, See All, search and topic pages are not there', async () => {
    const { t } = topicsApi()
    const { api } = makeApi({}, { ux13Topics: t })
    renderAt('/app/discover', api)
    await screen.findByRole('tab', { name: 'For you' })
    expect(screen.queryByTestId('discover13')).toBeNull()
    cleanup()
    renderAt('/app/topics/int.food', makeApi({}, { ux13Topics: t }).api)
    await screen.findByText(/This page/)
    expect(screen.queryByTestId('topic-page')).toBeNull()
    cleanup()
    renderAt('/app/interests', makeApi({}, { ux13Topics: t }).api)
    await waitFor(() => expect(here).toBe('/app/settings'))
    expect(screen.queryByRole('link', { name: 'My Interests' })).toBeNull()
  })
})

describe('My Interests (ux13_my_interests)', () => {
  it('Settings lists it first; choosing saves the whole selection; "All of" covers its topics', async () => {
    const { t, saved } = topicsApi()
    const { api } = makeApi({ ux13MyInterests: true }, { ux13Topics: t })
    renderAt('/app/settings', api)
    const list = await screen.findByTestId('settings-list')
    await waitFor(() => expect(within(list).getAllByRole('link')[1].textContent).toContain('My Interests'))
    cleanup()
    renderAt('/app/interests', makeApi({ ux13MyInterests: true }, { ux13Topics: t }).api)
    await screen.findByRole('heading', { name: 'My Interests' })
    expect(screen.getByText('Nothing selected yet. Pick a few below and your feed will follow.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Food & cooking/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Recipes' }))
    expect(screen.getByText('Selected · 1')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'All of Food & cooking' }))
    expect(screen.getByText('Selected · 1')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Remove All of Food & cooking' })).toBeTruthy()
    await waitFor(() => expect(saved.at(-1)?.nodes).toEqual(['int.food']), { timeout: 2000 })
  })

  it('a sensitive area asks first; "Not now" adds nothing, "Yes" saves with consent', async () => {
    const { t, saved } = topicsApi()
    renderAt('/app/interests', makeApi({ ux13MyInterests: true }, { ux13Topics: t }).api)
    fireEvent.change(await screen.findByLabelText('Search interests'), { target: { value: 'pray' } })
    fireEvent.click(screen.getByRole('button', { name: /Prayer/ }))
    expect(await screen.findByText('Use Faith for your feed?')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    expect(screen.getByText('Selected · 0')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Prayer/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Yes, use it for my feed' }))
    await waitFor(() => expect(saved.at(-1)).toMatchObject({ nodes: ['top.prayer'], consent: true }), { timeout: 2000 })
  })

  describe('a retired topic the member still holds (founder decision, 10 December 2026)', () => {
    const held = (): MyInterests => ({
      available: true,
      nodes: [
        { id: 'top.african', consented: false },
        { id: 'top.old', consented: false, retired: { label: 'Old cooking', interest: 'int.food', replacedBy: ['top.recipes', 'top.gone'] } },
      ],
      suggestionsOn: true,
    })

    it('stays selected, marked No longer offered with its replacement, and an unrelated change keeps it', async () => {
      const { t, saved } = topicsApi(held())
      renderAt('/app/interests', makeApi({ ux13MyInterests: true }, { ux13Topics: t }).api)
      expect(await screen.findByText('Selected · 2')).toBeTruthy()
      const chip = screen.getByRole('button', { name: 'Remove Old cooking' })
      expect(chip.textContent).toContain('No longer offered')
      const note = screen.getByTestId('interest-retired')
      expect(note.textContent).toContain('Old cooking is no longer offered. It stays in your interests until you remove it, or choose its replacement:')
      expect(within(note).getByRole('button', { name: 'Replace Old cooking with Recipes' })).toBeTruthy()
      fireEvent.click(screen.getByRole('switch', { name: 'Suggested posts on Home' }))
      await waitFor(() => expect(saved.at(-1)).toMatchObject({ nodes: ['top.african', 'top.old'], suggestionsOn: false }), { timeout: 2000 })
      fireEvent.click(screen.getByRole('button', { name: 'Remove African cuisine' }))
      await waitFor(() => expect(saved.at(-1)?.nodes).toEqual(['top.old']), { timeout: 2000 })
    })

    it('the member removes it deliberately with a tap', async () => {
      const { t, saved } = topicsApi(held())
      renderAt('/app/interests', makeApi({ ux13MyInterests: true }, { ux13Topics: t }).api)
      fireEvent.click(await screen.findByRole('button', { name: 'Remove Old cooking' }))
      expect(screen.getByText('Selected · 1')).toBeTruthy()
      expect(screen.queryByTestId('interest-retired')).toBeNull()
      await waitFor(() => expect(saved.at(-1)?.nodes).toEqual(['top.african']), { timeout: 2000 })
    })

    it('picking its replacement replaces it', async () => {
      const { t, saved } = topicsApi(held())
      renderAt('/app/interests', makeApi({ ux13MyInterests: true }, { ux13Topics: t }).api)
      fireEvent.click(await screen.findByRole('button', { name: 'Replace Old cooking with Recipes' }))
      expect(screen.queryByRole('button', { name: 'Remove Old cooking' })).toBeNull()
      expect(screen.getByRole('button', { name: 'Remove Recipes' })).toBeTruthy()
      await waitFor(() => expect(saved.at(-1)?.nodes).toEqual(['top.african', 'top.recipes']), { timeout: 2000 })
    })

    it('picking its replacement elsewhere keeps it; choosing All of its category anew replaces it', async () => {
      const { t, saved } = topicsApi(held())
      renderAt('/app/interests', makeApi({ ux13MyInterests: true }, { ux13Topics: t }).api)
      fireEvent.click(await screen.findByRole('button', { name: /Food & cooking/ }))
      fireEvent.click(screen.getByRole('button', { name: 'Recipes' }))
      await waitFor(() => expect(saved.at(-1)?.nodes).toEqual(['top.african', 'top.old', 'top.recipes']), { timeout: 2000 })
      fireEvent.click(screen.getByRole('button', { name: 'All of Food & cooking' }))
      await waitFor(() => expect(saved.at(-1)?.nodes).toEqual(['int.food']), { timeout: 2000 })
    })
  })

  it('the Suggested posts on Home switch is saved', async () => {
    const { t, saved } = topicsApi()
    renderAt('/app/interests', makeApi({ ux13MyInterests: true }, { ux13Topics: t }).api)
    const sw = await screen.findByRole('switch', { name: 'Suggested posts on Home' })
    expect(sw.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(sw)
    await waitFor(() => expect(saved.at(-1)).toMatchObject({ suggestionsOn: false }), { timeout: 2000 })
  })
})

describe('Discover (ux13_discover)', () => {
  it('shows the sections, each with See all, and Personalize your feed with My Interests on', async () => {
    const { t } = topicsApi()
    renderAt('/app/discover', makeApi({ ux13Discover: true, ux13MyInterests: true }, { ux13Topics: t }).api)
    await screen.findByTestId('discover13')
    for (const h of ['Explore Topics', 'Popular Posts', 'Creators to Discover']) expect(screen.getByRole('heading', { name: h })).toBeTruthy()
    expect(screen.getAllByRole('link', { name: 'See all' })).toHaveLength(3)
    expect(await screen.findAllByTestId('topic-tile')).toHaveLength(2)
    expect(await screen.findByTestId('popular-preview')).toBeTruthy()
    expect(screen.getByTestId('personalize-feed').getAttribute('href')).toBe('/app/interests')
  })

  it('FA-02 and FA-03: every Popular Posts preview the same size (text, photo, no caption); rows without a visible scrollbar, inside the page', async () => {
    const { t } = topicsApi()
    const photo = { ...post('pop2', ''), media: { kind: 'photo', width: 1200, height: 1600 } } as unknown as Post
    const captioned = { ...post('pop3', 'A long caption that goes on and on well past two lines of the preview, so it has to be cut short somewhere'), media: { kind: 'photo', width: 1600, height: 900 } } as unknown as Post
    t.popularPosts = async () => [post('pop1', 'A text post'), photo, captioned]
    renderAt('/app/discover', makeApi({ ux13Discover: true }, { ux13Topics: t }).api)
    const cards = await screen.findAllByTestId('popular-preview')
    expect(cards).toHaveLength(3)
    // The same width for each card, and the same fixed parts in the same order: media 200px, author, two caption lines, topic.
    for (const c of cards) {
      expect(c.className).toMatch(/\bw-\[236px\]/)
      expect(within(c).getByTestId('preview-media').className).toMatch(/\bh-\[200px\]/)
      const footer = within(c).getByTestId('preview-footer')
      expect([...footer.children].map((el) => el.getAttribute('data-testid') ?? 'author')).toEqual(['author', 'preview-caption', 'preview-topic'])
      expect(within(c).getByTestId('preview-caption').className).toMatch(/line-clamp-2.*h-9/)
      expect(within(c).getByTestId('preview-topic').className).toMatch(/h-\[18px\]/)
    }
    // A text post's words are in its panel, so its caption line is empty; a photo without a caption too; a caption is cut at two lines.
    expect(within(cards[0]).getByTestId('preview-caption').textContent).toBe('')
    expect(within(cards[1]).getByTestId('preview-caption').textContent).toBe('')
    expect(within(cards[2]).getByTestId('preview-caption').textContent).toMatch(/^A long caption/)
    // Rows: no visible scrollbar, focusable for the keyboard, inside the 12px page gutter; the page itself never scrolls sideways.
    for (const row of screen.getAllByTestId('discover-row')) {
      expect(row.className).toMatch(/\bno-scrollbar\b/)
      expect(row.className).toMatch(/-mx-3\b.*px-3\b/)
      expect(row.getAttribute('tabindex')).toBe('0')
    }
    expect(screen.getByTestId('discover13').className).toMatch(/overflow-x-clip/)
  })

  it('a topic page lists its posts, says where it belongs and adds it to My Interests', async () => {
    const { t, saved } = topicsApi()
    renderAt('/app/topics/int.food/top.recipes', makeApi({ ux13Discover: true, ux13MyInterests: true }, { ux13Topics: t }).api)
    await screen.findByText('My jollof recipe')
    expect(screen.getByRole('link', { name: 'Part of Food & cooking' })).toBeTruthy()
    expect(screen.getByText('Posts tagged Recipes. They also appear under Food & cooking.')).toBeTruthy()
    fireEvent.click(await screen.findByRole('button', { name: 'Add to My Interests' }))
    await screen.findByRole('button', { name: '✓ In My Interests' })
    expect(saved.at(-1)?.nodes).toEqual(['top.recipes'])
  })

  it('a topic page opened from a post\'s tag is read as a tag tap; from anywhere else as a topic tap (AC-10-2)', async () => {
    const { t } = topicsApi()
    const via: Array<string | null | undefined> = []
    t.topicPosts = async (node, _after, v) => {
      via.push(v)
      return node === 'top.recipes' ? [post('r1', 'My jollof recipe')] : []
    }
    renderAt([{ pathname: '/app/topics/int.food/top.recipes', state: { via: 'tag' } }], makeApi({ ux13Discover: true }, { ux13Topics: t }).api)
    await screen.findByText('My jollof recipe')
    expect(via).toEqual(['tag'])
    cleanup()
    renderAt('/app/topics/int.food/top.recipes', makeApi({ ux13Discover: true }, { ux13Topics: t }).api)
    await screen.findByText('My jollof recipe')
    expect(via).toEqual(['tag', 'topic'])
  })

  it('a post\'s tag opens its topic page saying it came from the tag', async () => {
    let state: unknown = null
    function Topic() {
      state = useLocation().state
      return <p>topic page</p>
    }
    render(
      <MemoryRouter initialEntries={['/app']}>
        <Routes>
          <Route path="/app" element={<PostTags tags={[{ id: 'top.recipes', interest: 'int.food', label: 'Recipes', interestLabel: 'Food & cooking' }]} />} />
          <Route path="/app/topics/:interest/:topic" element={<Topic />} />
        </Routes>
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('link', { name: 'Recipes' }))
    await screen.findByText('topic page')
    expect(state).toEqual({ via: 'tag' })
  })

  it('an empty topic invites a post; an unknown one says so', async () => {
    const { t } = topicsApi()
    renderAt('/app/topics/int.food/top.african', makeApi({ ux13Discover: true }, { ux13Topics: t }).api)
    expect(await screen.findByText('No posts in African cuisine yet')).toBeTruthy()
    cleanup()
    renderAt('/app/topics/int.nope', makeApi({ ux13Discover: true }, { ux13Topics: t }).api)
    expect(await screen.findByText('This topic isn’t available.')).toBeTruthy()
  })

  it('one search finds topics and creators, the query kept in the address', async () => {
    const { t } = topicsApi()
    renderAt('/app/discover/search?q=recip', makeApi({ ux13Discover: true }, { ux13Topics: t }).api)
    expect((await screen.findByRole('link', { name: /Recipes/ })).getAttribute('href')).toBe('/app/topics/int.food/top.recipes')
    fireEvent.change(screen.getByLabelText('Search Splitpost'), { target: { value: 'grace' } })
    await waitFor(() => expect(here).toBe('/app/discover/search?q=grace'))
    expect(await screen.findByRole('button', { name: `Follow ${CREATOR.displayName}` })).toBeTruthy()
  })

  it('Popular Posts See All filters by kind in the address', async () => {
    const { t } = topicsApi()
    const popular = vi.spyOn(t, 'popularPosts')
    renderAt('/app/discover/popular', makeApi({ ux13Discover: true }, { ux13Topics: t }).api)
    await screen.findByText('A popular post')
    fireEvent.click(screen.getByRole('button', { name: 'Photos' }))
    await waitFor(() => expect(here).toBe('/app/discover/popular?kind=photo'))
    await waitFor(() => expect(popular).toHaveBeenLastCalledWith('photo', 30))
  })
})

// jsdom has no layout: the page's scroll is window.scrollY (moved by scrollTo), a row's is its scrollLeft.
function modelScrolling() {
  let y = 0
  const xs = new WeakMap<Element, number>()
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => y })
  vi.spyOn(window, 'scrollTo').mockImplementation(((a: number | ScrollToOptions, b?: number) => {
    y = typeof a === 'number' ? (b ?? 0) : (a.top ?? 0)
  }) as typeof window.scrollTo)
  const before = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollLeft')
  Object.defineProperty(Element.prototype, 'scrollLeft', {
    configurable: true,
    get(this: Element) {
      return xs.get(this) ?? 0
    },
    set(this: Element, v: number) {
      xs.set(this, v)
    },
  })
  return {
    page(to: number) {
      y = to
      window.dispatchEvent(new Event('scroll'))
    },
    row(el: Element, to: number) {
      el.scrollLeft = to
      el.dispatchEvent(new Event('scroll'))
    },
    restore() {
      if (before) Object.defineProperty(Element.prototype, 'scrollLeft', before)
    },
  }
}

const never = <T,>() => new Promise<T>(() => undefined)

describe('SP-UX-002 v1.3 journeys 1 and 2 on the new Discover (ux13_discover, ux13_navigation)', () => {
  const ON = { ux13Discover: true, ux13Navigation: true }

  it('AC-2.2-1, journey 1: Discover → category → subcategory → Back → Back returns to Discover where it was, rows included', async () => {
    const scroll = modelScrolling()
    try {
      const { t } = topicsApi()
      const catalog = vi.spyOn(t, 'topicCatalog')
      renderAt('/app/discover', makeApi(ON, { ux13Topics: t }).api)
      await screen.findAllByTestId('topic-tile')
      await screen.findByTestId('popular-preview')
      scroll.row(screen.getByRole('group', { name: 'Explore Topics' }), 120)
      scroll.page(400)
      fireEvent.click(screen.getByRole('link', { name: /^Food & cooking/ }))
      await waitFor(() => expect(here).toBe('/app/topics/int.food'))
      await screen.findByText('No posts in Food & cooking yet')
      scroll.page(250)
      fireEvent.click(screen.getByRole('link', { name: 'Recipes' }))
      await waitFor(() => expect(here).toBe('/app/topics/int.food/top.recipes'))
      await screen.findByText('My jollof recipe')
      const loads = catalog.mock.calls.length

      fireEvent.click(screen.getByRole('button', { name: 'Back' }))
      // Shown at once from the list cache (no loading state on the way back), where it was.
      expect(here).toBe('/app/topics/int.food')
      expect(screen.getByText('No posts in Food & cooking yet')).toBeTruthy()
      expect(screen.queryByRole('status', { name: 'Loading posts' })).toBeNull()
      await waitFor(() => expect(window.scrollY).toBe(250))

      fireEvent.click(screen.getByRole('button', { name: 'Back' }))
      expect(here).toBe('/app/discover')
      expect(screen.getAllByTestId('topic-tile')).toHaveLength(2)
      expect(screen.getByTestId('popular-preview')).toBeTruthy()
      expect(screen.queryByRole('status')).toBeNull()
      await waitFor(() => expect(window.scrollY).toBe(400))
      expect(screen.getByRole('group', { name: 'Explore Topics' }).scrollLeft).toBe(120)
      // The cached answers are refreshed behind the page.
      await waitFor(() => expect(catalog.mock.calls.length).toBeGreaterThan(loads))
    } finally {
      scroll.restore()
    }
  })

  it('AC-2.2-2, journey 2: search → open a profile → Back keeps the query and the results', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
    const { t } = topicsApi()
    renderAt('/app/discover/search', makeApi(ON, { ux13Topics: t }).api)
    fireEvent.change(await screen.findByLabelText('Search Splitpost'), { target: { value: 'grace' } })
    await waitFor(() => expect(here).toBe('/app/discover/search?q=grace'))
    fireEvent.click(await screen.findByRole('link', { name: /Grace Mensah/ }))
    await waitFor(() => expect(here).toBe('/app/u/grace'))
    await screen.findByRole('heading', { name: 'Grace Mensah' })
    fireEvent.click(within(screen.getByTestId('profile-cover-band')).getByRole('button', { name: 'Back' }))
    expect(here).toBe('/app/discover/search?q=grace')
    expect((screen.getByLabelText('Search Splitpost') as HTMLInputElement).value).toBe('grace')
    // The results are there at once (no loading state).
    expect(screen.getByRole('button', { name: `Follow ${CREATOR.displayName}` })).toBeTruthy()
    expect(screen.queryByRole('status', { name: 'Loading posts' })).toBeNull()
  })

  it('with ux13_navigation off nothing is cached: Back to Discover loads again, as before', async () => {
    const { t } = topicsApi()
    const catalog = vi.spyOn(t, 'topicCatalog')
    renderAt('/app/discover', makeApi({ ux13Discover: true }, { ux13Topics: t }).api)
    await screen.findAllByTestId('topic-tile')
    cleanup()
    const n = catalog.mock.calls.length
    renderAt('/app/discover', makeApi({ ux13Discover: true }, { ux13Topics: t }).api)
    expect(screen.queryAllByTestId('topic-tile')).toHaveLength(0)
    await screen.findAllByTestId('topic-tile')
    expect(catalog.mock.calls.length).toBeGreaterThan(n)
  })
})

describe('SP-UX-002 v1.3 AC-8-2: loading and no-results states (ux13_discover)', () => {
  it('Discover shows a loading state in each section while it loads', async () => {
    const { t } = topicsApi()
    t.topicCatalog = never
    t.popularPosts = never
    t.discoverCreators = never
    renderAt('/app/discover', makeApi({ ux13Discover: true }, { ux13Topics: t }).api)
    await screen.findByTestId('discover13')
    for (const name of ['Loading topics', 'Loading posts', 'Loading creators']) expect(await screen.findByRole('status', { name })).toBeTruthy()
  })

  it('See All Topics and See All Creators show a loading state, as Popular See All and the topic pages do', async () => {
    const { t } = topicsApi()
    t.topicCatalog = never
    t.discoverCreators = never
    t.popularPosts = never
    renderAt('/app/discover/topics', makeApi({ ux13Discover: true }, { ux13Topics: t }).api)
    expect(await within(await screen.findByTestId('see-all-topics')).findByRole('status', { name: 'Loading topics' })).toBeTruthy()
    cleanup()
    renderAt('/app/discover/creators', makeApi({ ux13Discover: true }, { ux13Topics: t }).api)
    expect(await within(await screen.findByTestId('see-all-creators')).findByRole('status', { name: 'Loading creators' })).toBeTruthy()
    cleanup()
    renderAt('/app/discover/popular', makeApi({ ux13Discover: true }, { ux13Topics: t }).api)
    expect(await within(await screen.findByTestId('see-all-popular')).findByRole('status', { name: 'Loading posts' })).toBeTruthy()
  })

  it('the topics and creators appear once loaded, without the loading state', async () => {
    const { t } = topicsApi()
    renderAt('/app/discover/topics', makeApi({ ux13Discover: true }, { ux13Topics: t }).api)
    expect(await screen.findAllByTestId('topic-tile')).toHaveLength(2)
    expect(screen.queryByRole('status', { name: 'Loading topics' })).toBeNull()
    cleanup()
    renderAt('/app/discover/creators', makeApi({ ux13Discover: true }, { ux13Topics: t }).api)
    expect(await screen.findAllByTestId('creator-row')).toHaveLength(2)
    expect(screen.queryByRole('status', { name: 'Loading creators' })).toBeNull()
  })

  it('a search for "zzzz" says No results', async () => {
    const { t } = topicsApi()
    t.searchAll = async () => ({ creators: [], topics: [], posts: [] })
    renderAt('/app/discover/search?q=zzzz', makeApi({ ux13Discover: true }, { ux13Topics: t }).api)
    expect(await screen.findByText('No results for "zzzz"')).toBeTruthy()
    expect(screen.queryByTestId('creator-row')).toBeNull()
  })
})

describe('Composer topics (ux13_three_topics)', () => {
  const OPTIONS: PostLabelOptions = {
    subjects: [
      { id: 'int.food', label: 'Food & cooking', legacySlug: 'food', sensitivity: 'standard' },
      { id: 'int.sports', label: 'Sports', legacySlug: 'sports', sensitivity: 'standard' },
    ],
    topics: [
      { id: 'top.recipes', label: 'Recipes', subject: 'int.food', sensitivity: 'standard' },
      { id: 'top.african', label: 'African cuisine', subject: 'int.food', sensitivity: 'standard' },
      { id: 'top.football', label: 'Football (Soccer)', subject: 'int.sports', sensitivity: 'standard' },
      { id: 'top.running', label: 'Running', subject: 'int.sports', sensitivity: 'standard' },
    ],
    purposes: [],
    suggested: { subjects: [], topics: [], purposes: [] },
  }
  it('up to 3 topics from any categories; the first one decides the subject', () => {
    let value: PostCategory = { topic: '', labels: { subject: null, topics: [], purpose: null } }
    const { rerender } = render(<ThreeTopicPicker value={value} onChange={(v) => (value = v)} options={OPTIONS} />)
    const pick = (label: RegExp) => {
      if (!screen.queryByTestId('topic-options')) fireEvent.click(screen.getByRole('button', { name: '+ Add topic' }))
      fireEvent.click(screen.getByRole('button', { name: label }))
      rerender(<ThreeTopicPicker value={value} onChange={(v) => (value = v)} options={OPTIONS} />)
    }
    expect(screen.getByText('0 of 3')).toBeTruthy()
    pick(/Football/)
    pick(/Recipes/)
    expect(value).toEqual({ topic: 'sports', labels: { subject: 'int.sports', topics: ['top.football', 'top.recipes'], purpose: null } })
    expect(screen.getByText('Also listed under Sports and Food & cooking')).toBeTruthy()
    pick(/Running/)
    expect(screen.getByText('3 of 3')).toBeTruthy()
    expect(screen.getByText("That's 3 topics, the most a post can have. Remove one to choose another.")).toBeTruthy()
    expect(screen.queryByRole('button', { name: '+ Add topic' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Remove Football (Soccer)' }))
    expect(value.labels).toEqual({ subject: 'int.food', topics: ['top.recipes', 'top.running'], purpose: null })
    expect(value.topic).toBe('food')
  })
})

describe('S4 follow-up', () => {
  it('Creators See All: New creator badge and New creators / Established filters in the address', async () => {
    const { t } = topicsApi()
    const calls = vi.spyOn(t, 'discoverCreators')
    renderAt('/app/discover/creators', makeApi({ ux13Discover: true }, { ux13Topics: t }).api)
    expect(await screen.findAllByTestId('creator-row')).toHaveLength(2)
    expect(screen.getAllByTestId('new-creator')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Established' }))
    await waitFor(() => expect(here).toBe('/app/discover/creators?creators=established'))
    await waitFor(() => expect(calls).toHaveBeenLastCalledWith('established'))
    await waitFor(() => expect(screen.getAllByTestId('creator-row')).toHaveLength(1))
    expect(screen.queryByTestId('new-creator')).toBeNull()
  })

  it('the Discover activity controls stay reachable: a Settings row under My Interests and a link from My Interests', async () => {
    const { t } = topicsApi()
    renderAt('/app/settings', makeApi({ ux13MyInterests: true }, { ux13Topics: t }).api)
    const list = await screen.findByTestId('settings-list')
    await waitFor(() => expect(within(list).getAllByRole('link')[2].textContent).toContain('Your Discover choices'))
    expect(within(list).getAllByRole('link')[2].getAttribute('href')).toBe('/app/settings/discover')
    cleanup()
    renderAt('/app/interests', makeApi({ ux13MyInterests: true }, { ux13Topics: t }).api)
    expect((await screen.findByTestId('discover-choices-link')).getAttribute('href')).toBe('/app/settings/discover')
    cleanup()
    renderAt('/app/settings/discover', makeApi({ ux13MyInterests: true }, { ux13Topics: t }).api)
    expect(await screen.findByRole('heading', { name: 'Your Discover choices' })).toBeTruthy()
    expect(here).toBe('/app/settings/discover')
  })

  it('the desktop rail on Discover has the My Interests card with the member\'s interests', async () => {
    const { t } = topicsApi({ available: true, nodes: [{ id: 'top.recipes', consented: false }], suggestionsOn: true })
    renderAt('/app/discover', makeApi({ ux13Discover: true, ux13MyInterests: true, ux13Layout: true }, { ux13Topics: t }).api)
    const card = await screen.findByTestId('side-my-interests')
    expect(await within(card).findByText('Recipes')).toBeTruthy()
    expect(within(card).getByRole('link', { name: 'Personalize your feed' }).getAttribute('href')).toBe('/app/interests')
  })

  it('Home and Profile (baseline m09, d01, d04): the welcome line links to My Interests, and the desktop rail has the My Interests card; off, neither', async () => {
    const { t } = topicsApi({ available: true, nodes: [{ id: 'top.recipes', consented: false }], suggestionsOn: true })
    const picked = { ...post('s1', 'Picked from your interests'), suggestion: { reason: 'interest', label: 'Suggested for you · based on your interests', topic: 'top.recipes', divider: 'Picked for you' } } as Post
    renderAt('/app/profile', makeApi({ ux13MyInterests: true, ux13Layout: true }, { ux13Topics: t }).api)
    expect(await within(await screen.findByTestId('side-my-interests')).findByText('Recipes')).toBeTruthy()
    cleanup()
    renderAt('/app', makeApi({ ux13MyInterests: true, ux13Layout: true }, { ux13Topics: t, homeFeed: async () => [picked] }).api)
    const welcome = await screen.findByTestId('home-suggestions-welcome')
    expect(within(welcome).getByRole('link', { name: 'Personalize your feed' }).getAttribute('href')).toBe('/app/interests')
    const card = await screen.findByTestId('side-my-interests')
    expect(await within(card).findByText('Recipes')).toBeTruthy()
    cleanup()
    renderAt('/app', makeApi({}, { ux13Topics: t, homeFeed: async () => [picked] }).api)
    const plain = await screen.findByTestId('home-suggestions-welcome')
    expect(within(plain).queryByRole('link')).toBeNull()
    expect(screen.queryByTestId('side-my-interests')).toBeNull()
  })

  it('the universal composer: Cancel, New post and Publish on top, the format set automatically, the limits note; off as before', async () => {
    renderAt('/app/new', makeApi({ ux13ThreeTopics: true }).api)
    expect((await screen.findByTestId('composer-format')).textContent).toBe('Text post · set automatically')
    const bar = screen.getByTestId('composer-bar')
    expect(within(bar).getByRole('link', { name: 'Cancel' })).toBeTruthy()
    expect(within(bar).getByRole('button', { name: 'Publish' })).toBeTruthy()
    expect(screen.getByLabelText('Post text').getAttribute('placeholder')).toBe('What would you like to share?')
    expect(screen.getByTestId('composer-limits').textContent).toContain('Photos up to 25 MB, videos up to 5 minutes.')
    cleanup()
    renderAt('/app/new', makeApi({}).api)
    await screen.findByTestId('post-composer')
    expect(screen.queryByTestId('composer-format')).toBeNull()
    expect(screen.queryByTestId('composer-limits')).toBeNull()
  })
})

