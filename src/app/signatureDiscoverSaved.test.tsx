// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AuthProvider } from '../auth/AuthProvider'
import MemberRoutes from './MemberRoutes'
import { clearLoadCache } from './loadCache'
import { clearSessionCaches } from './sessionCaches'
import { creatorMosaicPosts, creatorsLine, discoverPills, heroLine, heroPost, resetDiscoverPick, V8_DISCOVER_SUB } from './discover13'
import { V8_PILL_COLOURS, interestsTitle, interleave, postInInterests, v8DiscoverPills } from './v8/discover'
import { longestWord } from './v8/fitTitle'
import { V8_DARK_BLOCKS, V8_LIGHT_BLOCKS, contrastRatio } from './v8Colour'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { resetThemeForTests, setThemeChoice } from './theme'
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
const V3_FOR_GRID = { ...SIG, designV3: true, ux13MyInterests: true }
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

describe('Discover, the founder’s concept (design_v3): interest-led', () => {
  const V3 = { ...SIG, designV3: true, ux13MyInterests: true }
  const creator = (who: { id: string; username: string; displayName: string }, isNewCreator: boolean, topic: { id: string; label: string }) => ({
    ...who,
    statement: null,
    statementSource: null,
    postingTopics: [{ ...topic, legacySlug: null }],
    reason: 'new_to_explore' as const,
    followedByMe: false,
    inMyClique: false,
    isNewCreator,
  })
  const NEWBIE = { id: '00000000-0000-4000-8000-000000000023', username: 'ama', displayName: 'Ama Boateng' }
  const LIST = { id: '00000000-0000-4000-8000-000000000024', username: 'lior', displayName: 'Lior Ben' }
  const FOOD = { id: 'int.food', label: 'Food & cooking', sensitivity: 'standard' as const, synonyms: [], description: 'Recipes and markets.', legacySlug: 'food', topics: [{ id: 'int.food.bread', label: 'Baking', sensitivity: 'standard' as const, synonyms: [] }] }
  const MUSIC = { id: 'int.music', label: 'Music', sensitivity: 'standard' as const, synonyms: [], description: 'Choirs and recordings.', legacySlug: null, topics: [] }
  const ART = { id: 'int.art', label: 'Art', sensitivity: 'standard' as const, synonyms: [], description: 'Studios and shows.', legacySlug: null, topics: [] }
  const HEALTH = { id: 'int.health', label: 'Health', sensitivity: 'high' as const, synonyms: [], description: null, legacySlug: null, topics: [] }
  const by = (who: { id: string; username: string; displayName: string }, p: Post): Post => ({ ...p, author: { ...GRACE, ...who } })
  const words = (id: string) => post(id, `Words ${id}`)
  type Mine = { available: boolean; nodes: Array<{ id: string; consented: boolean }>; suggestionsOn: boolean }
  const setup = (o: { mine?: Mine | (() => Promise<Mine>); interests?: unknown[]; topicPosts?: (t: { id: string }) => Promise<Post[] | null>; over?: Partial<AppApi>; topics?: Partial<Ux13TopicsApi>; switches?: Partial<Features> } = {}) => {
    const asked: string[] = []
    const saves: string[][] = []
    const mineNow = o.mine ?? { available: true, nodes: [{ id: 'int.food.bread', consented: true }, { id: 'int.music', consented: true }], suggestionsOn: true }
    const made = makeApi(o.switches ?? V3, {
      discoverFeed: async () => [{ ...photo('fy1'), author: KOFI, tier: 1 as const }],
      discoverTopicPosts: async (t: { id: string }) => {
        asked.push(t.id)
        return o.topicPosts ? o.topicPosts(t) : t.id === 'int.food' ? [by(KOFI, words('w1')), by(KOFI, photo('f1')), by(GRACE, photo('f2')), by(GRACE, photo('f3'))] : [by(GRACE, photo('m1'))]
      },
      memberPostsOfKind: async () => [],
      ...o.over,
      ux13Topics: {
        ...topicsApi([]),
        topicCatalog: async () => ({ available: true, interests: (o.interests ?? [FOOD, MUSIC, HEALTH, ART]) as never }),
        myInterests: typeof mineNow === 'function' ? mineNow : async () => mineNow,
        setMyInterests: async (nodes: string[]) => {
          saves.push(nodes)
          return { available: true, nodes: nodes.map((id) => ({ id, consented: true })), suggestionsOn: true }
        },
        discoverCreators: async () => [creator(LIST, false, { id: 'int.food.bread', label: 'Baking' }), creator(NEWBIE, true, { id: 't.run', label: 'Running' })],
        ...o.topics,
      },
    })
    return { ...made, asked, saves }
  }
  const pillNames = (root: HTMLElement) => within(root).getAllByRole('listitem').map((li) => li.textContent)
  beforeEach(() => {
    resetBrokenMedia()
    resetDiscoverPick()
  })

  it('v8.1: the large title, the search, For you first and chosen, then the member’s interests; For you is the mix of their interests: Picked for you, Creators, Posts in their interests, an interest, new creators, Browse interests, More to explore', async () => {
    const { api, asked } = setup()
    renderAt('/app/discover', api)
    const page = await screen.findByTestId('discover13')
    // The hosted journeys still find Discover by its Signature mark; design_v3 is its own attribute.
    expect(page.dataset.design).toBe('signature')
    await waitFor(() => expect(page.dataset.designV3).toBe('on'))
    expect(within(screen.getByTestId('discover-band')).getByRole('heading', { level: 1, name: 'Discover' })).toBeTruthy()
    expect(screen.getByTestId('discover-band').hasAttribute('data-sig-band')).toBe(false)
    expect(within(page).getByRole('searchbox', { name: 'Search Splitpost' }).getAttribute('placeholder')).toBe('Interests, creators, posts')
    // The pills (v8.1, the founder's prototype): For you first and chosen, then the member's interests (a chosen topic
    // counts as its interest), in the order chosen.
    const pills = await screen.findByTestId('discover-pills')
    await waitFor(() => expect(pillNames(pills)).toEqual(['For you', 'Food & cooking', 'Music']))
    expect(screen.getByTestId('discover-pill-for-you').getAttribute('aria-pressed')).toBe('true')
    expect(within(pills).getByRole('button', { name: 'Food & cooking' }).getAttribute('aria-pressed')).toBe('false')
    expect(within(pills).getByRole('button', { name: 'Music' }).getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByTestId('discover-blend').dataset.scope).toBe('mix')
    // Picked for you: the first of their interests with a picture to show (the words post is passed over), its name,
    // the creators line, Follow (Following: it is theirs).
    const hero = await screen.findByTestId('discover-hero')
    expect(hero.textContent).toContain('Picked for you · Food & cooking')
    expect(hero.dataset.image).toBe('post')
    expect(hero.dataset.postId).toBe('f1')
    expect(within(hero).getByTestId('discover-hero-name').textContent).toBe('Food & cooking')
    // Exactly app_discover_creators' rows in the interest (Lior, posting in Baking), not the posters counted from posts.
    expect(within(hero).getByTestId('discover-hero-line').textContent).toBe('1 creator to discover')
    expect(within(hero).getByTestId('discover-hero-link').getAttribute('href')).toBe('/app/topics/int.food')
    await waitFor(() => expect(within(hero).getByTestId('discover-cover').getAttribute('src')).toBe('/feed/f1.jpg'))
    expect(await within(hero).findByRole('button', { name: /^Following Food & cooking/ })).toBeTruthy()
    // For you reads each of their interests (the same read a pill makes), then the suggested interest's own read.
    await waitFor(() => expect(asked).toEqual(['int.food', 'int.music', 'int.art']))
    // Creators: the people who posted in their interests, then listed creators who post in them; a tile, the name and Follow each.
    const rail = await screen.findByTestId('discover-creators-rail')
    expect(within(rail).getByRole('heading', { level: 2, name: 'Creators to follow' })).toBeTruthy()
    expect(within(rail).getByTestId('discover-creators-sub').textContent).toBe('Chosen by their work in your interests')
    expect(within(rail).getAllByTestId('discover-creator').map((c) => within(c).getByTestId('discover-creator-link').getAttribute('aria-label'))).toEqual(['Open Kofi Asante', 'Open Grace Mensah', 'Open Lior Ben'])
    expect(within(rail).getByRole('link', { name: 'See all creators' }).getAttribute('href')).toBe('/app/discover?tab=creators')
    for (const who of ['Kofi Asante', 'Grace Mensah', 'Lior Ben']) expect(within(rail).getByRole('button', { name: `Follow ${who}` })).toBeTruthy()
    // Their interests' posts, one from each in turn, two columns, without the hero's post.
    const posts = screen.getByTestId('discover-interest-posts')
    expect(within(posts).getByRole('heading', { level: 2, name: 'Posts in Food & cooking and Music' })).toBeTruthy()
    expect(tileIds(posts)).toEqual(['w1', 'm1', 'f2', 'f3'])
    // An interest not chosen (never a sensitive one), new creators to watch.
    const interest = screen.getByTestId('discover-interest')
    expect(within(interest).getByRole('link', { name: 'Art' }).getAttribute('href')).toBe('/app/topics/int.art')
    expect(screen.queryByRole('link', { name: 'Health' })).toBeNull()
    expect(within(screen.getByTestId('discover-new-creators')).getByText('Ama Boateng')).toBeTruthy()
    // The old Picked for you strip stays gone. No Posts / Topics / Creators control (v8.1): Browse interests (every
    // interest, See all opens them all) and More to explore (Popular and Latest, Filters, the grid) end the page.
    expect(screen.queryByTestId('discover-picked')).toBeNull()
    expect(screen.queryByTestId('discover-tabs')).toBeNull()
    const browse = screen.getByTestId('discover-browse-interests')
    expect(within(browse).getAllByTestId('discover-browse-interest').map((a) => a.getAttribute('href'))).toEqual(['/app/topics/int.food', '/app/topics/int.music', '/app/topics/int.art'])
    expect(within(browse).getByRole('link', { name: 'See all interests' }).getAttribute('href')).toBe('/app/discover?tab=topics')
    const more = screen.getByTestId('discover-more-posts')
    expect(within(more).getByRole('heading', { level: 2, name: 'More to explore' })).toBeTruthy()
    expect(within(more).getByRole('button', { name: 'Popular' }).getAttribute('aria-pressed')).toBe('true')
    expect(within(more).getByRole('button', { name: 'Filters' })).toBeTruthy()
    expect(await within(more).findByTestId('discover-grid')).toBeTruthy()
    expect(page.querySelectorAll('video')).toHaveLength(0)
  })

  it('choosing a pill changes the hero, the creators and the posts to that interest; it stays chosen when Discover comes back', async () => {
    const { api, asked } = setup()
    const view = renderAt('/app/discover', api)
    const pills = await screen.findByTestId('discover-pills')
    fireEvent.click(await within(pills).findByRole('button', { name: 'Music' }))
    expect(within(pills).getByRole('button', { name: 'Music' }).getAttribute('aria-pressed')).toBe('true')
    await waitFor(() => expect(screen.getByTestId('discover-hero').dataset.postId).toBe('m1'))
    expect(within(screen.getByTestId('discover-hero')).getByTestId('discover-hero-name').textContent).toBe('Music')
    // app_discover_creators returned no one posting in Music: no count line.
    expect(within(screen.getByTestId('discover-hero')).queryByTestId('discover-hero-line')).toBeNull()
    expect(screen.getByTestId('discover-creators-sub').textContent).toBe('Creators in Music')
    // For you's reads (each interest in the order chosen), then Music's own; the suggested interest (Art) once.
    expect(asked.filter((id) => id !== 'int.art').slice(0, 2)).toEqual(['int.food', 'int.music'])
    expect(asked.filter((id) => id !== 'int.art').at(-1)).toBe('int.music')
    expect(asked.filter((id) => id === 'int.art')).toEqual(['int.art'])
    view.unmount()
    renderAt('/app/discover', api)
    const again = await screen.findByTestId('discover-pills')
    await waitFor(() => expect(within(again).getByRole('button', { name: 'Music' }).getAttribute('aria-pressed')).toBe('true'))
  })

  it('no interests: For you first and chosen, then the catalog’s standard interests; For you’s hero is its first post with a picture, without Follow', async () => {
    const { api } = setup({ mine: { available: true, nodes: [], suggestionsOn: true } })
    renderAt('/app/discover', api)
    const pills = await screen.findByTestId('discover-pills')
    await waitFor(() => expect(pillNames(pills)).toEqual(['For you', 'Food & cooking', 'Music', 'Art', 'Choose your interests']))
    expect(screen.getByTestId('discover-pill-for-you').getAttribute('aria-pressed')).toBe('true')
    const hero = await screen.findByTestId('discover-hero')
    expect(hero.dataset.postId).toBe('fy1')
    expect(within(hero).getByTestId('discover-hero-link').getAttribute('href')).toBe('/app/post/fy1')
    expect(within(hero).queryByTestId('discover-hero-follow')).toBeNull()
    expect(within(hero).queryByTestId('discover-hero-line')).toBeNull()
    // A catalog interest the member has not chosen: Follow adds it.
    fireEvent.click(within(pills).getByRole('button', { name: 'Music' }))
    expect(await within(await screen.findByTestId('discover-hero')).findByRole('button', { name: 'Follow Music' })).toBeTruthy()
  })

  it('Follow on the hero adds the interest to My Interests with the existing save, then Following removes it with its topics', async () => {
    const { api, saves } = setup({ mine: { available: true, nodes: [{ id: 'int.music', consented: true }], suggestionsOn: true } })
    renderAt('/app/discover', api)
    const pills = await screen.findByTestId('discover-pills')
    await waitFor(() => expect(pillNames(pills)).toEqual(['For you', 'Music']))
    // For you's hero is their one interest. Music is followed already: Following removes it.
    const following = await within(await screen.findByTestId('discover-hero')).findByRole('button', { name: /^Following Music/ })
    expect(following.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(following)
    await waitFor(() => expect(saves).toEqual([[]]))
    const follow = await within(screen.getByTestId('discover-hero')).findByRole('button', { name: 'Follow Music' })
    expect(follow.getAttribute('aria-pressed')).toBe('false')
    // The pills stay as they were read.
    expect(pillNames(pills)).toEqual(['For you', 'Music'])
    fireEvent.click(follow)
    await waitFor(() => expect(saves).toEqual([[], ['int.music']]))
    expect(await within(screen.getByTestId('discover-hero')).findByRole('button', { name: /^Following Music/ })).toBeTruthy()
  })

  it('a failed save keeps Follow as it was; without ux13_my_interests (or My Interests unavailable) there is no Follow on the hero', async () => {
    const failing = setup({ mine: { available: true, nodes: [], suggestionsOn: true }, topics: { setMyInterests: async () => Promise.reject(new Error('down')) } })
    renderAt('/app/discover', failing.api)
    fireEvent.click(await within(await screen.findByTestId('discover-pills')).findByRole('button', { name: 'Music' }))
    const btn = await within(await screen.findByTestId('discover-hero')).findByRole('button', { name: 'Follow Music' })
    fireEvent.click(btn)
    await waitFor(() => expect((btn as HTMLButtonElement).disabled).toBe(false))
    expect(btn.getAttribute('aria-pressed')).toBe('false')
    cleanup()
    clearLoadCache()
    resetDiscoverPick()
    const off = setup({ switches: { ...SIG, designV3: true } })
    renderAt('/app/discover', off.api)
    const pills = await screen.findByTestId('discover-pills')
    await waitFor(() => expect(pillNames(pills)[0]).toBe('For you'))
    fireEvent.click(within(pills).getByRole('button', { name: 'Food & cooking' }))
    const hero = await screen.findByTestId('discover-hero')
    expect(within(hero).getByTestId('discover-hero-name').textContent).toBe('Food & cooking')
    expect(within(hero).queryByTestId('discover-hero-follow')).toBeNull()
    cleanup()
    clearLoadCache()
    resetDiscoverPick()
    const unavailable = setup({ mine: { available: false, nodes: [], suggestionsOn: true } })
    renderAt('/app/discover', unavailable.api)
    await screen.findByTestId('discover-hero')
    expect(screen.queryByTestId('discover-hero-follow')).toBeNull()
  })

  it('the hero skips a picture that fails for the next post; with no picture that shows, a plain title card (no image), still opening the interest', async () => {
    const { api } = setup({ mine: { available: true, nodes: [{ id: 'int.food', consented: true }], suggestionsOn: true } })
    renderAt('/app/discover', api)
    const hero = await screen.findByTestId('discover-hero')
    expect(hero.dataset.postId).toBe('f1')
    fireEvent.error(await within(hero).findByTestId('discover-cover'))
    await waitFor(() => expect(screen.getByTestId('discover-hero').dataset.postId).toBe('f2'))
    cleanup()
    clearLoadCache()
    resetDiscoverPick()
    const plain = setup({ mine: { available: true, nodes: [{ id: 'int.food', consented: true }], suggestionsOn: true }, topicPosts: async () => [by(KOFI, words('w1'))] })
    renderAt('/app/discover', plain.api)
    const card = await screen.findByTestId('discover-hero')
    expect(card.dataset.image).toBe('none')
    expect(card.querySelector('img')).toBeNull()
    expect(within(card).getByTestId('discover-hero-name').textContent).toBe('Food & cooking')
    expect(within(card).getByTestId('discover-hero-link').getAttribute('href')).toBe('/app/topics/int.food')
    cleanup()
    clearLoadCache()
    resetDiscoverPick()
    const none = setup({ mine: { available: true, nodes: [{ id: 'int.food', consented: true }], suggestionsOn: true }, topicPosts: async () => [] })
    renderAt('/app/discover', none.api)
    const empty = await screen.findByTestId('discover-hero')
    expect(empty.dataset.image).toBe('none')
    // The count comes from app_discover_creators (Lior posts in Baking), whatever the posts read returned.
    expect(within(empty).getByTestId('discover-hero-line').textContent).toBe('1 creator to discover')
  })

  it('the hero count: hidden when app_discover_creators fails or is not there (the People fallback)', async () => {
    const failed = setup({ topics: { discoverCreators: async () => Promise.reject(new Error('down')) } })
    renderAt('/app/discover', failed.api)
    const hero = await screen.findByTestId('discover-hero')
    await waitFor(() => expect(within(hero).getByTestId('discover-hero-name').textContent).toBe('Food & cooking'))
    await waitFor(() => expect(failed.asked).toContain('int.food'))
    expect(within(hero).queryByTestId('discover-hero-line')).toBeNull()
    cleanup()
    clearLoadCache()
    clearSessionCaches()
    resetDiscoverPick()
    const fallback = setup({ topics: { discoverCreators: async () => null } })
    renderAt('/app/discover', fallback.api)
    const hero2 = await screen.findByTestId('discover-hero')
    await waitFor(() => expect(within(hero2).getByTestId('discover-hero-name').textContent).toBe('Food & cooking'))
    expect(within(hero2).queryByTestId('discover-hero-line')).toBeNull()
  })

  it('creatorsLine: the exact count of app_discover_creators rows in the interest, else nothing', () => {
    const row = (id: string, topic: string, legacySlug: string | null = null) => ({ id, postingTopics: [{ id: topic, label: topic, legacySlug }] })
    const rows = [row('a', 'int.food'), row('b', 'int.food.bread'), row('c', 't.run'), row('d', 'old', 'food'), row('a', 'int.food')]
    expect(creatorsLine(rows, 'creators', FOOD, null)).toBe('3 creators to discover')
    expect(creatorsLine(rows, 'creators', FOOD, 'a')).toBe('2 creators to discover')
    expect(creatorsLine([row('b', 'int.food.bread')], 'creators', FOOD, null)).toBe('1 creator to discover')
    expect(creatorsLine(rows, 'creators', MUSIC, null)).toBeNull()
    expect(creatorsLine(rows, 'people', FOOD, null)).toBeNull()
    expect(creatorsLine(null, 'creators', FOOD, null)).toBeNull()
    expect(creatorsLine([], 'creators', FOOD, null)).toBeNull()
  })

  it('heroPost, heroLine and discoverPills: the rules on their own', () => {
    const posts = [by(KOFI, words('w')), by(KOFI, photo('a')), by(GRACE, { ...photo('v'), media: { kind: 'video', width: 720, height: 1280, description: null, durationMs: 9000, poster: true } as never })]
    expect(heroPost(posts)?.id).toBe('a')
    expect(heroPost(posts, (id) => id === 'a')?.id).toBe('v')
    expect(heroPost([by(KOFI, words('w'))])).toBeNull()
    expect(heroLine(posts, null)).toBe('2 creators to discover')
    expect(heroLine(posts, KOFI.id)).toBe('1 creator to discover')
    expect(heroLine([], null)).toBeNull()
    expect(heroLine(Array.from({ length: 30 }, (_, i) => by({ ...GRACE, id: `id-${i}` }, photo(`p${i}`))), null)).toBe('30+ creators to discover')
    expect(discoverPills([FOOD, MUSIC, HEALTH] as never, { available: true, nodes: [{ id: 'int.food.bread', consented: true }, { id: 'int.food', consented: true }, { id: 'gone', consented: true }], suggestionsOn: true }).map((p) => p.label)).toEqual(['Food & cooking'])
    expect(discoverPills([FOOD, MUSIC, HEALTH] as never, null).map((p) => p.label)).toEqual(['For you', 'Food & cooking', 'Music'])
  })

  it('creator tiles: their best post’s picture (the interest’s posts first, then their own posts read), else their profile picture large; never empty or broken', async () => {
    const own: string[] = []
    const { api } = setup({
      mine: { available: true, nodes: [{ id: 'int.food', consented: true }], suggestionsOn: true },
      topicPosts: async () => [by(KOFI, photo('k1')), by(GRACE, words('g1'))],
      over: {
        avatarLinks: async (ids: string[]) => Object.fromEntries(ids.map((i) => [i, { url: `/avatar/${i}.jpg`, updatedAt: null }])),
        memberPostsOfKind: async (mid: string, kind: string) => {
          own.push(`${mid}:${kind}`)
          return mid === GRACE.id ? [by(GRACE, photo('g2'))] : []
        },
      },
    })
    renderAt('/app/discover', api)
    const rail = await screen.findByTestId('discover-creators-rail')
    await waitFor(() => expect(within(rail).getAllByTestId('discover-creator').map((c) => c.dataset.layout)).toEqual(['picture', 'picture', 'portrait']))
    const cards = within(rail).getAllByTestId('discover-creator')
    expect(within(cards[0]).getByTestId('discover-creator-picture').dataset.postId).toBe('k1')
    expect(within(cards[1]).getByTestId('discover-creator-picture').dataset.postId).toBe('g2')
    await waitFor(() => expect(within(cards[2]).getByTestId('discover-creator-portrait').querySelector('img')?.getAttribute('src')).toBe(`/avatar/${LIST.id}.jpg`))
    expect(own).toEqual(expect.arrayContaining([`${KOFI.id}:originals`, `${GRACE.id}:originals`, `${LIST.id}:originals`]))
    // A picture that fails: that creator falls back to their profile picture; nothing broken shows.
    fireEvent.error(await within(cards[0]).findByTestId('discover-cover'))
    await waitFor(() => expect(within(screen.getByTestId('discover-creators-rail')).getAllByTestId('discover-creator')[0].dataset.layout).toBe('portrait'))
    expect(document.querySelectorAll('[data-testid="discover-blend"] [data-testid="mosaic-missing"]')).toHaveLength(0)
    expect(screen.getByTestId('discover-hero').dataset.image).toBe('none')
    // Follow on a tile is the existing follow, from Discover.
    expect(within(rail).getByRole('button', { name: 'Follow Grace Mensah' })).toBeTruthy()
  })

  it('Follow on a creator tile is the existing follow, from Discover', async () => {
    const follows: string[] = []
    const { api } = setup({ over: { follow: async (id: string, source?: string) => void follows.push(`${id}:${source}`) } })
    renderAt('/app/discover', api)
    const rail = await screen.findByTestId('discover-creators-rail')
    fireEvent.click(await within(rail).findByRole('button', { name: 'Follow Kofi Asante' }))
    await waitFor(() => expect(follows).toEqual([`${KOFI.id}:discover`]))
    expect(await within(rail).findByRole('button', { name: /^Following Kofi Asante/ })).toBeTruthy()
  })

  it('degrades quietly: failed reads leave their parts out, never the page; nothing at all leaves only For you and the calm empty grid', async () => {
    const { api } = setup({ topicPosts: async () => Promise.reject(new Error('down')), topics: { discoverCreators: async () => Promise.reject(new Error('down')) } })
    renderAt('/app/discover', api)
    expect(await screen.findByTestId('discover-grid')).toBeTruthy()
    const hero = await screen.findByTestId('discover-hero')
    expect(hero.dataset.image).toBe('none')
    for (const id of ['discover-creators-rail', 'discover-interest-posts', 'discover-new-creators']) expect(screen.queryByTestId(id), id).toBeNull()
    cleanup()
    clearLoadCache()
    resetDiscoverPick()
    const failingMine = setup({ mine: async () => Promise.reject(new Error('down')) })
    renderAt('/app/discover', failingMine.api)
    await waitFor(() => expect(pillNames(screen.getByTestId('discover-pills'))[0]).toBe('For you'))
    cleanup()
    clearLoadCache()
    resetDiscoverPick()
    const nothing = setup({
      mine: { available: true, nodes: [], suggestionsOn: true },
      interests: [],
      over: { discoverFeed: async () => [] },
      topics: { discoverCreators: async () => [], popularPosts: async () => [] },
    })
    renderAt('/app/discover', nothing.api)
    expect((await screen.findByTestId('discover-empty')).textContent).toMatch(/Nothing popular yet this week/)
    expect(await screen.findByTestId('discover-pill-for-you')).toBeTruthy()
    for (const id of ['discover-hero', 'discover-creators-rail', 'discover-interest-posts', 'discover-new-creators', 'discover-interest', 'discover-picked']) expect(screen.queryByTestId(id), id).toBeNull()
  })

  it('a11y: every control is a named button or link, in reading order (pills, the hero, Follow, the creators, See all)', async () => {
    const { api } = setup()
    renderAt('/app/discover', api)
    const blend = await screen.findByTestId('discover-blend')
    await within(blend).findByTestId('discover-creators-rail')
    await within(blend).findByRole('button', { name: /^Following Food & cooking/ })
    const controls = [...blend.querySelectorAll('a, button')] as HTMLElement[]
    for (const c of controls) expect((c.getAttribute('aria-label') ?? c.textContent ?? '').trim(), c.outerHTML.slice(0, 80)).not.toBe('')
    const order = controls.map((c) => c.dataset.testid ?? '')
    const at = (id: string) => order.indexOf(id)
    expect(at('discover-pill')).toBeLessThan(at('discover-hero-link'))
    expect(at('discover-hero-link')).toBeLessThan(at('discover-hero-follow'))
    expect(at('discover-hero-follow')).toBeLessThan(at('discover-creators-see-all'))
    expect(at('discover-creators-see-all')).toBeLessThan(at('discover-creator-link'))
    // No link wraps another control.
    for (const a of blend.querySelectorAll('a')) expect(a.querySelector('a, button')).toBeNull()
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
    for (const id of ['discover-blend', 'discover-pills', 'discover-hero', 'discover-trending-title']) expect(screen.queryByTestId(id), id).toBeNull()
  })

  // v8 (Dec 25): the founder's v8 Discover, the interest page and search, in both skins. Light is the default skin.
  describe('v8', () => {
    afterEach(() => {
      setThemeChoice('system')
      resetThemeForTests()
    })
    const pillColour = (b: HTMLElement) => b.style.getPropertyValue('--v8d-pc')

    it('the subtitle says what the reads use: your interests and Popular, or Popular only with none chosen', async () => {
      const { api } = setup()
      renderAt('/app/discover', api)
      await screen.findByTestId('discover-pills')
      await waitFor(() => expect(screen.getByTestId('discover-sub').textContent).toBe(V8_DISCOVER_SUB.yours))
      cleanup()
      clearLoadCache()
      clearSessionCaches()
      const none = setup({ mine: { available: true, nodes: [], suggestionsOn: true } })
      renderAt('/app/discover', none.api)
      await waitFor(() => expect(screen.getByTestId('discover-sub').textContent).toBe(V8_DISCOVER_SUB.none))
      expect(screen.getByTestId('discover-sub').textContent).not.toMatch(/Clique/)
    })

    it('light: interest pills carry the light palette, the hero is the light layout; Trending ranks Popular 1 to 3, See all opens Popular', async () => {
      const { api } = setup()
      renderAt('/app/discover', api)
      const pills = await screen.findByTestId('discover-pills')
      await waitFor(() => expect(within(pills).getAllByRole('button').length).toBe(3))
      // For you carries no colour (ink when chosen); the interests take the light palette in turn.
      expect(within(pills).getAllByRole('button').map(pillColour)).toEqual(['', ...V8_PILL_COLOURS.light.slice(0, 2)])
      expect((await screen.findByTestId('discover-hero')).dataset.layout).toBe('light')
      const trending = await screen.findByTestId('discover-trending')
      expect(within(trending).getByRole('heading', { level: 2, name: 'Trending this week' })).toBeTruthy()
      const tiles = within(trending).getAllByTestId('mosaic-tile')
      expect(tiles.map((t) => t.dataset.postId)).toEqual(['pop1', 'pop2', 'pop3'])
      expect(within(trending).getAllByTestId('v8-rank').map((r) => r.textContent)).toEqual(['1', '2', '3'])
      tiles.forEach((t, i) => expect(t.getAttribute('aria-label')).toMatch(new RegExp(`^Number ${i + 1}\\. `)))
      expect(within(trending).getByRole('link', { name: 'See all popular posts' }).getAttribute('href')).toBe('/app/discover/popular')
      // No detached Browse tabs (v8.1): the page continues with Browse interests and More to explore.
      expect(screen.queryByTestId('discover-tabs')).toBeNull()
      expect(screen.getByTestId('discover-more-posts')).toBeTruthy()
    })

    it('dark: the same reads, the dark palette and the full-bleed hero', async () => {
      setThemeChoice('dark')
      const { api, asked } = setup()
      renderAt('/app/discover', api)
      const pills = await screen.findByTestId('discover-pills')
      await waitFor(() => expect(within(pills).getAllByRole('button').length).toBe(3))
      expect(within(pills).getAllByRole('button').map(pillColour)).toEqual(['', ...V8_PILL_COLOURS.dark.slice(0, 2)])
      expect((await screen.findByTestId('discover-hero')).dataset.layout).toBe('dark')
      await waitFor(() => expect(asked).toEqual(['int.food', 'int.music', 'int.art']))
      expect(await screen.findByTestId('discover-trending')).toBeTruthy()
    })

    it('An interest you might like: its two pictures and Follow; new creators show "New creator", never a count', async () => {
      const { api } = setup({ topicPosts: async (t) => (t.id === 'int.food' ? [by(KOFI, photo('f1'))] : t.id === 'int.art' ? [by(GRACE, photo('a1')), by(KOFI, photo('a2'))] : []) })
      renderAt('/app/discover', api)
      const like = await screen.findByTestId('discover-interest')
      await waitFor(() => expect(within(like).getAllByTestId('discover-interest-picture')).toHaveLength(2))
      expect(within(like).getByTestId('discover-interest-link').getAttribute('href')).toBe('/app/topics/int.art')
      expect(within(like).getByRole('button', { name: /^Follow Art/ })).toBeTruthy()
      const fresh = await screen.findByTestId('discover-new-creators')
      const rows = within(fresh).getAllByTestId('creator-row')
      expect(rows).toHaveLength(1)
      expect(within(rows[0]).getByText('Ama Boateng')).toBeTruthy()
      expect(rows[0].textContent).toContain('Running · New creator')
      expect(within(rows[0]).getByTestId('new-creator').textContent).toBe('New creator')
      expect(fresh.textContent).not.toMatch(/\d+ (followers|creators)|this month/)
    })

    it('search: All, Creators, Posts and Interests filter the results; Back returns to Discover', async () => {
      const { api } = setup()
      renderAt('/app/discover?q=found', api)
      const results = await screen.findByTestId('discover-search-results')
      const filters = within(results).getByRole('group', { name: 'Show results' })
      expect(within(filters).getAllByRole('button').map((b) => `${b.textContent}${b.getAttribute('aria-pressed') === 'true' ? '*' : ''}`)).toEqual(['All*', 'Creators', 'Posts', 'Interests'])
      // Full screen on a phone: the screen is marked as a pushed screen (the CSS hides the app header and tab bar).
      expect(screen.getByTestId('discover13').hasAttribute('data-v8-push')).toBe(true)
      expect(within(results).getByRole('link', { name: /Kofi Asante/ })).toBeTruthy()
      expect(tileIds(within(results).getByTestId('discover-search-grid'))).toEqual(['found1', 'found2'])
      fireEvent.click(within(filters).getByRole('button', { name: 'Creators' }))
      expect(within(filters).getByRole('button', { name: 'Creators' }).getAttribute('aria-pressed')).toBe('true')
      expect(within(results).getByRole('link', { name: /Kofi Asante/ })).toBeTruthy()
      expect(within(results).queryByTestId('discover-search-grid')).toBeNull()
      fireEvent.click(within(filters).getByRole('button', { name: 'Posts' }))
      expect(within(results).queryByRole('link', { name: /Kofi Asante/ })).toBeNull()
      expect(tileIds(within(results).getByTestId('discover-search-grid'))).toEqual(['found1', 'found2'])
      // No interests in these results: the Interests filter says so.
      fireEvent.click(within(filters).getByRole('button', { name: 'Interests' }))
      expect(within(results).getByTestId('discover-search-filter-empty').textContent).toContain('No interests for “found”')
      fireEvent.click(screen.getByRole('button', { name: 'Back to Discover' }))
      await waitFor(() => expect(here).toBe('/app/discover'))
      expect(screen.queryByTestId('discover-search-results')).toBeNull()
      expect(screen.getByTestId('discover13').hasAttribute('data-v8-push')).toBe(false)
    })

    const topicSetup = (posts: Post[] | null, more = false) =>
      setup({
        topics: {
          topicPosts: async (_node: string, after: Post | null) => {
            if (after) return [by(KOFI, photo('more1'))]
            return posts === null ? null : more ? [...posts, ...Array.from({ length: 30 }, (_, i) => by(GRACE, post(`x${i}`, `Filler ${i}`)))] : posts
          },
        } as Partial<Ux13TopicsApi>,
      })

    it('the interest page: a pushed screen with Back and Share, the hero (name, blurb, Follow), sub-topics, its creators, Top then New', async () => {
      const list = [by(KOFI, { ...photo('t1'), likeCount: 2 }), by(GRACE, { ...post('t2', 'Fresh words'), likeCount: 9 }), by(KOFI, { ...photo('t3'), likeCount: 5 })]
      const { api } = topicSetup(list)
      renderAt(['/app/discover', '/app/topics/int.food'], api)
      const hero = await screen.findByTestId('v8-topic-hero')
      expect(screen.getByTestId('topic-page').hasAttribute('data-v8-push')).toBe(true)
      expect(within(hero).getByRole('heading', { level: 1, name: 'Food & cooking' })).toBeTruthy()
      expect(hero.textContent).toContain('Recipes and markets.')
      // The member chose Baking, not the whole interest: Follow adds Food & cooking itself.
      const follow = await within(hero).findByTestId('topic-interest')
      await waitFor(() => expect(follow.getAttribute('aria-label')).toBe('Follow Food & cooking, add it to My Interests'))
      expect(follow.textContent).toBe('Follow')
      expect(within(hero).getByTestId('v8-topic-share')).toBeTruthy()
      expect(within(screen.getByTestId('v8-topic-bar')).getByTestId('nav-back')).toBeTruthy()
      expect(within(screen.getByTestId('v8-subtopics')).getByRole('link', { name: 'Baking' }).getAttribute('href')).toBe('/app/topics/int.food/int.food.bread')
      expect(within(screen.getByTestId('v8-interest-creators')).getAllByTestId('v8-interest-creator').map((a) => a.getAttribute('aria-label'))).toEqual(['Kofi Asante', 'Grace Mensah'])
      // Top: by likes, highest first; New: the read's own order (newest first).
      const top = await screen.findByRole('tab', { name: 'Top' })
      expect(top.getAttribute('aria-selected')).toBe('true')
      await waitFor(() => expect(tileIds(screen.getByTestId('v8-interest-grid'))).toEqual(['t2', 't3', 't1']))
      fireEvent.click(screen.getByRole('tab', { name: 'New' }))
      expect(screen.getByRole('tab', { name: 'New' }).getAttribute('aria-selected')).toBe('true')
      expect(tileIds(screen.getByTestId('v8-interest-grid'))).toEqual(['t1', 't2', 't3'])
      // Arrow keys move between the tabs.
      fireEvent.keyDown(screen.getByRole('tab', { name: 'New' }), { key: 'ArrowLeft' })
      expect(screen.getByRole('tab', { name: 'Top' }).getAttribute('aria-selected')).toBe('true')
      expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Top' }))
      // Back returns to Discover.
      fireEvent.click(within(screen.getByTestId('v8-topic-bar')).getByTestId('nav-back'))
      await waitFor(() => expect(here).toBe('/app/discover'))
    })

    it('the interest page in dark: the same parts; Share copies the page address where the phone has no share sheet', async () => {
      setThemeChoice('dark')
      const writeText = vi.fn(async () => undefined)
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
      const { api } = topicSetup([by(KOFI, photo('t1'))])
      renderAt('/app/topics/int.food', api)
      const hero = await screen.findByTestId('v8-topic-hero')
      expect(within(hero).getByRole('heading', { level: 1, name: 'Food & cooking' })).toBeTruthy()
      fireEvent.click(within(hero).getByTestId('v8-topic-share'))
      await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining('/app/topics/int.food')))
      expect(await screen.findByText('Link copied')).toBeTruthy()
      expect(tileIds(await screen.findByTestId('v8-interest-grid'))).toEqual(['t1'])
    })

    it('the interest page: Show more reads the next page; with no posts, the empty card and Create a post', async () => {
      const { api } = topicSetup([by(KOFI, photo('t1'))], true)
      renderAt('/app/topics/int.food', api)
      const more = await screen.findByTestId('v8-interest-more')
      fireEvent.click(more)
      await waitFor(() => expect(tileIds(screen.getByTestId('v8-interest-grid'))).toContain('more1'))
      cleanup()
      clearLoadCache()
      clearSessionCaches()
      const empty = topicSetup([])
      renderAt('/app/topics/int.food', empty.api)
      const card = await screen.findByTestId('topic-empty')
      expect(card.textContent).toContain('No posts in Food & cooking yet')
      expect(within(card).getByRole('button', { name: 'Create a post' })).toBeTruthy()
      expect(screen.queryByTestId('v8-interest-tabs')).toBeNull()
    })

    it('v8.1 rules: For you first, a post in the interests by its topic, one from each list in turn, section titles, the longest word', () => {
      expect(v8DiscoverPills([FOOD, MUSIC, HEALTH] as never, { available: true, nodes: [{ id: 'int.music', consented: true }, { id: 'int.food.bread', consented: true }], suggestionsOn: true })).toEqual({
        pills: [{ id: 'for-you', label: 'For you', interest: null }, { id: 'int.music', label: 'Music', interest: MUSIC }, { id: 'int.food', label: 'Food & cooking', interest: FOOD }],
        own: true,
      })
      // No interests chosen: discoverPills' own list (For you, then the catalog's standard interests); not the member's.
      expect(v8DiscoverPills([FOOD, MUSIC, HEALTH] as never, null)).toEqual({ pills: discoverPills([FOOD, MUSIC, HEALTH] as never, null), own: false })
      expect(postInInterests({ topic: 'int.food.bread' }, [FOOD])).toBe(true)
      expect(postInInterests({ topic: 'food' }, [FOOD])).toBe(true)
      expect(postInInterests({ topic: 'int.food' }, [MUSIC, FOOD])).toBe(true)
      expect(postInInterests({ topic: 'int.music' }, [FOOD])).toBe(false)
      expect(postInInterests({}, [FOOD])).toBe(false)
      expect(interleave([[photo('a'), photo('b'), photo('c')], [photo('x')], [photo('b'), photo('y')]]).map((p) => p.id)).toEqual(['a', 'x', 'b', 'y', 'c'])
      expect(interestsTitle([FOOD])).toBe('Food & cooking')
      expect(interestsTitle([FOOD, MUSIC])).toBe('Food & cooking and Music')
      expect(interestsTitle([FOOD, MUSIC, ART])).toBe('your interests')
      expect(longestWord('Faith & Spirituality')).toBe(12)
      expect(longestWord('Family & parenting')).toBe(9)
      expect(longestWord('')).toBe(1)
    })

    it('v8.1 hero: a long interest name is sized to its longest word (never broken inside a word); Follow sits in the card’s foot', async () => {
      const FAITH = { id: 'int.faith', label: 'Faith & Spirituality', sensitivity: 'standard' as const, synonyms: [], description: 'Worship and scripture.', legacySlug: null, topics: [] }
      const { api } = setup({ interests: [FAITH, MUSIC], mine: { available: true, nodes: [{ id: 'int.faith', consented: true }], suggestionsOn: true }, topicPosts: async () => [by(KOFI, words('w1'))] })
      renderAt('/app/discover', api)
      const hero = await screen.findByTestId('discover-hero')
      const name = within(hero).getByTestId('discover-hero-name')
      expect(name.textContent).toBe('Faith & Spirituality')
      expect(name.style.getPropertyValue('--v8d-fit')).toBe('12')
      expect(hero.dataset.image).toBe('none')
      // Follow (here Following: theirs) is in the hero's foot, in the card, not placed over its edge.
      const follow = await within(hero).findByTestId('discover-hero-follow')
      expect(follow.parentElement?.className).toBe('v8d-hero-follow')
      expect(follow.closest('.v8d-hero-foot')).toBeTruthy()
      expect(hero.querySelector('.sp3-disc-hero-follow')).toBeNull()
    })

    it('v8.1 hero: with no picture among an interest’s Discover posts, one of Popular’s posts in that interest (by its topic) gives the picture', async () => {
      const { api } = setup({
        mine: { available: true, nodes: [{ id: 'int.music', consented: true }], suggestionsOn: true },
        topicPosts: async () => [by(KOFI, words('w1'))],
        topics: { popularPosts: async () => [by(GRACE, { ...photo('pf'), topic: 'int.food' }), by(KOFI, { ...photo('pm'), topic: 'int.music' })] },
      })
      renderAt('/app/discover', api)
      await waitFor(() => expect(screen.getByTestId('discover-hero').dataset.postId).toBe('pm'))
      expect(within(screen.getByTestId('discover-hero')).getByTestId('discover-hero-name').textContent).toBe('Music')
    })

    it('v8.1 Trending: kept to the member’s interests when Popular says at least two are in them (Trending in your interests), else this week’s', async () => {
      const tagged = [by(GRACE, { ...photo('t1'), topic: 'int.food.bread' }), by(KOFI, { ...photo('o1'), topic: 'int.art' }), by(KOFI, { ...post('t2', 'Choir night'), topic: 'int.music' }), by(GRACE, photo('o2'))]
      const { api } = setup({ topics: { popularPosts: async () => tagged } })
      renderAt('/app/discover', api)
      const trending = await screen.findByTestId('discover-trending')
      await waitFor(() => expect(within(trending).getByRole('heading', { level: 2, name: 'Trending in your interests' })).toBeTruthy())
      expect(tileIds(trending)).toEqual(['t1', 't2'])
      expect(within(trending).getAllByTestId('v8-rank').map((r) => r.textContent)).toEqual(['1', '2'])
      // An interest pill: Trending in that interest when two are known to be in it; Music has one, so this week's.
      fireEvent.click(within(screen.getByTestId('discover-pills')).getByRole('button', { name: 'Music' }))
      await waitFor(() => expect(within(screen.getByTestId('discover-trending')).getByRole('heading', { level: 2, name: 'Trending this week' })).toBeTruthy())
      expect(tileIds(screen.getByTestId('discover-trending'))).toEqual(['t1', 'o1', 't2', 'o2'])
    })

    it('v8.1 See all: every interest and the creators open as their own screen (a Back bar, no Discover title, search or tabs); Back returns to Discover', async () => {
      const { api } = setup()
      renderAt(['/app', '/app/discover'], api)
      fireEvent.click(await screen.findByRole('link', { name: 'See all interests' }))
      await waitFor(() => expect(here).toBe('/app/discover?tab=topics'))
      const band = screen.getByTestId('discover-band')
      expect(within(band).getByRole('heading', { level: 1, name: 'All interests' })).toBeTruthy()
      expect(within(band).queryByRole('searchbox')).toBeNull()
      expect(screen.queryByTestId('discover-tabs')).toBeNull()
      expect(screen.getByTestId('discover13').hasAttribute('data-v8-push')).toBe(true)
      const grid = await within(screen.getByTestId('discover-panel-topics')).findByTestId('topics-grid')
      expect(within(grid).getAllByTestId('topic-tile').map((t) => t.getAttribute('href'))).toEqual(['/app/topics/int.food', '/app/topics/int.music', '/app/topics/int.health', '/app/topics/int.art'])
      expect(within(grid).getByRole('link', { name: /^Food & cooking/ })).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Back to Discover' }))
      await waitFor(() => expect(here).toBe('/app/discover'))
      // The creators (the cohort filter, Follow and Add to Clique) from Creators to follow's See all; it replaced the entry.
      fireEvent.click(await screen.findByRole('link', { name: 'See all creators' }))
      await waitFor(() => expect(here).toBe('/app/discover?tab=creators'))
      expect(within(screen.getByTestId('discover-band')).getByRole('heading', { level: 1, name: 'Creators' })).toBeTruthy()
      expect(await within(screen.getByTestId('discover-panel-creators')).findByRole('group', { name: 'Filter creators' })).toBeTruthy()
      act(() => go(-1))
      await waitFor(() => expect(here).toBe('/app'))
    })

    it('v8.1 More to explore: Popular and Latest, Filters by kind, the colour grid; the choice lives in the address', async () => {
      const { api, calls } = makeApi(V3_FOR_GRID)
      renderAt('/app/discover', api)
      const more = await screen.findByTestId('discover-more-posts')
      await waitFor(() => expect(tileIds(within(more).getByTestId('discover-grid'))).toEqual(['pop1', 'pop2', 'pop3']))
      fireEvent.click(within(more).getByRole('button', { name: 'Latest' }))
      await waitFor(() => expect(here).toBe('/app/discover?feed=latest'))
      await waitFor(() => expect(tileIds(within(screen.getByTestId('discover-more-posts')).getByTestId('discover-grid'))).toEqual(['new', 'mid', 'old']))
      fireEvent.click(within(screen.getByTestId('discover-more-posts')).getByRole('button', { name: 'Filters' }))
      fireEvent.click(within(screen.getByTestId('discover-filter-panel')).getByRole('button', { name: 'Photos' }))
      await waitFor(() => expect(here).toBe('/app/discover?feed=latest&kind=photo'))
      await waitFor(() => expect(tileIds(within(screen.getByTestId('discover-more-posts')).getByTestId('discover-grid'))).toEqual(['new']))
      expect(calls).toContain('discoverFeed')
    })

    it('v8.1 the interest page: a Reactions tab once the reactions read finds some, listing only those', async () => {
      const list = [by(KOFI, { ...photo('t1'), likeCount: 2 }), by(GRACE, { ...post('t2', 'My take'), likeCount: 9 }), by(KOFI, { ...photo('t3'), likeCount: 5 })]
      const { api } = setup({
        switches: { ...V3, reactions: true, reactionsAvailable: true },
        topics: { topicPosts: async (_n: string, after: Post | null) => (after ? [] : list) } as Partial<Ux13TopicsApi>,
        over: {
          postReactions: async (ids: string[]) =>
            Object.fromEntries(ids.map((i) => [i, { takes: 0, takeAllowed: false, reaction: i === 't2' ? { state: 'available', originalCreator: KOFI, original: { id: 'o', author: KOFI, body: 'Original', createdAt: ago(9), media: null } } : null }])),
        } as Partial<AppApi>,
      })
      renderAt('/app/topics/int.food', api)
      const tabs = await screen.findByTestId('v8-interest-tabs')
      await waitFor(() => expect(within(tabs).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Top', 'New', 'Reactions']))
      fireEvent.click(within(tabs).getByRole('tab', { name: 'Reactions' }))
      expect(within(tabs).getByRole('tab', { name: 'Reactions' }).getAttribute('aria-selected')).toBe('true')
      expect(tileIds(screen.getByTestId('v8-interest-grid'))).toEqual(['t2'])
      // The arrow keys wrap: right from Reactions is Top.
      fireEvent.keyDown(within(tabs).getByRole('tab', { name: 'Reactions' }), { key: 'ArrowRight' })
      expect(within(tabs).getByRole('tab', { name: 'Top' }).getAttribute('aria-selected')).toBe('true')
    })

    it('v8.1 the interest page: no Reactions tab when none of its posts is a reaction (or reactions are off)', async () => {
      const { api } = topicSetup([by(KOFI, photo('t1')), by(GRACE, post('t2', 'Words'))])
      renderAt('/app/topics/int.food', api)
      const tabs = await screen.findByTestId('v8-interest-tabs')
      expect(within(tabs).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Top', 'New'])
    })

    it('v8.1 CSS: titles break only between words, never hyphenated; Follow is not placed over the hero’s edge; words tiles keep their contrast', () => {
      const css = readFileSync(resolve(__dirname, 'v8/discover.css'), 'utf8')
      const v81 = css.slice(css.indexOf('v8.1 (founder review of Production'))
      const titles = v81.slice(v81.indexOf(':root[data-design-v3] .v8d-hero-name.v8d-hero-name,'))
      expect(titles).toMatch(/^[^}]*overflow-wrap: normal;[^}]*word-break: normal;[^}]*hyphens: manual;/)
      expect(v81).toMatch(/\.v8d-hero-name\.v8d-hero-name \{\s*font-size: min\(46px, calc\(100cqw \/ \(var\(--v8d-fit, 8\) \* 0\.8\)\)\);/)
      expect(v81).toMatch(/\.v8d-hero-follow \{[^}]*display: flex;/)
      expect(v81.match(/\.v8d-hero-follow \{[^}]*\}/)![0]).not.toMatch(/position: absolute/)
      // The words tile's deeper corner is the field's strip colour, which raises the text's contrast on every field.
      expect(v81).toMatch(/\.v8d-tile\[data-kind='text'\] \{\s*background:\s*radial-gradient\([^;]*var\(--v8-fs\)/)
      for (const f of [...V8_LIGHT_BLOCKS, ...V8_DARK_BLOCKS]) {
        expect(contrastRatio(f.field, f.text), f.field).toBeGreaterThanOrEqual(4.5)
        expect(contrastRatio(f.strip, f.text), f.strip).toBeGreaterThanOrEqual(contrastRatio(f.field, f.text) - 0.01)
      }
    })

    it('design_v3 off: the topic page as before (no v8 hero, no pushed screen)', async () => {
      const { api } = setup({ switches: { ...SIG, ux13MyInterests: true }, topics: { topicPosts: async () => [by(KOFI, photo('t1'))] } as Partial<Ux13TopicsApi> })
      renderAt('/app/topics/int.food', api)
      const page = await screen.findByTestId('topic-page')
      expect(page.hasAttribute('data-v8-push')).toBe(false)
      expect(screen.queryByTestId('v8-topic-hero')).toBeNull()
      expect(screen.queryByTestId('v8-interest-grid')).toBeNull()
    })
  })
})

describe('Discover concept (design_v3): pictures that show, never an empty or broken tile', () => {
  it('creatorMosaicPosts: photos and videos with a poster only, each once, at most three, skipping any that failed', () => {
    const a = { id: '00000000-0000-4000-8000-000000000140', username: 'c4', displayName: 'Creator 4' }
    const b = { id: '00000000-0000-4000-8000-000000000100', username: 'c0', displayName: 'Creator 0' }
    const by = (who: typeof a, id: string, over: Partial<Post> = {}) => ({ ...photo(id), author: { ...GRACE, ...who }, ...over }) as Post
    const posts = [
      by(a, 'p1'),
      by(a, 'p1'),
      by(a, 'w1', { media: null }),
      by(a, 'v0', { media: { kind: 'video', width: 720, height: 1280, description: null, durationMs: 9000, poster: false } as never }),
      by(a, 'v1', { media: { kind: 'video', width: 720, height: 1280, description: null, durationMs: 9000, poster: true } as never }),
      by(b, 'other'),
      by(a, 'p2'),
      by(a, 'p3'),
    ]
    expect(creatorMosaicPosts(posts, a.id).map((p) => p.id)).toEqual(['p1', 'v1', 'p2'])
    expect(creatorMosaicPosts(posts, a.id, (id) => id === 'v1').map((p) => p.id)).toEqual(['p1', 'p2', 'p3'])
    expect(creatorMosaicPosts([], a.id)).toEqual([])
  })

  it('a picture that fails in the More to explore grid (v8 colour tiles) leaves it; the rest close up', async () => {
    resetBrokenMedia()
    resetDiscoverPick()
    const { api } = makeApi({ ...SIG, designV3: true, ux13MyInterests: true }, {
      discoverFeed: async () => [],
      ux13Topics: { ...topicsApi([]), popularPosts: async () => [{ ...photo('bad1'), author: KOFI }, { ...photo('good2'), author: KOFI }], discoverCreators: async () => [] },
    })
    renderAt('/app/discover', api)
    // The grid is drawn again as the page's reads answer: find it afresh each time.
    const picture = () => screen.getByTestId('discover-grid').querySelector('[data-post-id="bad1"] [data-testid="v8-tile-picture"]')
    await waitFor(() => expect(tileIds(screen.getByTestId('discover-grid'))).toContain('bad1'))
    await waitFor(() => expect(picture()).toBeTruthy())
    fireEvent.error(picture()!)
    await waitFor(() => expect(tileIds(screen.getByTestId('discover-grid'))).not.toContain('bad1'))
    expect(tileIds(screen.getByTestId('discover-grid'))).toContain('good2')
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
