// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AuthProvider } from '../auth/AuthProvider'
import MemberRoutes from './MemberRoutes'
import { clearLoadCache } from './loadCache'
import { clearSessionCaches } from './sessionCaches'
import { creatorMosaicLayout, creatorMosaicPosts } from './discover13'
import { resetBrokenMedia } from './mosaicGrid'
import type { AppApi, Features, Member, Post, PostCursor } from './api'
import type { Ux13TopicsApi } from './api/ux13Topics'

/**
 * SP-PRODUCT-006A workstream B: the Signature Discover (design_v2 with ux13_discover) and Saved as the mosaic grid,
 * against the real members area with an in-memory data layer. With design_v2 off both are exactly as before.
 */

const ME = { id: '00000000-0000-4000-8000-000000000001', username: 'ada', displayName: 'Ada Okafor' }
const GRACE = { id: '00000000-0000-4000-8000-000000000021', username: 'grace', displayName: 'Grace Mensah' }
const KOFI = { id: '00000000-0000-4000-8000-000000000022', username: 'kofi', displayName: 'Kofi Asante' }
const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()
const post = (id: string, body: string, h = 3, extra: Partial<Post> = {}): Post => ({
  id,
  author: GRACE,
  body,
  createdAt: ago(h),
  likeCount: 0,
  commentCount: 0,
  likedByMe: false,
  authorInMyClique: false,
  isMine: false,
  media: null,
  ...extra,
})
const photo = (id: string, h = 3) => post(id, `Photo ${id}`, h, { media: { kind: 'photo', width: 1200, height: 900, description: null } })
const member = (who: typeof ME): Member => ({ ...who, postCount: 1, followerCount: 3, followingCount: 2, followedByMe: false, inMyClique: false, isMe: who.id === ME.id })

const POPULAR = [photo('pop1'), post('pop2', 'A popular text post'), photo('pop3')]
const LATEST = [post('old', 'Older', 20), photo('new', 1), post('mid', 'Middle', 5)]

function topicsApi(calls: string[]): Ux13TopicsApi {
  return {
    topicCatalog: async () => ({ available: true, interests: [{ id: 'int.food', label: 'Food & cooking', sensitivity: 'standard', synonyms: [], description: null, legacySlug: 'food', topics: [] }] }),
    myInterests: async () => ({ available: true, nodes: [], suggestionsOn: true }),
    setMyInterests: async () => ({ available: true, nodes: [], suggestionsOn: true }),
    topicPosts: async () => [],
    popularPosts: async (kind, limit) => {
      calls.push(`popular:${kind ?? 'all'}:${limit}`)
      return kind === 'photo' ? POPULAR.filter((p) => p.media?.kind === 'photo') : POPULAR
    },
    searchAll: async (q) => {
      calls.push(`search:${q}`)
      return { creators: [{ ...KOFI, followedByMe: false, inMyClique: false }], topics: [], posts: [photo('found1'), post('found2', 'Found words')] }
    },
    discoverCreators: async () => [],
  }
}

function makeApi(switches: Partial<Features>, over: Partial<AppApi> = {}) {
  const calls: string[] = []
  const known: Partial<AppApi> = {
    accessState: async () => ({ status: 'active', expiresAt: null }),
    ownProfile: async () => ({ ...ME, createdAt: ago(48) }) as never,
    me: async () => ({ id: ME.id, username: ME.username, displayName: ME.displayName, complete: true, followingCount: 2, followerCount: 4, cliqueCount: 0, postCount: 1 }),
    myMilestones: async () => ({ welcomeCompletedAt: ago(40), tourCompletedAt: ago(40), tourDismissedAt: null }) as never,
    myDetails: async () => ({ identity: 'both', bio: null, followReason: null, topics: ['food'], onboarded: true }) as never,
    feedbackAccess: async () => ({ available: true, founder: false }),
    moderationAccess: async () => ({ available: true, moderator: false }),
    features: async () => ({ ads: false, sharing: true, videoPosts: false, videoPlayback: false, photos: true, rewards: true, ...switches }) as Features,
    myNotices: async () => [],
    relationships: async () => [],
    unseenCreators: async () => [],
    following: async () => [],
    postMeta: async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, { topic: null, topicLabel: null, editedAt: null, savedByMe: true, repostCount: 0, repostedByMe: false }])),
    photoStatus: async () => true,
    photoLinks: async (ids: string[]) => Object.fromEntries(ids.map((i) => [i, { feed: `/feed/${i}.jpg`, full: `/full/${i}.jpg` }])),
    avatarLinks: async () => ({}),
    coverLinks: async () => ({}),
    discoverFeed: async () => {
      calls.push('discoverFeed')
      return LATEST.map((p) => ({ ...p, tier: 1 as const }))
    },
    discoverEmptyReason: async () => null,
    discoverSettings: async () => null,
    homeFeed: async () => [],
    homePriority: async () => [],
    member: async (u: string) => (u === ME.username ? member(ME) : u === GRACE.username ? member(GRACE) : null),
    memberPosts: async () => [],
    memberDetails: async () => null,
    memberWebsite: async () => null,
    memberShares: async () => [],
    post: async (id: string) => post(id, `The post ${id}`),
    comments: async () => [],
    noteOpen: async () => undefined,
    ux13Topics: topicsApi(calls),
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
let go: (n: number) => void = () => undefined
function Probe() {
  const l = useLocation()
  here = l.pathname + l.search
  const navigate = useNavigate()
  go = (n) => navigate(n)
  return null
}
function renderAt(path: string | string[], api: AppApi) {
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

// jsdom has no layout: scrolling is modelled as window.scrollY, moved by scrollTo.
let scrollY = 0
let scrolls: number[] = []
const scrollPageTo = (y: number) => {
  scrollY = y
  window.dispatchEvent(new Event('scroll'))
}
beforeEach(() => {
  scrollY = 0
  scrolls = []
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => scrollY })
  vi.spyOn(window, 'scrollTo').mockImplementation(((x: number | ScrollToOptions, y?: number) => {
    scrollY = typeof x === 'number' ? (y ?? 0) : (x.top ?? 0)
    scrolls.push(scrollY)
  }) as typeof window.scrollTo)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  clearLoadCache()
  clearSessionCaches()
  window.localStorage.clear()
  window.sessionStorage.clear()
})

