// @vitest-environment jsdom
// v8.3 Back (founder report, Dec 26, Production: "I clicked on a post from Trending posts and when I went back it didn't
// take me back to where I clicked from"). Back, the in-app arrows and the browser's or Android's own, returns to exactly
// where the member came from: the same screen, the same segment (in the address), the same scroll position, and for
// sideways rows (Home's Clique) the same place. Against the real members area with an in-memory data layer;
// jsdom has no layout, so the window's scroll is modelled as window.scrollY (moved by scrollTo) and a row's as scrollLeft.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import type { ReactNode } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AuthProvider } from '../auth/AuthProvider'
import MemberRoutes from './MemberRoutes'
import { AppApiProvider } from './AppApiContext'
import { clearLoadCache } from './loadCache'
import { clearSessionCaches } from './sessionCaches'
import { HistoryTracker, RESTORE_HOLD_FRAMES, RESTORE_MAX_FRAMES, canGoBackInApp, keptRowKey, restoreScroll, useBack } from './navigation'
import { loadFeatures, useFeaturesState } from './onboarding'
import type { AppApi, Features, Post, PostReactionInfo, TopReactionItem } from './api'

const ME = { id: '00000000-0000-4000-8000-000000000001', username: 'ada', displayName: 'Ada Okafor' }
const person = (n: number, name: string) => ({ id: `00000000-0000-4000-8000-00000000020${n}`, username: name.toLowerCase(), displayName: `${name} Example` })
const PRIYA = person(1, 'Priya')
const LENA = person(2, 'Lena')
const MARCUS = person(3, 'Marcus')
const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()
const post = (id: string, author: typeof PRIYA, body: string, over: Partial<Post> = {}): Post =>
  ({ id, author, body, createdAt: ago(1), likeCount: 12, commentCount: 0, likedByMe: false, authorInMyClique: false, isMine: false, media: null, ...over }) as Post
const FEED = [post('h-1', PRIYA, 'Saturday market haul'), post('h-2', MARCUS, 'Wild garlic season'), post('h-3', LENA, 'Harbour at dawn')]
const POPULAR = [
  post('pop-1', LENA, 'Sunrise over the harbour', { likeCount: 2140 }),
  post('pop-2', MARCUS, 'Three ingredients, ten minutes', { likeCount: 860 }),
  post('pop-3', PRIYA, 'Market day, again', { likeCount: 312 }),
  post('pop-4', LENA, 'Night swim', { likeCount: 200 }),
]
const top = (p: Post, rank: number): TopReactionItem =>
  ({
    id: p.id,
    createdAt: p.createdAt,
    body: p.body,
    media: null,
    reactor: p.author,
    original: { id: 'h-1', creator: PRIYA, media: null },
    splitWithUsername: PRIYA.username,
    likeCount: 10,
    likedByMe: false,
    rank,
    windowLikeCount: 10,
  }) as unknown as TopReactionItem

