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
import { forYouStream, interestCreators, interestsTitle, interleave, postInInterests, v8DiscoverPills } from './v8/discover'
import { reactionLabel, thumbFromItem, thumbFromTake } from './v8/reactionThumb'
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
  beforeEach(() => {
    resetBrokenMedia()
    resetDiscoverPick()
  })

  it('v8.3: the large title, the search, then the interests themselves: no views, no For you or Reactions on Discover; two quiet links (all posts, Top reactions)', async () => {
    const { api, asked } = setup()
    renderAt('/app/discover', api)
    const page = await screen.findByTestId('discover13')
    // The hosted journeys still find Discover by its Signature mark; design_v3 is its own attribute.
    expect(page.dataset.design).toBe('signature')
    await waitFor(() => expect(page.dataset.designV3).toBe('on'))
    expect(within(screen.getByTestId('discover-band')).getByRole('heading', { level: 1, name: 'Discover' })).toBeTruthy()
    expect(screen.getByTestId('discover-band').hasAttribute('data-sig-band')).toBe(false)
    expect(within(page).getByRole('searchbox', { name: 'Search Splitpost' }).getAttribute('placeholder')).toBe('Interests, creators, posts')
    // The interests directly under the search: the member's first (marked), then the rest, each opening its page.
    const panel = await screen.findByTestId('discover-panel-topics')
    const grid = await within(panel).findByTestId('topics-grid')
    await waitFor(() => expect(within(grid).getAllByTestId('topic-tile').map((t) => t.getAttribute('href'))).toEqual(['/app/topics/int.food', '/app/topics/int.music', '/app/topics/int.health', '/app/topics/int.art']))
    expect(within(panel).getByRole('heading', { level: 2, name: 'Interests' })).toBeTruthy()
    expect(within(panel).getByTestId('discover-edit-interests').getAttribute('href')).toBe('/app/interests')
    // No views and none of For you's or Reactions' parts; no posts or creators are read for Discover itself.
    for (const id of ['discover-seg', 'discover-tab-posts', 'discover-tab-topics', 'discover-tab-reactions', 'discover-for-you', 'discover-grid', 'discover-creators-row', 'discover-creators', 'discover-reactions', 'discover-filters', 'discover-hero', 'discover-pills', 'discover-tabs'])
      expect(screen.queryByTestId(id), id).toBeNull()
    expect(asked).toEqual([])
    expect(page.hasAttribute('data-v8-push')).toBe(false)
    // Two quiet links under the interests: every post (the posts stream, its own screen) and Top reactions (reactions on).
    const links = screen.getByRole('navigation', { name: 'More on Discover' })
    expect(within(links).getAllByRole('link').map((a) => `${a.textContent}=${a.getAttribute('href')}`)).toEqual(['Browse all posts=/app/discover?tab=posts'])
    expect(page.querySelectorAll('video')).toHaveLength(0)
    cleanup()
    clearLoadCache()
    clearSessionCaches()
    const on = setup({ switches: { ...V3, reactions: true } })
    renderAt('/app/discover', on.api)
    const more = await screen.findByRole('navigation', { name: 'More on Discover' })
    await waitFor(() => expect(within(more).getAllByRole('link').map((a) => `${a.textContent}=${a.getAttribute('href')}`)).toEqual(['Browse all posts=/app/discover?tab=posts', 'Top reactions across Splitpost=/app/top-reactions']))
  })

  it('the posts stream (?tab=posts, Browse all posts): under a Back bar; their interests one from each in turn, then Popular, each post once, with one Creators you may like row', async () => {
    const { api, asked } = setup()
    renderAt(['/app', '/app/discover'], api)
    fireEvent.click(await screen.findByRole('link', { name: 'Browse all posts' }))
    await waitFor(() => expect(here).toBe('/app/discover?tab=posts'))
    const page = screen.getByTestId('discover13')
    expect(page.hasAttribute('data-v8-push')).toBe(true)
    const band = screen.getByTestId('discover-band')
    expect(within(band).getByRole('heading', { level: 1, name: 'Posts' })).toBeTruthy()
    expect(within(band).queryByRole('searchbox')).toBeNull()
    expect(within(band).getByRole('button', { name: 'Filters' })).toBeTruthy()
    // Their interests' reads (in the order chosen), one from each in turn, then this week's Popular.
    const forYou = await within(screen.getByTestId('discover-panel-posts')).findByTestId('discover-for-you')
    expect(forYou.dataset.scope).toBe('mix')
    await waitFor(() => expect(tileIds(screen.getByTestId('discover-grid'))).toEqual(['w1', 'm1', 'f1', 'f2', 'f3', 'pop1', 'pop2', 'pop3']))
    expect(asked).toEqual(['int.food', 'int.music'])
    // One compact Creators you may like row, after the first six tiles: listed creators who post in their interests first.
    const row = screen.getByTestId('discover-creators-row')
    expect(within(row).getByRole('heading', { level: 2, name: 'Creators you may like' })).toBeTruthy()
    expect(within(row).getAllByTestId('discover-creator-link').map((a) => a.getAttribute('aria-label'))).toEqual(['Open Lior Ben', 'Open Ama Boateng'])
    expect(within(row).getByRole('link', { name: 'See all creators' }).getAttribute('href')).toBe('/app/discover?tab=creators')
    const lists = screen.getByTestId('discover-grid').querySelectorAll('ul.v8d-grid')
    expect(lists).toHaveLength(2)
    expect(tileIds(lists[0] as HTMLElement)).toEqual(['w1', 'm1', 'f1', 'f2', 'f3', 'pop1'])
    expect(lists[0].nextElementSibling).toBe(row)
    expect(screen.getByTestId('discover-end').textContent).toContain('You’re up to date.')
    expect(within(screen.getByTestId('discover-end')).getByRole('link', { name: 'See this week’s popular posts' }).getAttribute('href')).toBe('/app/discover/popular')
    expect(page.querySelectorAll('video')).toHaveLength(0)
    // Back to Discover: the interests again; Back once more leaves Discover (the screens replace the entry).
    fireEvent.click(within(band).getByRole('button', { name: 'Back to Discover' }))
    await waitFor(() => expect(here).toBe('/app/discover'))
    expect(await screen.findByTestId('discover-panel-topics')).toBeTruthy()
    act(() => go(-1))
    await waitFor(() => expect(here).toBe('/app'))
  })

  it('For you: the member’s own posts and duplicates never show; Popular in their interests comes before the rest of Popular', async () => {
    const mineToo = by(ME, photo('own1'))
    const { api } = setup({
      topicPosts: async (t) => (t.id === 'int.food' ? [by(KOFI, photo('f1')), mineToo] : [by(GRACE, photo('m1')), by(KOFI, photo('f1'))]),
      topics: { popularPosts: async () => [by(GRACE, photo('p1')), by(KOFI, { ...photo('p2'), topic: 'int.music' }), by(GRACE, photo('f1')), by(ME, photo('own2'))] },
    })
    renderAt('/app/discover?tab=posts', api)
    await waitFor(() => expect(tileIds(screen.getByTestId('discover-grid'))).toEqual(['f1', 'm1', 'p2', 'p1']))
  })

  it('For you is shown a page at a time: twelve tiles, Show more adds the next, then the end line', async () => {
    const many = Array.from({ length: 20 }, (_, i) => by(KOFI, photo(`n${i}`)))
    const { api } = setup({ topicPosts: async (t) => (t.id === 'int.food' ? many : []), topics: { popularPosts: async () => [] } })
    renderAt('/app/discover?tab=posts', api)
    await waitFor(() => expect(tileIds(screen.getByTestId('discover-grid'))).toHaveLength(12))
    expect(screen.queryByTestId('discover-end')).toBeNull()
    fireEvent.click(screen.getByTestId('discover-for-you-more'))
    await waitFor(() => expect(tileIds(screen.getByTestId('discover-grid'))).toHaveLength(20))
    expect(tileIds(screen.getByTestId('discover-grid'))).toEqual(many.map((p) => p.id))
    expect(screen.queryByTestId('discover-for-you-more')).toBeNull()
    expect(screen.getByTestId('discover-end')).toBeTruthy()
  })

  it('no interests: the posts stream is the For you feed, then Popular; Discover’s sub line says so', async () => {
    const { api, asked } = setup({ mine: { available: true, nodes: [], suggestionsOn: true } })
    renderAt('/app/discover?tab=posts', api)
    const forYou = await screen.findByTestId('discover-for-you')
    expect(forYou.dataset.scope).toBe('feed')
    await waitFor(() => expect(tileIds(screen.getByTestId('discover-grid'))).toEqual(['fy1', 'pop1', 'pop2', 'pop3']))
    expect(asked).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Back to Discover' }))
    await waitFor(() => expect(screen.getByTestId('discover-sub').textContent).toBe(V8_DISCOVER_SUB.none))
  })

  it('the interests: every interest as a colour tile, the member’s own first and marked, then the rest; each opens its interest page; old ?tab=topics lands here too', async () => {
    const { api } = setup()
    renderAt(['/app', '/app/discover?tab=topics'], api)
    // Wait for the v8 page (the classic tabs share the test ids while the switches are read).
    await waitFor(() => expect(screen.getByTestId('discover13').dataset.designV3).toBe('on'))
    const panel = await screen.findByTestId('discover-panel-topics')
    expect(screen.getByTestId('discover13').hasAttribute('data-v8-push')).toBe(false)
    expect(within(screen.getByTestId('discover-band')).getByRole('searchbox')).toBeTruthy()
    const grid = await within(panel).findByTestId('topics-grid')
    await waitFor(() => expect(within(grid).getAllByTestId('topic-tile').map((t) => t.getAttribute('href'))).toEqual(['/app/topics/int.food', '/app/topics/int.music', '/app/topics/int.health', '/app/topics/int.art']))
    const yours = within(grid).getByTestId('discover-your-interests')
    expect(within(yours).getAllByTestId('discover-interest-mine')).toHaveLength(2)
    expect(within(yours).getByRole('link', { name: 'Food & cooking, one of your interests' })).toBeTruthy()
    expect(within(within(grid).getByTestId('discover-all-interests')).queryAllByTestId('discover-interest-mine')).toHaveLength(0)
    expect(within(grid).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Your interests', 'More interests'])
    expect(within(panel).getByTestId('discover-edit-interests').getAttribute('href')).toBe('/app/interests')
    // Creators live on each interest's page now (Creators in <interest>), not on Discover itself.
    expect(within(panel).queryByTestId('discover-creators')).toBeNull()
    // A tile opens the interest page; Back returns to the interests.
    fireEvent.click(within(grid).getByRole('link', { name: /^Music/ }))
    await waitFor(() => expect(here).toBe('/app/topics/int.music'))
    await screen.findByTestId('v8-topic-bar')
    act(() => go(-1))
    await waitFor(() => expect(here).toBe('/app/discover?tab=topics'))
    expect(await screen.findByTestId('topics-grid')).toBeTruthy()
    act(() => go(-1))
    await waitFor(() => expect(here).toBe('/app'))
  })

  it('Interests with no interests chosen: one grid, no marks, Choose yours; without ux13_my_interests no link at all', async () => {
    const { api } = setup({ mine: { available: true, nodes: [], suggestionsOn: true } })
    renderAt('/app/discover?tab=topics', api)
    const grid = await screen.findByTestId('topics-grid')
    expect(within(grid).queryByTestId('discover-your-interests')).toBeNull()
    expect(within(grid).queryAllByTestId('discover-interest-mine')).toHaveLength(0)
    expect(within(grid).getAllByTestId('topic-tile')).toHaveLength(4)
    expect(screen.getByTestId('discover-choose-interests').getAttribute('href')).toBe('/app/interests')
    cleanup()
    clearLoadCache()
    const off = setup({ switches: { ...SIG, designV3: true } })
    renderAt('/app/discover?tab=topics', off.api)
    await screen.findByTestId('topics-grid')
    expect(screen.queryByTestId('discover-choose-interests')).toBeNull()
    expect(screen.queryByTestId('discover-edit-interests')).toBeNull()
  })

  it('heroPost, heroLine, creatorsLine and discoverPills: the rules on their own (the interest page and the pills still use them)', () => {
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
    const row = (id: string, topic: string, legacySlug: string | null = null) => ({ id, postingTopics: [{ id: topic, label: topic, legacySlug }] })
    const rows = [row('a', 'int.food'), row('b', 'int.food.bread'), row('c', 't.run'), row('d', 'old', 'food'), row('a', 'int.food')]
    expect(creatorsLine(rows, 'creators', FOOD, null)).toBe('3 creators to discover')
    expect(creatorsLine(rows, 'creators', FOOD, 'a')).toBe('2 creators to discover')
    expect(creatorsLine(rows, 'creators', MUSIC, null)).toBeNull()
    expect(creatorsLine(rows, 'people', FOOD, null)).toBeNull()
    expect(creatorsLine(null, 'creators', FOOD, null)).toBeNull()
  })

  it('Creators you may like: never the member or someone they follow; creators whose posts are in the stream first; Follow is the existing follow, from Discover', async () => {
    const follows: string[] = []
    const { api } = setup({
      over: { follow: async (id: string, source?: string) => void follows.push(`${id}:${source}`) },
      topics: {
        discoverCreators: async () => [
          creator(NEWBIE, true, { id: 't.run', label: 'Running' }),
          { ...creator(LIST, false, { id: 'int.food.bread', label: 'Baking' }), followedByMe: true },
          creator(ME, false, { id: 'int.music', label: 'Music' }),
          creator(KOFI, false, { id: 't.cars', label: 'Cars' }),
        ],
      },
    })
    renderAt('/app/discover?tab=posts', api)
    const row = await screen.findByTestId('discover-creators-row')
    await waitFor(() => expect(within(row).getAllByTestId('discover-creator-link').map((a) => a.getAttribute('aria-label'))).toEqual(['Open Kofi Asante', 'Open Ama Boateng']))
    fireEvent.click(within(row).getByRole('button', { name: 'Follow Kofi Asante' }))
    await waitFor(() => expect(follows).toEqual([`${KOFI.id}:discover`]))
    expect(await within(row).findByRole('button', { name: /^Following Kofi Asante/ })).toBeTruthy()
  })

  it('degrades quietly: failed reads leave their parts out, never the page; nothing at all leaves the calm empty state', async () => {
    const { api } = setup({ topicPosts: async () => Promise.reject(new Error('down')), topics: { discoverCreators: async () => Promise.reject(new Error('down')) } })
    renderAt('/app/discover?tab=posts', api)
    // The interests' reads failed: Popular still fills the posts stream; no creators row.
    await waitFor(() => expect(tileIds(screen.getByTestId('discover-grid'))).toEqual(['pop1', 'pop2', 'pop3']))
    expect(screen.queryByTestId('discover-creators-row')).toBeNull()
    cleanup()
    clearLoadCache()
    const failingMine = setup({ mine: async () => Promise.reject(new Error('down')) })
    renderAt('/app/discover?tab=posts', failingMine.api)
    expect((await screen.findByTestId('discover-for-you')).dataset.scope).toBe('feed')
    cleanup()
    clearLoadCache()
    // Discover itself with a failed My Interests: every interest, unmarked.
    const failingRoot = setup({ mine: async () => Promise.reject(new Error('down')) })
    renderAt('/app/discover', failingRoot.api)
    const grid = await screen.findByTestId('topics-grid')
    await waitFor(() => expect(within(grid).getAllByTestId('topic-tile')).toHaveLength(4))
    expect(within(grid).queryAllByTestId('discover-interest-mine')).toHaveLength(0)
    cleanup()
    clearLoadCache()
    const nothing = setup({
      mine: { available: true, nodes: [], suggestionsOn: true },
      interests: [],
      over: { discoverFeed: async () => [] },
      topics: { discoverCreators: async () => [], popularPosts: async () => [] },
    })
    renderAt('/app/discover?tab=posts', nothing.api)
    expect((await screen.findByTestId('discover-empty')).textContent).toMatch(/Nothing for you yet/)
    for (const id of ['discover-creators-row', 'discover-grid']) expect(screen.queryByTestId(id), id).toBeNull()
  })

  it('a11y: Discover reads in order (title, search, Edit, the interests, the links); every control is named; no link wraps a control; the posts screen keeps its reading order', async () => {
    const { api } = setup({ switches: { ...V3, reactions: true } })
    renderAt(['/app', '/app/discover'], api)
    const page = await screen.findByTestId('discover13')
    await within(page).findAllByTestId('topic-tile')
    await screen.findByTestId('discover-top-reactions-link')
    const controls = [...page.querySelectorAll('a, button, input')] as HTMLElement[]
    for (const c of controls) expect((c.getAttribute('aria-label') || c.textContent || (c as HTMLInputElement).labels?.[0]?.textContent || '').trim(), c.outerHTML.slice(0, 80)).not.toBe('')
    const order = controls.map((c) => c.dataset.testid ?? '')
    expect(order.indexOf('discover-search-field')).toBeLessThan(order.indexOf('discover-edit-interests'))
    expect(order.indexOf('discover-edit-interests')).toBeLessThan(order.indexOf('topic-tile'))
    expect(order.lastIndexOf('topic-tile')).toBeLessThan(order.indexOf('discover-all-posts'))
    expect(order.indexOf('discover-all-posts')).toBeLessThan(order.indexOf('discover-top-reactions-link'))
    for (const a of page.querySelectorAll('a')) expect(a.querySelector('a, button')).toBeNull()
    // The posts screen: Back, then Filters, then the posts; Creators See all before the creators.
    fireEvent.click(screen.getByTestId('discover-all-posts'))
    await waitFor(() => expect(here).toBe('/app/discover?tab=posts'))
    const panel = screen.getByTestId('discover-panel-posts')
    await within(panel).findByTestId('discover-creators-row')
    const posts = [...page.querySelectorAll('a, button')] as HTMLElement[]
    for (const c of posts) expect((c.getAttribute('aria-label') ?? c.textContent ?? '').trim(), c.outerHTML.slice(0, 80)).not.toBe('')
    const seq = posts.map((c) => c.dataset.testid ?? '')
    expect(seq.indexOf('discover-section-back')).toBeLessThan(seq.indexOf('discover-filters'))
    expect(seq.indexOf('discover-filters')).toBeLessThan(seq.indexOf('mosaic-tile'))
    expect(seq.indexOf('mosaic-tile')).toBeLessThan(seq.indexOf('discover-creators-see-all'))
    expect(seq.indexOf('discover-creators-see-all')).toBeLessThan(seq.indexOf('discover-creator-link'))
    expect(seq.lastIndexOf('mosaic-tile')).toBeGreaterThan(seq.indexOf('discover-creator-link'))
    for (const a of panel.querySelectorAll('a')) expect(a.querySelector('a, button')).toBeNull()
  })

  it('design_v3 off: no views, the band and its search as before', async () => {
    const { api } = makeApi({ ...SIG, ux13MyInterests: true })
    renderAt('/app/discover', api)
    const page = await screen.findByTestId('discover13')
    expect(page.dataset.design).toBe('signature')
    expect(page.dataset.designV3).toBeUndefined()
    expect(screen.getByTestId('discover-band').hasAttribute('data-sig-band')).toBe(true)
    expect(within(page).getByRole('searchbox', { name: 'Search Splitpost' }).getAttribute('placeholder')).toBe('Search Splitpost')
    expect(await screen.findByTestId('discover-grid')).toBeTruthy()
    expect(screen.getByTestId('discover-tabs')).toBeTruthy()
    for (const id of ['discover-seg', 'discover-for-you', 'discover-interests', 'discover-reactions', 'discover-tab-reactions', 'discover-more-links', 'discover-panel-topics']) expect(screen.queryByTestId(id), id).toBeNull()
  })

  // v8.2 (founder, Dec 25): Reactions moved from Home to Discover, the third view.
  describe('Reactions', () => {
    const THEO = { id: '00000000-0000-4000-8000-000000000031', username: 'theo', displayName: 'Theo Nakamura' }
    const MARCUS = { id: '00000000-0000-4000-8000-000000000032', username: 'marcus', displayName: 'Marcus Webb' }
    const rx = (n: number, extra: Record<string, unknown> = {}) => ({
      id: `00000000-0000-4000-8000-0000000009${String(n).padStart(2, '0')}`,
      createdAt: ago(n),
      body: `Reaction ${n}`,
      media: { kind: 'photo', source: 'post', width: 1080, height: 1350, hasPoster: false, durationSeconds: null },
      reactor: THEO,
      original: { id: '00000000-0000-4000-8000-000000000999', creator: MARCUS, media: null },
      splitWithUsername: MARCUS.username,
      likeCount: 100 - n,
      likedByMe: false,
      ...extra,
    })
    const top = (n: number) => ({ ...rx(n), rank: n, windowLikeCount: 50 - n })
    const RX = { ...V3, reactions: true }
    type Reads = { topReactions?: (w: string, limit?: number) => Promise<unknown>; reactionsFeed?: (before?: unknown, limit?: number) => Promise<unknown> }
    const rxSetup = (reads: Reads, switches: Partial<Features> = RX) => setup({ switches, over: reads as Partial<AppApi> })

    const ORIGINAL_PHOTO = { kind: 'photo' as const, width: 1200, height: 1500, description: null }

    it('v8.3: Discover has no Reactions view; the old ?tab=reactions opens the Top reactions page (reactions on), else Discover itself', async () => {
      const { api } = rxSetup({ topReactions: async () => [top(1)], reactionsFeed: async () => [rx(1)] })
      renderAt(['/app', '/app/discover?tab=reactions'], api)
      await waitFor(() => expect(here).toBe('/app/top-reactions'))
      expect(await screen.findByTestId('v8-top-reactions')).toBeTruthy()
      // It replaced the old address: Back leaves for where the member came from.
      act(() => go(-1))
      await waitFor(() => expect(here).toBe('/app'))
      cleanup()
      clearLoadCache()
      clearSessionCaches()
      const reads: string[] = []
      const off = rxSetup({ topReactions: async () => (reads.push('top'), [top(1)]), reactionsFeed: async () => (reads.push('feed'), [rx(1)]) }, V3)
      renderAt('/app/discover?tab=reactions', off.api)
      expect(await screen.findByTestId('discover-panel-topics')).toBeTruthy()
      expect(here).toBe('/app/discover?tab=reactions')
      expect(screen.queryByTestId('discover-top-reactions-link')).toBeNull()
      expect(reads).toEqual([])
    })

    it('the Top reactions page: the ranking, then the latest from their Clique and the people they follow as Stacked reaction tiles opening the reaction; Back from one returns there', async () => {
      const { api } = rxSetup({
        topReactions: async () => [top(1), top(2), top(3)],
        reactionsFeed: async () => [rx(4, { original: { id: '00000000-0000-4000-8000-000000000999', creator: MARCUS, media: ORIGINAL_PHOTO } }), rx(5, { media: null, body: 'Words only' })],
      })
      renderAt(['/app/discover', '/app/top-reactions'], api)
      const list = await screen.findByTestId('v8-top-list')
      expect(within(list).getByTestId('v8-top-hero').getAttribute('aria-label')).toMatch(/^Number 1: Theo Nakamura reacted to Marcus Webb\. 49 likes\.$/)
      expect(within(list).getAllByTestId('v8-top-row')).toHaveLength(2)
      // The headline card and every row carry the reaction thumbnail (the founder's Stacked design).
      expect(within(within(list).getByTestId('v8-top-hero')).getByTestId('v8-reaction-thumb').dataset.size).toBe('hero')
      expect(within(list).getAllByTestId('v8-top-thumb').map((t) => within(t).getByTestId('v8-reaction-thumb').dataset.size)).toEqual(['mini', 'mini'])
      const latest = await screen.findByTestId('discover-latest-reactions')
      expect(within(latest).getByRole('heading', { level: 2, name: 'Latest reactions' })).toBeTruthy()
      expect(latest.textContent).toContain('From your Clique and the people you follow')
      const tiles = within(within(latest).getByTestId('discover-reactions-grid')).getAllByTestId('mosaic-tile')
      expect(tiles.map((t) => t.getAttribute('href'))).toEqual([`/app/post/${rx(4).id}`, `/app/post/${rx(5).id}`])
      expect(tiles.map((t) => t.dataset.kind)).toEqual(['reaction', 'reaction'])
      expect(tiles[0].getAttribute('aria-label')).toBe('Theo Nakamura reacted to Marcus Webb\'s post: Reaction 4. 96 likes')
      // A photo reaction to a photo: both pictures (the original behind, the reaction in front), the ribbon, the reactor.
      const art = within(tiles[0]).getByTestId('v8-reaction-thumb')
      await waitFor(() => expect(art.hasAttribute('data-has-original') && art.hasAttribute('data-has-own')).toBe(true))
      expect(within(art).getAllByTestId('v8-reaction-picture').map((i) => i.getAttribute('src'))).toEqual([`/feed/00000000-0000-4000-8000-000000000999.jpg`, `/feed/${rx(4).id}.jpg`])
      expect(within(art).getByTestId('v8-reaction-ribbon').textContent).toBe('Reacted to Marcus')
      expect(tiles[0].textContent).toContain('Reaction 4')
      // A words reaction to a words post: the two faces and the quote in the front card; the words aren't repeated below.
      const words = within(tiles[1]).getByTestId('v8-reaction-thumb')
      expect(words.hasAttribute('data-has-original') || words.hasAttribute('data-has-own')).toBe(false)
      expect(words.querySelector('.v8rt-stack-quote')?.textContent).toBe('“Words only”')
      expect(words.querySelectorAll('.v8rt-stack-face, .v8rt-stack-none')).toHaveLength(2)
      expect(tiles[1].querySelector('.v8d-tile-cap')).toBeNull()
      expect(screen.queryByTestId('discover-reactions-more')).toBeNull()
      // Top reactions' Back goes to Discover; Back from a reaction returns to the page.
      expect(within(screen.getByTestId('v8-top-bar')).getByTestId('nav-back')).toBeTruthy()
      fireEvent.click(tiles[0])
      await waitFor(() => expect(here).toBe(`/app/post/${rx(4).id}`))
      act(() => go(-1))
      await waitFor(() => expect(here).toBe('/app/top-reactions'))
      expect(await screen.findByTestId('discover-latest-reactions')).toBeTruthy()
    })

    it('the latest reactions page by the last one’s cursor; the plain 50/50 label only with live_points and reaction_identity', async () => {
      const cursors: unknown[] = []
      const page1 = Array.from({ length: 20 }, (_, i) => rx(i + 1))
      const { api } = rxSetup(
        {
          topReactions: async () => [top(1)],
          reactionsFeed: async (before?: unknown) => (cursors.push(before ?? null), before ? [rx(30)] : page1),
        },
        { ...RX, livePoints: true, reactionIdentity: true },
      )
      renderAt('/app/top-reactions', api)
      const latest = await screen.findByTestId('discover-latest-reactions')
      expect(within(latest).getAllByTestId('mosaic-tile')).toHaveLength(20)
      fireEvent.click(within(latest).getByTestId('discover-reactions-more'))
      await waitFor(() => expect(within(latest).getAllByTestId('mosaic-tile')).toHaveLength(21))
      expect(cursors).toEqual([null, { createdAt: page1[19].createdAt, id: page1[19].id }])
      expect(screen.queryByTestId('discover-reactions-more')).toBeNull()
      expect(screen.getByTestId('v8-top-list').textContent).toContain('50/50')
    })

    it('each part hides when its read is missing, fails or is empty: the ranking says it isn’t available, the latest is left out', async () => {
      const onlyLatest = rxSetup({ topReactions: async () => null, reactionsFeed: async () => [rx(1)] })
      renderAt('/app/top-reactions', onlyLatest.api)
      expect(await screen.findByTestId('discover-latest-reactions')).toBeTruthy()
      expect(await screen.findByTestId('v8-top-unavailable')).toBeTruthy()
      cleanup()
      clearLoadCache()
      const onlyTop = rxSetup({ topReactions: async () => [top(1)], reactionsFeed: async () => [] })
      renderAt('/app/top-reactions', onlyTop.api)
      expect(await screen.findByTestId('v8-top-list')).toBeTruthy()
      expect(screen.queryByTestId('discover-latest-reactions')).toBeNull()
      cleanup()
      clearLoadCache()
      const failing = rxSetup({ topReactions: async () => [top(1)], reactionsFeed: async () => Promise.reject(new Error('down')) })
      renderAt('/app/top-reactions', failing.api)
      expect(await screen.findByTestId('v8-top-list')).toBeTruthy()
      expect(screen.queryByTestId('discover-latest-reactions')).toBeNull()
      cleanup()
      clearLoadCache()
      const reads: string[] = []
      const off = rxSetup({ topReactions: async () => (reads.push('top'), [top(1)]), reactionsFeed: async () => (reads.push('feed'), [rx(1)]) }, V3)
      renderAt('/app/top-reactions', off.api)
      expect(await screen.findByTestId('v8-top-unavailable')).toBeTruthy()
      expect(screen.queryByTestId('discover-latest-reactions')).toBeNull()
      // The latest reactions are never read while reactions is off.
      expect(reads).not.toContain('feed')
    })

    it('thumbFromItem and thumbFromTake: the reaction’s own picture (a sequence has none to sign), the original’s picture and creator, the words and likes; the link’s name', () => {
      const photoThumb = thumbFromItem(rx(1, { original: { id: 'o1', creator: MARCUS, media: ORIGINAL_PHOTO } }) as never)
      expect(photoThumb).toMatchObject({ id: rx(1).id, body: 'Reaction 1', likeCount: 99, reactor: THEO, creator: MARCUS, durationMs: 0 })
      expect(photoThumb.own).toMatchObject({ id: rx(1).id, media: { kind: 'photo', width: 1080, height: 1350 } })
      expect(photoThumb.original).toMatchObject({ id: 'o1', media: ORIGINAL_PHOTO })
      const video = thumbFromItem(rx(2, { media: { kind: 'video', source: 'post', width: null, height: null, hasPoster: true, durationSeconds: 7 } }) as never)
      expect(video.own?.media).toEqual({ kind: 'video', width: 720, height: 1280, description: null, durationMs: 7000, poster: true })
      expect(video.durationMs).toBe(7000)
      expect(video.original).toBeNull()
      expect(thumbFromItem(rx(3, { media: { kind: 'video', source: 'sequence', width: null, height: null, hasPoster: false, durationSeconds: 20 } }) as never).own).toBeNull()
      expect(thumbFromItem(rx(4, { media: { kind: 'video', source: 'sequence', width: null, height: null, hasPoster: true, durationSeconds: 20 } }) as never).sequence).toMatchObject({ source: 'sequence', hasPoster: true })
      expect(photoThumb.sequence).toBeNull()
      expect(reactionLabel(photoThumb)).toBe('Theo Nakamura reacted to Marcus Webb\'s post: Reaction 1. 99 likes')
      const take = by(THEO, post('take1', 'So good'))
      const fromTake = thumbFromTake(take, { state: 'available', originalCreator: MARCUS, original: { id: 'o2', author: MARCUS, body: 'Original', createdAt: ago(9), media: ORIGINAL_PHOTO } })
      expect(fromTake).toMatchObject({ id: 'take1', body: 'So good', creator: MARCUS, own: null, original: { id: 'o2', media: ORIGINAL_PHOTO } })
      // An original no longer shown: no picture of it, its creator still named where the server names them.
      expect(thumbFromTake(take, { state: 'removed', originalCreator: MARCUS, original: null })).toMatchObject({ creator: MARCUS, original: null })
      expect(reactionLabel(thumbFromTake(take, null))).toBe('Theo Nakamura reacted to a post: So good')
    })
  })

  // v8 (Dec 25): the founder's v8 Discover, the interest page and search, in both skins. Light is the default skin.
  describe('v8', () => {
    afterEach(() => {
      setThemeChoice('system')
      resetThemeForTests()
    })
    const tileField = (a: HTMLElement) => a.style.getPropertyValue('--v8-f')

    it('the subtitle says what Discover is: your interests first, or choose one, with none chosen', async () => {
      const { api } = setup()
      renderAt('/app/discover', api)
      await screen.findByTestId('topics-grid')
      await waitFor(() => expect(screen.getByTestId('discover-sub').textContent).toBe(V8_DISCOVER_SUB.yours))
      cleanup()
      clearLoadCache()
      clearSessionCaches()
      const none = setup({ mine: { available: true, nodes: [], suggestionsOn: true } })
      renderAt('/app/discover', none.api)
      await waitFor(() => expect(screen.getByTestId('discover-sub').textContent).toBe(V8_DISCOVER_SUB.none))
      expect(screen.getByTestId('discover-sub').textContent).not.toMatch(/Clique/)
    })

    it('light: the interest tiles and the posts stream’s tiles take the light palette in turn', async () => {
      const { api } = setup()
      renderAt('/app/discover?tab=topics', api)
      const grid = await screen.findByTestId('topics-grid')
      await waitFor(() => expect(within(grid).getAllByTestId('topic-tile').map(tileField)).toEqual([1, 2, 3, 4].map((i) => V8_LIGHT_BLOCKS[i % V8_LIGHT_BLOCKS.length].field)))
      fireEvent.click(screen.getByTestId('discover-all-posts'))
      await waitFor(() => expect(tileIds(screen.getByTestId('discover-grid'))).toHaveLength(8))
    })

    it('dark: the same reads and screens, the dark palette on the interest tiles', async () => {
      setThemeChoice('dark')
      const { api, asked } = setup()
      renderAt('/app/discover?tab=posts', api)
      await waitFor(() => expect(tileIds(screen.getByTestId('discover-grid'))).toHaveLength(8))
      expect(asked).toEqual(['int.food', 'int.music'])
      fireEvent.click(screen.getByRole('button', { name: 'Back to Discover' }))
      const grid = await screen.findByTestId('topics-grid')
      await waitFor(() => expect(within(grid).getAllByTestId('topic-tile')).toHaveLength(4))
      expect(within(grid).getAllByTestId('topic-tile').map(tileField)).toEqual([1, 2, 3, 4].map((i) => V8_DARK_BLOCKS[i % V8_DARK_BLOCKS.length].field))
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
      // The hero once the interest's posts are in (it is drawn again then, with the top post's picture behind it; the
      // switches are known from the first frame since v8.3, so it can show before the posts).
      await waitFor(() => expect(screen.getByTestId('v8-topic-hero').dataset.postId).toBeTruthy())
      const hero = screen.getByTestId('v8-topic-hero')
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
      // Creators in it: app_discover_creators' creators who post in it (Lior posts in Baking, part of Food & cooking; Ama
      // posts in Running: left out), with Follow; then the other authors of its posts. Never a count.
      const creators = screen.getByTestId('v8-interest-creators')
      expect(within(creators).getByRole('heading', { level: 2, name: 'Creators in Food & cooking' })).toBeTruthy()
      await waitFor(() => expect(within(creators).getAllByTestId('v8-interest-creator').map((a) => a.getAttribute('aria-label'))).toEqual(['Lior Ben', 'Kofi Asante', 'Grace Mensah']))
      const cards = within(creators).getAllByTestId('v8-interest-creator-card')
      expect(cards.map((c) => c.hasAttribute('data-listed'))).toEqual([true, false, false])
      expect(cards[0].textContent).toContain('Baking')
      expect(within(cards[0]).getByRole('button', { name: 'Follow Lior Ben' })).toBeTruthy()
      expect(within(cards[1]).queryByRole('button')).toBeNull()
      expect(creators.textContent).not.toMatch(/\d+ (followers|creators)/)
      expect(within(creators).getByRole('link', { name: 'See all creators' }).getAttribute('href')).toBe('/app/discover?tab=creators')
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
      // The hero once the interest's posts are in (it is drawn again then, with the top post's picture behind it; the
      // switches are known from the first frame since v8.3, so it can show before the posts).
      await waitFor(() => expect(screen.getByTestId('v8-topic-hero').dataset.postId).toBeTruthy())
      const hero = screen.getByTestId('v8-topic-hero')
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

    // v8.3 (founder, Dec 26: "This is a landscape video, it should show in that size and fill the screen, while portrait
    // can take up 2 spaces"): a landscape picture spans both columns at 16:9; portrait and square stay one column.
    it('v8.3 the interest page’s Top grid: a landscape picture spans both columns, a portrait one stays in its column', async () => {
      const LAND = by(KOFI, { ...photo('land'), media: { kind: 'photo', width: 1920, height: 1080, description: null } })
      const TALL = by(GRACE, { ...photo('tall'), media: { kind: 'photo', width: 1080, height: 1350, description: null } })
      const SQUARE = by(GRACE, { ...photo('sq'), media: { kind: 'photo', width: 1080, height: 1080, description: null } })
      const { api } = topicSetup([TALL, SQUARE, LAND, by(GRACE, post('wds', 'Words after it'))])
      renderAt('/app/topics/int.food', api)
      const grid = await screen.findByTestId('v8-interest-grid')
      await waitFor(() => expect(tileIds(grid)).toEqual(['tall', 'sq', 'land', 'wds']))
      const cell = (id: string) => within(grid).getAllByTestId('mosaic-tile').find((t) => t.dataset.postId === id)!.closest('li') as HTMLElement
      const tile = (id: string) => cell(id).querySelector('a') as HTMLElement
      expect(cell('land').style.gridColumn).toBe('1 / -1')
      expect(cell('land').hasAttribute('data-wide')).toBe(true)
      expect(tile('land').dataset.shape).toBe('landscape')
      expect(cell('tall').style.gridColumn).toBe('1')
      expect(tile('tall').dataset.shape).toBe('portrait')
      expect(tile('tall').hasAttribute('data-tall')).toBe(true)
      expect(cell('sq').style.gridColumn).toBe('2')
      expect(tile('sq').dataset.shape).toBe('square')
      // Its picture is 16:9 at the grid's full width (two 174px columns and the gap before the grid is measured).
      const media = tile('land').querySelector('.v8d-tile-media') as HTMLElement
      expect(parseInt(media.style.height, 10)).toBe(Math.round((174 * 2 + 10) * 9 / 16))
      // Below both columns above it; the words tile after it starts the left column again, below it.
      const rows = (id: string) => cell(id).style.gridRow.match(/^(\d+) \/ span (\d+)$/)!.slice(1).map(Number)
      const [landRow, landSpan] = rows('land')
      for (const id of ['tall', 'sq']) expect(landRow).toBeGreaterThanOrEqual(rows(id)[0] + rows(id)[1])
      expect(cell('wds').style.gridColumn).toBe('1')
      expect(rows('wds')[0]).toBeGreaterThanOrEqual(landRow + landSpan)
    })

    it('v8.3 a picture whose record has no size learns its shape from the loaded picture, and the grid places it again', async () => {
      // A screen recording posted without a stored width and height (and no poster): its frame says it is landscape.
      const REC = by(KOFI, { ...post('rec', 'Screen recording'), media: { kind: 'video', width: 0, height: 0, description: null, durationMs: 126000, poster: false } as unknown as Post['media'] })
      const PIC = by(GRACE, { ...photo('pic'), media: { kind: 'photo', width: null, height: null, description: null } as unknown as Post['media'] })
      const { api } = topicSetup([REC, PIC, by(GRACE, post('wds', 'Words'))])
      ;(api as unknown as Record<string, unknown>).videoLinks = async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, { src: `/${id}.mp4`, poster: null }]))
      renderAt('/app/topics/int.food', api)
      const grid = await screen.findByTestId('v8-interest-grid')
      await waitFor(() => expect(tileIds(grid)).toEqual(['rec', 'pic', 'wds']))
      const cell = (id: string) => within(grid).getAllByTestId('mosaic-tile').find((t) => t.dataset.postId === id)!.closest('li') as HTMLElement
      // Before anything loads: the tall and short rhythm, one column each, no shape.
      expect(cell('rec').style.gridColumn).toBe('1')
      expect(cell('rec').querySelector('a')!.dataset.shape).toBeUndefined()
      const frame = (await within(cell('rec')).findByTestId('v8-video-frame')) as HTMLVideoElement
      Object.defineProperty(frame, 'videoWidth', { value: 1280, configurable: true })
      Object.defineProperty(frame, 'videoHeight', { value: 720, configurable: true })
      fireEvent.loadedMetadata(frame)
      await waitFor(() => expect(cell('rec').style.gridColumn).toBe('1 / -1'))
      expect(cell('rec').querySelector('a')!.dataset.shape).toBe('landscape')
      // The photo, from its natural size: portrait, in the left column below the landscape.
      const img = (await within(cell('pic')).findByTestId('v8-tile-picture')) as HTMLImageElement
      Object.defineProperty(img, 'naturalWidth', { value: 900, configurable: true })
      Object.defineProperty(img, 'naturalHeight', { value: 1600, configurable: true })
      fireEvent.load(img)
      await waitFor(() => expect(cell('pic').querySelector('a')!.dataset.shape).toBe('portrait'))
      expect(cell('pic').style.gridColumn).toBe('1')
      expect(cell('wds').style.gridColumn).toBe('2')
      const top = (id: string) => Number(cell(id).style.gridRow.split(' ')[0])
      expect(top('pic')).toBeGreaterThan(top('rec'))
      expect(top('wds')).toBe(top('pic'))
    })

    it('v8.1 and v8.2 rules: For you first, a post in the interests by its topic, one from each list in turn, the For you stream, titles, the longest word', () => {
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
      // For you's stream: the interests' lists in turn, then Popular in them (by topic), then the rest of Popular; each
      // post once, never the member's own, never one whose picture failed.
      const g = (id: string, topic?: string) => by(GRACE, { ...photo(id), ...(topic ? { topic } : {}) })
      expect(forYouStream([[g('a'), g('b')], [g('x'), g('a')]], [g('p1'), g('p2', 'int.food.bread'), g('b'), by(ME, photo('me'))], [FOOD], ME.id).map((p) => p.id)).toEqual(['a', 'x', 'b', 'p2', 'p1'])
      expect(forYouStream([[g('a'), by(ME, photo('mine'))]], [g('p1')], [], ME.id, (id) => id === 'a').map((p) => p.id)).toEqual(['p1'])
      expect(forYouStream([], [], [FOOD], null)).toEqual([])
      expect(longestWord('Faith & Spirituality')).toBe(12)
      expect(longestWord('Family & parenting')).toBe(9)
      expect(longestWord('')).toBe(1)
      // v8.3 the interest page's creators: listed creators posting in it (interest, topic or legacy slug; on a topic's
      // page that topic), in the read's order, then the posts' other authors; each once, never the member.
      const card = (who: typeof KOFI, topic: string, legacySlug: string | null = null) => ({ ...creator(who, false, { id: topic, label: topic }), postingTopics: [{ id: topic, label: topic, legacySlug }] })
      const rows = [card(LIST, 'int.food.bread'), card(NEWBIE, 't.run'), card(ME, 'int.food'), card(KOFI, 'old', 'food')]
      const posts = [by(GRACE, photo('a')), by(KOFI, photo('b')), by(ME, photo('c')), by(GRACE, photo('d'))]
      expect(interestCreators(rows as never, posts, FOOD as never, null, ME.id).map((c) => `${c.username}${c.listed ? '*' : ''}`)).toEqual(['lior*', 'kofi*', 'grace'])
      expect(interestCreators(rows as never, posts, FOOD as never, { id: 'int.food.bread' }, ME.id).map((c) => `${c.username}${c.listed ? '*' : ''}`)).toEqual(['lior*', 'grace', 'kofi'])
      expect(interestCreators([], [], FOOD as never, null, null)).toEqual([])
    })

    it('v8.2 interest tiles: a long interest name is sized to its longest word (never broken inside a word)', async () => {
      const FAITH = { id: 'int.faith', label: 'Faith & Spirituality', sensitivity: 'standard' as const, synonyms: [], description: 'Worship and scripture.', legacySlug: null, topics: [] }
      const { api } = setup({ interests: [FAITH, MUSIC], mine: { available: true, nodes: [{ id: 'int.faith', consented: true }], suggestionsOn: true } })
      renderAt('/app/discover?tab=topics', api)
      const tile = await screen.findByRole('link', { name: 'Faith & Spirituality, one of your interests' })
      const name = tile.querySelector('.v8d-it-name') as HTMLElement
      expect(name.textContent).toBe('Faith & Spirituality')
      expect(name.style.getPropertyValue('--v8d-fit')).toBe('12')
      expect(within(tile).getByTestId('discover-interest-mine').textContent).toBe('Yours')
    })

    it('v8.2 Creators: See all opens the creators as their own screen (a Back bar, no Discover title, search or views); Back returns to Discover itself', async () => {
      const { api } = setup()
      renderAt(['/app', '/app/discover?tab=posts'], api)
      fireEvent.click(await within(await screen.findByTestId('discover-creators-row')).findByRole('link', { name: 'See all creators' }))
      await waitFor(() => expect(here).toBe('/app/discover?tab=creators'))
      const band = screen.getByTestId('discover-band')
      expect(within(band).getByRole('heading', { level: 1, name: 'Creators' })).toBeTruthy()
      expect(within(band).queryByRole('searchbox')).toBeNull()
      expect(screen.queryByTestId('discover-seg')).toBeNull()
      expect(screen.getByTestId('discover13').hasAttribute('data-v8-push')).toBe(true)
      expect(await within(screen.getByTestId('discover-panel-creators')).findByRole('group', { name: 'Filter creators' })).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Back to Discover' }))
      await waitFor(() => expect(here).toBe('/app/discover'))
      expect(await screen.findByTestId('discover-panel-topics')).toBeTruthy()
    })

    it('v8.2 Filters (the posts screen only): For you or Latest, the kind of post, Popular this week and Personalize your feed; the choice lives in the address; old ?kind= and ?feed= links open the posts screen', async () => {
      const { api, calls } = makeApi(V3_FOR_GRID)
      renderAt('/app/discover?tab=posts', api)
      // No interests chosen: the For you feed as it comes, then Popular.
      await waitFor(() => expect(tileIds(screen.getByTestId('discover-grid'))).toEqual(['old', 'new', 'mid', 'pop1', 'pop2', 'pop3']))
      fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
      const panel = screen.getByTestId('discover-filter-panel')
      expect(within(within(panel).getByRole('group', { name: 'Show posts' })).getAllByRole('button').map((b) => `${b.textContent}${b.getAttribute('aria-pressed') === 'true' ? '*' : ''}`)).toEqual(['For you*', 'Latest'])
      expect(within(panel).getByRole('link', { name: 'Popular this week' }).getAttribute('href')).toBe('/app/discover/popular')
      expect(within(panel).getByRole('link', { name: 'Personalize your feed' }).getAttribute('href')).toBe('/app/interests')
      fireEvent.click(within(panel).getByRole('button', { name: 'Latest' }))
      await waitFor(() => expect(here).toBe('/app/discover?tab=posts&feed=latest'))
      await waitFor(() => expect(tileIds(screen.getByTestId('discover-grid'))).toEqual(['new', 'mid', 'old']))
      expect(screen.getByTestId('discover-for-you').dataset.feed).toBe('latest')
      fireEvent.click(within(screen.getByTestId('discover-filter-panel')).getByRole('button', { name: 'Photos' }))
      await waitFor(() => expect(here).toBe('/app/discover?tab=posts&feed=latest&kind=photo'))
      await waitFor(() => expect(tileIds(screen.getByTestId('discover-grid'))).toEqual(['new']))
      expect(screen.getByRole('button', { name: 'Filters, Latest, Photos only' })).toBeTruthy()
      expect(screen.getByTestId('discover-filters-on')).toBeTruthy()
      expect(calls).toContain('discoverFeed')
      // Discover itself has no Filters; Back leaves the posts' filters behind.
      fireEvent.click(screen.getByRole('button', { name: 'Back to Discover' }))
      await waitFor(() => expect(here).toBe('/app/discover'))
      await waitFor(() => expect(screen.queryByTestId('discover-filters')).toBeNull())
      cleanup()
      clearLoadCache()
      clearSessionCaches()
      // Old links (v8.2's Filters, the hosted poster evidence): ?kind= and ?feed=latest open the posts screen, filtered.
      const old = makeApi(V3_FOR_GRID)
      renderAt('/app/discover?kind=photo', old.api)
      expect(await screen.findByTestId('discover-panel-posts')).toBeTruthy()
      // The panel shows before its Filters label settles (the switch and feed reads resolve after it): wait for the button itself.
      expect(await screen.findByRole('button', { name: 'Filters, For you, Photos only' })).toBeTruthy()
      await waitFor(() => expect(screen.getByTestId('discover-for-you').dataset.feed).toBe('popular'))
      cleanup()
      clearLoadCache()
      clearSessionCaches()
      renderAt('/app/discover?feed=latest', makeApi(V3_FOR_GRID).api)
      await waitFor(() => expect(screen.getByTestId('discover-for-you').dataset.feed).toBe('latest'))
      expect(within(screen.getByTestId('discover-band')).getByRole('heading', { level: 1, name: 'Posts' })).toBeTruthy()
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
      // v8.3: each a Stacked reaction tile (its original from the same batched read), then one quiet link to Top reactions.
      const tile = within(screen.getByTestId('v8-interest-grid')).getByTestId('mosaic-tile')
      expect(tile.dataset.kind).toBe('reaction')
      expect(tile.getAttribute('aria-label')).toBe('Grace Mensah reacted to Kofi Asante\'s post: My take. 9 likes')
      expect(within(tile).getByTestId('v8-reaction-ribbon').textContent).toBe('Reacted to Kofi')
      expect(tile.querySelector('.v8rt-stack-quote')?.textContent).toBe('“My take”')
      expect(screen.getByRole('link', { name: 'Top reactions across Splitpost' }).getAttribute('href')).toBe('/app/top-reactions')
      // The arrow keys wrap: right from Reactions is Top.
      fireEvent.keyDown(within(tabs).getByRole('tab', { name: 'Reactions' }), { key: 'ArrowRight' })
      expect(within(tabs).getByRole('tab', { name: 'Top' }).getAttribute('aria-selected')).toBe('true')
    })

    it('v8.3 the interest page: a take in Top and New is the same Stacked reaction tile as in Reactions (founder: "still not seeing thumbnail for reaction posts")', async () => {
      const list = [by(KOFI, { ...photo('t1'), likeCount: 2 }), by(GRACE, { ...post('t2', 'Such a cutie'), likeCount: 9 }), by(KOFI, { ...photo('t3'), likeCount: 5 })]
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
      expect(within(tabs).getByRole('tab', { name: 'Top' }).getAttribute('aria-selected')).toBe('true')
      // The reactions read answers after the first render: wait for the reaction tile itself.
      await waitFor(() => expect(screen.getByTestId('v8-interest-grid').querySelector('[data-post-id="t2"]')?.getAttribute('data-kind')).toBe('reaction'))
      const tileIn = () => screen.getByTestId('v8-interest-grid').querySelector('[data-post-id="t2"]') as HTMLElement
      const top = tileIn()
      expect(within(top).getByTestId('v8-reaction-thumb')).toBeTruthy()
      expect(within(top).getByTestId('v8-reaction-ribbon').textContent).toBe('Reacted to Kofi')
      expect(top.querySelector('.v8rt-stack-quote')?.textContent).toBe('“Such a cutie”')
      expect(top.getAttribute('aria-label')).toBe("Grace Mensah reacted to Kofi Asante's post: Such a cutie. 9 likes")
      // Not the words-only colour tile (no caption in capitals on the colour).
      expect(top.querySelector('.v8d-tile-words')).toBeNull()
      // The other posts are unchanged.
      expect(screen.getByTestId('v8-interest-grid').querySelector('[data-post-id="t1"]')?.getAttribute('data-kind')).toBe('photo')
      // New: the same tile.
      fireEvent.click(within(tabs).getByRole('tab', { name: 'New' }))
      expect(tileIn().dataset.kind).toBe('reaction')
      expect(within(tileIn()).getByTestId('v8-reaction-thumb')).toBeTruthy()
      // Reactions: the same tile, the same name.
      fireEvent.click(within(tabs).getByRole('tab', { name: 'Reactions' }))
      expect(tileIn().dataset.kind).toBe('reaction')
      expect(tileIn().getAttribute('aria-label')).toBe("Grace Mensah reacted to Kofi Asante's post: Such a cutie. 9 likes")
    })

    it('v8.3 the interest page: a video with no poster shows its own frame (muted, inline, metadata only, never playing), not the empty navy card', async () => {
      const vid = (id: string, poster: boolean) => post(id, `Video ${id}`, 3, { media: { kind: 'video', width: 720, height: 1280, description: null, durationMs: 9000, poster } as unknown as Post['media'] })
      const list = [by(KOFI, { ...vid('v1', false), likeCount: 8 }), by(GRACE, { ...photo('t1'), likeCount: 2 }), by(KOFI, { ...vid('v2', true), likeCount: 1 })]
      const { api } = setup({
        topics: { topicPosts: async (_n: string, after: Post | null) => (after ? [] : list) } as Partial<Ux13TopicsApi>,
        over: {
          videoLinks: async (ids: string[]) => Object.fromEntries(ids.map((i) => [i, i === 'v1' ? { src: '/v/v1.mp4', poster: null } : { src: `/v/${i}.mp4`, poster: `/p/${i}.jpg` }])),
        } as Partial<AppApi>,
      })
      renderAt('/app/topics/int.food', api)
      const grid = await screen.findByTestId('v8-interest-grid')
      await waitFor(() => expect(grid.querySelector('[data-post-id="v1"]')).toBeTruthy())
      const tile = grid.querySelector('[data-post-id="v1"]') as HTMLElement
      // The links resolve after the first render: wait for the frame itself.
      const frame = (await within(tile).findByTestId('v8-video-frame')) as HTMLVideoElement
      expect(frame.tagName).toBe('VIDEO')
      expect(frame.getAttribute('src')).toBe('/v/v1.mp4#t=0.5')
      expect(frame.muted).toBe(true)
      expect(frame.autoplay).toBe(false)
      expect(frame.controls).toBe(false)
      expect(frame.getAttribute('preload')).toBe('metadata')
      expect(frame.hasAttribute('playsinline')).toBe(true)
      expect(frame.getAttribute('aria-hidden')).toBe('true')
      expect(frame.tabIndex).toBe(-1)
      // A video with a poster keeps its poster picture and no frame.
      const withPoster = grid.querySelector('[data-post-id="v2"]') as HTMLElement
      expect((await within(withPoster).findByTestId('v8-tile-picture')).getAttribute('src')).toBe('/p/v2.jpg')
      expect(within(withPoster).queryByTestId('v8-video-frame')).toBeNull()
      // A failed video link closes the tile up, as a failed poster does.
      fireEvent.error(frame)
      await waitFor(() => expect(screen.getByTestId('v8-interest-grid').querySelector('[data-post-id="v1"]')).toBeNull())
    })

    it('v8.3 Back: interest page › New › a post › Back returns to the interest page on New, where it was; Back again, Discover', async () => {
      const list = [by(KOFI, { ...photo('t1'), likeCount: 2 }), by(GRACE, { ...photo('t2'), likeCount: 9 }), by(KOFI, { ...photo('t3'), likeCount: 5 })]
      const { api } = setup({ switches: { ...V3, ux13Navigation: true }, topics: { topicPosts: async (_n: string, after: Post | null) => (after ? [] : list) } as Partial<Ux13TopicsApi> })
      renderAt('/app/topics/int.food', api)
      const tabs = await screen.findByTestId('v8-interest-tabs')
      fireEvent.click(within(tabs).getByRole('tab', { name: 'New' }))
      // The segment is in the address (replacing the entry), so Back from a post finds it.
      await waitFor(() => expect(here).toBe('/app/topics/int.food?sort=new'))
      scrollPageTo(640)
      const tile = within(screen.getByTestId('v8-interest-grid')).getAllByTestId('mosaic-tile')[1]
      fireEvent.click(tile.closest('a') ?? tile)
      await waitFor(() => expect(here).toMatch(/^\/app\/post\//))
      fireEvent.click((await screen.findAllByTestId('nav-back'))[0])
      await waitFor(() => expect(here).toBe('/app/topics/int.food?sort=new'))
      expect(within(await screen.findByTestId('v8-interest-tabs')).getByRole('tab', { name: 'New' }).getAttribute('aria-selected')).toBe('true')
      await waitFor(() => expect(window.scrollY).toBe(640))
      // Opened directly (nothing of the app before it): Back goes to its parent, Discover, never out of the app.
      fireEvent.click(screen.getAllByTestId('nav-back')[0])
      await waitFor(() => expect(here).toBe('/app/discover'))
    })

    it('v8.3 Back: the search filter is in the address (?show=), so Back from a result returns to it; leaving the search drops it', async () => {
      const { api } = setup({ switches: { ...V3, ux13Navigation: true } })
      renderAt('/app/discover?q=found', api)
      const results = await screen.findByTestId('discover-search-results')
      fireEvent.click(within(within(results).getByRole('group', { name: 'Show results' })).getByRole('button', { name: 'Posts' }))
      await waitFor(() => expect(here).toBe('/app/discover?q=found&show=posts'))
      const tile = within(screen.getByTestId('discover-search-grid')).getAllByTestId('mosaic-tile')[0]
      fireEvent.click(tile.closest('a') ?? tile)
      await waitFor(() => expect(here).toMatch(/^\/app\/post\//))
      act(() => go(-1))
      await waitFor(() => expect(here).toBe('/app/discover?q=found&show=posts'))
      const back = await screen.findByTestId('discover-search-results')
      expect(within(within(back).getByRole('group', { name: 'Show results' })).getByRole('button', { name: 'Posts' }).getAttribute('aria-pressed')).toBe('true')
      fireEvent.click(screen.getByRole('button', { name: 'Back to Discover' }))
      await waitFor(() => expect(here).toBe('/app/discover'))
    })

    it('v8.1 the interest page: no Reactions tab when none of its posts is a reaction (or reactions are off)', async () => {
      const { api } = topicSetup([by(KOFI, photo('t1')), by(GRACE, post('t2', 'Words'))])
      renderAt('/app/topics/int.food', api)
      const tabs = await screen.findByTestId('v8-interest-tabs')
      expect(within(tabs).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Top', 'New'])
    })

    it('v8.1 to v8.3 CSS: titles break only between words, never hyphenated; the Yours mark; words tiles, marks, Discover’s links and the reaction thumbnail keep their contrast', () => {
      const css = readFileSync(resolve(__dirname, 'v8/discover.css'), 'utf8')
      const v81 = css.slice(css.indexOf('v8.1 (founder review of Production'))
      const titles = v81.slice(v81.indexOf(':root[data-design-v3] main h1.v8d-thero-name.v8d-thero-name,'))
      expect(titles).toMatch(/^[^}]*overflow-wrap: normal;[^}]*word-break: normal;[^}]*hyphens: manual;/)
      expect(titles.split('{')[0]).toContain('.v8d-it-name')
      expect(v81).toMatch(/main h1\.v8d-thero-name\.v8d-thero-name \{\s*font-size: min\(56px, calc\(100cqw \/ \(var\(--v8d-fit, 8\) \* 0\.82\)\)\);/)
      expect(v81).toMatch(/\.v8d-it-name \{[^}]*font-size: min\(26px, calc\(100cqw \/ \(var\(--v8d-fit, 8\) \* 0\.8\)\)\);/)
      // A long interest name in Follow shortens; the button's name stays whole.
      expect(v81).toMatch(/\.v8d-follow-label \{[^}]*text-overflow: ellipsis;/)
      // The words tile's deeper corner is the field's strip colour, which raises the text's contrast on every field.
      expect(v81).toMatch(/\.v8d-tile\[data-kind='text'\] \{\s*background:\s*radial-gradient\([^;]*var\(--v8-fs\)/)
      // v8.2: the Yours mark is the field's solid pill with its text.
      const v82 = css.slice(css.indexOf('v8.2 (founder review'))
      expect(v82).not.toMatch(/\.v8d-views/)
      expect(v82).toMatch(/\.v8d-it-mine \{[^}]*background: var\(--v8-pill\);[^}]*color: var\(--v8-t\);/)
      // v8.3: Discover's quiet links are 44px tall in the link colour; the reaction thumbnail's words are navy on white
      // (the ribbon, the words card), the tilt slight; its tile text is the field's own text colour.
      const v83 = css.slice(css.indexOf("v8.3: Discover's quiet links"))
      expect(v83).toMatch(/\.v8d-more-link \{[^}]*min-height: 44px;[^}]*color: var\(--v8-link\);/)
      const rt = readFileSync(resolve(__dirname, 'v8/reactionThumb.css'), 'utf8')
      expect(rt).toMatch(/\.v8rt-ribbon \{[^}]*background: var\(--v8-chipbg\);[^}]*color: #101a36;/)
      expect(rt).toMatch(/\.v8rt-stack-front \{[^}]*background: #ffffff;/)
      expect(rt).toMatch(/\.v8rt-stack-quote \{[^}]*color: #101a36;/)
      expect(contrastRatio('#101a36', '#ffffff')).toBeGreaterThanOrEqual(4.5)
      // The chip ground is white at 92%: over the darkest field it is still near white; navy keeps AA on it.
      for (const f of [...V8_LIGHT_BLOCKS, ...V8_DARK_BLOCKS]) {
        const chip = '#' + [1, 3, 5].map((i) => Math.round(255 * 0.92 + parseInt(f.field.slice(i, i + 2), 16) * 0.08).toString(16).padStart(2, '0')).join('')
        expect(contrastRatio('#101a36', chip), f.field).toBeGreaterThanOrEqual(4.5)
      }
      const tilts = [...rt.matchAll(/rotate\((-?[\d.]+)deg\)/g)].map((m) => Math.abs(Number(m[1])))
      expect(tilts.length).toBeGreaterThan(0)
      for (const t of tilts) expect(t).toBeLessThanOrEqual(5)
      expect(rt).not.toMatch(/v8rt-(split|seam|seal|quote-|bubble|pair)/)
      for (const f of [...V8_LIGHT_BLOCKS, ...V8_DARK_BLOCKS]) {
        expect(contrastRatio(f.field, f.text), f.field).toBeGreaterThanOrEqual(4.5)
        expect(contrastRatio(f.strip, f.text), f.strip).toBeGreaterThanOrEqual(contrastRatio(f.field, f.text) - 0.01)
        expect(contrastRatio(f.pill, f.text), f.pill).toBeGreaterThanOrEqual(4.5)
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

  it('a picture that fails in For you (v8 colour tiles) leaves it; the rest close up', async () => {
    resetBrokenMedia()
    resetDiscoverPick()
    const { api } = makeApi({ ...SIG, designV3: true, ux13MyInterests: true }, {
      discoverFeed: async () => [],
      ux13Topics: { ...topicsApi([]), popularPosts: async () => [{ ...photo('bad1'), author: KOFI }, { ...photo('good2'), author: KOFI }], discoverCreators: async () => [] },
    })
    renderAt('/app/discover?tab=posts', api)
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
