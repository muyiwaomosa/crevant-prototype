// @vitest-environment jsdom
// v8 Home (design_v3), against the real members area in both skins: Your Clique (circles opening catch-up, the fold
// into the capsule on scroll and back), the cards as colour blocks laid out as the post page (picture clean on top, the
// author line, caption and counts on the colour) with the counts pill and React, each original's reactions strip
// (closed line, open list, Add your reaction) and the fold, the Trending carousel (v8.2: Discover's Popular read, never
// counted as views), no Reactions or Top reactions rail on Home (v8.2: they move to Discover; the rails themselves are
// covered on their own), Home's loading states, and design_v3 off exactly as before (none of it).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AppApiProvider } from '../AppApiContext'
import type { SupabaseClient } from '@supabase/supabase-js'
import axe from 'axe-core'
import { AuthProvider } from '../../auth/AuthProvider'
import MemberRoutes from '../MemberRoutes'
import { clearLoadCache } from '../loadCache'
import { clearSessionCaches } from '../sessionCaches'
import type { AppApi, Features, Post, PostReactionInfo, Relationship } from '../api'
import { DESIGN_V3_ATTRIBUTE } from '../designV2'
import { THEME_ATTRIBUTE, THEME_KEY, resetThemeForTests } from '../theme'
import { capsuleLabel, cliqueKicker } from './HomeClique'
import { V8ReactionsRail, V8TopReactionsRail, stripLine, strippedList } from './HomeReactions'
import { TRENDING_MAX, trendingPosts } from './HomeTrending'
import { foldReactions } from './homeFold'
import { visibleIndex } from '../pages'
import { resetBrokenMedia } from '../mosaicGrid'
import { clock, compactCount } from './homeShared'

const css = readFileSync(join(__dirname, 'home.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

const ME = { id: '00000000-0000-4000-8000-000000000001', username: 'ada', displayName: 'Ada Okafor' }
const person = (n: number, name: string) => ({ id: `00000000-0000-4000-8000-00000000010${n}`, username: name.toLowerCase(), displayName: `${name} Example` })
const PRIYA = person(1, 'Priya')
const LENA = person(2, 'Lena')
const MARCUS = person(3, 'Marcus')
const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()
const rel = (p: typeof PRIYA): Relationship =>
  ({ ...p, followedAt: ago(100), inMyClique: true, cliqueAddedAt: ago(90), activeSupporter: false, muted: false, supportChoice: null, latestPostAt: ago(1) }) as Relationship
const post = (id: string, author: typeof PRIYA, body: string, over: Partial<Post> = {}): Post =>
  ({ id, author, body, createdAt: ago(1), likeCount: 12, commentCount: 0, likedByMe: false, authorInMyClique: true, isMine: false, ...over }) as Post
const PHOTO = post('p-photo', PRIYA, 'Saturday market haul', { media: { kind: 'photo', width: 1600, height: 1200, description: 'Figs' } as Post['media'] })
const TEXT = post('p-text', MARCUS, 'Wild garlic season is the best season')
const TAKE1 = post('t-1', LENA, 'Same figs, my kitchen', { likeCount: 860 })
const TAKE2 = post('t-2', MARCUS, 'Pesto, every spring', { likeCount: 41 })
const item = (p: Post, likes: number) => ({
  id: p.id,
  createdAt: p.createdAt,
  body: p.body,
  media: null,
  reactor: p.author,
  original: { id: PHOTO.id, creator: PRIYA, media: PHOTO.media ?? null },
  splitWithUsername: PRIYA.username,
  likeCount: likes,
  likedByMe: false,
})

type Opts = { switches?: Partial<Features>; reads?: 'ok' | 'missing' | 'empty' | 'null' | 'throws' | 'pending'; clique?: Relationship[]; extras?: Record<string, { skin: string | null; story: string | null }>; popular?: Post[] | 'throws'; videos?: boolean }
function makeApi({ switches = {}, reads = 'ok', clique = [rel(PRIYA), rel(LENA), rel(MARCUS)], extras, popular, videos = true }: Opts = {}): AppApi {
  const never = new Promise<never>(() => {})
  const feed = (kind: 'rail' | 'top') => {
    if (reads === 'empty') return async () => []
    if (reads === 'null') return async () => null
    if (reads === 'throws') return async () => Promise.reject(new Error('nope'))
    if (reads === 'pending') return async () => never
    return kind === 'rail' ? async () => [item(TAKE1, 860), item(TAKE2, 41)] : async () => [{ ...item(TAKE1, 860), rank: 1, windowLikeCount: 3480 }, { ...item(TAKE2, 41), rank: 2, windowLikeCount: 512 }]
  }
  const known: Partial<AppApi> & Record<string, unknown> = {
    accessState: async () => ({ status: 'active', expiresAt: null }),
    ownProfile: async () => ({ ...ME, createdAt: ago(48) }) as never,
    me: async () => ({ id: ME.id, username: ME.username, displayName: ME.displayName, complete: true, followingCount: 3, followerCount: 4, cliqueCount: 3, postCount: 1 }),
    myMilestones: async () => ({ welcomeCompletedAt: ago(40), tourCompletedAt: ago(40), tourDismissedAt: null }) as never,
    myDetails: async () => ({ identity: 'both', bio: null, followReason: null, topics: ['food'], onboarded: true }) as never,
    feedbackAccess: async () => ({ available: true, founder: false }),
    moderationAccess: async () => ({ available: true, moderator: false }),
    features: async () => ({ ads: false, sharing: true, videoPosts: false, videoPlayback: false, photos: true, rewards: true, reactions: true, reactionsAvailable: true, designV2: true, designV3: true, ...switches }) as Features,
    myNotices: async () => [],
    relationships: async () => clique,
    unseenCreators: async () => [{ ...PRIYA, inMyClique: true, unseenCount: 2, latestUnseenAt: ago(1) }],
    following: async () => [],
    homeFeed: async (before?: unknown) => (before ? [] : [PHOTO, TEXT]),
    feed: async (before?: unknown) => (before ? [] : [PHOTO, TEXT]),
    homePriority: async () => [],
    avatarLinks: async () => ({}),
    photoLinks: async () => ({}),
    postReactions: async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, { takes: id === PHOTO.id ? 2 : 0, takeAllowed: true, reaction: null } satisfies PostReactionInfo])),
    postMeta: async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, { topic: null, topicLabel: null, editedAt: null, savedByMe: false, repostCount: 3, repostedByMe: false }])),
    postTakes: async (id: string) => (id === PHOTO.id ? [TAKE1, TAKE2] : []),
    // Founder decision (Dec 27): a reaction is a video, so React is offered only while video posts are open.
    videoStatus: async () => ({ enabled: videos, canTest: false, maxSeconds: 300, maxBytes: 1e9, maxSourceBytes: 1e9, dailyLimit: 10, postedToday: 0, memberCapBytes: 1e10, memberUsedBytes: 0 }),
    videoLinks: async () => ({}),
  }
  if (reads !== 'missing') {
    // The reads' sample rows (the structural shapes v8/HomeReactions.tsx reads).
    ;(known as Record<string, unknown>).reactionsFeed = feed('rail')
    ;(known as Record<string, unknown>).topReactions = feed('top')
  }
  // Splitpost v8.1 (20270131600000): skins and stories; without it the read answers null (missing), as the Proxy does.
  // Discover's Popular read (ux13Topics.popularPosts), which Home's Trending carousel reuses (v8.2).
  if (popular) known.ux13Topics = { popularPosts: popular === 'throws' ? async () => Promise.reject(new Error('nope')) : vi.fn(async () => popular) } as unknown as AppApi['ux13Topics']
  if (extras) known.postExtras = async (ids: string[]) => Object.fromEntries(ids.filter((id) => extras[id]).map((id) => [id, extras[id]]))
  return new Proxy(known, { get: (t, k: string) => (k in t ? t[k] : async () => null) }) as unknown as AppApi
}
const SESSION = { access_token: 't', refresh_token: 'r', user: { id: ME.id, email: 'ada@example.test' } }
const auth = {
  auth: {
    getSession: async () => ({ data: { session: SESSION }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
  },
} as unknown as SupabaseClient
function renderApp(api: AppApi) {
  for (const k of [`splitpost.tour.${ME.id}`, `splitpost.welcome.${ME.id}`]) window.localStorage.setItem(k, 'seen')
  window.localStorage.setItem(`splitpost.first-steps.${ME.id}`, 'hidden')
  return render(
    <AuthProvider client={auth}>
      <MemoryRouter initialEntries={['/app']}>
        <Routes>
          <Route path="/app/*" element={<MemberRoutes api={api} />} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  )
}
const loaded = () => waitFor(() => expect(screen.getByTestId('home-feed').dataset.loaded).toBe('true'))
const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))
const scrollTo = (y: number) =>
  act(async () => {
    Object.defineProperty(window, 'scrollY', { value: y, configurable: true })
    window.dispatchEvent(new Event('scroll'))
    await new Promise((r) => setTimeout(r, 40))
  })

// IntersectionObserver for the strips' lazy read: everything is near the screen.
const observed = new Set<Element>()
class NearIO {
  constructor(private cb: IntersectionObserverCallback) {}
  observe(el: Element) {
    observed.add(el)
    this.cb([{ isIntersecting: true, target: el } as unknown as IntersectionObserverEntry], this as unknown as IntersectionObserver)
  }
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return []
  }
}

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
  vi.stubGlobal('IntersectionObserver', NearIO)
})
afterEach(() => {
  observed.clear()
  cleanup()
  Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  clearLoadCache()
  clearSessionCaches()
  resetBrokenMedia()
  window.localStorage.clear()
  window.sessionStorage.clear()
  resetThemeForTests()
})