const SIG = { designV2: true, ux13Discover: true }
const tileIds = (root: HTMLElement) => within(root).getAllByTestId('mosaic-tile').map((t) => t.dataset.postId)

describe('Signature Discover (design_v2 with ux13_discover)', () => {
  it('a cobalt header with the Discover title and search, Popular selected over Latest, and Popular as ranked today in the grid', async () => {
    const { api, calls } = makeApi(SIG)
    renderAt('/app/discover', api)
    const page = await screen.findByTestId('discover13')
    expect(page.dataset.design).toBe('signature')
    expect(within(screen.getByTestId('discover-band')).getByRole('heading', { level: 1, name: 'Discover' })).toBeTruthy()
    expect(within(page).getByRole('searchbox', { name: 'Search Splitpost' })).toBeTruthy()
    const popular = within(page).getByRole('button', { name: 'Popular' })
    const latest = within(page).getByRole('button', { name: 'Latest' })
    expect(popular.getAttribute('aria-pressed')).toBe('true')
    expect(latest.getAttribute('aria-pressed')).toBe('false')
    // Selected is mint with ink text.
    expect(popular.className).toMatch(/bg-\[var\(--sig-mint\)\].*text-\[var\(--sig-ink\)\]/)
    const grid = await screen.findByTestId('discover-grid')
    // The server's order, unchanged, from its first page of at most 50.
    expect(tileIds(grid)).toEqual(['pop1', 'pop2', 'pop3'])
    expect(calls).toContain('popular:all:50')
    expect(within(grid).getByRole('list', { name: 'Popular posts' })).toBeTruthy()
    // One page: a calm end, no "load more".
    expect(screen.getByTestId('discover-end').textContent).toMatch(/up to date/)
    expect(screen.queryByRole('button', { name: /more/i })).toBeNull()
    // The old rows are no longer on the page itself (they moved into Filters).
    expect(screen.queryByText('Popular Posts')).toBeNull()
  })

  it('Latest: today\'s For you posts, newest first; the kind filter and Personalize your feed live in Filters (topics and creators are tabs)', async () => {
    const { api, calls } = makeApi({ ...SIG, ux13MyInterests: true })
    renderAt('/app/discover', api)
    fireEvent.click(await screen.findByRole('button', { name: 'Latest' }))
    await waitFor(() => expect(here).toBe('/app/discover?feed=latest'))
    const grid = await screen.findByTestId('discover-grid')
    await waitFor(() => expect(tileIds(grid)).toEqual(['new', 'mid', 'old']))
    expect(calls).toContain('discoverFeed')
    const filters = screen.getByRole('button', { name: 'Filters' })
    expect(filters.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(filters)
    expect(filters.getAttribute('aria-expanded')).toBe('true')
    const panel = screen.getByTestId('discover-filter-panel')
    expect(filters.getAttribute('aria-controls')).toBe(panel.id)
    expect(within(panel).getByTestId('personalize-feed').getAttribute('href')).toBe('/app/interests')
    // Topics and Creators are no longer hidden in Filters: they are always-visible tabs.
    expect(within(panel).queryByTestId('topic-tile')).toBeNull()
    expect(within(panel).queryByRole('link', { name: 'Creators to Discover' })).toBeNull()
    expect(screen.getByRole('tab', { name: 'Topics' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Creators' })).toBeTruthy()
    fireEvent.click(within(panel).getByRole('button', { name: 'Photos' }))
    await waitFor(() => expect(here).toBe('/app/discover?feed=latest&kind=photo'))
    await waitFor(() => expect(tileIds(screen.getByTestId('discover-grid'))).toEqual(['new']))
    expect(screen.getByRole('button', { name: 'Filters, Photos only' })).toBeTruthy()
    // Popular with a kind asks the server for that kind (its own filter).
    fireEvent.click(screen.getByRole('button', { name: 'Popular' }))
    await waitFor(() => expect(calls).toContain('popular:photo:50'))
  })

  it('Posts, Topics and Creators: always visible under the search, a real tab list; switching replaces the entry, so Back leaves Discover', async () => {
    const { api } = makeApi(SIG)
    renderAt(['/app', '/app/discover?feed=latest'], api)
    const tabs = await screen.findByRole('tablist', { name: 'Discover' })
    expect(within(tabs).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Posts', 'Topics', 'Creators'])
    // Under the search field, on the sheet: the band holds the search, the tabs come first on the sheet.
    expect(screen.getByTestId('discover-sheet').firstElementChild).toBe(screen.getByTestId('discover-tabs'))
    const posts = within(tabs).getByRole('tab', { name: 'Posts' })
    expect(posts.getAttribute('aria-selected')).toBe('true')
    expect(posts.tabIndex).toBe(0)
    const panel = screen.getByRole('tabpanel')
    expect(posts.getAttribute('aria-controls')).toBe(panel.id)
    expect(panel.getAttribute('aria-labelledby')).toBe(posts.id)
    // The keyboard: the right arrow chooses Topics and moves focus to it (one tab stop for the list).
    fireEvent.keyDown(posts, { key: 'ArrowRight' })
    await waitFor(() => expect(here).toBe('/app/discover?feed=latest&tab=topics'))
    const topics = screen.getByRole('tab', { name: 'Topics' })
    expect(topics.getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(topics)
    expect(posts.tabIndex).toBe(-1)
    expect(await within(screen.getByTestId('discover-panel-topics')).findByTestId('topic-tile')).toBeTruthy()
    expect(screen.queryByTestId('discover-grid')).toBeNull()
    fireEvent.keyDown(topics, { key: 'End' })
    await waitFor(() => expect(here).toBe('/app/discover?feed=latest&tab=creators'))
    fireEvent.click(screen.getByRole('tab', { name: 'Posts' }))
    // Posts keeps its own filter (still in the address) and drops ?tab=.
    await waitFor(() => expect(here).toBe('/app/discover?feed=latest'))
    expect((await screen.findByRole('button', { name: 'Latest' })).getAttribute('aria-pressed')).toBe('true')
    // Every switch replaced the one entry: Back leaves Discover.
    fireEvent.click(screen.getByRole('tab', { name: 'Creators' }))
    await waitFor(() => expect(here).toBe('/app/discover?feed=latest&tab=creators'))
    act(() => go(-1))
    await waitFor(() => expect(here).toBe('/app'))
    // An unknown ?tab= is Posts. Searching steps the tabs aside for the results, as it does the chips.
    cleanup()
    renderAt('/app/discover?tab=nonsense', api)
    expect((await screen.findByRole('tab', { name: 'Posts' })).getAttribute('aria-selected')).toBe('true')
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search Splitpost' }), { target: { value: 'kofi' } })
    await screen.findByTestId('discover-search-results')
    expect(screen.queryByTestId('discover-tabs')).toBeNull()
  })

  it('Creators: the cohort filter, each card with its bio, Follow and Add to Clique (follow first; then the Clique add itself)', async () => {
    const cohorts: Array<string | null> = []
    const cliqueAdd = vi.fn(async () => undefined)
    const follow = vi.fn(async () => undefined)
    const card = (who: typeof KOFI, statement: string | null, extra = {}) => ({
      ...who,
      statement,
      statementSource: statement ? ('bio' as const) : null,
      postingTopics: [{ id: 'top.choir', label: 'Choir', legacySlug: null }],
      reason: 'new_to_explore' as const,
      followedByMe: false,
      inMyClique: false,
      isNewCreator: false,
      ...extra,
    })
    const { api } = makeApi(SIG, {
      cliqueAdd,
      follow,
      ux13Topics: {
        ...topicsApi([]),
        discoverCreators: async (cohort) => {
          cohorts.push(cohort ?? null)
          return cohort === 'new' ? [card(KOFI, null, { isNewCreator: true })] : [card(KOFI, null, { isNewCreator: true }), card(GRACE, 'Choir director in Accra. Rehearsals every Saturday.')]
        },
      },
    })
    renderAt('/app/discover?tab=creators', api)
    const list = await screen.findByRole('list', { name: 'Creators' })
    const cards = within(list).getAllByTestId('creator-card')
    expect(cards.map((c) => c.dataset.creator)).toEqual(['kofi', 'grace'])
    const grace = cards[1]
    expect(within(grace).getByTestId('creator-bio').textContent).toBe('Choir director in Accra. Rehearsals every Saturday.')
    expect(within(grace).getByRole('link', { name: /Grace Mensah/ }).getAttribute('href')).toBe('/app/u/grace')
    expect(within(cards[0]).queryByTestId('creator-bio')).toBeNull()
    expect(within(cards[0]).getByTestId('new-creator')).toBeTruthy()
    // Add to Clique before following: says so, sends nothing (the Clique only takes creators you follow).
    const clique = within(grace).getByRole('button', { name: /Add to Clique/ })
    expect(clique.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(clique)
    expect((await within(grace).findByTestId('relationship-notice')).textContent).toBe('Follow Grace Mensah first, then add them to your Clique.')
    expect(cliqueAdd).not.toHaveBeenCalled()
    fireEvent.click(within(grace).getByRole('button', { name: 'Follow Grace Mensah' }))
    await waitFor(() => expect(follow).toHaveBeenCalledWith(GRACE.id, 'discover'))
    const add = await within(grace).findByRole('button', { name: /Add to Clique/ })
    await waitFor(() => expect(add.getAttribute('aria-disabled')).toBeNull())
    fireEvent.click(add)
    await waitFor(() => expect(cliqueAdd).toHaveBeenCalledWith(GRACE.id))
    expect(await within(grace).findByRole('button', { name: /In Clique/ })).toBeTruthy()
    // The cohort filter lives in the address beside the tab.
    fireEvent.click(screen.getByRole('button', { name: 'New creators' }))
    await waitFor(() => expect(here).toBe('/app/discover?tab=creators&creators=new'))
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Creators' })).getAllByTestId('creator-card')).toHaveLength(1))
    expect(cohorts).toEqual([null, 'new'])
  })

  it('Dec 23 amendment: opened from Add to Clique, the Creators tab shows the Clique count and Manage Clique; full, it says adding means choosing who they replace', async () => {
    const inClique = (id: string) => ({ id, username: id, displayName: id, avatarUrl: null, inMyClique: true, followedByMe: true }) as never
    const first = makeApi(SIG, { relationships: async () => [inClique('a'), inClique('b')], cliqueLimit: async () => 25 } as never)
    renderAt('/app/discover?tab=creators&from=clique', first.api)
    const note = await screen.findByTestId('clique-capacity')
    expect(note.dataset.full).toBe('false')
    expect(note.textContent).toContain('2 of 25 in your Clique')
    expect(within(note).getByRole('link', { name: 'Manage Clique' }).getAttribute('href')).toBe('/app/clique')
    cleanup()
    const full = makeApi(SIG, { relationships: async () => [inClique('a'), inClique('b')], cliqueLimit: async () => 2 } as never)
    renderAt('/app/discover?tab=creators&from=clique', full.api)
    const fullNote = await screen.findByTestId('clique-capacity')
    expect(fullNote.dataset.full).toBe('true')
    expect(fullNote.textContent).toContain('Your Clique is full (2 of 2). Adding someone lets you choose who they replace.')
    cleanup()
    // Not from the Clique: no note.
    renderAt('/app/discover?tab=creators', makeApi(SIG).api)
    await screen.findByRole('tablist', { name: 'Discover' })
    expect(screen.queryByTestId('clique-capacity')).toBeNull()
  })

  it('Back from a post restores the chip, the filter and the scroll position (ux13_navigation off: kept here)', async () => {
    const { api } = makeApi(SIG)
    renderAt('/app/discover?feed=latest&kind=photo', api)
    const grid = await screen.findByTestId('discover-grid')
    await waitFor(() => expect(tileIds(grid)).toEqual(['new']))
    scrollPageTo(640)
    fireEvent.click(within(grid).getByRole('link', { name: /Photo by Grace Mensah/ }))
    await waitFor(() => expect(here).toBe('/app/post/new'))
    scrollPageTo(0)
    act(() => go(-1))
    await waitFor(() => expect(here).toBe('/app/discover?feed=latest&kind=photo'))
    expect((await screen.findByRole('button', { name: 'Latest' })).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'Filters, Photos only' })).toBeTruthy()
    // The kept answer shows at once and the window returns to where it was.
    expect(tileIds(screen.getByTestId('discover-grid'))).toEqual(['new'])
    await waitFor(() => expect(scrolls).toContain(640))
  })

  it('journey 1: the Topics tab, a topic, Back: Discover is on Topics again, scrolled where it was', async () => {
    const { api } = makeApi({ ...SIG, ux13Navigation: true })
    renderAt('/app/discover', api)
    fireEvent.click(await screen.findByRole('tab', { name: 'Topics' }))
    await waitFor(() => expect(here).toBe('/app/discover?tab=topics'))
    const grid = await screen.findByTestId('topics-grid')
    scrollPageTo(320)
    fireEvent.click(within(grid).getByRole('link', { name: /^Food & cooking/ }))
    await waitFor(() => expect(here).toBe('/app/topics/int.food'))
    fireEvent.click(await screen.findByRole('button', { name: 'Back' }))
    await waitFor(() => expect(here).toBe('/app/discover?tab=topics'))
    // Where you were: the Topics tab chosen, its grid shown at once (kept), the page scrolled as you left it.
    expect((await screen.findByRole('tab', { name: 'Topics' })).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByTestId('topics-grid')).toBeTruthy()
    await waitFor(() => expect(scrolls).toContain(320))
  })

  it('Back from a creator\'s profile restores the Creators tab, its filter and the scroll position (ux13_navigation off: kept here)', async () => {
    const { api } = makeApi(SIG, {
      ux13Topics: {
        ...topicsApi([]),
        discoverCreators: async () => [{ ...GRACE, statement: 'Choir director.', statementSource: 'bio', postingTopics: [], reason: 'new_to_explore', followedByMe: false, inMyClique: false, isNewCreator: true }],
      },
    })
    renderAt('/app/discover?tab=creators&creators=new', api)
    const list = await screen.findByRole('list', { name: 'Creators' })
    scrollPageTo(510)
    fireEvent.click(within(list).getByRole('link', { name: /Grace Mensah/ }))
    await waitFor(() => expect(here).toBe('/app/u/grace'))
    scrollPageTo(0)
    act(() => go(-1))
    await waitFor(() => expect(here).toBe('/app/discover?tab=creators&creators=new'))
    expect((await screen.findByRole('tab', { name: 'Creators' })).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('button', { name: 'New creators' }).getAttribute('aria-pressed')).toBe('true')
    expect(within(screen.getByRole('list', { name: 'Creators' })).getAllByTestId('creator-card')).toHaveLength(1)
    await waitFor(() => expect(scrolls).toContain(510))
  })

  it('a fresh visit to Discover (a new entry, not Back) opens with Filters closed even after it was left open', async () => {
    const { api } = makeApi({ ...SIG, ux13Navigation: true })
    renderAt('/app/discover', api)
    fireEvent.click(await screen.findByRole('button', { name: 'Filters' }))
    expect(screen.getByTestId('discover-filter-panel')).toBeTruthy()
    // A filter chosen in the panel is a new entry within the page: the panel stays open, and Back keeps it open.
    fireEvent.click(within(screen.getByTestId('discover-filter-panel')).getByRole('button', { name: 'Photos' }))
    await waitFor(() => expect(here).toBe('/app/discover?kind=photo'))
    expect(screen.getByTestId('discover-filter-panel')).toBeTruthy()
    act(() => go(-1))
    await waitFor(() => expect(here).toBe('/app/discover'))
    expect(screen.getByTestId('discover-filter-panel')).toBeTruthy()
    // Away to the profile, then to Discover again from the navigation (a push, not Back).
    fireEvent.click(screen.getAllByRole('link', { name: /Profile/ })[0])
    await waitFor(() => expect(here).toBe('/app/profile'))
    fireEvent.click(screen.getAllByRole('link', { name: /^Discover/ })[0])
    await waitFor(() => expect(here).toBe('/app/discover'))
    expect((await screen.findByRole('button', { name: 'Filters' })).getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByTestId('discover-filter-panel')).toBeNull()
  })

  it('search: typing searches in place, creators first then the posts grid; Back from a result restores the words and results', async () => {
    const { api, calls } = makeApi(SIG)
    renderAt('/app/discover', api)
    const field = (await screen.findByRole('searchbox', { name: 'Search Splitpost' })) as HTMLInputElement
    fireEvent.change(field, { target: { value: 'kofi' } })
    await waitFor(() => expect(here).toBe('/app/discover?q=kofi'))
    const results = await screen.findByTestId('discover-search-results')
    const headings = within(results).getAllByRole('heading').map((h) => h.textContent)
    expect(headings).toEqual(['Creators', 'Posts'])
    expect(within(results).getByText('Kofi Asante')).toBeTruthy()
    expect(within(results).getByRole('button', { name: 'Follow Kofi Asante' })).toBeTruthy()
    const grid = within(results).getByTestId('discover-search-grid')
    expect(tileIds(grid)).toEqual(['found1', 'found2'])
    // The chips step aside while searching.
    expect(screen.queryByRole('button', { name: 'Latest' })).toBeNull()
    scrollPageTo(300)
    fireEvent.click(within(grid).getByRole('link', { name: /Found words/ }))
    await waitFor(() => expect(here).toBe('/app/post/found2'))
    act(() => go(-1))
    await waitFor(() => expect(here).toBe('/app/discover?q=kofi'))
    expect(((await screen.findByRole('searchbox', { name: 'Search Splitpost' })) as HTMLInputElement).value).toBe('kofi')
    expect(tileIds(screen.getByTestId('discover-search-grid'))).toEqual(['found1', 'found2'])
    await waitFor(() => expect(scrolls).toContain(300))
    expect(calls.filter((c) => c === 'search:kofi').length).toBeGreaterThanOrEqual(1)
    // Clearing the field returns to the grid.
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    await waitFor(() => expect(here).toBe('/app/discover'))
    expect(await screen.findByTestId('discover-grid')).toBeTruthy()
  })

  it('See All popular and the search page use the grid too; design_v2 off keeps the classic Discover sections and cards', async () => {
    const { api } = makeApi(SIG)
    renderAt('/app/discover/popular', api)
    const grid = await screen.findByTestId('popular-grid')
    expect(tileIds(grid)).toEqual(['pop1', 'pop2', 'pop3'])
    cleanup()
    clearLoadCache()
    const off = makeApi({ ux13Discover: true })
    renderAt('/app/discover', off.api)
    const page = await screen.findByTestId('discover13')
    expect(page.dataset.design).toBeUndefined()
    expect(screen.queryByTestId('discover-band')).toBeNull()
    expect(await screen.findByText('Popular Posts')).toBeTruthy()
    expect(await screen.findAllByTestId('popular-preview')).toHaveLength(3)
    expect(screen.queryByTestId('mosaic-tile')).toBeNull()
  })

  it('empty: a calm message instead of the grid', async () => {
    const { api } = makeApi(SIG, { ux13Topics: { ...topicsApi([]), popularPosts: async () => [] } })
    renderAt('/app/discover', api)
    expect((await screen.findByTestId('discover-empty')).textContent).toMatch(/Nothing popular yet this week/)
  })
})

describe('Discover, premium redesign PR B (design_v3)', () => {
  const V3 = { ...SIG, designV3: true, ux13MyInterests: true }
  const creator = (who: typeof GRACE, isNewCreator: boolean, label: string) => ({
    ...who,
    statement: null,
    statementSource: null,
    postingTopics: [{ id: `t.${who.username}`, label, legacySlug: null }],
    reason: 'new_to_explore' as const,
    followedByMe: false,
    inMyClique: false,
    isNewCreator,
  })
  const NEWBIE = { id: '00000000-0000-4000-8000-000000000023', username: 'ama', displayName: 'Ama Boateng' }
  const blendApi = (over: Partial<AppApi> = {}, topics: Partial<Ux13TopicsApi> = {}) =>
    makeApi(V3, {
      discoverFeed: async () => [{ ...photo('pick1'), author: KOFI, tier: 1 as const }],
      ux13Topics: {
        ...topicsApi([]),
        topicCatalog: async () => ({
          available: true,
          interests: [
            { id: 'int.food', label: 'Food & cooking', sensitivity: 'standard', synonyms: [], description: 'Recipes and markets.', legacySlug: 'food', topics: [{ id: 'int.food.bread', label: 'Baking', sensitivity: 'standard', synonyms: [] }] },
            { id: 'int.music', label: 'Music', sensitivity: 'standard', synonyms: [], description: 'Choirs and recordings.', legacySlug: null, topics: [] },
          ],
        }),
        myInterests: async () => ({ available: true, nodes: [{ id: 'int.food.bread', consented: true }], suggestionsOn: true }),
        discoverCreators: async () => [creator(GRACE, false, 'Choir'), creator(NEWBIE, true, 'Running')],
        ...topics,
      },
      ...over,
    })

  it('blends For you: the large title and search, the interests as pills, Picked for you with Follow, Creators to follow through their posts, new creators, an interest', async () => {
    const { api } = blendApi()
    renderAt('/app/discover', api)
    const page = await screen.findByTestId('discover13')
    // The hosted journeys still find Discover by its Signature mark; design_v3 is its own attribute.
    expect(page.dataset.design).toBe('signature')
    await waitFor(() => expect(page.dataset.designV3).toBe('on'))
    expect(within(screen.getByTestId('discover-band')).getByRole('heading', { level: 1, name: 'Discover' })).toBeTruthy()
    expect(screen.getByTestId('discover-band').hasAttribute('data-sig-band')).toBe(false)
    const field = within(page).getByRole('searchbox', { name: 'Search Splitpost' })
    expect(field.getAttribute('placeholder')).toBe('Interests, creators, posts')
    // The interests: For you first (the page itself), then the member's picks, named from the catalog.
    const pills = await screen.findByTestId('discover-pills')
    await waitFor(() => expect(within(pills).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['For you', 'Baking']))
    expect(screen.getByTestId('discover-pill-for-you').getAttribute('aria-current')).toBe('page')
    expect(within(pills).getByRole('link', { name: 'Baking' }).getAttribute('href')).toBe('/app/topics/int.food/int.food.bread')
    // Picked for you: For you's first post with a picture, by someone not followed, with Follow.
    const picked = await screen.findByTestId('discover-picked')
    expect(within(picked).getByRole('heading', { level: 2, name: 'Picked for you' })).toBeTruthy()
    expect(within(picked).getByTestId('mosaic-tile').dataset.postId).toBe('pick1')
    expect(within(picked).getByRole('button', { name: 'Follow Kofi Asante' })).toBeTruthy()
    // Creators to follow: the established ones, each through their own posts (from the same reads), See all to the tab.
    const rail = await screen.findByTestId('discover-creators-rail')
    expect(within(rail).getAllByTestId('discover-creator')).toHaveLength(1)
    expect(within(rail).getByText('Grace Mensah')).toBeTruthy()
    expect(within(rail).getAllByTestId('mosaic-tile').length).toBeGreaterThan(0)
    expect(within(rail).getByRole('link', { name: 'See all' }).getAttribute('href')).toBe('/app/discover?tab=creators')
    // New creators to watch: the list's own new-creator flag.
    const fresh = screen.getByTestId('discover-new-creators')
    expect(within(fresh).getByText('Ama Boateng')).toBeTruthy()
    expect(within(fresh).getByTestId('new-creator')).toBeTruthy()
    // An interest the member has not chosen.
    const interest = screen.getByTestId('discover-interest')
    expect(within(interest).getByRole('link', { name: 'Music' }).getAttribute('href')).toBe('/app/topics/int.music')
    // The tabs and the Trending grid are still there, below.
    expect(screen.getByTestId('discover-tabs')).toBeTruthy()
    expect(screen.getByTestId('discover-trending-title').textContent).toBe('Trending')
    expect(await screen.findByTestId('discover-grid')).toBeTruthy()
    // No video is ever loaded by Discover.
    expect(page.querySelectorAll('video')).toHaveLength(0)
  })

  it('Follow on Picked for you is the existing follow, from Discover', async () => {
    const follows: string[] = []
    const { api } = blendApi({ follow: async (id: string, source?: string) => void follows.push(`${id}:${source}`) })
    renderAt('/app/discover', api)
    const picked = await screen.findByTestId('discover-picked')
    fireEvent.click(within(picked).getByRole('button', { name: 'Follow Kofi Asante' }))
    await waitFor(() => expect(follows).toEqual([`${KOFI.id}:discover`]))
    expect(await within(picked).findByRole('button', { name: /^Following Kofi Asante/ })).toBeTruthy()
  })

  it('degrades quietly: with nothing to show, only For you and the calm empty grid; someone followed is never Picked', async () => {
    const { api } = blendApi(
      { discoverFeed: async () => [] },
      { topicCatalog: async () => ({ available: true, interests: [] }), myInterests: async () => ({ available: true, nodes: [], suggestionsOn: true }), discoverCreators: async () => [], popularPosts: async () => [] },
    )
    renderAt('/app/discover', api)
    expect((await screen.findByTestId('discover-empty')).textContent).toMatch(/Nothing popular yet this week/)
    expect(screen.getByTestId('discover-pill-for-you')).toBeTruthy()
    for (const id of ['discover-picked', 'discover-creators-rail', 'discover-new-creators', 'discover-interest']) expect(screen.queryByTestId(id), id).toBeNull()
    cleanup()
    clearLoadCache()
    clearSessionCaches()
    const followed = blendApi({ relationships: async () => [{ ...KOFI, followedAt: ago(9), inMyClique: false, cliqueAddedAt: null, activeSupporter: false, muted: false, supportChoice: null, latestPostAt: null }] as never })
    renderAt('/app/discover', followed.api)
    await screen.findByTestId('discover-creators-rail')
    expect(screen.queryByTestId('discover-picked')).toBeNull()
  })

  it('a failed read leaves its part out, never the page', async () => {
    const { api } = blendApi({ discoverFeed: async () => Promise.reject(new Error('down')) }, { discoverCreators: async () => Promise.reject(new Error('down')) })
    renderAt('/app/discover', api)
    expect(await screen.findByTestId('discover-grid')).toBeTruthy()
    expect(screen.queryByTestId('discover-picked')).toBeNull()
    expect(screen.queryByTestId('discover-creators-rail')).toBeNull()
  })

  it('design_v3 off: no blend, the band and its search as before', async () => {
    const { api } = makeApi({ ...SIG, ux13MyInterests: true })
    renderAt('/app/discover', api)
    const page = await screen.findByTestId('discover13')
    expect(page.dataset.design).toBe('signature')
    expect(page.dataset.designV3).toBeUndefined()
    expect(screen.getByTestId('discover-band').hasAttribute('data-sig-band')).toBe(true)
    expect(within(page).getByRole('searchbox', { name: 'Search Splitpost' }).getAttribute('placeholder')).toBe('Search Splitpost')
    expect(await screen.findByTestId('discover-grid')).toBeTruthy()
    for (const id of ['discover-blend', 'discover-pills', 'discover-picked', 'discover-trending-title']) expect(screen.queryByTestId(id), id).toBeNull()
  })
})

describe('Discover, PR B follow-up (design_v3): pictures that show, never an empty or broken tile', () => {
  const V3 = { ...SIG, designV3: true, ux13MyInterests: true }
  const card = (who: { id: string; username: string; displayName: string }) => ({
    ...who,
    statement: null,
    statementSource: null,
    postingTopics: [{ id: `t.${who.username}`, label: 'Choir', legacySlug: null }],
    reason: 'new_to_explore' as const,
    followedByMe: false,
    inMyClique: false,
    isNewCreator: false,
  })
  const people = [0, 1, 2, 4].map((n, i) => ({ id: `00000000-0000-4000-8000-0000000001${i}0`, username: `c${n}`, displayName: `Creator ${n}`, n }))
  const by = (who: { id: string; username: string; displayName: string }, id: string, over: Partial<Post> = {}) => ({ ...photo(id), author: { ...GRACE, ...who }, ...over }) as Post
  beforeEach(() => resetBrokenMedia())

  it('creatorMosaicPosts: photos and videos with a poster only, each once, at most three, skipping any that failed', () => {
    const a = people[3]
    const posts = [
      by(a, 'p1'),
      by(a, 'p1'),
      by(a, 'w1', { media: null }),
      by(a, 'v0', { media: { kind: 'video', width: 720, height: 1280, description: null, durationMs: 9000, poster: false } as never }),
      by(a, 'v1', { media: { kind: 'video', width: 720, height: 1280, description: null, durationMs: 9000, poster: true } as never }),
      by(people[0], 'other'),
      by(a, 'p2'),
      by(a, 'p3'),
    ]
    expect(creatorMosaicPosts(posts, a.id).map((p) => p.id)).toEqual(['p1', 'v1', 'p2'])
    expect(creatorMosaicPosts(posts, a.id, (id) => id === 'v1').map((p) => p.id)).toEqual(['p1', 'p2', 'p3'])
    expect(creatorMosaicPosts([], a.id)).toEqual([])
    expect([0, 1, 2, 3, 7].map(creatorMosaicLayout)).toEqual(['portrait', 'one', 'two', 'three', 'three'])
  })

  it('each creator gets the mosaic that fits: their picture large with none, one large, two side by side, three; from their own posts read', async () => {
    const asked: string[] = []
    const { api } = makeApi(V3, {
      discoverFeed: async () => [],
      avatarLinks: async (ids: string[]) => Object.fromEntries(ids.map((i) => [i, { url: `/avatar/${i}.jpg`, updatedAt: null }])),
      memberPostsOfKind: async (mid: string, kind: string) => {
        asked.push(`${mid}:${kind}`)
        const who = people.find((x) => x.id === mid)!
        return Array.from({ length: who.n }, (_, k) => by(who, `${who.username}-${k}`))
      },
      ux13Topics: { ...topicsApi([]), popularPosts: async () => [], discoverCreators: async () => people.map(card) },
    })
    renderAt('/app/discover', api)
    const rail = await screen.findByTestId('discover-creators-rail')
    await waitFor(() => expect(within(rail).getAllByTestId('discover-creator').map((c) => c.dataset.layout)).toEqual(['portrait', 'one', 'two', 'three']))
    const cards = within(rail).getAllByTestId('discover-creator')
    expect(cards.map((c) => within(c).queryAllByTestId('mosaic-tile').length)).toEqual([0, 1, 2, 3])
    // None: the creator's own picture, large, with their name and interest beneath; no grey boxes, no broken tiles.
    const portrait = within(cards[0]).getByTestId('discover-creator-portrait')
    await waitFor(() => expect(portrait.querySelector('img')?.getAttribute('src')).toBe(`/avatar/${people[0].id}.jpg`))
    expect(within(cards[0]).getByText('Creator 0')).toBeTruthy()
    expect(within(cards[0]).getByText('Choir')).toBeTruthy()
    expect(rail.querySelectorAll('[data-testid="mosaic-missing"]')).toHaveLength(0)
    expect(asked).toEqual(expect.arrayContaining(people.map((x) => `${x.id}:originals`)))
  })

  it('a picture that fails to load leaves: Picked for you takes the next post, the mosaic closes up, Trending drops it', async () => {
    const { api } = makeApi(V3, {
      discoverFeed: async () => [{ ...photo('bad1'), author: KOFI, tier: 1 as const }, { ...photo('good1'), author: KOFI, tier: 1 as const }],
      ux13Topics: { ...topicsApi([]), popularPosts: async () => [{ ...photo('bad1'), author: KOFI }, { ...photo('good2'), author: KOFI }], discoverCreators: async () => [card(KOFI)] },
    })
    renderAt('/app/discover', api)
    const picked = await screen.findByTestId('discover-picked')
    await waitFor(() => expect(within(picked).getByTestId('mosaic-tile').dataset.postId).toBe('bad1'))
    const img = await within(picked).findByTestId('mosaic-photo')
    fireEvent.error(img)
    await waitFor(() => expect(within(screen.getByTestId('discover-picked')).getByTestId('mosaic-tile').dataset.postId).toBe('good1'))
    const grid = await screen.findByTestId('discover-grid')
    await waitFor(() => expect(tileIds(grid)).not.toContain('bad1'))
    expect(tileIds(grid)).toContain('good2')
    const rail = screen.getByTestId('discover-creators-rail')
    expect([...rail.querySelectorAll('[data-testid="mosaic-tile"]')].map((t) => (t as HTMLElement).dataset.postId)).not.toContain('bad1')
    expect(document.querySelectorAll('[data-testid="discover-blend"] [data-testid="mosaic-missing"]')).toHaveLength(0)
  })

  it('with no picture that shows, Picked for you is left out', async () => {
    const { api } = makeApi(V3, {
      photoLinks: async () => ({}),
      discoverFeed: async () => [{ ...photo('gone1'), author: KOFI, tier: 1 as const }],
      ux13Topics: { ...topicsApi([]), popularPosts: async () => [], discoverCreators: async () => [] },
    })
    renderAt('/app/discover', api)
    await screen.findByTestId('discover-blend')
    await waitFor(() => expect(screen.queryByTestId('discover-picked')).toBeNull())
    expect(screen.queryByTestId('mosaic-missing')).toBeNull()
  })
})

describe('Saved as the grid (design_v2)', () => {
  const SAVED = Array.from({ length: 20 }, (_, i) => ({ ...(i % 3 === 0 ? photo(`s${i}`, 100 + i) : post(`s${i}`, `Saved ${i}`, 100 + i)), activityAt: ago(i + 1) }))

  it('tiles in saved order, each with Remove from Saved: the existing unsave, then the tile goes, with Undo', async () => {
    const unsaved: string[] = []
    const saved: string[] = []
    const { api } = makeApi(SIG, {
      savedPosts: async (before?: PostCursor) => (before ? [] : SAVED.slice(0, 3)),
      unsave: async (id: string) => void unsaved.push(id),
      save: async (id: string) => void saved.push(id),
    })
    renderAt('/app/saved', api)
    const grid = await screen.findByTestId('saved-grid')
    expect(within(grid).getByRole('list', { name: 'Saved posts' })).toBeTruthy()
    expect(tileIds(grid)).toEqual(['s0', 's1', 's2'])
    const remove = within(grid).getByRole('button', { name: 'Remove from Saved: Post by Grace Mensah: Saved 1' })
    // Beside the tile's link, never inside it; a 44px target.
    expect(remove.closest('a')).toBeNull()
    expect(remove.className).toMatch(/size-11/)
    fireEvent.click(remove)
    await waitFor(() => expect(tileIds(screen.getByTestId('saved-grid'))).toEqual(['s0', 's2']))
    expect(unsaved).toEqual(['s1'])
    const toast = await screen.findByText('Removed from Saved')
    fireEvent.click(within(toast.closest('[role="status"], div')!.parentElement!).getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(saved).toEqual(['s1']))
    await waitFor(() => expect(tileIds(screen.getByTestId('saved-grid'))).toEqual(['s0', 's1', 's2']))
    // Fewer than a page: the end is said, no "Show older".
    expect(screen.getByTestId('saved-end')).toBeTruthy()
  })

  it('a failed unsave keeps the tile and says so', async () => {
    const { api } = makeApi(SIG, { savedPosts: async () => SAVED.slice(0, 2), unsave: async () => Promise.reject(new Error('offline')) })
    renderAt('/app/saved', api)
    const grid = await screen.findByTestId('saved-grid')
    fireEvent.click(within(grid).getAllByTestId('saved-unsave')[0])
    expect((await screen.findByRole('alert')).textContent).toMatch(/Couldn't remove this from Saved/)
    expect(tileIds(screen.getByTestId('saved-grid'))).toEqual(['s0', 's1'])
  })

  it('older pages continue after the last tile by its saved time (not its post time), and never repeat a tile', async () => {
    const cursors: Array<PostCursor | undefined> = []
    const more = [{ ...post('s20', 'Older save', 1), activityAt: ago(30) }, { ...SAVED[19] }]
    const { api } = makeApi(SIG, {
      savedPosts: async (before?: PostCursor) => {
        cursors.push(before)
        return before ? more : SAVED
      },
    })
    renderAt('/app/saved', api)
    const button = await screen.findByRole('button', { name: 'Show older saved posts' })
    fireEvent.click(button)
    await waitFor(() => expect(tileIds(screen.getByTestId('saved-grid'))).toHaveLength(21))
    expect(cursors[1]).toEqual({ createdAt: SAVED[19].activityAt, id: 's19' })
    expect(cursors[1]!.createdAt).not.toBe(SAVED[19].createdAt)
    expect(tileIds(screen.getByTestId('saved-grid')).at(-1)).toBe('s20')
    expect(screen.queryByRole('button', { name: 'Show older saved posts' })).toBeNull()
  })

  it('the profile Saved tab is the same grid, owner only; an empty list says how to save', async () => {
    const { api } = makeApi(SIG, { savedPosts: async () => SAVED.slice(0, 2) })
    renderAt('/app/profile?tab=saved', api)
    const panel = await screen.findByTestId('profile-saved')
    expect(within(panel).getByTestId('profile-saved-private').textContent).toBe('Only you can see this')
    expect(tileIds(await within(panel).findByTestId('saved-grid'))).toEqual(['s0', 's1'])
    cleanup()
    clearLoadCache()
    const empty = makeApi(SIG, { savedPosts: async () => [] })
    renderAt('/app/saved', empty.api)
    const none = await screen.findByTestId('saved-empty')
    expect(within(none).getByText('Nothing saved yet')).toBeTruthy()
    expect(within(none).getByRole('link', { name: 'Find posts in Discover' }).getAttribute('href')).toBe('/app/discover')
  })

  it('Back from a saved post returns to the same place', async () => {
    const { api } = makeApi(SIG, { savedPosts: async () => SAVED.slice(0, 4) })
    renderAt('/app/saved', api)
    const grid = await screen.findByTestId('saved-grid')
    scrollPageTo(420)
    fireEvent.click(within(grid).getAllByRole('link')[2])
    await waitFor(() => expect(here).toBe('/app/post/s2'))
    act(() => go(-1))
    await waitFor(() => expect(here).toBe('/app/saved'))
    expect(await screen.findByTestId('saved-grid')).toBeTruthy()
    await waitFor(() => expect(scrolls).toContain(420))
  })

  it('the cobalt band, as Discover and Activity: Back and the title on the band, the private-list note under them', async () => {
    const { api } = makeApi({ ...SIG, ux13Navigation: true }, { savedPosts: async () => SAVED.slice(0, 1) })
    renderAt('/app/saved', api)
    const band = await screen.findByTestId('saved-band')
    expect(band.hasAttribute('data-sig-band')).toBe(true)
    expect(band.className).toContain('bg-[var(--sig-band)]')
    expect(within(band).getByRole('heading', { level: 1, name: 'Saved' })).toBeTruthy()
    expect(within(band).getByRole('button', { name: 'Back' })).toBeTruthy()
    expect(within(band).getByTestId('saved-note').textContent).toBe('Posts you saved. Only you can see this list.')
    // One Back (the band's), one h1, and the grid on the white sheet under the band.
    expect(screen.getAllByRole('button', { name: 'Back' })).toHaveLength(1)
    expect(screen.queryByTestId('shell-back')).toBeNull()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(within(await screen.findByTestId('saved-sheet')).getByTestId('saved-grid')).toBeTruthy()
  })

  it('never two Backs, not even on the first paint while the shell is still reading the switches', async () => {
    const { api } = makeApi({ ...SIG, ux13Navigation: true }, { savedPosts: async () => SAVED.slice(0, 1) })
    // The first visit answers the switches; coming back to Saved, the page knows them at once (the same answer) and
    // the shell must not add its own Back beside the band's for even one paint.
    renderAt('/app/saved', api)
    await screen.findByTestId('saved-band')
    cleanup()
    const seen: number[] = []
    const watch = new MutationObserver(() => {
      if (document.querySelector('[data-testid="saved-band"]')) seen.push(screen.queryAllByRole('button', { name: 'Back' }).length)
    })
    watch.observe(document.body, { childList: true, subtree: true })
    try {
      renderAt('/app/saved', api)
      await screen.findByTestId('saved-band')
      await waitFor(() => expect(within(screen.getByTestId('saved-sheet')).getByTestId('saved-grid')).toBeTruthy())
    } finally {
      watch.disconnect()
    }
    expect(seen.length).toBeGreaterThan(0)
    expect(Math.max(...seen)).toBe(1)
    expect(screen.queryByTestId('shell-back')).toBeNull()
  })

  it('phones: one compact header, the band title in the header row in place of the wordmark (Home stays in the bar)', async () => {
    const original = window.matchMedia
    window.matchMedia = ((q: string) => ({ matches: q === '(max-width: 699.98px)', media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
    try {
      const { api } = makeApi({ ...SIG, ux13Navigation: true }, { savedPosts: async () => SAVED.slice(0, 1) })
      renderAt('/app/saved', api)
      const lead = await screen.findByTestId('header-lead')
      await waitFor(() => expect(within(lead).getByRole('heading', { level: 1, name: 'Saved' })).toBeTruthy())
      expect(screen.getByTestId('member-header').contains(lead)).toBe(true)
      expect(within(lead).getByRole('button', { name: 'Back' })).toBeTruthy()
      expect(within(lead).getByTestId('header-lead-row').dataset.replacesBrand).toBe('true')
      // Still one h1 and one Back; the note stays on the band; the page title follows the heading.
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
      expect(screen.getAllByRole('button', { name: 'Back' })).toHaveLength(1)
      expect(within(screen.getByTestId('saved-band')).queryByRole('heading')).toBeNull()
      expect(within(screen.getByTestId('saved-band')).getByTestId('saved-note')).toBeTruthy()
      await waitFor(() => expect(document.title).toBe('Saved · Splitpost'))
      // The wordmark link is still there (hidden by CSS while a title stands in for it), and so are the points and bell.
      expect(screen.getByTestId('member-brand').className).toContain('group-has-[[data-replaces-brand]]/lead:hidden')
      expect(within(screen.getByTestId('member-header')).getByTestId('header-actions')).toBeTruthy()
    } finally {
      window.matchMedia = original
    }
  })

  it('phones: the Discover title stands in the header row; the search stays on the band', async () => {
    const original = window.matchMedia
    window.matchMedia = ((q: string) => ({ matches: q === '(max-width: 699.98px)', media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
    try {
      const { api } = makeApi(SIG)
      renderAt('/app/discover', api)
      const lead = await screen.findByTestId('header-lead')
      await waitFor(() => expect(within(lead).getByRole('heading', { level: 1, name: 'Discover' })).toBeTruthy())
      const band = screen.getByTestId('discover-band')
      expect(within(band).queryByRole('heading')).toBeNull()
      expect(within(band).getByRole('searchbox', { name: 'Search Splitpost' })).toBeTruthy()
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    } finally {
      window.matchMedia = original
    }
  })

  it('design_v2 off: the cards as before', async () => {
    const { api } = makeApi({ ux13Discover: true }, { savedPosts: async () => SAVED.slice(0, 1) })
    renderAt('/app/saved', api)
    expect(await screen.findByTestId('post')).toBeTruthy()
    expect(screen.queryByTestId('saved-grid')).toBeNull()
    expect(screen.queryByTestId('saved-band')).toBeNull()
    expect(screen.queryByTestId('header-lead')).toBeNull()
    expect(screen.getByRole('heading', { level: 1, name: 'Saved' })).toBeTruthy()
  })
})