function makeApi(switches: Partial<Features> = {}, over: Record<string, unknown> = {}): AppApi {
  const known: Record<string, unknown> = {
    accessState: async () => ({ status: 'active', expiresAt: null }),
    ownProfile: async () => ({ ...ME, createdAt: ago(48) }) as never,
    me: async () => ({ id: ME.id, username: ME.username, displayName: ME.displayName, complete: true, followingCount: 3, followerCount: 4, cliqueCount: 0, postCount: 1 }),
    myMilestones: async () => ({ welcomeCompletedAt: ago(40), tourCompletedAt: ago(40), tourDismissedAt: null }) as never,
    myDetails: async () => ({ identity: 'both', bio: null, followReason: null, topics: ['food'], onboarded: true }) as never,
    feedbackAccess: async () => ({ available: true, founder: false }),
    moderationAccess: async () => ({ available: true, moderator: false }),
    features: async () =>
      ({ ads: false, sharing: true, videoPosts: false, videoPlayback: false, photos: true, rewards: true, reactions: true, reactionsAvailable: true, designV2: true, designV3: true, ux13Navigation: true, ux13Discover: true, ...switches }) as Features,
    myNotices: async () => [],
    relationships: async () => [],
    unseenCreators: async () => [],
    following: async () => [],
    homeFeed: async (before?: unknown) => (before ? [] : FEED),
    feed: async (before?: unknown) => (before ? [] : FEED),
    homePriority: async () => [],
    avatarLinks: async () => ({}),
    photoLinks: async () => ({}),
    postReactions: async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, { takes: 0, takeAllowed: true, reaction: null } satisfies PostReactionInfo])),
    postMeta: async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, { topic: null, topicLabel: null, editedAt: null, savedByMe: false, repostCount: 0, repostedByMe: false }])),
    postTakes: async () => [],
    post: async (id: string) => [...FEED, ...POPULAR].find((p) => p.id === id) ?? post(id, LENA, `The post ${id}`),
    comments: async () => [],
    noteOpen: async () => undefined,
    ux13Topics: { popularPosts: async () => POPULAR },
    topReactions: async (w: string) => (w === 'week' ? [top(POPULAR[1], 1), top(POPULAR[2], 2)] : [top(POPULAR[0], 1)]),
    ...over,
  }
  return new Proxy(known, { get: (t, k: string) => (k in t ? t[k] : async () => null) }) as unknown as AppApi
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
function renderAt(path: string, api: AppApi) {
  for (const k of [`splitpost.tour.${ME.id}`, `splitpost.welcome.${ME.id}`]) window.localStorage.setItem(k, 'seen')
  window.localStorage.setItem(`splitpost.first-steps.${ME.id}`, 'hidden')
  return render(
    <AuthProvider client={auth}>
      <MemoryRouter initialEntries={[path]}>
        <Probe />
        <Routes>
          <Route path="/app/*" element={<MemberRoutes api={api} />} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  )
}

// The window's scroll, and each element's scrollLeft.
let scrollY = 0
let left = new WeakMap<Element, number>()
const leftDesc = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollLeft')
function scrollPageTo(y: number) {
  scrollY = y
  window.dispatchEvent(new Event('scroll'))
}
class NearIO {
  constructor(private cb: IntersectionObserverCallback) {}
  observe(el: Element) {
    this.cb([{ isIntersecting: true, target: el } as unknown as IntersectionObserverEntry], this as unknown as IntersectionObserver)
  }
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return []
  }
}
beforeEach(() => {
  scrollY = 0
  left = new WeakMap()
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => scrollY })
  Object.defineProperty(Element.prototype, 'scrollLeft', {
    configurable: true,
    get() {
      return left.get(this) ?? 0
    },
    set(v: number) {
      left.set(this, v)
    },
  })
  vi.spyOn(window, 'scrollTo').mockImplementation(((x: number | ScrollToOptions, y?: number) => {
    scrollY = typeof x === 'number' ? (y ?? 0) : (x.top ?? 0)
  }) as typeof window.scrollTo)
  vi.stubGlobal('IntersectionObserver', NearIO)
})
afterEach(() => {
  cleanup()
  if (leftDesc) Object.defineProperty(Element.prototype, 'scrollLeft', leftDesc)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  clearLoadCache()
  clearSessionCaches()
  window.localStorage.clear()
  window.sessionStorage.clear()
})