describe('v8 Home wording helpers', () => {
  it('the Clique line says "N new posts" (9+ above nine, never "today") or all caught up; the capsule is named in full', () => {
    expect(cliqueKicker([])).toBeNull()
    expect(cliqueKicker([{ unseenCount: 0 }])).toBe('You’re all caught up')
    expect(cliqueKicker([{ unseenCount: 1 }])).toBe('1 new post')
    expect(cliqueKicker([{ unseenCount: 2 }, { unseenCount: 1 }])).toBe('3 new posts')
    expect(cliqueKicker([{ unseenCount: 10 }])).toBe('9+ new posts')
    expect(capsuleLabel([{ unseenCount: 3 }])).toBe('Your Clique, 3 new posts. Show Clique')
    expect(capsuleLabel([{ unseenCount: 10 }])).toBe('Your Clique, more than 9 new posts. Show Clique')
    expect(capsuleLabel([{ unseenCount: 0 }])).toBe('Your Clique, all caught up. Show Clique')
    expect(capsuleLabel([{ unseenCount: 3 }], true)).toBe('Your Clique, 3 new posts. Hide Clique')
  })
  it('counts, clocks and the strip line', () => {
    expect([compactCount(41), compactCount(2140), compactCount(27_400), compactCount(1_200_000)]).toEqual(['41', '2.1k', '27k', '1.2M'])
    expect([clock(6), clock(75)]).toEqual(['0:06', '1:15'])
    expect(stripLine('Noor', 1)).toBe('Noor reacted')
    expect(stripLine('Noor', 2)).toBe('Noor and 1 other reacted')
    expect(stripLine('Noor', 3)).toBe('Noor and 2 others reacted')
  })
})

describe('v8 Home styles', () => {
  it('apply only under design_v3 and turn motion off with reduced motion', () => {
    const selectors = [...css.matchAll(/(^|\})\s*([^{}@]+)\{/g)].map((m) => m[2].trim()).filter((s) => !/^(from|to|\d+%)$/.test(s))
    for (const s of selectors) for (const part of s.split(',').map((x) => x.trim())) expect(part.startsWith(':root[data-design-v3]'), part).toBe(true)
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*animation: none !important/)
  })
  it('v8.2: the picture card as the post page: the author line in the flow under the picture, no scrim, a short soft edge on a photo and none on a video', () => {
    const rule = (sel: string) => {
      const i = css.indexOf(`${sel} {`)
      expect(i, sel).toBeGreaterThan(-1)
      return css.slice(i, css.indexOf('}', i))
    }
    const card = ":root[data-design-v3] .v8-block.v8h-card[data-layout='dark']"
    expect(rule(`${card} .v8-block-head`)).toMatch(/position: relative;[^}]*inset: auto;/)
    expect(rule(`${card} .v8-block-body`)).toMatch(/margin-top: 0;/)
    expect(rule(`${card} .v8-block-fade`)).toMatch(/height: 40px;/)
    expect(rule(`${card}:has([data-testid='post-video']) .v8-block-fade`)).toMatch(/display: none;/)
    expect(rule(`${card} .v8-chip`)).toMatch(/background: transparent;/)
    // No scrim over the picture any more.
    expect(css).not.toMatch(/\.v8-block-media::before/)
  })
  it('v8.2: Your Clique as circles of the same size (104px), name under; the trending carousel snaps sideways and respects reduced motion', () => {
    const at = (sel: string) => css.slice(css.indexOf(`${sel} {`), css.indexOf('}', css.indexOf(`${sel} {`)))
    expect(at(':root[data-design-v3] .v8h-cq-disc')).toMatch(/width: 104px;[^}]*height: 104px;[^}]*border-radius: 50%;/)
    expect(at(':root[data-design-v3] .v8h-cq-pic')).toMatch(/border-radius: 50%;/)
    expect(at(':root[data-design-v3] .v8h-cq-tile')).toMatch(/width: 104px;[^}]*height: 136px;/)
    expect(at(':root[data-design-v3] .v8h-trend-list')).toMatch(/overflow-x: auto;[^}]*scroll-snap-type: x mandatory;/)
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*:root\[data-design-v3\] \.v8h-trend-list \{\s*scroll-behavior: auto;/)
    expect(css).toMatch(/@media \(hover: hover\) and \(pointer: fine\) \{\s*:root\[data-design-v3\] \.v8h-trend-arrows \{\s*display: inline-flex;/)
    expect(at(':root[data-design-v3] .v8h-trend-arrow')).toMatch(/width: 44px;[^}]*height: 44px;/)
  })
})

