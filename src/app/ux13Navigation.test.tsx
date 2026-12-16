// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import type { ReactNode } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AuthProvider } from '../auth/AuthProvider'
import MemberRoutes from './MemberRoutes'
import { AppApiProvider } from './AppApiContext'
import { useLoad } from './components'
import { LOAD_CACHE_TTL_MS, clearLoadCache, readLoadCache, writeLoadCache } from './loadCache'
import { railShowsCreators } from './ux13Layout'
import type { AppApi, DiscoverTopic, Features, Member, Post, Relationship } from './api'

/**
 * SP-UX-002 v1.3, stream S3: Back, state in the address, kept places, the
 * list cache, the header, the owner area and the Clique strip, against the
 * real members area with an in-memory data layer (every method not given
 * answers null, as a database without the function would). Each switch is
 * checked off (exactly as before) and on.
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

const rel = (n: number, inMyClique: boolean): Relationship => ({
  id: `00000000-0000-4000-8000-0000000000${30 + n}`,
  username: `c${n}`,
  displayName: `Creator${n} Person`,
  followedAt: ago(100),
  inMyClique,
  cliqueAddedAt: inMyClique ? ago(90) : null,
  activeSupporter: false,
  muted: false,
  supportChoice: null,
  latestPostAt: ago(n),
})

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

const NAV = { ux13Navigation: true }
const LAYOUT = { ux13Layout: true }

// jsdom has no layout: scrolling is modelled as window.scrollY, moved by scrollTo.
let scrollY = 0
let scrolls: number[] = []
function scrollPageTo(y: number) {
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
  window.localStorage.clear()
  window.sessionStorage.clear()
})

const postLink = (id: string) => {
  const a = document.querySelector(`a[href="/app/post/${id}"]`)
  if (!a) throw new Error(`no link to post ${id}`)
  return a
}
const backButton = () => screen.getByRole('button', { name: 'Back' })

describe('Back (AC-2.2-1 to 3, ux13_navigation)', () => {
  it('journey 1: Discover → topic → post → Back → Back returns to Discover at the same scroll position', async () => {
    const { api } = makeApi(NAV)
    renderAt('/app/discover', api)
    fireEvent.click(await screen.findByRole('tab', { name: 'Topics' }))
    await waitFor(() => expect(here).toBe('/app/discover?face=content'))
    await screen.findByRole('button', { name: /Food & cooking/ })
    scrollPageTo(300)
    fireEvent.click(screen.getByRole('button', { name: /Food & cooking/ }))
    await waitFor(() => expect(here).toBe('/app/discover?face=content&topic=int.food'))
    await screen.findByText('A post about Food & cooking')
    scrollPageTo(900)
    fireEvent.click(postLink('t1'))
    await screen.findByText('The post t1')
    fireEvent.click(screen.getByRole('button', { name: 'Back to Discover' }))
    await waitFor(() => expect(here).toBe('/app/discover?face=content&topic=int.food'))
    // Shown at once from the list cache (no loading state on the way back), where it was.
    expect(screen.getByText('A post about Food & cooking')).toBeTruthy()
    await waitFor(() => expect(window.scrollY).toBe(900))
    // Back again (All topics, opened from the grid, goes back to it): the topics grid, where it was.
    fireEvent.click(screen.getByRole('button', { name: /All topics/ }))
    await waitFor(() => expect(here).toBe('/app/discover?face=content'))
    await waitFor(() => expect(window.scrollY).toBe(300))
    // A new page opened at the top on the way in.
    expect(scrolls).toContain(0)
  })

  it('journey 2: Search → profile → Back keeps the query and the results', async () => {
    const { api } = makeApi(NAV)
    renderAt('/app/discover?face=creators', api)
    const box = (await screen.findByRole('searchbox', { name: /Search people, posts and topics/ })) as HTMLInputElement
    fireEvent.change(box, { target: { value: 'grace' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    await waitFor(() => expect(here).toBe('/app/discover?face=creators&q=grace'))
    const card = await screen.findByTestId('person-row')
    fireEvent.click(within(card).getAllByRole('link')[0])
    await waitFor(() => expect(here).toBe('/app/u/grace'))
    await screen.findByRole('heading', { name: 'Grace Mensah' })
    // Another member's profile has Back (over the cover).
    fireEvent.click(within(screen.getByTestId('profile-cover-band')).getByRole('button', { name: 'Back' }))
    await waitFor(() => expect(here).toBe('/app/discover?face=creators&q=grace'))
    expect((screen.getByRole('searchbox', { name: /Search people, posts and topics/ }) as HTMLInputElement).value).toBe('grace')
    expect(screen.getByTestId('person-row')).toBeTruthy()
  })

  it('journey 3: profile → post → Back returns to the profile, on its tab', async () => {
    const { api } = makeApi(NAV)
    renderAt('/app/u/grace', api)
    await screen.findByText('Grace on her choir')
    fireEvent.click(postLink('g1'))
    await waitFor(() => expect(here).toBe('/app/post/g1'))
    fireEvent.click(await screen.findByRole('button', { name: 'Back' }))
    await waitFor(() => expect(here).toBe('/app/u/grace'))
    expect(screen.getByText('Grace on her choir')).toBeTruthy()
  })

  it('journey 4: Settings → a Settings page → Back returns to Settings; opened directly, Back goes to its parent', async () => {
    const { api } = makeApi(NAV)
    renderAt('/app/settings', api)
    await screen.findByRole('heading', { name: 'Settings' })
    fireEvent.click(screen.getByRole('link', { name: /Help & getting started/ }))
    await screen.findByRole('heading', { name: 'Help & getting started' })
    // Help's Back is no longer the wrong "Your profile".
    expect(screen.queryByRole('link', { name: /Your profile/ })).toBeNull()
    fireEvent.click(backButton())
    await waitFor(() => expect(here).toBe('/app/settings'))
    fireEvent.click(screen.getByRole('link', { name: 'Your Clique' }))
    await waitFor(() => expect(here).toBe('/app/clique'))
    fireEvent.click(await screen.findByRole('button', { name: 'Back' }))
    await waitFor(() => expect(here).toBe('/app/settings'))
    cleanup()
    // Opened directly (nothing in the app before it): the parent.
    renderAt('/app/settings/privacy', api)
    fireEvent.click(await screen.findByRole('button', { name: 'Back' }))
    await waitFor(() => expect(here).toBe('/app/settings'))
    cleanup()
    renderAt('/app/insights', api)
    fireEvent.click(await screen.findByRole('button', { name: 'Back' }))
    await waitFor(() => expect(here).toBe('/app/profile'))
    cleanup()
    renderAt('/app/help', api)
    fireEvent.click(await screen.findByRole('button', { name: 'Back' }))
    await waitFor(() => expect(here).toBe('/app/settings'))
  })

  it('switch off: the fixed links stay exactly as before (Help still says Your profile; no Back on Settings or profiles)', async () => {
    const { api } = makeApi({})
    renderAt('/app/help', api)
    expect(await screen.findByRole('link', { name: /Your profile/ })).toBeTruthy()
    expect(screen.queryByTestId('nav-back')).toBeNull()
    cleanup()
    renderAt('/app/settings', api)
    await screen.findByRole('heading', { name: 'Settings' })
    expect(screen.queryByTestId('nav-back')).toBeNull()
    cleanup()
    renderAt('/app/u/grace', api)
    await screen.findByRole('heading', { name: 'Grace Mensah' })
    expect(screen.queryByTestId('nav-back')).toBeNull()
  })
})

describe('State in the address (AC-2.2-4)', () => {
  it('tabs, the interest filter, the topic and the query are restored from the address (a reload)', async () => {
    const { api } = makeApi(NAV)
    renderAt('/app/discover?face=creators&q=grace', api)
    expect(((await screen.findByRole('searchbox', { name: /Search/ })) as HTMLInputElement).value).toBe('grace')
    expect(screen.getByRole('tab', { name: 'People' }).getAttribute('aria-selected')).toBe('true')
    expect(await screen.findByTestId('person-row')).toBeTruthy()
    cleanup()
    renderAt('/app/discover?face=content&topic=int.money', api)
    expect(await screen.findByText('A post about Money & business')).toBeTruthy()
  })

  it('tabs are pushed (Back returns to the previous tab); with the switch off they replace, as before', async () => {
    const on = makeApi(NAV)
    renderAt(['/app', '/app/discover'], on.api)
    fireEvent.click(await screen.findByRole('tab', { name: 'People' }))
    await waitFor(() => expect(here).toBe('/app/discover?face=creators'))
    act(() => go(-1))
    await waitFor(() => expect(here).toBe('/app/discover'))
    cleanup()
    const off = makeApi({})
    renderAt(['/app', '/app/discover'], off.api)
    fireEvent.click(await screen.findByRole('tab', { name: 'People' }))
    await waitFor(() => expect(here).toBe('/app/discover?face=creators'))
    fireEvent.change(screen.getByRole('searchbox', { name: /Search/ }), { target: { value: 'grace' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    await screen.findByTestId('person-row')
    // Off: the query never reaches the address, and the tab replaced the entry (Back leaves Discover).
    expect(here).toBe('/app/discover?face=creators')
    act(() => go(-1))
    await waitFor(() => expect(here).toBe('/app'))
  })

  it('the profile tab is in the address: ?tab=reposts opens Reposts, choosing Posts removes it', async () => {
    const { api } = makeApi(NAV)
    renderAt('/app/profile?tab=reposts', api)
    const reposts = await screen.findByRole('tab', { name: 'Reposts' })
    expect(reposts.getAttribute('aria-selected')).toBe('true')
    fireEvent.click(screen.getByRole('tab', { name: 'Posts' }))
    await waitFor(() => expect(here).toBe('/app/profile'))
    fireEvent.click(screen.getByRole('tab', { name: 'Reposts' }))
    await waitFor(() => expect(here).toBe('/app/profile?tab=reposts'))
  })
})

describe('Header (AC-3.4-1, AC-3.4-3, ux13_layout)', () => {
  it('on (FA-04): Insights, Help Shape Splitpost and Settings, the same size; no Create in the header', async () => {
    const { api } = makeApi(LAYOUT)
    renderAt('/app', api)
    const header = await screen.findByTestId('member-header')
    const help = await within(header).findByRole('link', { name: 'Help Shape Splitpost' })
    expect(help.getAttribute('href')).toBe('/app/feedback')
    expect(within(header).getByTestId('header-insights').getAttribute('href')).toBe('/app/insights')
    expect(within(header).getByTestId('header-settings').getAttribute('href')).toBe('/app/settings')
    expect(within(header).queryByTestId('header-create')).toBeNull()
    // Brand on the left; Insights, Help Shape Splitpost and Settings on the right: nothing else.
    expect(within(header).getAllByRole('link').map((a) => a.getAttribute('aria-label'))).toEqual(['Splitpost home', 'Insights', 'Help Shape Splitpost', 'Settings'])
    // One size and one touch target for all three (40px), as the earlier header utilities.
    for (const id of ['header-insights', 'header-feedback', 'header-settings']) expect(within(header).getByTestId(id).className).toMatch(/\bsize-10\b/)
    // The primary navigation is unchanged.
    const bar = screen.getByTestId('member-bar')
    expect(within(bar).getAllByRole('link').map((a) => a.textContent)).toEqual(['Home', 'Discover', 'Create', 'My Split', 'Profile'])
    // Help Shape Splitpost opens the existing feedback page, saying where it was opened from.
    fireEvent.click(help)
    expect(await screen.findByRole('heading', { name: 'Help us improve Splitpost' })).toBeTruthy()
    expect((await screen.findByText(/^Sent from:/)).textContent).toMatch(/^Sent from: Home/)
  })

  it('off: Insights and Settings, as before; no feedback link in the header', async () => {
    const { api } = makeApi({})
    renderAt('/app', api)
    const header = await screen.findByTestId('member-header')
    expect(await within(header).findByTestId('header-insights')).toBeTruthy()
    expect(within(header).getByTestId('header-settings')).toBeTruthy()
    await act(async () => {})
    expect(within(header).queryByRole('link', { name: 'Help Shape Splitpost' })).toBeNull()
  })

  it('on, where feedback does not exist: Insights and Settings only; the desktop rail never has a feedback link', async () => {
    const { api } = makeApi(LAYOUT, { feedbackAccess: async () => ({ available: false, founder: false }) })
    renderAt('/app', api)
    const header = await screen.findByTestId('member-header')
    await within(header).findByTestId('header-insights')
    expect(within(header).getByTestId('header-settings')).toBeTruthy()
    await act(async () => {})
    expect(within(header).queryByRole('link', { name: 'Help Shape Splitpost' })).toBeNull()
    expect(within(screen.getByTestId('context-rail')).queryByRole('link', { name: /feedback|Help Shape/i })).toBeNull()
  })

  it("the rail's Creators to Discover card is for everywhere but Discover and its See All pages", () => {
    expect(railShowsCreators('/app')).toBe(true)
    expect(railShowsCreators('/app/profile')).toBe(true)
    expect(railShowsCreators('/app/discover')).toBe(false)
    expect(railShowsCreators('/app/discover/creators')).toBe(false)
  })
})

describe('Tablet rail (SP-PRODUCT-004 tablet concept, design_v2)', () => {
  it('on: a narrow rail from 700px with the same five destinations, Create as the round button; the floating bar hides there', async () => {
    const { api } = makeApi({ designV2: true })
    renderAt('/app', api)
    const rail = await screen.findByTestId('tablet-rail')
    expect(rail.getAttribute('aria-label')).toBe('Main')
    expect(rail.className).toMatch(/\bhidden\b.*\btab:grid\b.*\bdesk:hidden\b/)
    const links = within(rail).getAllByRole('link')
    expect(links.map((a) => a.textContent)).toEqual(['Home', 'Discover', 'Create', 'My Split', 'Profile'])
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/app', '/app/discover', '/app/new', '/app/split', '/app/profile'])
    expect(links[2].className).toMatch(/rounded-full/)
    expect(links[0].getAttribute('aria-current')).toBe('page')
    expect(screen.getByTestId('member-bar').className).toMatch(/\btab:hidden\b/)
    expect(screen.getByTestId('member-grid').className).toMatch(/\btab:grid-cols-\[88px_minmax\(0,1fr\)\]/)
  })

  it('off: no tablet rail, and the floating bar is exactly as before', async () => {
    const { api } = makeApi({})
    renderAt('/app', api)
    const bar = await screen.findByTestId('member-bar')
    expect(screen.queryByTestId('tablet-rail')).toBeNull()
    expect(bar.className).not.toMatch(/tab:/)
  })

  it('the tablet offsets in designV2.css match the classes they move', () => {
    const css = readFileSync(join(process.cwd(), 'src/app/designV2.css'), 'utf8')
    const sources = ['src/components/ui.tsx', 'src/app/education.tsx', 'src/app/media.tsx', 'src/app/tour.tsx'].map((f) => readFileSync(join(process.cwd(), f), 'utf8')).join('\n')
    for (const cls of ['bottom-[calc(env(safe-area-inset-bottom)+92px)]', 'bottom-[calc(env(safe-area-inset-bottom)+104px)]']) {
      expect(sources).toContain(cls)
      expect(css).toContain('.' + cls.replace(/[[\]()+]/g, (c) => '\\' + c))
    }
  })
})

describe("The rail's Creators to Discover (AC-3.5-3, d01, d03)", () => {
  const creators = [
    { id: '00000000-0000-4000-8000-000000000051', username: 'kofi', displayName: 'Kofi Asante', isNewCreator: true, postingTopics: [] },
    { id: '00000000-0000-4000-8000-000000000052', username: 'ebere', displayName: 'Ebere Nwosu', isNewCreator: false, postingTopics: [{ id: 'int.food', label: 'Food & cooking', legacySlug: 'food' }] },
    { id: '00000000-0000-4000-8000-000000000053', username: 'sofia', displayName: 'Sofia Reyes', isNewCreator: false, postingTopics: [] },
    { id: '00000000-0000-4000-8000-000000000054', username: 'tunde', displayName: 'Tunde Bello', isNewCreator: false, postingTopics: [] },
  ].map((c) => ({ ...c, statement: null, statementSource: null, reason: 'new_to_explore' as const, followedByMe: false, inMyClique: false }))
  const topicsApi = () =>
    ({
      topicCatalog: async () => ({ available: true, interests: [] }),
      myInterests: async () => null,
      setMyInterests: async () => null,
      topicPosts: async () => [],
      popularPosts: async () => [],
      searchAll: async () => null,
      discoverCreators: async () => creators,
    }) as unknown as AppApi['ux13Topics']
  const DISCOVER = { ...LAYOUT, ux13Discover: true }
  const rail = () => screen.getByTestId('context-rail')

  it('on: Home shows the card (three creators, Follow, See all); Discover and its creators See All do not', async () => {
    const follows: string[] = []
    const { api } = makeApi(DISCOVER, { ux13Topics: topicsApi(), follow: (async (id: string) => void follows.push(id)) as never })
    renderAt('/app', api)
    const card = await within(await screen.findByTestId('context-rail')).findByTestId('side-creators')
    expect(within(card).getByText('Creators to Discover')).toBeTruthy()
    const rows = within(card).getAllByTestId('side-creator')
    expect(rows.map((r) => r.textContent)).toEqual(['KAKofi AsanteNew creatorFollow', 'ENEbere NwosuFood & cookingFollow', 'SRSofia Reyes@sofiaFollow'])
    expect(within(card).getByRole('link', { name: 'See all' }).getAttribute('href')).toBe('/app/discover/creators')
    fireEvent.click(within(rows[0]).getByRole('button', { name: 'Follow Kofi Asante' }))
    await waitFor(() => expect(within(rows[0]).getByRole('button', { name: /Following Kofi Asante/ })).toBeTruthy())
    expect(follows).toEqual([creators[0].id])
    cleanup()
    renderAt('/app/discover', api)
    await screen.findByTestId('discover13')
    await act(async () => {})
    expect(within(rail()).queryByTestId('side-creators')).toBeNull()
    cleanup()
    renderAt('/app/discover/creators', api)
    await screen.findByTestId('see-all-creators')
    await act(async () => {})
    expect(within(rail()).queryByTestId('side-creators')).toBeNull()
  })

  it('design_v2 (SP-PRODUCT-004 desktop concept, Dec 15): "Creators for you", four people in Discover\'s order, even with ux13_discover off; never on Discover', async () => {
    for (const discover of [false, true]) {
      const { api } = makeApi({ ...LAYOUT, designV2: true, ux13Discover: discover }, { ux13Topics: topicsApi() })
      renderAt('/app', api)
      const card = await within(await screen.findByTestId('context-rail')).findByTestId('side-creators')
      expect(within(card).getByText('Creators for you')).toBeTruthy()
      expect(within(card).queryByText('Creators to Discover')).toBeNull()
      expect(within(card).getAllByTestId('side-creator').map((r) => within(r).getByText(/^[A-Z][a-z]+ [A-Z][a-z]+$/).textContent)).toEqual([
        'Kofi Asante',
        'Ebere Nwosu',
        'Sofia Reyes',
        'Tunde Bello',
      ])
      const more = within(card).getByTestId('side-creators-more')
      expect(more.getAttribute('href')).toBe(discover ? '/app/discover/creators' : '/app/discover')
      expect(more.textContent).toBe(discover ? 'See all' : 'See more in Discover')
      cleanup()
      clearLoadCache()
    }
    const { api } = makeApi({ ...LAYOUT, designV2: true }, { ux13Topics: topicsApi() })
    renderAt('/app/discover', api)
    await act(async () => {})
    expect(within(rail()).queryByTestId('side-creators')).toBeNull()
  })

  it('off: no card with ux13_layout off, nor while ux13_discover is off', async () => {
    for (const switches of [{ ux13Discover: true }, LAYOUT]) {
      const { api } = makeApi(switches, { ux13Topics: topicsApi() })
      renderAt('/app', api)
      await screen.findByTestId('home-feed')
      await act(async () => {})
      expect(within(rail()).queryByTestId('side-creators')).toBeNull()
      cleanup()
      clearLoadCache()
    }
  })
})

describe('Settings, Appearance (SP-PRODUCT-004 dark mode)', () => {
  afterEach(() => {
    window.localStorage.removeItem('splitpost.theme')
    document.documentElement.removeAttribute('data-theme')
  })
  it('design_v2 on: Theme offers Match device (chosen), Light and Dark; choosing Dark turns the app dark on this device', async () => {
    const { api } = makeApi({ designV2: true })
    renderAt('/app/settings', api)
    const section = await screen.findByTestId('settings-appearance')
    const group = within(section).getByRole('group', { name: 'Theme' })
    expect(within(group).getAllByRole('radio').map((r) => (r as HTMLInputElement).value)).toEqual(['system', 'light', 'dark'])
    expect((within(group).getByRole('radio', { name: /Match device/ }) as HTMLInputElement).checked).toBe(true)
    fireEvent.click(within(group).getByRole('radio', { name: /^Dark/ }))
    await waitFor(() => expect(document.documentElement.getAttribute('data-theme')).toBe('dark'))
    expect(window.localStorage.getItem('splitpost.theme')).toBe('dark')
  })
  it('design_v2 off: no Appearance section', async () => {
    const { api } = makeApi({})
    renderAt('/app/settings', api)
    await screen.findByTestId('settings-list')
    expect(screen.queryByTestId('settings-appearance')).toBeNull()
  })
})

describe('Owner area and profile (AC-3.4-2, AC-6)', () => {
  it('on (FA-01; Saved tab, Dec 11): no "Only you can see this" panel; no profile menu; Posts | Reposts | Saved on your own profile only; the larger cover and picture', async () => {
    const { api } = makeApi(LAYOUT)
    renderAt('/app/profile', api)
    await screen.findByTestId('profile-edit')
    expect(screen.queryByText('Only you can see this')).toBeNull()
    expect(screen.queryByTestId('owner-area')).toBeNull()
    expect(within(screen.getByTestId('profile-header')).queryByRole('link', { name: 'Insights' })).toBeNull()
    // Saved posts moved out of the three-dot menu, which is gone from your own profile.
    expect(screen.queryByRole('button', { name: 'More options for your profile' })).toBeNull()
    expect(screen.queryByTestId('profile-owner-saved')).toBeNull()
    // Posts | Reposts | Saved, in that order (Reposts where the reposts migration answers).
    const labels = (await screen.findAllByRole('tab')).map((t) => t.textContent)
    expect(labels).toContain('Saved')
    expect(labels).toEqual(['Posts', 'Reposts', 'Saved'].filter((t) => labels.includes(t)))
    expect(screen.getByTestId('profile-cover-band').className).toMatch(/aspect-\[2\/1\].*desk:aspect-\[5\/2\]/)
    expect(screen.getByTestId('profile-picture').className).toMatch(/-mt-\[54px\]/)
    cleanup()
    // Another member's profile: no Saved tab and no owner menu, even when the address asks for it.
    renderAt('/app/u/grace?tab=saved', api)
    await screen.findByRole('heading', { name: 'Grace Mensah' })
    expect(screen.queryByRole('tab', { name: 'Saved' })).toBeNull()
    expect(screen.queryByTestId('profile-saved')).toBeNull()
    expect(screen.queryByRole('button', { name: 'More options for your profile' })).toBeNull()
  })

  it('on (m04, d04; FA-01): Edit profile is an outline button beside the picture; nothing between the counts and the tabs', async () => {
    const { api } = makeApi(LAYOUT)
    renderAt('/app/profile', api)
    const edit = await screen.findByRole('link', { name: 'Edit profile' })
    expect(edit.getAttribute('href')).toBe('/app/profile?edit=1')
    // Beside the picture, in the same row, and an outline button (not the full-width primary pill).
    expect(edit.parentElement?.parentElement).toBe(screen.getByTestId('profile-picture').parentElement)
    expect(edit.className).toMatch(/border-brand-200/)
    expect(edit.className).toMatch(/bg-white/)
    expect(edit.className).not.toMatch(/flex-1|w-full/)
    expect(screen.getAllByRole('link', { name: 'Edit profile' })).toHaveLength(1)
    // No Share profile below the counts on your own profile.
    expect(screen.queryByTestId('profile-share')).toBeNull()
    // No owner panel, no "Add profile picture" and no actions row on your own profile.
    expect(screen.queryByTestId('profile-actions')).toBeNull()
    expect(screen.queryByTestId('profile-add-picture')).toBeNull()
    // The camera buttons on the picture and the cover stay (FA-01), even without a picture.
    await act(async () => {})
    expect(screen.queryByTestId('profile-add-picture')).toBeNull()
    expect(screen.getByTestId('profile-picture-camera')).toBeTruthy()
    cleanup()
    // Another member's profile keeps its actions (Follow and Share) below the counts.
    renderAt('/app/u/grace', api)
    await screen.findByRole('heading', { name: 'Grace Mensah' })
    expect(screen.queryByTestId('profile-edit')).toBeNull()
    expect(within(screen.getByTestId('profile-actions')).getByTestId('profile-share')).toBeTruthy()
  })

  it('on (AC-6-4): Followers, Following and Posts, yours and others', async () => {
    const { api } = makeApi(LAYOUT)
    renderAt('/app/profile', api)
    await screen.findByTestId('profile-edit')
    const labels = () => [...screen.getByTestId('profile-counts').querySelectorAll('dt')].map((dt) => dt.textContent)
    expect(labels()).toEqual(['Followers', 'Following', 'Posts'])
    expect(screen.getByTestId('profile-counts').textContent).toBe('Followers3Following2Posts1')
    cleanup()
    renderAt('/app/u/grace', api)
    await screen.findByRole('heading', { name: 'Grace Mensah' })
    expect(labels()).toEqual(['Followers', 'Following', 'Posts'])
    expect(screen.getByTestId('profile-counts').textContent).toBe('Followers3Following2Posts1')
  })

  it('off: no owner area, the cover as before', async () => {
    const { api } = makeApi({})
    renderAt('/app/profile', api)
    await screen.findByTestId('profile-header')
    expect(screen.queryByTestId('owner-area')).toBeNull()
    expect(screen.getByTestId('profile-cover-band').className).toMatch(/aspect-\[12\/5\]/)
    // Followers and Following only; Edit profile and Share below the counts, as before.
    expect(screen.getByTestId('profile-counts').textContent).toBe('Followers3Following2')
    const actions = screen.getByTestId('profile-actions')
    expect(within(actions).getByRole('link', { name: 'Edit profile' })).toBeTruthy()
    expect(within(actions).getByTestId('profile-share')).toBeTruthy()
    expect(screen.queryByTestId('profile-edit')).toBeNull()
  })
})

describe('Clique strip (AC-3.3, ux13_layout)', () => {
  it('empty Clique: Edit Clique and the hint line', async () => {
    const { api } = makeApi(LAYOUT)
    renderAt('/app', api)
    const strip = await screen.findByTestId('clique-row')
    expect(within(strip).getByRole('link', { name: 'Edit Clique' }).getAttribute('href')).toBe('/app/clique')
    expect(within(strip).getByTestId('clique-hint').textContent).toBe('Your Clique is the few creators you never want to miss. Add them from any profile.')
  })

  it('with a Clique: compact circles, first names, unseen-count rings, unseen first', async () => {
    const { api } = makeApi(LAYOUT, {
      relationships: async () => [rel(1, true), rel(2, true), rel(3, false)],
      unseenCreators: async () => [{ ...rel(2, true), unseenCount: 12, latestUnseenAt: ago(1) }] as never,
    })
    renderAt('/app', api)
    const strip = await screen.findByTestId('clique-row')
    await waitFor(() => expect(within(strip).getAllByTestId('unseen-badge')).toHaveLength(1))
    const links = within(strip).getAllByRole('link')
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/app/clique', '/app/catch-up/c2', '/app/catch-up/c1'])
    expect(links[1].textContent).toContain('Creator2')
    expect(links[1].textContent).toContain('has more than 9 new posts')
    expect(within(links[1]).getByTestId('unseen-badge').textContent).toBe('9+')
    expect(within(links[1]).getByTestId('clique-ring').className).toMatch(/border-sp-secondary/)
    expect(within(links[2]).getByTestId('clique-ring').className).toMatch(/border-transparent/)
    expect(within(strip).queryByTestId('clique-hint')).toBeNull()
  })

  it('off: nothing for someone who follows nobody, as before', async () => {
    const { api } = makeApi({})
    renderAt('/app', api)
    await screen.findByTestId('home-feed')
    await act(async () => {})
    expect(screen.queryByTestId('clique-row')).toBeNull()
  })
})

describe('useLoad list cache (for other streams)', () => {
  // One data layer for both mounts (no sign-in change in between: a sign-out or another account clears every cache).
  function Harness({ api, show, children }: { api: AppApi; show: boolean; children: ReactNode }) {
    return (
      <AppApiProvider api={api}>{show ? children : null}</AppApiProvider>
    )
  }
  let seen: { data: unknown; loading: boolean } = { data: undefined, loading: true }
  const firstFrames: Array<{ data: unknown; loading: boolean }> = []
  function Use({ load, options }: { load: () => Promise<unknown>; options?: { cacheKey?: string; cache?: boolean } }) {
    const r = useLoad(load, [], options)
    seen = { data: r.data, loading: r.loading }
    if (firstFrames.length === 0) firstFrames.push(seen)
    return null
  }
  function mountTwice(api: AppApi, load: () => Promise<unknown>, options?: { cacheKey?: string; cache?: boolean }) {
    const view = render(
      <Harness api={api} show>
        <Use load={load} options={options} />
      </Harness>,
    )
    return {
      async remount() {
        view.rerender(
          <Harness api={api} show={false}>
            <Use load={load} options={options} />
          </Harness>,
        )
        firstFrames.length = 0
        view.rerender(
          <Harness api={api} show>
            <Use load={load} options={options} />
          </Harness>,
        )
      },
    }
  }

  it('with a cacheKey, a second mount shows the last answer at once, then refreshes it', async () => {
    const { api } = makeApi({})
    let n = 0
    const m = mountTwice(api, async () => ++n, { cacheKey: 'demo:list' })
    await waitFor(() => expect(seen.data).toBe(1))
    await m.remount()
    expect(firstFrames[0]).toEqual({ data: 1, loading: false })
    await waitFor(() => expect(seen.data).toBe(2))
  })

  it('{ cache: false } bypasses it: nothing read, nothing written, even with a cacheKey', async () => {
    const { api } = makeApi({})
    writeLoadCache(api, 'champions:weekly', 'stale')
    let n = 0
    const m = mountTwice(api, async () => `fresh ${++n}`, { cacheKey: 'champions:weekly', cache: false })
    await waitFor(() => expect(seen.data).toBe('fresh 1'))
    await m.remount()
    expect(firstFrames[0]).toEqual({ data: undefined, loading: true })
    await waitFor(() => expect(seen.data).toBe('fresh 2'))
    expect(readLoadCache(api, 'champions:weekly')).toEqual({ value: 'stale' })
  })

  it('without options nothing is cached (every call today)', async () => {
    const { api } = makeApi({})
    let n = 0
    const m = mountTwice(api, async () => ++n)
    await waitFor(() => expect(seen.data).toBe(1))
    await m.remount()
    expect(firstFrames[0]).toEqual({ data: undefined, loading: true })
    await waitFor(() => expect(seen.data).toBe(2))
  })

  it('clearLoadCache(prefix) drops matching keys only; entries expire, and belong to one account', () => {
    const a = makeApi({}).api
    const b = makeApi({}).api
    writeLoadCache(a, 'champions:weekly', 1)
    writeLoadCache(a, 'champions:monthly', 2)
    writeLoadCache(a, 'home:feed', 3)
    clearLoadCache('champions:')
    expect(readLoadCache(a, 'champions:weekly')).toBeUndefined()
    expect(readLoadCache(a, 'champions:monthly')).toBeUndefined()
    expect(readLoadCache(a, 'home:feed')).toEqual({ value: 3 })
    expect(readLoadCache(b, 'home:feed')).toBeUndefined()
    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now + LOAD_CACHE_TTL_MS + 1)
    expect(readLoadCache(a, 'home:feed')).toBeUndefined()
  })

})

describe('Clique membership duration (SP-PRODUCT-004, design_v2)', () => {
  const graceRel = (since: string): Relationship => ({ ...rel(0, true), id: CREATOR.id, username: CREATOR.username, displayName: CREATOR.displayName, cliqueAddedAt: since })
  const inClique = { member: async (u: string) => (u === CREATOR.username ? { ...member(CREATOR), followedByMe: true, inMyClique: true } : member(ME)) }

  it("another creator's profile says how long they have been in your Clique, only with design_v2 on and only while they are in it", async () => {
    const since = new Date(Date.now() - 200 * 24 * 3600_000).toISOString()
    const { api } = makeApi({ ...LAYOUT, designV2: true }, { ...inClique, relationships: async () => [graceRel(since)] } as never)
    renderAt('/app/u/grace', api)
    const line = await screen.findByTestId('profile-clique-since')
    expect(line.textContent).toMatch(/^In your Clique since [A-Z][a-z]+( \d{4})?$/)
    cleanup()
    clearLoadCache()

    for (const [switches, over] of [
      [LAYOUT, { ...inClique, relationships: async () => [graceRel(since)] }],
      [{ ...LAYOUT, designV2: true }, { relationships: async () => [graceRel(since)] }],
    ] as const) {
      const { api: other } = makeApi(switches, over as never)
      renderAt('/app/u/grace', other)
      await screen.findByTestId('profile-header')
      await act(async () => {})
      expect(screen.queryByTestId('profile-clique-since')).toBeNull()
      cleanup()
      clearLoadCache()
    }
  })

  it('the Clique page uses the same wording with design_v2 on', async () => {
    const { api } = makeApi({ designV2: true }, { relationships: async () => [graceRel(new Date(Date.now() - 2 * 24 * 3600_000).toISOString())] })
    renderAt('/app/clique', api)
    // Listed under My Clique and again under Following.
    expect((await screen.findAllByTestId('clique-since')).map((x) => x.textContent)).toEqual(['Added this week', 'Added this week'])
  })
})