describe('the Back helper (useBack, canGoBackInApp): history Back inside the app, the parent otherwise', () => {
  function harness(entries: string[]) {
    let back: () => void = () => undefined
    function Screen() {
      back = useBack('/app/parent')
      return null
    }
    function Shell({ children }: { children: ReactNode }) {
      return (
        <>
          <HistoryTracker />
          <Probe />
          {children}
        </>
      )
    }
    const nav: { to: (p: string, replace?: boolean) => void } = { to: () => undefined }
    function Mover() {
      const navigate = useNavigate()
      nav.to = (p, replace) => navigate(p, { replace })
      return null
    }
    render(
      <MemoryRouter initialEntries={entries} initialIndex={0}>
        <Shell>
          <Mover />
          <Routes>
            <Route path="*" element={<Screen />} />
          </Routes>
        </Shell>
      </MemoryRouter>,
    )
    return { back: () => act(() => back()), to: (p: string, replace?: boolean) => act(() => nav.to(p, replace)) }
  }

  it('opened from a page of the app: Back goes back in history (to that page, with its address)', () => {
    const h = harness(['/app?x=1'])
    h.to('/app/post/p1')
    expect(here).toBe('/app/post/p1')
    h.back()
    expect(here).toBe('/app?x=1')
  })

  it('a first entry (a deep link, nothing of the app before it): the parent, never out of the app', () => {
    const h = harness(['/app/post/p1'])
    h.back()
    expect(here).toBe('/app/parent')
  })

  it('opened from outside the members area (the sign-in page, say): the parent, not back out', () => {
    const h = harness(['/sign-in'])
    h.to('/app/post/p1')
    h.back()
    expect(here).toBe('/app/parent')
  })

  it('a replaced entry (a segment chosen on the page) keeps where the page was opened from', () => {
    const h = harness(['/app'])
    h.to('/app/top-reactions')
    h.to('/app/top-reactions?when=week', true)
    h.back()
    expect(here).toBe('/app')
    // An entry never seen in this page load, with no router index: not a page of the app.
    expect(canGoBackInApp({ key: 'never-seen' })).toBe(false)
  })
})

describe('restoreScroll: Back puts a scroller where it was and holds it while the page settles', () => {
  let frames: FrameRequestCallback[] = []
  const flush = (n = 1) => {
    for (let i = 0; i < n; i++) {
      const due = frames
      frames = []
      for (const f of due) f(0)
    }
  }
  beforeEach(() => {
    frames = []
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => (frames.push(f), frames.length))
  })

  it('retries while the content is still too short, then holds the place for a moment before it stops', () => {
    let max = 300
    let pos = 0
    const set = vi.fn((v: number) => (pos = Math.min(v, max)))
    const done = vi.fn()
    restoreScroll(() => pos, set, 1200, done)
    expect(pos).toBe(300)
    flush(5)
    max = 5000 // the feed's cards arrive
    flush(1)
    expect(pos).toBe(1200)
    flush(RESTORE_HOLD_FRAMES + 1)
    expect(done).toHaveBeenCalledWith(true)
  })

  it('a layout change that pulls the page back to the top after it got there (the founder’s case) is undone', () => {
    let pos = 0
    const done = vi.fn()
    restoreScroll(() => pos, (v) => (pos = v), 1866, done)
    expect(pos).toBe(1866)
    flush(3)
    pos = 0 // the page shrank for a frame and the browser moved the scroll to the top
    flush(1)
    expect(pos).toBe(1866)
    expect(done).not.toHaveBeenCalled()
    flush(RESTORE_HOLD_FRAMES + 1)
    expect(done).toHaveBeenCalledWith(true)
  })

  it('the member scrolling themselves stops it at once (touch, wheel, keys, pointer)', () => {
    for (const ev of ['touchstart', 'wheel', 'keydown', 'pointerdown']) {
      let pos = 0
      const done = vi.fn()
      restoreScroll(() => pos, (v) => (pos = v), 900, done)
      window.dispatchEvent(new Event(ev))
      expect(done).toHaveBeenCalledWith(false)
      pos = 50
      flush(3)
      expect(pos).toBe(50)
    }
  })

  it('a place the page can no longer reach is tried for a bounded time only', () => {
    let pos = 0
    const done = vi.fn()
    restoreScroll(() => pos, (v) => (pos = Math.min(v, 400)), 2000, done)
    flush(RESTORE_MAX_FRAMES + 2)
    expect(done).toHaveBeenCalledWith(true)
    expect(frames.length).toBe(0)
  })
})