describe.each(['light', 'dark'] as const)('v8 Home, %s skin', (skin) => {
  beforeEach(() => {
    window.localStorage.setItem(THEME_KEY, skin)
    resetThemeForTests()
  })

  it('Your Clique: "Your Clique" and its new posts, circles opening catch-up with a ring, the count on the circle and the name under it, Add last; no Today', async () => {
    renderApp(makeApi())
    await loaded()
    await waitFor(() => expect(document.documentElement.getAttribute(DESIGN_V3_ATTRIBUTE)).toBe('on'))
    expect(document.documentElement.getAttribute(THEME_ATTRIBUTE)).toBe(skin === 'dark' ? 'dark' : null)
    expect(screen.queryByRole('heading', { level: 1, name: 'Today' })).toBeNull()
    expect(screen.getByRole('heading', { level: 1, name: 'Home' }).className).toContain('sr-only')
    const card = await screen.findByTestId('clique-card')
    expect(card.dataset.design).toBe('v8')
    expect(within(card).getByRole('heading', { level: 2, name: 'Your Clique' })).toBeTruthy()
    await waitFor(() => expect(within(card).getByTestId('clique-card-summary').textContent).toBe('2 new posts'))
    const tiles = within(card).getAllByTestId('clique-portrait')
    expect(tiles.map((t) => t.getAttribute('href'))).toEqual(expect.arrayContaining(['/app/catch-up/priya', '/app/catch-up/lena', '/app/catch-up/marcus']))
    const priya = tiles.find((t) => t.getAttribute('href') === '/app/catch-up/priya')!
    expect(priya.dataset.unseen).toBe('true')
    expect(within(priya).getByTestId('unseen-badge').textContent).toBe('2')
    expect(priya.textContent).toContain('Priya')
    // v8.2: the picture and the count in the circle, the name under it.
    const disc = priya.querySelector('.v8h-cq-disc')!
    expect(disc.contains(within(priya).getByTestId('unseen-badge'))).toBe(true)
    expect(disc.contains(priya.querySelector('.v8h-cq-n'))).toBe(false)
    expect(!!(disc.compareDocumentPosition(priya.querySelector('.v8h-cq-n')!) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true)
    expect(priya.getAttribute('style') ?? '').toMatch(/--v8h-ring:\s*#/i)
    const strip = within(card).getByTestId('clique-strip')
    const last = strip.lastElementChild!
    expect(within(last as HTMLElement).getByTestId('clique-manage').getAttribute('href')).toBe('/app/clique')
    expect(within(last as HTMLElement).getByTestId('clique-manage').getAttribute('aria-label')).toBe('Add to Clique')
    const r = await axe.run(card, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } })
    expect(r.violations.map((v) => v.id)).toEqual([])
  })

  it('Your Clique folds into the capsule once scrolled under the header (the header lifts); the capsule drops the tiles open in place', async () => {
    renderApp(makeApi())
    await loaded()
    const card = await screen.findByTestId('clique-card')
    const fold = screen.getByTestId('clique-fold')
    const capsule = within(fold).getByTestId('clique-capsule-v8')
    expect(fold.dataset.folded).toBe('false')
    expect(fold.getAttribute('aria-hidden')).toBe('true')
    expect(capsule.tabIndex).toBe(-1)
    // The section's bottom passes under the header.
    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue({ top: -300, bottom: -100, left: 12, right: 378, width: 366, height: 200, x: 12, y: -300, toJSON() {} } as DOMRect)
    await scrollTo(600)
    await waitFor(() => expect(fold.dataset.folded).toBe('true'))
    expect(card.dataset.folded).toBe('true')
    expect(fold.hasAttribute('aria-hidden')).toBe(false)
    expect(capsule.tabIndex).toBe(0)
    expect(capsule.getAttribute('aria-label')).toBe('Your Clique, 2 new posts. Show Clique')
    expect(screen.getByTestId('member-header').dataset.compact).toBe('true')
    // v8.1: closed, the panel is hidden and named by the capsule.
    const panel = within(fold).getByTestId('clique-panel')
    expect(capsule.getAttribute('aria-expanded')).toBe('false')
    expect(capsule.getAttribute('aria-controls')).toBe(panel.id)
    expect(panel.hidden).toBe(true)
    // Tapping the capsule drops the portrait tiles open IN PLACE under it: no jump to the top, the chevron turns up.
    fireEvent.click(capsule)
    expect(window.scrollTo).not.toHaveBeenCalled()
    expect(capsule.getAttribute('aria-expanded')).toBe('true')
    expect(capsule.getAttribute('aria-label')).toBe('Your Clique, 2 new posts. Hide Clique')
    expect(fold.dataset.open).toBe('true')
    expect(panel.hidden).toBe(false)
    expect(within(panel).getAllByTestId('clique-panel-portrait').map((t) => t.getAttribute('href'))).toEqual(expect.arrayContaining(['/app/catch-up/priya', '/app/catch-up/lena', '/app/catch-up/marcus']))
    expect(within(panel).getByTestId('clique-panel-manage').getAttribute('href')).toBe('/app/clique')
    expect(within(within(panel).getAllByTestId('clique-panel-portrait').find((t) => t.getAttribute('href') === '/app/catch-up/priya')!).getByTestId('unseen-badge').textContent).toBe('2')
    const a = await axe.run(fold, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } })
    expect(a.violations.map((v) => v.id)).toEqual([])
    // Tapping again folds it.
    fireEvent.click(capsule)
    expect(capsule.getAttribute('aria-expanded')).toBe('false')
    expect(panel.hidden).toBe(true)
    // Escape folds it and focus goes back to the capsule (from a tile inside the panel).
    fireEvent.click(capsule)
    within(panel).getAllByTestId('clique-panel-portrait')[0].focus()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(capsule.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(capsule)
    // A tap outside folds it.
    fireEvent.click(capsule)
    fireEvent.pointerDown(document.body)
    expect(capsule.getAttribute('aria-expanded')).toBe('false')
    // Scrolling folds it (a finger's jitter does not).
    fireEvent.click(capsule)
    await scrollTo(610)
    expect(capsule.getAttribute('aria-expanded')).toBe('true')
    await scrollTo(700)
    await waitFor(() => expect(capsule.getAttribute('aria-expanded')).toBe('false'))
    // Back at the top: open again, the header settled.
    await scrollTo(0)
    await waitFor(() => expect(fold.dataset.folded).toBe('false'))
    expect(screen.getByTestId('member-header').dataset.compact).toBe('false')
    expect(window.scrollTo).not.toHaveBeenCalled()
  })

  it('Your Clique can be folded at the top by the member (faces stay in the header) and the choice lasts the session', async () => {
    const first = renderApp(makeApi())
    await loaded()
    const card = await screen.findByTestId('clique-card')
    const toggle = await within(card).findByTestId('clique-collapse')
    const row = within(card).getByTestId('clique-row')
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(toggle.getAttribute('aria-controls')).toBe(row.id)
    expect(toggle.getAttribute('aria-label')).toBe('Fold Your Clique')
    expect(row.hidden).toBe(false)
    expect(within(card).queryByTestId('clique-folded-faces')).toBeNull()
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(toggle.getAttribute('aria-label')).toBe('Show Your Clique')
    expect(row.hidden).toBe(true)
    expect(card.dataset.collapsed).toBe('true')
    expect(within(card).getByTestId('clique-folded-faces').children.length).toBe(3)
    // The section still says what is new (shortened on screen, in full for screen readers).
    expect(within(card).getByTestId('clique-card-summary').textContent).toBe('2 new2 new posts')
    expect(within(card).getByTestId('clique-card-summary').querySelector('.sr-only')?.textContent).toBe('2 new posts')
    const r = await axe.run(card, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } })
    expect(r.violations.map((v) => v.id)).toEqual([])
    // Kept for the session: Home again in this tab opens folded.
    first.unmount()
    clearLoadCache()
    renderApp(makeApi())
    await loaded()
    const again = await screen.findByTestId('clique-card')
    await waitFor(() => expect(again.dataset.collapsed).toBe('true'))
    fireEvent.click(within(again).getByTestId('clique-collapse'))
    expect(within(again).getByTestId('clique-row').hidden).toBe(false)
    expect(window.sessionStorage.getItem('splitpost.v8.clique-folded')).toBeNull()
  })

  it('an empty Clique keeps the section with its hint and Add to Clique (no capsule)', async () => {
    renderApp(makeApi({ clique: [] }))
    await loaded()
    const card = await screen.findByTestId('clique-card')
    expect(within(card).getByTestId('clique-hint').textContent).toMatch(/never want to miss/)
    expect(within(card).getByTestId('clique-manage').getAttribute('aria-label')).toBe('Add to Clique')
    expect(within(card).queryByTestId('clique-card-summary')).toBeNull()
    expect(screen.queryByTestId('clique-fold')).toBeNull()
  })

  it('a reaction is a video (Dec 27): with video posts off, no card offers React, and the reactions strip and its list still show', async () => {
    renderApp(makeApi({ videos: false }))
    await loaded()
    await settle()
    await waitFor(() => expect(screen.getAllByTestId('post').every((c) => c.dataset.variant === 'v8')).toBe(true))
    const cards = screen.getAllByTestId('post')
    const photo = cards.find((c) => c.dataset.postId === PHOTO.id)!
    for (const c of cards) await waitFor(() => expect(within(c).getByTestId('post-actions')).toBeTruthy())
    await settle()
    expect(screen.queryByTestId('add-take')).toBeNull()
    expect(screen.queryByTestId('v8-react')).toBeNull()
    // Existing reactions are still there to read.
    const strip = await within(photo).findByTestId('v8-reaction-strip')
    expect(strip.textContent).toContain('reacted')
    expect(within(photo).queryByTestId('v8-reaction-strip-add')).toBeNull()
  })

  it('cards are colour blocks: chip, caption on the colour, the counts pill (Like, Comment, Repost, Save, Share) and the React pill', async () => {
    renderApp(makeApi())
    await loaded()
    await settle()
    await waitFor(() => expect(screen.getAllByTestId('post').every((c) => c.dataset.variant === 'v8')).toBe(true))
    const cards = screen.getAllByTestId('post')
    const photo = cards.find((c) => c.dataset.postId === PHOTO.id)!
    const text = cards.find((c) => c.dataset.postId === TEXT.id)!
    for (const c of [photo, text]) {
      expect(c.dataset.variant).toBe('v8')
      expect(c.dataset.skin).toBe(skin)
      const block = within(c).getByTestId('v8-block')
      expect(block.getAttribute('style') ?? '').toMatch(/--v8-f:\s*#/i)
      expect(within(c).getByTestId('v8-card-chip').getAttribute('href')).toMatch(/^\/app\/u\//)
      const counts = within(c).getByTestId('post-actions')
      // Save and Repost wait for the batched post read, React for the reactions read.
      for (const id of ['like-action', 'comment-toggle', 'repost-action', 'save-action', 'share-action']) expect(await within(counts).findByTestId(id), id).toBeTruthy()
      expect((await within(c).findByTestId('add-take')).textContent).toContain('React')
      expect(block.contains(within(c).getByTestId('post-caption'))).toBe(true)
    }
    // v8.2: a picture post is laid out as its post page in both skins (founder: on Home "the colors are overshadowing
    // the post"): the picture full width and clean first, then the colour block with the author line on the colour
    // (never on the picture), the caption and the counts; the caption links to the post page.
    const block = within(photo).getByTestId('v8-block')
    expect(block.dataset.layout).toBe('dark')
    const cap = within(photo).getByTestId('post-caption')
    const media = within(photo).getByTestId('v8-card-media')
    const chip = within(photo).getByTestId('v8-card-chip')
    expect(chip.dataset.on).toBe('block')
    expect(media.contains(chip)).toBe(false)
    expect(!!(media.compareDocumentPosition(chip) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true)
    expect(!!(chip.compareDocumentPosition(cap) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true)
    expect(!!(media.compareDocumentPosition(cap) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true)
    const capLink = cap.closest('a')!
    expect(capLink.getAttribute('href')).toBe(`/app/post/${PHOTO.id}`)
    // No story, no read-time kicker (and no skin read: Auto, today's colour).
    expect(within(photo).queryByTestId('v8-card-story')).toBeNull()
    // A text post is the light layout in both skins (no picture to fade).
    expect(within(text).getByTestId('v8-block').dataset.layout).toBe('light')
    const r = await axe.run(photo, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } })
    expect(r.violations.map((v) => v.id)).toEqual([])
  })

  it('an original with reactions has the strip: "Lena and 1 other reacted", opening into the list with Add your reaction', async () => {
    renderApp(makeApi())
    await loaded()
    await waitFor(() => expect(screen.getAllByTestId('post').find((c) => c.dataset.postId === PHOTO.id)?.dataset.variant).toBe('v8'))
    const photo = screen.getAllByTestId('post').find((c) => c.dataset.postId === PHOTO.id)!
    const toggle = await within(photo).findByTestId('v8-reaction-strip-toggle')
    await waitFor(() => expect(toggle.textContent).toContain('Lena and 1 other reacted'))
    expect(toggle.textContent).toContain('Same figs, my kitchen')
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(toggle)
    const close = within(photo).getByTestId('v8-reaction-strip-close')
    expect(close.getAttribute('aria-expanded')).toBe('true')
    expect(close.textContent).toContain('2 reactions')
    // v8.1: each row opens its reaction inline (the ordinary card), and closes it.
    const rows = within(photo).getAllByTestId('v8-reaction-row')
    expect(rows.map((r) => r.dataset.postId)).toEqual(['t-1', 't-2'])
    expect(rows.map((r) => r.getAttribute('aria-expanded'))).toEqual(['false', 'false'])
    expect(rows[0].getAttribute('aria-label')).toBe('Read Lena Example’s written reaction: Same figs, my kitchen')
    fireEvent.click(rows[0])
    expect(rows[0].getAttribute('aria-expanded')).toBe('true')
    const inline = document.getElementById(rows[0].getAttribute('aria-controls')!)!
    expect(inline.hidden).toBe(false)
    expect(within(inline).getByTestId('post').dataset.postId).toBe('t-1')
    fireEvent.click(rows[0])
    expect(rows[0].getAttribute('aria-expanded')).toBe('false')
    expect(within(inline).queryByTestId('post')).toBeNull()
    const add = within(photo).getByTestId('v8-reaction-strip-add')
    expect(add.textContent).toContain('Add your reaction')
    expect(within(add).getByTestId('add-take').getAttribute('aria-label')).toBe('React to Priya Example’s photo')
    fireEvent.click(close)
    expect(within(photo).getByTestId('v8-reaction-strip-toggle')).toBeTruthy()
  })

  it('v8.2: no Reactions or Top reactions rail on Home (founder: "looks out of place"; they move to Discover) and their reads are not made; each post keeps its strip', async () => {
    const api = makeApi()
    const reads = vi.fn(async () => [])
    const spied = new Proxy(api as object, { get: (t, k: string) => (k === 'reactionsFeed' || k === 'topReactions' ? reads : (t as Record<string, unknown>)[k]) }) as AppApi
    renderApp(spied)
    await loaded()
    await settle()
    for (const id of ['v8-reactions-rail', 'v8-home-top', 'v8-rail-skeleton']) expect(screen.queryByTestId(id), id).toBeNull()
    expect(reads).not.toHaveBeenCalled()
    // The reactions strip under an original stays on Home.
    const photo = screen.getAllByTestId('post').find((c) => c.dataset.postId === PHOTO.id)!
    expect(await within(photo).findByTestId('v8-reaction-strip')).toBeTruthy()
  })

  const POPULAR = [
    post('pop-1', LENA, 'Sunrise over the harbour, worth the 5am alarm', { authorInMyClique: false, likeCount: 2140, media: { kind: 'photo', width: 1200, height: 1500, description: 'Harbour' } as Post['media'] }),
    post('pop-2', MARCUS, 'Three ingredients, ten minutes: the only pasta you need this week', { authorInMyClique: false, likeCount: 860 }),
    post('pop-mine', ME as typeof PRIYA, 'My own popular post', { authorInMyClique: false, isMine: true }),
    post('pop-3', PRIYA, 'Market day, again', { likeCount: 312 }),
  ]

  // v8.3 (founder, Dec 26: "still not seeing thumbnail for reaction posts"): a take in Trending is the reaction thumbnail.
  const takeOf = (ids: string[]) => (api: AppApi) => {
    ;(api as unknown as Record<string, unknown>).postReactions = async (asked: string[]) =>
      Object.fromEntries(
        asked.map((id) => [
          id,
          {
            takes: 0,
            takeAllowed: true,
            reaction: ids.includes(id) ? { state: 'available', originalCreator: PRIYA, original: { id: 'orig-1', author: PRIYA, body: 'The original', createdAt: ago(9), media: null } } : null,
          } as PostReactionInfo,
        ]),
      )
  }

  it('v8.3 Trending: a take shows the approved reaction thumbnail (both people, "Reacted to"), keeps its card, and is kept when its own picture fails', async () => {
    const TAKE_PHOTO = post('pop-take', LENA, 'Update!!!', { authorInMyClique: false, likeCount: 75, media: { kind: 'photo', width: 1200, height: 1500, description: 'Kitchen' } as Post['media'] })
    const api = makeApi({ switches: { ux13Discover: true } as Partial<Features>, popular: [TAKE_PHOTO, POPULAR[0], POPULAR[1]] })
    takeOf(['pop-take'])(api)
    // No link for the take's own photo (it fails): the card stays, as the reaction thumbnail.
    ;(api as unknown as Record<string, unknown>).photoLinks = async (ids: string[]) => Object.fromEntries(ids.filter((id) => id === 'pop-1').map((id) => [id, { feed: '/harbour.jpg', full: '/harbour.jpg' }]))
    renderApp(api)
    await loaded()
    const list = within(await screen.findByTestId('v8-home-trending')).getByRole('list', { name: 'Trending posts' })
    // The reactions read resolves after the first render: wait for the art itself.
    const art = await within(list).findByTestId('v8-reaction-thumb')
    const card = art.closest('a')!
    expect(card.dataset.testid).toBe('v8-home-trending-card')
    expect(card.dataset.kind).toBe('reaction')
    expect(card.getAttribute('href')).toBe('/app/post/pop-take')
    expect(card.getAttribute('aria-label')).toBe("Trending number 1. Lena Example reacted to Priya Example's post: Update!!!. 75 likes")
    expect(within(card).getByTestId('v8-reaction-ribbon').textContent).toBe('Reacted to Priya')
    expect(within(card).queryByTestId('v8-home-trending-picture')).toBeNull()
    // The creator row, rank and likes, as every card.
    expect(card.querySelector('.v8h-tc-by b')?.textContent).toBe('Lena Example')
    expect(card.querySelector('.v8h-tc-rank')?.textContent).toBe('1')
    expect(card.querySelector('.v8h-tc-likes')?.textContent).toBe('75')
    await settle()
    expect(within(list).getAllByTestId('v8-home-trending-card').map((c) => c.getAttribute('href'))).toEqual(['/app/post/pop-take', '/app/post/pop-1', '/app/post/pop-2'])
    // Ordinary posts are unchanged.
    expect(within(list).getAllByTestId('v8-home-trending-card')[1].dataset.kind).toBe('photo')
    expect(css).toMatch(/\.v8h-tc\[data-kind='reaction'\] \.v8h-tc-media::after \{\s*display: none;/)
  })

  it('v8.3 Trending: a words take is the reaction thumbnail (its words on the front card), never a plain caption card', async () => {
    const WORDS_TAKE = post('pop-cutie', MARCUS, 'Such a cutie', { authorInMyClique: false, likeCount: 40 })
    const api = makeApi({ switches: { ux13Discover: true } as Partial<Features>, popular: [POPULAR[0], WORDS_TAKE, POPULAR[1]] })
    takeOf(['pop-cutie'])(api)
    ;(api as unknown as Record<string, unknown>).photoLinks = async (ids: string[]) => Object.fromEntries(ids.filter((id) => id === 'pop-1').map((id) => [id, { feed: '/harbour.jpg', full: '/harbour.jpg' }]))
    renderApp(api)
    await loaded()
    const list = within(await screen.findByTestId('v8-home-trending')).getByRole('list', { name: 'Trending posts' })
    await waitFor(() => expect(within(list).getAllByTestId('v8-home-trending-card')[1].dataset.kind).toBe('reaction'))
    const card = within(list).getAllByTestId('v8-home-trending-card')[1]
    expect(within(card).getByTestId('v8-reaction-thumb')).toBeTruthy()
    expect(card.querySelector('.v8rt-stack-quote')?.textContent).toBe('“Such a cutie”')
    // No caption in capitals on the colour: the words are only on the thumbnail's front card.
    expect(card.querySelector('.v8h-tc-cap')).toBeNull()
    expect(card.getAttribute('aria-label')).toBe("Trending number 2. Marcus Example reacted to Priya Example's post: Such a cutie. 40 likes")
    // The plain words post next to it is still a words card.
    expect(within(list).getAllByTestId('v8-home-trending-card')[2].dataset.kind).toBe('text')
  })

  it('v8.3 (founder, Dec 27): a recorded video reaction (its video is take clips, no media of its own) shows its first clip, not its words', async () => {
    const RECORDED = post('10000000-0000-4000-8000-0000000000c7', MARCUS, 'Such a cutie', { authorInMyClique: false, likeCount: 40 })
    const api = makeApi({ switches: { ux13Discover: true, takeSequencing: true } as Partial<Features>, popular: [POPULAR[0], RECORDED, POPULAR[1]] })
    takeOf([RECORDED.id])(api)
    ;(api as unknown as Record<string, unknown>).photoLinks = async (ids: string[]) => Object.fromEntries(ids.filter((id) => id === 'pop-1').map((id) => [id, { feed: '/harbour.jpg', full: '/harbour.jpg' }]))
    const takeClipLinks = vi.fn(async (ids: string[]) => Object.fromEntries(ids.filter((id) => id === RECORDED.id).map((id) => [`${id}:1`, { src: '/clip1.mp4', poster: '/clip1.jpg' }])))
    Object.assign(api as unknown as Record<string, unknown>, { takeClipLinks })
    renderApp(api)
    await loaded()
    const list = within(await screen.findByTestId('v8-home-trending')).getByRole('list', { name: 'Trending posts' })
    await waitFor(() => expect(within(list).getAllByTestId('v8-home-trending-card')[1].dataset.kind).toBe('reaction'))
    const card = within(list).getAllByTestId('v8-home-trending-card')[1]
    const pic = await within(card).findByTestId('v8-reaction-picture')
    expect(pic.getAttribute('src')).toBe('/clip1.jpg')
    expect(pic.closest('.v8rt-stack-front')).toBeTruthy()
    expect(within(card).getByTestId('v8-reaction-play')).toBeTruthy()
    expect(card.querySelector('.v8rt-stack-quote')).toBeNull()
    // Its words now sit under the art, as for any reaction with a picture.
    expect(card.querySelector('.v8h-tc-cap')?.textContent).toBe('Such a cutie')
    // One batched clip read for the takes on screen.
    expect(takeClipLinks).toHaveBeenCalledTimes(1)
  })

  it('v8.3 Trending: a video without a poster shows its own frame (muted, inline, never playing), not a closed-up card', async () => {
    const VID = post('pop-vid', MARCUS, 'Morning run', { authorInMyClique: false, likeCount: 30, media: { kind: 'video', width: 720, height: 1280, description: null, durationMs: 12000, poster: false } as unknown as Post['media'] })
    const api = makeApi({ switches: { ux13Discover: true } as Partial<Features>, popular: [VID, POPULAR[1]] })
    ;(api as unknown as Record<string, unknown>).videoLinks = async (ids: string[]) => Object.fromEntries(ids.filter((id) => id === 'pop-vid').map((id) => [id, { src: '/run.mp4', poster: null }]))
    renderApp(api)
    await loaded()
    const list = within(await screen.findByTestId('v8-home-trending')).getByRole('list', { name: 'Trending posts' })
    const frame = (await within(list).findByTestId('v8-home-trending-frame')) as HTMLVideoElement
    expect(frame.tagName).toBe('VIDEO')
    expect(frame.getAttribute('src')).toBe('/run.mp4#t=0.5')
    expect(frame.muted).toBe(true)
    expect(frame.autoplay).toBe(false)
    expect(frame.controls).toBe(false)
    expect(frame.getAttribute('preload')).toBe('metadata')
    expect(frame.hasAttribute('playsinline')).toBe(true)
    expect(frame.getAttribute('aria-hidden')).toBe('true')
    expect(frame.closest('a')!.dataset.kind).toBe('video')
    await settle()
    expect(within(list).getAllByTestId('v8-home-trending-card').map((c) => c.getAttribute('href'))).toEqual(['/app/post/pop-vid', '/app/post/pop-2'])
  })

  it('v8.3 Trending: a landscape picture\'s card shows it whole at 16:9, full width, over a blurred fill, with a compact colour block at the standard height', async () => {
    const LAND = { kind: 'photo', width: 1920, height: 1080, description: 'Bridge' } as Post['media']
    const api = makeApi({ switches: { ux13Discover: true } as Partial<Features>, popular: [POPULAR[0], post('pop-land', MARCUS, 'The bridge at night', { authorInMyClique: false, likeCount: 500, media: LAND })] })
    ;(api as unknown as Record<string, unknown>).photoLinks = async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, { feed: `/${id}.jpg`, full: `/${id}.jpg` }]))
    renderApp(api)
    await loaded()
    const list = within(await screen.findByTestId('v8-home-trending')).getByRole('list', { name: 'Trending posts' })
    const cards = within(list).getAllByTestId('v8-home-trending-card')
    expect(cards.map((c) => c.dataset.shape)).toEqual(['portrait', 'landscape'])
    expect(cards.map((c) => c.closest('li')!.dataset.shape)).toEqual([undefined, 'landscape'])
    // The rules: the wider item, the 16:9 picture and the two-line words; the card's height is the same for every card.
    expect(css).toMatch(/\.v8h-trend-list > li\[data-shape='landscape'\] \{\s*width: min\(440px, calc\(100vw - 40px\)\);/)
    expect(css).toMatch(/\.v8h-tc\[data-shape='landscape'\] \.v8h-tc-media img \{\s*object-fit: contain;/)
    expect(css).toMatch(/\.v8h-tc\[data-shape='landscape'\] \.v8h-tc-body \{\s*flex: none;/)
    // The landscape picture whole, over a blurred copy that fills the rest (decoration only); a portrait card has none.
    // The card draws before its picture link resolves: wait for the fill itself.
    expect((await within(cards[1]).findByTestId('v8-home-trending-fill')).getAttribute('src')).toBe('/pop-land.jpg')
    expect(within(cards[1]).getByTestId('v8-home-trending-picture').getAttribute('src')).toBe('/pop-land.jpg')
    expect(within(cards[0]).queryByTestId('v8-home-trending-fill')).toBeNull()
    expect(css).not.toMatch(/\.v8h-tc\[data-shape='landscape'\] \{[^}]*height/)
  })

  it('v8.3 (founder, Dec 27: "a line in the post ... before the blurry part"): a Trending card has no seam: the picture feathers into its blurred copy and the soft edge melts into the colour', async () => {
    const LAND = { kind: 'photo', width: 1920, height: 1080, description: 'Bridge' } as Post['media']
    const api = makeApi({ switches: { ux13Discover: true } as Partial<Features>, popular: [POPULAR[0], post('pop-land', MARCUS, 'The bridge at night', { authorInMyClique: false, likeCount: 500, media: LAND })] })
    ;(api as unknown as Record<string, unknown>).photoLinks = async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, { feed: `/${id}.jpg`, full: `/${id}.jpg` }]))
    renderApp(api)
    await loaded()
    const list = within(await screen.findByTestId('v8-home-trending')).getByRole('list', { name: 'Trending posts' })
    const cards = within(list).getAllByTestId('v8-home-trending-card')
    // The landscape picture's box is the picture's own shape (its feathered edges are the picture's edges); a portrait
    // picture is unchanged.
    await within(cards[1]).findByTestId('v8-home-trending-fill')
    const pic = within(cards[1]).getByTestId('v8-home-trending-picture')
    expect(pic.classList.contains('v8h-tc-pic')).toBe(true)
    expect(Number(pic.style.getPropertyValue('--v8h-tc-ratio'))).toBeCloseTo(1920 / 1080, 5)
    const portrait = await within(cards[0]).findByTestId('v8-home-trending-picture')
    expect(portrait.classList.contains('v8h-tc-pic')).toBe(false)
    // The rules: the clean picture feathered top and bottom into the blur (no hard light-to-dark line)...
    const rule = (sel: string) => {
      const at = css.indexOf(`${sel} {`)
      expect(at, sel).toBeGreaterThan(-1)
      return css.slice(at, css.indexOf('}', at))
    }
    const feather = rule(":root[data-design-v3] .v8h-tc[data-shape='landscape'] .v8h-tc-media img.v8h-tc-pic")
    expect(feather).toMatch(/aspect-ratio: var\(--v8h-tc-ratio, 16 \/ 9\);/)
    expect(feather).toMatch(/object-fit: cover;/)
    expect(feather).toMatch(/-webkit-mask-image: linear-gradient\(180deg, transparent, #000 18px, #000 calc\(100% - 18px\), transparent\);/)
    expect(feather).toMatch(/\bmask-image: linear-gradient\(180deg, transparent, #000 18px, #000 calc\(100% - 18px\), transparent\);/)
    // ...the darker ground behind the picture ends in the card's colour under the soft edge (no dark hairline at a
    // fractional pixel), and the soft edge is above the picture and reaches the picture area's foot.
    expect(rule(':root[data-design-v3] .v8h-tc-media')).toMatch(/background: linear-gradient\(180deg, color-mix\(in srgb, var\(--v8-f\) 80%, #000\) calc\(100% - 28px\), var\(--v8-f\)\);/)
    const edge = rule(':root[data-design-v3] .v8h-tc-media::after')
    expect(edge).toMatch(/z-index: 1;/)
    expect(edge).toMatch(/inset: auto 0 0;/)
    expect(edge).toMatch(/background: linear-gradient\(180deg, transparent, var\(--v8-f\)\);/)
    // No border or outline between the picture and the colour block.
    expect(rule(':root[data-design-v3] .v8h-tc-body')).not.toMatch(/border|box-shadow/)
    // Dec 28 (the line still showed on a Samsung S24): no layer edge at a fractional pixel. The picture is centred by
    // auto margins, not shifted; the blurred copy is larger than the area, not scaled; and the colour block covers the
    // picture area's foot by 2px in solid card colour, above it.
    expect(feather).toMatch(/inset: 0;/)
    expect(feather).toMatch(/margin: auto 0;/)
    expect(feather).not.toMatch(/transform/)
    const fill = rule(":root[data-design-v3] .v8h-tc[data-shape='landscape'] .v8h-tc-media img.v8h-tc-fill")
    expect(fill).toMatch(/inset: -60px;/)
    expect(fill).toMatch(/width: calc\(100% \+ 120px\);/)
    expect(fill).toMatch(/height: calc\(100% \+ 120px\);/)
    expect(fill).not.toMatch(/transform/)
    const cover = rule(':root[data-design-v3] .v8h-tc-media + .v8h-tc-body')
    expect(cover).toMatch(/position: relative;/)
    expect(cover).toMatch(/z-index: 2;/)
    expect(cover).toMatch(/margin-top: -2px;/)
    expect(cover).toMatch(/background: var\(--v8-f\);/)
  })

  it('v8.3 Trending: a video whose record has no size learns its shape from its frame, so a landscape one gets the landscape card', async () => {
    const REC = post('pop-rec', MARCUS, 'Screen recording', { authorInMyClique: false, likeCount: 40, media: { kind: 'video', width: 0, height: 0, description: null, durationMs: 126000, poster: false } as unknown as Post['media'] })
    const api = makeApi({ switches: { ux13Discover: true } as Partial<Features>, popular: [REC, POPULAR[1]] })
    ;(api as unknown as Record<string, unknown>).videoLinks = async (ids: string[]) => Object.fromEntries(ids.filter((id) => id === 'pop-rec').map((id) => [id, { src: '/rec.mp4', poster: null }]))
    renderApp(api)
    await loaded()
    const list = within(await screen.findByTestId('v8-home-trending')).getByRole('list', { name: 'Trending posts' })
    const frame = (await within(list).findByTestId('v8-home-trending-frame')) as HTMLVideoElement
    const card = frame.closest('a') as HTMLElement
    expect(card.dataset.shape).toBeUndefined()
    expect(card.closest('li')!.dataset.shape).toBeUndefined()
    Object.defineProperty(frame, 'videoWidth', { value: 1920, configurable: true })
    Object.defineProperty(frame, 'videoHeight', { value: 1080, configurable: true })
    fireEvent.loadedMetadata(frame)
    await waitFor(() => expect(card.dataset.shape).toBe('landscape'))
    expect(card.closest('li')!.dataset.shape).toBe('landscape')
  })

  it('v8.2 Trending: a swipeable list of large cards after the second card (Discover’s Popular read), each opening its post, never counted as a view', async () => {
    const api = makeApi({ switches: { ux13Discover: true } as Partial<Features>, popular: POPULAR })
    ;(api as unknown as Record<string, unknown>).photoLinks = async (ids: string[]) => Object.fromEntries(ids.filter((id) => id === 'pop-1').map((id) => [id, { feed: '/harbour.jpg', full: '/harbour.jpg' }]))
    renderApp(api)
    await loaded()
    const trend = await screen.findByTestId('v8-home-trending')
    expect(within(trend).getByRole('heading', { level: 2, name: 'Trending' })).toBeTruthy()
    const list = within(trend).getByRole('list', { name: 'Trending posts' })
    const cards = within(list).getAllByTestId('v8-home-trending-card')
    // Popular's order, without the member's own post.
    expect(cards.map((c) => c.getAttribute('href'))).toEqual(['/app/post/pop-1', '/app/post/pop-2', '/app/post/pop-3'])
    expect(cards[0].getAttribute('aria-label')).toBe('Trending number 1. Photo by Lena Example: Sunrise over the harbour, worth the 5am alarm')
    expect(cards[1].dataset.kind).toBe('text')
    // The card draws before its picture link resolves: wait for the picture itself.
    expect((await within(cards[0]).findByTestId('v8-home-trending-picture')).getAttribute('src')).toBe('/harbour.jpg')
    expect(cards[0].getAttribute('style') ?? '').toMatch(/--v8-f:\s*#/i)
    // Previous and Next for a desktop pointer, naming the list they move; Previous is off at the start.
    const prev = within(trend).getByTestId('v8-home-trending-prev')
    const next = within(trend).getByTestId('v8-home-trending-next')
    expect(prev.getAttribute('aria-label')).toBe('Previous trending posts')
    expect(next.getAttribute('aria-label')).toBe('Next trending posts')
    expect(prev.getAttribute('aria-controls')).toBe(list.id)
    expect((prev as HTMLButtonElement).disabled).toBe(true)
    // In the slot the Top reactions rail had: after the second card.
    const feed = screen.getByTestId('home-feed')
    const order = [...feed.querySelectorAll('[data-testid="post"], [data-testid="v8-home-trending"]')].filter((n) => !n.closest('[data-testid="v8-reaction-strip"]')).map((n) => n.getAttribute('data-testid'))
    expect(order.slice(0, 3)).toEqual(['post', 'post', 'v8-home-trending'])
    // A thumbnail, as Discover's tiles: nothing in the carousel is ever watched for a view (the feed's cards are).
    expect([...observed].some((el) => el.getAttribute('data-testid') === 'post')).toBe(true)
    expect([...observed].some((el) => trend.contains(el))).toBe(false)
    expect((api.ux13Topics!.popularPosts as ReturnType<typeof vi.fn>).mock.calls[0]).toEqual([null, 50])
    const r = await axe.run(trend, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } })
    expect(r.violations.map((v) => v.id)).toEqual([])
  })

  it.each([
    ['fewer than two posts', { popular: [POPULAR[0], POPULAR[2]] }],
    ['the read fails', { popular: 'throws' as const }],
    ['the read is missing', {}],
    ['Discover is off', { popular: POPULAR, off: true }],
  ])('v8.2 Trending is hidden when %s, and Home is unchanged', async (_what, o: { popular?: Post[] | 'throws'; off?: boolean }) => {
    renderApp(makeApi({ switches: { ux13Discover: !o.off } as Partial<Features>, popular: o.popular }))
    await loaded()
    await settle()
    expect(screen.queryByTestId('v8-home-trending')).toBeNull()
    expect(screen.getAllByTestId('post').filter((p) => !p.closest('[data-testid="v8-reaction-strip"]')).length).toBe(2)
  })
  it('loading: the feed and Your Clique show their v8 loading shapes', async () => {
    const api = makeApi()
    const never = new Promise<never>(() => {})
    ;(api as unknown as Record<string, unknown>).homeFeed = async () => never
    ;(api as unknown as Record<string, unknown>).relationships = async () => never
    const wrapped = new Proxy(api as object, {
      get: (t, k: string) => (k === 'homeFeed' || k === 'feed' || k === 'relationships' ? async () => never : (t as Record<string, unknown>)[k]),
    }) as AppApi
    renderApp(wrapped)
    const feed = await screen.findByTestId('v8-feed-skeleton')
    expect(feed.getAttribute('role')).toBe('status')
    expect(feed.getAttribute('aria-label')).toBe('Loading your feed…')
    expect(screen.queryByTestId('skeleton-card')).toBeNull()
    const clique = await screen.findByTestId('v8-clique-skeleton')
    expect(clique.getAttribute('aria-label')).toBe('Loading your Clique')
  })
})

describe('v8.1 consolidated reactions: the fold (pure)', () => {
  const R = (id: string, original: Post | null, state: 'available' | 'removed' = 'available'): [string, PostReactionInfo] => [
    id,
    { takes: 0, takeAllowed: false, reaction: original ? { state, originalCreator: original.author, original: { id: original.id, author: original.author, body: original.body, createdAt: original.createdAt, media: original.media ?? null } } : null },
  ]
  it('folds a live reaction into an original of the same feed that has its strip on screen, in feed order; nothing else', () => {
    const r1 = post('r-1', LENA, 'one')
    const r2 = post('r-2', MARCUS, 'two')
    const rx = post('r-x', LENA, 'elsewhere')
    const gone = post('r-g', LENA, 'removed original')
    const OUT = post('out', MARCUS, 'not in the feed')
    const info = new Map<string, PostReactionInfo | null>([R('r-1', PHOTO), R('r-2', PHOTO), R('r-x', OUT), R('r-g', PHOTO, 'removed'), [PHOTO.id, { takes: 2, takeAllowed: true, reaction: null }]])
    const feed = [r1, r2, rx, gone, PHOTO]
    const d = foldReactions(feed, info, new Set([PHOTO.id]))
    expect([...d.folded.entries()]).toEqual([['r-1', PHOTO.id], ['r-2', PHOTO.id]])
    expect(d.into.get(PHOTO.id)?.map((p) => p.id)).toEqual(['r-1', 'r-2'])
    // No strip on screen for the original (no counted reactions, a styled post, folded itself): nothing folds.
    expect(foldReactions(feed, info, new Set()).folded.size).toBe(0)
    // The original not loaded (yet): the reaction stays a card.
    expect(foldReactions([r1, r2], info, new Set([PHOTO.id])).folded.size).toBe(0)
    // Unknown reactions info (not read yet, or reactions off): nothing folds.
    expect(foldReactions(feed, new Map(), new Set([PHOTO.id])).folded.size).toBe(0)
  })
  it('the strip lists folded reactions first, each once; inserts land after the same number of visible cards', () => {
    const a = post('a', LENA, '')
    const b = post('b', MARCUS, '')
    const c = post('c', PRIYA, '')
    expect(strippedList([b], [a, b, c]).map((p) => p.id)).toEqual(['b', 'a', 'c'])
    expect(visibleIndex([a, b, c], 2, new Set())).toBe(2)
    expect(visibleIndex([a, b, c], 2, new Set(['a']))).toBe(3)
    expect(visibleIndex([a, b, c], 1, new Set(['a']))).toBe(2)
    expect(visibleIndex([a], 2, new Set())).toBe(1)
  })
})

describe.each(['light', 'dark'] as const)('v8.1 Home, %s skin: reaction posts in colour and consolidated under their original', (skin) => {
  const OUT = post('p-out', MARCUS, 'Treadmill desk, day one', { media: { kind: 'video', width: 720, height: 1280, description: null, durationMs: 24000, poster: false } as Post['media'] })
  const R1 = post('r-1', LENA, 'Same figs, my kitchen', { media: { kind: 'photo', width: 1200, height: 1500, description: 'Figs' } as Post['media'] })
  const R2 = post('r-2', MARCUS, 'Pesto, every spring')
  const RX = post('r-x', LENA, 'Oghale reacted to this one')
  const asOriginal = (p: Post) => ({ id: p.id, author: p.author, body: p.body, createdAt: p.createdAt, media: p.media ?? null })
  const observed: string[] = []
  class RecordingIO {
    observe(el: Element) {
      const id = (el as HTMLElement).dataset?.postId
      if (id) observed.push(id)
    }
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return []
    }
  }
  beforeEach(() => {
    window.localStorage.setItem(THEME_KEY, skin)
    resetThemeForTests()
    observed.length = 0
    vi.stubGlobal('IntersectionObserver', RecordingIO)
  })
  function consolidatedApi() {
    const api = makeApi({ switches: { reactionIdentity: true } })
    const takesRead = vi.fn(async () => [] as Post[])
    const views = vi.fn(async () => undefined)
    const over: Record<string, unknown> = {
      homeFeed: async (before?: unknown) => (before ? [] : [R1, R2, RX, PHOTO, TEXT]),
      feed: async (before?: unknown) => (before ? [] : [R1, R2, RX, PHOTO, TEXT]),
      post: async (id: string) => [R1, R2, RX, PHOTO, TEXT, OUT].find((p) => p.id === id) ?? null,
      postReactions: async (ids: string[]) =>
        Object.fromEntries(
          ids.map((id) => [
            id,
            {
              takes: id === PHOTO.id ? 2 : 0,
              takeAllowed: id === PHOTO.id,
              reaction: id === R1.id || id === R2.id ? { state: 'available', originalCreator: PRIYA, original: asOriginal(PHOTO) } : id === RX.id ? { state: 'available', originalCreator: MARCUS, original: asOriginal(OUT) } : null,
            } satisfies PostReactionInfo,
          ]),
        ),
      postTakes: takesRead,
      markViewed: views,
      videoLinks: async () => ({}),
      takeSegments: async () => ({}),
      takeClipLinks: async () => ({}),
    }
    const wrapped = new Proxy(api as object, { get: (t, k: string) => (k in over ? over[k] : (t as Record<string, unknown>)[k]) }) as AppApi
    return { api: wrapped, takesRead, views }
  }
  const feedCards = () => [...screen.getByTestId('home-feed').querySelectorAll<HTMLElement>('[data-testid="post"]')].filter((a) => !a.closest('[data-testid="v8-reaction-strip"]') && !a.closest('[hidden]'))

  it('a reaction whose original is in the feed folds into its strip (nothing duplicated); one whose original is not stays, as a colour block', async () => {
    const { api } = consolidatedApi()
    renderApp(api)
    await loaded()
    await waitFor(() => expect(feedCards().map((a) => a.dataset.postId)).toEqual([RX.id, PHOTO.id, TEXT.id]), { timeout: 4000 })
    // Folded away: not in the feed, not mounted, so never observed for a view.
    for (const id of [R1.id, R2.id]) {
      const gate = document.querySelector<HTMLElement>(`[data-fold-id="${id}"]`)!
      expect(gate.hidden).toBe(true)
      expect(gate.querySelector('[data-testid="post"]')).toBeNull()
    }
    await settle()
    expect(observed.filter((id) => id === R1.id || id === R2.id)).toEqual([])
    // The reaction to an original outside the feed: its own card, in colour, its reaction view and controls kept.
    const rx = feedCards().find((a) => a.dataset.postId === RX.id)!
    expect(rx.dataset.variant).toBe('reaction')
    expect(rx.dataset.v8).toBe('home')
    const block = within(rx).getByTestId('v8-block')
    expect(block.getAttribute('style') ?? '').toMatch(/--v8-f:\s*#/i)
    expect(block.getAttribute('aria-label')).toBe('Reaction by Lena Example')
    const header = await within(block).findByTestId('reaction-attribution-header')
    expect(header.getAttribute('aria-label')).toBe('Lena Example reacted to Marcus Example’s video')
    const counts = within(block).getByTestId('post-actions')
    for (const id of ['like-action', 'comment-toggle', 'share-action']) expect(within(counts).getByTestId(id), id).toBeTruthy()
    expect(within(rx).getByTestId('v8-reaction-view').closest('.v8-block')).toBe(block)
    const r = await axe.run(rx, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } })
    expect(r.violations.map((v) => v.id)).toEqual([])
    // The original once, with its strip holding both reactions from the feed.
    const photo = feedCards().find((a) => a.dataset.postId === PHOTO.id)!
    const strip = await within(photo).findByTestId('v8-reaction-strip', {}, { timeout: 4000 })
    await waitFor(() => expect(strip.dataset.folded).toBe('2'), { timeout: 4000 })
    expect(strip.dataset.folded).toBe('2')
    expect(within(strip).getByTestId('v8-reaction-strip-toggle').textContent).toContain('Lena and 1 other reacted')
  })

  it('opening the strip lists the folded reactions; a row opens its reaction inline (then, and only then, observed for a view)', async () => {
    const { api, views } = consolidatedApi()
    renderApp(api)
    await loaded()
    await waitFor(() => expect(feedCards().map((a) => a.dataset.postId)).toEqual([RX.id, PHOTO.id, TEXT.id]), { timeout: 4000 })
    // The card is re-rendered once the switches and reads settle (classic, then the v8 card): hold the v8 one, not a stale node.
    await waitFor(() => expect(feedCards().find((a) => a.dataset.postId === PHOTO.id)?.dataset.variant).toBe('v8'), { timeout: 4000 })
    const photo = feedCards().find((a) => a.dataset.postId === PHOTO.id)!
    fireEvent.click(await within(photo).findByTestId('v8-reaction-strip-toggle', {}, { timeout: 4000 }))
    const rows = within(photo).getAllByTestId('v8-reaction-row')
    expect(rows.map((r) => r.dataset.postId)).toEqual([R1.id, R2.id])
    expect(rows[0].getAttribute('aria-label')).toBe('See Lena Example’s photo reaction: Same figs, my kitchen')
    expect(observed.includes(R1.id)).toBe(false)
    fireEvent.click(rows[0])
    const inline = document.getElementById(rows[0].getAttribute('aria-controls')!)!
    const card = await within(inline).findByTestId('post')
    expect(card.dataset.postId).toBe(R1.id)
    // The ordinary card, opened inline on the strip's colour: its reaction view, attribution and controls.
    await waitFor(() => expect(within(inline).getByTestId('post').dataset.inline).toBe('true'))
    expect(within(inline).getByTestId('post').dataset.variant).toBe('reaction')
    await waitFor(() => expect(within(inline).getByTestId('reaction-attribution-header').getAttribute('aria-label')).toBe('Lena Example reacted to Priya Example’s photo'))
    expect(within(inline).getByTestId('like-action')).toBeTruthy()
    expect(within(inline).queryByTestId('v8-block')).toBeNull()
    // Observed by the same view tracker as any card, now that the member opened it; nothing is reported just for that.
    await waitFor(() => expect(observed.includes(R1.id)).toBe(true))
    expect(observed.includes(R2.id)).toBe(false)
    expect(views).not.toHaveBeenCalled()
    // A capsule opens its reaction inline too.
    const caps = within(photo).getAllByTestId('v8-capsule')
    expect(caps[1].getAttribute('aria-label')).toBe('Read Marcus Example’s written reaction here')
    fireEvent.click(caps[1])
    expect(rows[1].getAttribute('aria-expanded')).toBe('true')
    expect(rows[0].getAttribute('aria-expanded')).toBe('false')
    // Closing the strip closes it.
    fireEvent.click(within(photo).getByTestId('v8-reaction-strip-close'))
    expect(within(photo).queryAllByTestId('v8-reaction-inline').length).toBe(0)
  })
})

describe.each(['light', 'dark'] as const)('v8.1 post skins and stories on Home, %s skin', (skin) => {
  beforeEach(() => {
    window.localStorage.setItem(THEME_KEY, skin)
    resetThemeForTests()
  })
  afterEach(() => {
    window.localStorage.clear()
    resetThemeForTests()
    clearLoadCache()
    clearSessionCaches()
  })

  it("a creator's skin colours the card (the picture fades into it), and a story adds the read time to the caption's link", async () => {
    const story = Array(700).fill('word').join(' ')
    renderApp(makeApi({ extras: { [PHOTO.id]: { skin: 'berry', story }, [TEXT.id]: { skin: 'midnight', story: null } } }))
    await loaded()
    const card = (id: string) => screen.getAllByTestId('post').find((c) => c.dataset.postId === id)!
    const { POST_SKINS } = await import('../postSkins')
    await waitFor(() => expect(within(card(PHOTO.id)).getByTestId('v8-block').getAttribute('style')).toContain(`--v8-f: ${POST_SKINS.berry[skin].field}`))
    expect(within(card(TEXT.id)).getByTestId('v8-block').getAttribute('style')).toContain(`--v8-f: ${POST_SKINS.midnight[skin].field}`)
    const kicker = within(card(PHOTO.id)).getByTestId('v8-card-story')
    expect(kicker.textContent).toBe('Story · 3 min read')
    expect(kicker.closest('a')?.getAttribute('href')).toBe(`/app/post/${PHOTO.id}`)
    expect(within(card(TEXT.id)).queryByTestId('v8-card-story')).toBeNull()
  })

  it('without the read (before 20270131600000) every card is Auto with no story', async () => {
    renderApp(makeApi())
    await loaded()
    await settle()
    const photo = screen.getAllByTestId('post').find((c) => c.dataset.postId === PHOTO.id)!
    expect(within(photo).queryByTestId('v8-card-story')).toBeNull()
    expect(within(photo).getByTestId('v8-block').dataset.layout).toBe('dark')
  })
})

// v8.2: the Reactions and Top reactions rails left Home (founder: "looks out of place"); the Discover workstream places
// them. Until then their own behaviour stays covered here, rendered on their own.
function renderRails(api: AppApi) {
  return render(
    <AuthProvider client={auth}>
      <MemoryRouter>
        <AppApiProvider api={api}>
          <V8ReactionsRail />
          <V8TopReactionsRail />
        </AppApiProvider>
      </MemoryRouter>
    </AuthProvider>,
  )
}

describe('the reactions rails on their own (no longer on Home)', () => {
  it('the Reactions rail and Top reactions: titled, capsules and ranked cards, See all to Top reactions; no 50/50 without its switches', async () => {
    renderRails(makeApi())
    const rail = await screen.findByTestId('v8-reactions-rail')
    expect(within(rail).getByRole('heading', { level: 2, name: 'Reactions' })).toBeTruthy()
    expect(within(rail).getByText('From your Clique and the people you follow')).toBeTruthy()
    expect(within(rail).getByTestId('v8-reactions-see-all').getAttribute('href')).toBe('/app/top-reactions')
    expect(within(within(rail).getByTestId('v8-reactions-list')).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/app/post/t-1', '/app/post/t-2'])
    const top = await screen.findByTestId('v8-home-top')
    expect(within(top).getByRole('heading', { level: 2, name: 'Top reactions' })).toBeTruthy()
    expect(within(top).getByTestId('v8-home-top-see-all').getAttribute('href')).toBe('/app/top-reactions')
    const cards = within(top).getAllByTestId('v8-home-top-card')
    expect(cards).toHaveLength(2)
    expect(cards[0].textContent).toContain('1')
    expect(cards[0].textContent).toContain('3.4k')
    expect(within(top).queryByTestId('v8-home-top-fifty')).toBeNull()
    expect(top.textContent).not.toMatch(/50\/50|points/i)
  })

  it('the 50/50 chip on a Top reaction only with live_points and reaction_identity on (today’s wording)', async () => {
    renderRails(makeApi({ switches: { livePoints: true, reactionIdentity: true } }))
    const top = await screen.findByTestId('v8-home-top')
    await waitFor(() => expect(within(top).getAllByTestId('v8-home-top-fifty')[0].textContent).toBe('50/50'))
  })

  it.each(['missing', 'empty', 'null', 'throws'] as const)('reads %s: neither rail shows and nothing breaks', async (reads) => {
    renderRails(makeApi({ reads }))
    await settle()
    await settle()
    expect(screen.queryByTestId('v8-reactions-rail')).toBeNull()
    expect(screen.queryByTestId('v8-home-top')).toBeNull()
    expect(screen.queryByTestId('v8-rail-skeleton')).toBeNull()
  })

  it('loading: named loading shapes while their reads are on the way', async () => {
    renderRails(makeApi({ reads: 'pending' }))
    const shapes = await screen.findAllByTestId('v8-rail-skeleton')
    expect(shapes.map((s) => s.getAttribute('aria-label')).sort()).toEqual(['Loading reactions', 'Loading top reactions'])
    for (const s of shapes) expect(s.getAttribute('role')).toBe('status')
  })
})

describe('v8.2 Trending (pure)', () => {
  it('keeps Popular’s order, leaves out the member’s own posts and broken pictures, at most eight', () => {
    const mk = (n: number, author = PRIYA, media = false) => post(`x-${n}`, author, `p${n}`, media ? { media: { kind: 'photo', width: 1, height: 1 } as Post['media'] } : {})
    const list = [mk(1), mk(2, ME as typeof PRIYA), mk(3, LENA, true), mk(4, LENA, true), ...Array.from({ length: 10 }, (_, i) => mk(10 + i))]
    const got = trendingPosts(list, ME.id, (id) => id === 'x-3')
    expect(got.map((p) => p.id).slice(0, 3)).toEqual(['x-1', 'x-4', 'x-10'])
    expect(got).toHaveLength(TRENDING_MAX)
    expect(trendingPosts(null, ME.id, () => false)).toEqual([])
    // v8.3: a take is kept even when its own picture failed (its card is the reaction thumbnail).
    expect(trendingPosts(list, ME.id, (id) => id === 'x-3', (id) => id === 'x-3').map((p) => p.id).slice(0, 3)).toEqual(['x-1', 'x-3', 'x-4'])
  })
})

describe('design_v3 off: Home exactly as before', () => {
  it('no v8 Clique, rails, strips, colour blocks or loading shapes; the reactions reads are never made', async () => {
    const api = makeApi({ switches: { designV2: false, designV3: false } })
    const reads = vi.fn(async () => [])
    ;(api as unknown as Record<string, unknown>).reactionsFeed = reads
    const spied = new Proxy(api as object, { get: (t, k: string) => (k === 'reactionsFeed' || k === 'topReactions' ? reads : (t as Record<string, unknown>)[k]) }) as AppApi
    renderApp(spied)
    await loaded()
    await settle()
    expect(document.documentElement.hasAttribute(DESIGN_V3_ATTRIBUTE)).toBe(false)
    for (const id of ['clique-fold', 'clique-capsule-v8', 'v8-reactions-rail', 'v8-home-top', 'v8-home-trending', 'v8-reaction-strip', 'v8-block', 'v8-feed-skeleton', 'v8-clique-skeleton', 'v8-rail-skeleton'])
      expect(screen.queryByTestId(id), id).toBeNull()
    expect(screen.getAllByTestId('post').every((p) => p.dataset.variant !== 'v8')).toBe(true)
    expect(document.querySelector('[class*="v8h-"]')).toBeNull()
    expect(reads).not.toHaveBeenCalled()
  })
})

// v8.3 (founder, Dec 27: "colors change from home to clicking on the post"): one post, one colour, on its Home card, its
// Trending card and its own page. Each place used to colour it on its own (its own palette slot; the post page never
// sampled a video), so a poster-less video was blue on Home, orange on its page and green in Trending.
describe.each(['light', 'dark'] as const)('v8.3 one post, one colour (Home card, Trending, post page), %s skin', (skin) => {
  beforeEach(() => {
    window.localStorage.setItem(THEME_KEY, skin)
    resetThemeForTests()
  })
  const fieldOf = (el: Element | null | undefined) => /--v8-f:\s*(#[0-9a-f]{6})/i.exec(el?.getAttribute('style') ?? '')?.[1]?.toUpperCase()
  const showAll = async (P: Post, popular: Post[], extra: Record<string, unknown> = {}, feed: Post[] = [P, TEXT]) => {
    const api = makeApi({ switches: { ux13Discover: true, videoPosts: true, videoPlayback: true } as Partial<Features>, popular })
    Object.assign(api as unknown as Record<string, unknown>, {
      homeFeed: async (before?: unknown) => (before ? [] : feed),
      feed: async (before?: unknown) => (before ? [] : feed),
      post: async (id: string) => (id === P.id ? P : null),
      comments: async () => [],
      postTakes: async () => [],
      ...extra,
    })
    renderApp(api)
    await loaded()
    const home = screen.getAllByTestId('post').find((c) => c.dataset.postId === P.id)!
    const list = within(await screen.findByTestId('v8-home-trending')).getByRole('list', { name: 'Trending posts' })
    const trend = within(list).getAllByTestId('v8-home-trending-card').find((c) => c.dataset.postId === P.id)!
    return { home, trend }
  }

  it('a video without a poster: the same colour on Home, in Trending (another place in its list) and on its page', async () => {
    const VID = post('same-vid', PRIYA, 'Morning run by the river', { media: { kind: 'video', width: 1920, height: 1080, description: null, durationMs: 12000, poster: false } as unknown as Post['media'] })
    const { home, trend } = await showAll(VID, [POP_A, POP_B, VID], { videoLinks: async (ids: string[]) => Object.fromEntries(ids.filter((id) => id === VID.id).map((id) => [id, { src: '/run.mp4', poster: null }])) })
    await waitFor(() => expect(fieldOf(within(home).getByTestId('v8-block'))).toBeTruthy())
    await settle()
    const colour = fieldOf(within(home).getByTestId('v8-block'))
    // Home's first card and Trending's third card used to take different palette slots.
    expect(fieldOf(trend)).toBe(colour)
    fireEvent.click(trend)
    const page = await screen.findByTestId('v8-post-hero')
    await settle()
    expect(fieldOf(page.closest('[data-variant="v8-detail"]'))).toBe(colour)
  })

  it('a photo: sampled once from its feed picture; the same colour on Home, in Trending and on its page', async () => {
    const { setPixelReaderForTests } = await import('../v8Colour')
    // Two strong colours: Home's neighbour rule may pick the second, and that pick is kept everywhere after.
    setPixelReaderForTests(async () => {
      const px = new Uint8ClampedArray(90 * 60 * 4)
      for (let i = 0; i < 90 * 60; i++) px.set(i < 3000 ? [30, 90, 220, 255] : [230, 40, 60, 255], i * 4)
      return px
    })
    const PIC = post('same-pic', PRIYA, 'Poster for the premiere', { media: { kind: 'photo', width: 1920, height: 1080, description: 'Poster' } as Post['media'] })
    // Second on Home, after a blue words card: Home's neighbour rule takes the picture's red; Trending and the post page
    // used to take its blue.
    const { home, trend } = await showAll(PIC, [POP_B, PIC], { photoLinks: async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, { feed: `/${id}.jpg`, full: `/${id}.jpg` }])) }, [BLUE_WORDS, PIC])
    // The sample is in: the card has left its palette colour for one of the picture's.
    const { V8_LIGHT_BLOCKS, V8_DARK_BLOCKS } = await import('../v8Colour')
    const palette = [...V8_LIGHT_BLOCKS, ...V8_DARK_BLOCKS].map((f) => f.field)
    await waitFor(() => expect(palette).not.toContain(fieldOf(within(home).getByTestId('v8-block'))))
    await settle()
    const colour = fieldOf(within(home).getByTestId('v8-block'))
    expect(fieldOf(trend)).toBe(colour)
    // v8.3 (founder, Dec 27: "keep the size the same"): the landscape picture's frame on the card, kept on its page.
    const cardRatio = within(home).getByTestId('v8-card-media').style.getPropertyValue('--v8h-ratio')
    expect(Number(cardRatio)).toBeCloseTo(1920 / 1080, 5)
    fireEvent.click(trend)
    const page = await screen.findByTestId('v8-post-hero')
    await settle()
    expect(fieldOf(page.closest('[data-variant="v8-detail"]'))).toBe(colour)
    expect(page.style.getPropertyValue('--v8o-ratio')).toBe(cardRatio)
    setPixelReaderForTests(null)
  })
})
const BLUE_WORDS = post('blue-words', MARCUS, 'Wild garlic season')
const POP_A = post('pop-a', LENA, 'Sunrise over the harbour', { authorInMyClique: false, likeCount: 2140 })
const POP_B = post('pop-b', MARCUS, 'Three ingredients, ten minutes', { authorInMyClique: false, likeCount: 860 })