describe('the switches are known in the first frame once loaded (no classic-layout flash on Back)', () => {
  it('useFeaturesState starts from the answer already in for this account; before any answer, undefined as before', async () => {
    const api = makeApi()
    const wrap = ({ children }: { children: ReactNode }) => <AppApiProvider api={api}>{children}</AppApiProvider>
    const first = renderHook(() => useFeaturesState(), { wrapper: wrap })
    expect(first.result.current).toBeUndefined()
    await waitFor(() => expect(first.result.current?.designV3).toBe(true))
    await loadFeatures(api)
    const seen: Array<Features | null | undefined> = []
    const again = renderHook(
      () => {
        const f = useFeaturesState()
        seen.push(f)
        return f
      },
      { wrapper: wrap },
    )
    // The very first render already has the switches (no undefined frame).
    expect(seen[0]?.designV3).toBe(true)
    expect(again.result.current?.designV3).toBe(true)
  })
})

describe('Home → a post in the feed → Back (the founder’s report)', () => {
  const clique = [PRIYA, LENA, MARCUS].map((p) => ({ ...p, followedAt: ago(100), inMyClique: true, cliqueAddedAt: ago(90), activeSupporter: false, muted: false, supportChoice: null, latestPostAt: ago(1) }))
  /** The card's own link to its post (its words), once the card is drawn. */
  const openPost = async (id: string) => {
    const link = await waitFor(() => {
      const a = document.querySelector(`[data-testid="post"][data-variant="v8"][data-post-id="${id}"] a[href="/app/post/${id}"]`)
      if (!a) throw new Error(`no card for ${id}`)
      return a
    })
    fireEvent.click(link)
    await waitFor(() => expect(here).toBe(`/app/post/${id}`))
  }

  it.each([
    ['the post page’s own Back', 'in-app'],
    ['the browser or Android Back', 'system'],
  ])('%s returns to Home at the same scroll position, with Your Clique’s row where it was', async (_what, how) => {
    renderAt('/app', makeApi({}, { relationships: async () => clique }))
    const row = await screen.findByTestId('clique-strip')
    await waitFor(() => expect(screen.getByTestId('home-feed').dataset.loaded).toBe('true'))
    await waitFor(() => expect(within(row).getAllByTestId('clique-portrait')).toHaveLength(3))
    scrollPageTo(1866)
    row.scrollLeft = 224
    fireEvent.scroll(row)
    await openPost('h-3')
    await screen.findAllByTestId('nav-back')
    // A new page opens at the top.
    await waitFor(() => expect(window.scrollY).toBe(0))
    if (how === 'in-app') fireEvent.click(screen.getAllByTestId('nav-back')[0])
    else act(() => go(-1))
    await waitFor(() => expect(here).toBe('/app'))
    const back = await screen.findByTestId('clique-strip')
    await waitFor(() => expect(window.scrollY).toBe(1866))
    await waitFor(() => expect(back.scrollLeft).toBe(224))
    // The card that was opened is still in the feed.
    expect(document.querySelector('[data-testid="post"][data-post-id="h-3"]')).toBeTruthy()
  })

  it('a page that shrinks for a moment while Home comes back never overwrites the kept place', async () => {
    renderAt('/app', makeApi())
    await waitFor(() => expect(screen.getByTestId('home-feed').dataset.loaded).toBe('true'))
    scrollPageTo(1500)
    await openPost('h-1')
    act(() => go(-1))
    await waitFor(() => expect(here).toBe('/app'))
    // The browser pulls the page to the top mid-restore (a short frame): put back, and the kept place is still 1500.
    scrollPageTo(0)
    await waitFor(() => expect(window.scrollY).toBe(1500))
    await openPost('h-2')
    act(() => go(-1))
    await waitFor(() => expect(here).toBe('/app'))
    await waitFor(() => expect(window.scrollY).toBe(1500))
  })

  it('a row’s kept place is keyed by the history entry, the page’s address and the row', () => {
    expect(keptRowKey({ key: 'k1', pathname: '/app', search: '' }, 'clique-strip')).toBe('k1.x./app.clique-strip')
    expect(keptRowKey({ key: 'k1', pathname: '/app/discover', search: '?tab=topics' }, 'creators')).not.toBe(keptRowKey({ key: 'k1', pathname: '/app/discover', search: '' }, 'creators'))
  })
})

describe('segments are kept in the address, so Back returns to the same one', () => {
  it('Top reactions: This week (?when=week) → a reaction → Back: This week again, where it was', async () => {
    renderAt('/app/top-reactions', makeApi())
    fireEvent.click(await screen.findByTestId('v8-top-tab-week'))
    await waitFor(() => expect(here).toBe('/app/top-reactions?when=week'))
    expect(screen.getByTestId('v8-top-tab-week').getAttribute('aria-selected')).toBe('true')
    const link = await waitFor(() => {
      const a = document.querySelector('[data-testid="v8-top-reactions"] a[href="/app/post/pop-2"]')
      if (!a) throw new Error('no reaction link')
      return a
    })
    scrollPageTo(420)
    fireEvent.click(link)
    await waitFor(() => expect(here).toBe('/app/post/pop-2'))
    act(() => go(-1))
    await waitFor(() => expect(here).toBe('/app/top-reactions?when=week'))
    expect(screen.getByTestId('v8-top-tab-week').getAttribute('aria-selected')).toBe('true')
    await waitFor(() => expect(window.scrollY).toBe(420))
    // Today, the default, is left out of the address (and the segment replaces the entry: no extra Back step).
    fireEvent.click(screen.getByTestId('v8-top-tab-today'))
    await waitFor(() => expect(here).toBe('/app/top-reactions'))
  })

  it('an address with an unknown segment reads as the default', async () => {
    renderAt('/app/top-reactions?when=nonsense', makeApi())
    expect((await screen.findByTestId('v8-top-tab-today')).getAttribute('aria-selected')).toBe('true')
  })
})

describe('Activity: your own history is the My Activity tab, kept in the address', () => {
  const ACT = { activityCentre: true, activityCentreAvailable: true, activityFeed: true }
  const mineItem = { kind: 'like', at: ago(1), postId: 'h-2', commentId: null, excerpt: null, postExcerpt: 'Wild garlic season', author: MARCUS }
  const api = () => makeApi(ACT, { activityFeed: async () => ({ items: [], more: false }), myActivity: async () => [mineItem] })
  const tab = () => screen.findByRole('button', { name: 'My Activity' })

  it('My Activity → a post → Back: My Activity again, where it was; the tab adds no Back step of its own', async () => {
    renderAt('/app', api())
    fireEvent.click(await screen.findByTestId('header-activity'))
    await waitFor(() => expect(here).toBe('/app/activity'))
    fireEvent.click(await tab())
    await waitFor(() => expect(here).toBe('/app/activity?filter=mine'))
    const link = within(await screen.findByTestId('my-activity-item')).getByRole('link')
    scrollPageTo(420)
    fireEvent.click(link)
    await waitFor(() => expect(here).toBe('/app/post/h-2'))
    act(() => go(-1))
    await waitFor(() => expect(here).toBe('/app/activity?filter=mine'))
    expect((await tab()).getAttribute('aria-pressed')).toBe('true')
    await waitFor(() => expect(window.scrollY).toBe(420))
    act(() => go(-1))
    await waitFor(() => expect(here).toBe('/app'))
  })

  it('an old link to Your activity (?view=mine) opens the tab, replacing the entry', async () => {
    renderAt('/app/activity?view=mine', api())
    await waitFor(() => expect(here).toBe('/app/activity?filter=mine'))
    expect((await tab()).getAttribute('aria-pressed')).toBe('true')
    expect(await screen.findByTestId('my-activity-item')).toBeTruthy()
  })
})
