// @vitest-environment jsdom
// Home (design_v3), against the real members area in both skins: Your Clique (circles opening catch-up, the fold into the
// capsule on scroll and back), the white cards (author, picture, reactor faces, one row of actions, caption) with Repost
// and Save in More, reaction posts as a corner frame and their fold, no Trending or reactions rail (the rails are covered
// on their own), Home's loading states, and design_v3 off exactly as before (none of it).
import { DEFAULT_POST_LOOK, POST_LOOK_KEY, postLook } from './postLook'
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
import { V8ReactionsRail, V8TopReactionsRail, facesLine, strippedList } from './HomeReactions'
import { foldReactions } from './homeFold'
import { personColour } from './person'
import { contrastRatio } from '../v8Colour'
import { resetBrokenMedia } from '../mosaicGrid'
import { clock, compactCount } from './homeShared'

const readCss = (file: string) => readFileSync(join(__dirname, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const css = readCss('home.css')
const feedCss = readCss('feed.css')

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

type Opts = { switches?: Partial<Features>; reads?: 'ok' | 'missing' | 'empty' | 'null' | 'throws' | 'pending'; clique?: Relationship[]; extras?: Record<string, { skin: string | null; story: string | null }>; videos?: boolean }
function makeApi({ switches = {}, reads = 'ok', clique = [rel(PRIYA), rel(LENA), rel(MARCUS)], extras, videos = true }: Opts = {}): AppApi {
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

// IntersectionObserver for the faces' lazy read: everything is near the screen.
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
  it('counts, clocks and the line under a post', () => {
    expect([compactCount(41), compactCount(2140), compactCount(27_400), compactCount(1_200_000)]).toEqual(['41', '2.1k', '27k', '1.2M'])
    expect([clock(6), clock(75)]).toEqual(['0:06', '1:15'])
    const line = (names: string[], total: number) => facesLine(names, total).map((l) => l.name ?? l.text).join('')
    expect(line(['Noor'], 1)).toBe('Noor reacted')
    expect(line(['Noor'], 2)).toBe('Noor and 1 other reacted')
    expect(line(['Noor', 'Lena'], 2)).toBe('Noor and Lena reacted')
    expect(line(['Noor', 'Lena', 'Marcus'], 5)).toBe('Noor and 4 others reacted')
    // Who they are is not known yet (or not readable): the count alone.
    expect(line([], 1)).toBe('1 reaction')
    expect(line([], 4)).toBe('4 reactions')
  })
})

describe('v8 Home styles', () => {
  it('apply only under design_v3 and turn motion off with reduced motion', () => {
    for (const sheet of [css, feedCss]) {
      // Commas inside :is(...) do not start a new selector.
      const selectors = [...sheet.matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim().replace(/\([^()]*\)/g, '')).filter((x) => !x.startsWith('@') && !/^(from|to|\d+%)$/.test(x))
      expect(selectors.length).toBeGreaterThan(20)
      for (const part of selectors.flatMap((x) => x.split(',')).map((x) => x.trim())) expect(part.startsWith(':root[data-design-v3]'), part).toBe(true)
    }
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*animation: none !important/)
    // The cards themselves have no motion to turn off.
    expect(feedCss).not.toMatch(/animation|transition/)
  })
  const at = (sheet: string, sel: string) => {
    const i = sheet.indexOf(`:root[data-design-v3] ${sel} {`)
    expect(i, sel).toBeGreaterThan(-1)
    return sheet.slice(i, sheet.indexOf('}', i))
  }
  it('every control on a card is at least 44px tall, and More at least 44px wide too (the five icons 40px, so the row fits a small phone)', () => {
    for (const sel of ['.v8f-chip', '.v8f-react', '.v8f-rx-line', '.v8f-cf-to']) expect(at(feedCss, sel), sel).toMatch(/min-height: (4[4-9]|[5-9]\d)px;/)
    expect(at(feedCss, '.v8f-rx-face')).toMatch(/width: 48px;\s*height: 48px;/)
    expect(at(feedCss, '.v8f-more > div > button')).toMatch(/width: 44px;\s*height: 44px;/)
    expect(at(feedCss, ".v8f-acts [data-testid='share-action']")).toMatch(/min-width: 40px;\s*min-height: 44px;/)
  })
  it('the cover: nothing on it takes a person’s colour, and white text reads on it even over a white photo', () => {
    for (const sel of ['.v8f-cover', '.v8f-head', '.v8f-foot', '.v8f-rx', '.v8f-rx-line', '.v8f-react']) expect(at(feedCss, sel), sel).not.toMatch(/var\(--p[ctio]\)/)
    const hex = (n: number) => Math.round(n).toString(16).padStart(2, '0')
    /** The shade at this strength over plain white. */
    const over = (a: number) => `#${[8, 12, 26].map((c) => hex(c * a + 255 * (1 - a))).join('')}`
    // The stops behind the text: the head's first two, the foot's first two, and the two round it on a video.
    const stops = (sel: string) => [...at(feedCss, sel).matchAll(/rgb\(8 12 26 \/ ([\d.]+)\)/g)].map((m) => Number(m[1]))
    const behind = [...stops('.v8f-head').slice(0, 2), ...stops('.v8f-foot').slice(0, 2), ...stops(".v8f-cover[data-fit='fill'][data-kind='video'] > .v8f-foot").slice(2, 4)]
    expect(behind).toHaveLength(6)
    for (const a of behind) expect(contrastRatio('#ffffff', over(a)), String(a)).toBeGreaterThanOrEqual(4.5)
    // React's mark on its peach half.
    expect(contrastRatio('#16296b', '#f6b888')).toBeGreaterThanOrEqual(4.5)
    for (const blue of ['#2b54c4', '#16296b']) {
      expect(at(feedCss, ".v8f-cover[data-fit='words']")).toContain(blue)
      expect(contrastRatio('#ffffff', blue)).toBeGreaterThanOrEqual(4.5)
    }
    const dark = feedCss.slice(feedCss.indexOf(":root[data-design-v3][data-theme='dark'] .v8f-post {"))
    const value = (block: string, name: string) => block.match(new RegExp(`--${name}: (#[0-9a-f]{6});`))![1]
    for (const block of [at(feedCss, '.v8f-post'), dark]) expect(contrastRatio(value(block, 'v8f-bt'), value(block, 'v8f-b'))).toBeGreaterThanOrEqual(4.5)
  })
  it('Your Clique as circles of the same size (104px), name under', () => {
    expect(at(css, '.v8h-cq-disc')).toMatch(/width: 104px;[^}]*height: 104px;[^}]*border-radius: 50%;/)
    expect(at(css, '.v8h-cq-pic')).toMatch(/border-radius: 50%;/)
    expect(at(css, '.v8h-cq-tile')).toMatch(/width: 104px;[^}]*height: 131px;/)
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

  it('a reaction is a video (Dec 27): with video posts off, no card offers React, and who reacted still shows', async () => {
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
    const faces = await within(photo).findByTestId('v8-reaction-faces')
    await waitFor(() => expect(faces.textContent).toContain('Lena and Marcus reacted'))
  })

  it('a card: who posted, the picture and the caption on it, then Like, Comment, Share and React; no block of colour behind it', async () => {
    renderApp(makeApi())
    await loaded()
    await settle()
    await waitFor(() => expect(screen.getAllByTestId('post').every((c) => c.dataset.variant === 'v8')).toBe(true))
    const cards = screen.getAllByTestId('post')
    const photo = cards.find((c) => c.dataset.postId === PHOTO.id)!
    const text = cards.find((c) => c.dataset.postId === TEXT.id)!
    for (const [c, p] of [[photo, PHOTO], [text, TEXT]] as const) {
      expect(c.dataset.skin).toBe(skin)
      expect(within(c).queryByTestId('v8-block')).toBeNull()
      expect(within(c).getByRole('link', { name: `${p.author.displayName}’s profile` }).getAttribute('href')).toBe(`/app/u/${p.author.username}`)
      const acts = within(c).getByTestId('post-actions')
      for (const id of ['like-action', 'comment-toggle', 'share-action']) expect(await within(acts).findByTestId(id), id).toBeTruthy()
      const react = await within(acts).findByTestId('add-take')
      expect(react.textContent).toContain('React')
      expect(react.getAttribute('aria-label')).toBe(`React to ${p.author.displayName}’s ${p.media ? 'photo' : 'post'}`)
      expect(within(c).getByTestId('post-caption').textContent).toBe(p.body)
      expect(within(c).getByTestId('post-caption').closest('a')!.getAttribute('href')).toBe(`/app/post/${p.id}`)
      // The React pill is in the author's own colour, the same everywhere they show.
      expect(c.closest<HTMLElement>('[data-testid="post-flat"]')!.style.getPropertyValue('--pt')).toBe(personColour(p.author.id).tint)
    }
    // A picture post reads author, picture, caption, actions.
    const order = [within(photo).getByTestId('v8-card-chip'), within(photo).getByTestId('v8-card-media'), within(photo).getByTestId('post-caption'), within(photo).getByTestId('post-actions')]
    for (let i = 1; i < order.length; i++) {
      expect(!!(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING), String(i)).toBe(true)
      expect(order[i - 1].contains(order[i])).toBe(false)
    }
    // No story, no read-time line.
    expect(within(photo).queryByTestId('v8-card-story')).toBeNull()
    for (const c of [photo, text]) {
      const r = await axe.run(c, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } })
      expect(r.violations.map((v) => v.id)).toEqual([])
    }
  })

  it('Like, Comment, Repost, Save and Share are on the card itself, Repost and Save working from there', async () => {
    const api = makeApi()
    const save = vi.fn(async () => undefined)
    const repost = vi.fn(async () => undefined)
    Object.assign(api as unknown as Record<string, unknown>, { save, repost })
    renderApp(api)
    await loaded()
    await waitFor(() => expect(screen.getAllByTestId('post').every((c) => c.dataset.variant === 'v8')).toBe(true))
    const photo = screen.getAllByTestId('post').find((c) => c.dataset.postId === PHOTO.id)!
    const menu = within(photo).getByTestId('post-actions')
    await within(menu).findByTestId('save-action')
    const order = ['like-action', 'comment-toggle', 'repost-action', 'save-action', 'share-action'].map((id) => within(menu).getByTestId(id))
    for (let i = 1; i < order.length; i++) expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await waitFor(() => expect(within(menu).getByTestId('repost-action').textContent).toBe('Repost, 3 reposts'))
    const button = await within(menu).findByRole('button', { name: 'Save' })
    const r = await axe.run(menu, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } })
    expect(r.violations.map((v) => v.id)).toEqual([])
    fireEvent.click(button)
    await waitFor(() => expect(within(menu).getByRole('button', { name: 'Saved (tap to remove)' }).getAttribute('aria-pressed')).toBe('true'))
    expect(save).toHaveBeenCalledWith(PHOTO.id)
    fireEvent.click(within(menu).getByTestId('repost-action'))
    await waitFor(() => expect(repost).toHaveBeenCalledWith(PHOTO.id))
  })

  it('an original with reactions shows who reacted: a face opens that reaction, the line opens the first', async () => {
    renderApp(makeApi())
    await loaded()
    await waitFor(() => expect(screen.getAllByTestId('post').find((c) => c.dataset.postId === PHOTO.id)?.dataset.variant).toBe('v8'))
    const cards = screen.getAllByTestId('post')
    const photo = cards.find((c) => c.dataset.postId === PHOTO.id)!
    const faces = await within(photo).findByTestId('v8-reaction-faces')
    const line = within(faces).getByTestId('v8-reaction-line')
    await waitFor(() => expect(line.textContent).toBe('Lena and Marcus reactedWatch'))
    expect(line.getAttribute('aria-label')).toBe('Lena and Marcus reacted. See the reactions')
    expect(line.getAttribute('href')).toBe('/app/post/t-1')
    const people = within(faces).getAllByTestId('v8-reaction-face')
    expect(people.map((a) => [a.getAttribute('aria-label'), a.getAttribute('href')])).toEqual([
      ['Lena Example’s reaction', '/app/post/t-1'],
      ['Marcus Example’s reaction', '/app/post/t-2'],
    ])
    // A post nobody reacted to has no such row.
    expect(within(cards.find((c) => c.dataset.postId === TEXT.id)!).queryByTestId('v8-reaction-faces')).toBeNull()
  })

  it('no Trending, no Reactions or Top reactions rail on Home, and none of their reads are made', async () => {
    const reads = vi.fn(async () => [])
    const api = makeApi({ switches: { ux13Discover: true } as Partial<Features> })
    ;(api as unknown as Record<string, unknown>).ux13Topics = { popularPosts: reads }
    const spied = new Proxy(api as object, { get: (t, k: string) => (k === 'reactionsFeed' || k === 'topReactions' ? reads : (t as Record<string, unknown>)[k]) }) as AppApi
    renderApp(spied)
    await loaded()
    await settle()
    for (const id of ['v8-home-trending', 'v8-reactions-rail', 'v8-home-top', 'v8-rail-skeleton']) expect(screen.queryByTestId(id), id).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Trending' })).toBeNull()
    expect(reads).not.toHaveBeenCalled()
    expect(screen.getAllByTestId('post')).toHaveLength(2)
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

describe('reactions in the feed: the fold (pure)', () => {
  const R = (id: string, original: Post | null, state: 'available' | 'removed' = 'available'): [string, PostReactionInfo] => [
    id,
    { takes: 0, takeAllowed: false, reaction: original ? { state, originalCreator: original.author, original: { id: original.id, author: original.author, body: original.body, createdAt: original.createdAt, media: original.media ?? null } } : null },
  ]
  it('folds a live reaction into an original of the same feed whose reactor faces are on screen, in feed order; a lone reaction to a post elsewhere stays', () => {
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
    // No faces on screen for the original (no counted reactions, a styled post, folded itself): nothing folds.
    expect(foldReactions(feed, info, new Set()).folded.size).toBe(0)
    // The original not in the feed: the first reaction stays a card, and the later ones to the same post share it.
    const shared = foldReactions([r1, rx, r2], info, new Set([PHOTO.id]))
    expect([...shared.folded.entries()]).toEqual([['r-2', 'r-1']])
    expect(shared.into.get('r-1')?.map((p) => p.id)).toEqual(['r-2'])
    // Unknown reactions info (not read yet, or reactions off): nothing folds.
    expect(foldReactions(feed, new Map(), new Set([PHOTO.id])).folded.size).toBe(0)
  })
  it('the faces lead with the folded reactions, each reaction once', () => {
    const a = post('a', LENA, '')
    const b = post('b', MARCUS, '')
    const c = post('c', PRIYA, '')
    expect(strippedList([b], [a, b, c]).map((p) => p.id)).toEqual(['b', 'a', 'c'])
  })
})

describe.each(['light', 'dark'] as const)('reaction posts on Home, %s skin: the corner frame, and folded under their original', (skin) => {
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
  // `list`: Home's posts. `gone`: the reaction whose original is no longer live.
  function consolidatedApi({ list = [R1, R2, RX, PHOTO, TEXT], toOut = [RX.id], gone, clips, switches = {} }: { list?: Post[]; toOut?: string[]; gone?: string; clips?: Record<string, { src: string; poster: string | null }>; switches?: Partial<Features> } = {}) {
    const api = makeApi({ switches: { reactionIdentity: true, ...switches } })
    const takesRead = vi.fn(async () => [] as Post[])
    const views = vi.fn(async () => undefined)
    const over: Record<string, unknown> = {
      homeFeed: async (before?: unknown) => (before ? [] : list),
      feed: async (before?: unknown) => (before ? [] : list),
      post: async (id: string) => [...list, OUT].find((p) => p.id === id) ?? null,
      postReactions: async (ids: string[]) =>
        Object.fromEntries(
          ids.map((id) => [
            id,
            {
              takes: id === PHOTO.id ? 2 : 0,
              takeAllowed: id === PHOTO.id || id === OUT.id,
              reaction:
                id === gone
                  ? { state: 'removed', originalCreator: MARCUS, original: null }
                  : toOut.includes(id)
                    ? { state: 'available', originalCreator: MARCUS, original: asOriginal(OUT) }
                    : id === R1.id || id === R2.id
                      ? { state: 'available', originalCreator: PRIYA, original: asOriginal(PHOTO) }
                      : null,
            } satisfies PostReactionInfo,
          ]),
        ),
      postTakes: takesRead,
      markViewed: views,
      videoLinks: async () => ({}),
      takeSegments: async () => ({}),
      takeClipLinks: async (ids: string[]) => Object.fromEntries(Object.entries(clips ?? {}).filter(([k]) => ids.includes(k.split(':')[0]))),
    }
    const wrapped = new Proxy(api as object, { get: (t, k: string) => (k in over ? over[k] : (t as Record<string, unknown>)[k]) }) as AppApi
    return { api: wrapped, takesRead, views }
  }
  const feedCards = () => [...screen.getByTestId('home-feed').querySelectorAll<HTMLElement>('[data-testid="post"]')].filter((a) => !a.closest('[hidden]'))

  it('a reaction whose original is in the feed folds under it (nothing twice): its people lead the faces, each face opening its reaction', async () => {
    const { api, views } = consolidatedApi()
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
    expect(views).not.toHaveBeenCalled()
    // Both reactions are reached from the original, though its own read of them has nothing yet.
    const photo = feedCards().find((a) => a.dataset.postId === PHOTO.id)!
    const faces = await within(photo).findByTestId('v8-reaction-faces', {}, { timeout: 4000 })
    await waitFor(() => expect(faces.dataset.folded).toBe('2'), { timeout: 4000 })
    expect(within(faces).getAllByTestId('v8-reaction-face').map((a) => [a.getAttribute('aria-label'), a.getAttribute('href')])).toEqual([
      ['Lena Example’s photo reaction', `/app/post/${R1.id}`],
      ['Marcus Example’s reaction', `/app/post/${R2.id}`],
    ])
    expect(within(faces).getByTestId('v8-reaction-line').textContent).toBe('Lena and Marcus reactedWatch')
  })

  it('a reaction whose original is not in the feed stays as a corner frame: who reacted, to whom, both pages linked, its own actions, and React answering the original', async () => {
    const { api } = consolidatedApi()
    renderApp(api)
    await loaded()
    await waitFor(() => expect(feedCards().map((a) => a.dataset.postId)).toEqual([RX.id, PHOTO.id, TEXT.id]), { timeout: 4000 })
    const rx = feedCards().find((a) => a.dataset.postId === RX.id)!
    expect(rx.dataset.variant).toBe('reaction')
    expect(rx.dataset.v8).toBe('home')
    const frame = within(rx).getByTestId('v8-corner-frame')
    // A words reaction is its words on the picture's place: said once, and opened rather than watched.
    expect(frame.dataset.written).toBe('')
    expect(within(rx).getAllByText(RX.body)).toHaveLength(1)
    expect(within(frame).getByRole('link', { name: 'Open Lena Example’s reaction to Marcus Example’s video' }).getAttribute('href')).toBe(`/app/post/${RX.id}`)
    expect(within(frame).getByRole('link', { name: 'Lena Example' }).getAttribute('href')).toBe('/app/u/lena')
    const to = within(frame).getByTestId('v8-reacting-to')
    expect(to.textContent).toBe('Reacting toMarcus’s video')
    expect(to.getAttribute('href')).toBe(`/app/post/${OUT.id}`)
    expect(within(frame).getByRole('button', { name: 'More options for this post by Lena Example' })).toBeTruthy()
    expect(within(frame).queryByTestId('v8-reaction-group')).toBeNull()
    const acts = within(rx).getByTestId('post-actions')
    for (const id of ['like-action', 'comment-toggle', 'share-action']) expect(within(acts).getByTestId(id), id).toBeTruthy()
    expect((await within(acts).findByTestId('react-icon')).getAttribute('aria-label')).toBe('React to Marcus Example’s video')
    const r = await axe.run(rx, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } })
    expect(r.violations.map((v) => v.id)).toEqual([])
  })

  it('several reactions to one post that is not in the feed share a card: the arrows or a swipe move between them, each with its own page and views', async () => {
    const { api } = consolidatedApi({ list: [R1, R2, RX, TEXT], toOut: [R1.id, R2.id, RX.id] })
    renderApp(api)
    await loaded()
    await waitFor(() => expect(feedCards().map((a) => a.dataset.postId)).toEqual([R1.id, TEXT.id]), { timeout: 4000 })
    const shown = () => feedCards()[0]
    const group = () => within(shown()).getByTestId('v8-reaction-group')
    await waitFor(() => expect(group().getAttribute('aria-label')).toBe('Reaction 1 of 3'))
    expect(within(group()).getByRole<HTMLButtonElement>('button', { name: 'Previous reaction' }).disabled).toBe(true)
    // Only the one on screen is watched for a view.
    await waitFor(() => expect(observed).toContain(R1.id))
    expect(observed).not.toContain(R2.id)
    const r = await axe.run(shown(), { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } })
    expect(r.violations.map((v) => v.id)).toEqual([])
    fireEvent.click(within(group()).getByRole('button', { name: 'Next: Marcus Example’s reaction' }))
    await waitFor(() => expect(shown().dataset.postId).toBe(R2.id))
    expect(group().getAttribute('aria-label')).toBe('Reaction 2 of 3')
    expect(within(shown()).getByTestId('v8-reaction-open').getAttribute('href')).toBe(`/app/post/${R2.id}`)
    await waitFor(() => expect(observed).toContain(R2.id))
    const swipe = (from: number, to: number) => {
      const el = within(shown()).getByTestId('v8-corner-frame')
      fireEvent.touchStart(el, { touches: [{ clientX: from, clientY: 100 }] })
      fireEvent.touchEnd(el, { changedTouches: [{ clientX: to, clientY: 104 }] })
    }
    swipe(300, 200)
    await waitFor(() => expect(shown().dataset.postId).toBe(RX.id))
    expect(within(group()).getByRole<HTMLButtonElement>('button', { name: 'Next reaction' }).disabled).toBe(true)
    swipe(200, 300)
    await waitFor(() => expect(shown().dataset.postId).toBe(R2.id))
  })

  it('your own reaction keeps its More, with Edit and Delete, also when it is not the first on a shared card', async () => {
    const MINE = { ...R2, isMine: true } as Post
    const { api } = consolidatedApi({ list: [R1, MINE, TEXT], toOut: [R1.id, MINE.id], switches: { homeOwnPosts: true } })
    renderApp(api)
    await loaded()
    await waitFor(() => expect(feedCards().map((a) => a.dataset.postId)).toEqual([R1.id, TEXT.id]), { timeout: 4000 })
    await waitFor(() => fireEvent.click(within(feedCards()[0]).getByRole('button', { name: /^Next/ })), { timeout: 4000 })
    await waitFor(() => expect(feedCards()[0].dataset.postId).toBe(MINE.id), { timeout: 4000 })
    await waitFor(() => fireEvent.click(within(feedCards()[0]).getByRole('button', { name: /^More options/ })), { timeout: 4000 })
    expect(await screen.findByRole('button', { name: /Delete/ })).toBeTruthy()
    expect(await screen.findByRole('button', { name: /Edit/ })).toBeTruthy()
  })

  it('a reaction with a picture is watched, its words under it once; a recorded one (clips, no media of its own) shows its first clip', async () => {
    const RECORDED = post('10000000-0000-4000-8000-0000000000c7', MARCUS, 'Such a cutie')
    const { api } = consolidatedApi({ list: [RECORDED, TEXT], toOut: [RECORDED.id], clips: { [`${RECORDED.id}:1`]: { src: '/clip1.mp4', poster: '/clip1.jpg' } }, switches: { takeSequencing: true } })
    renderApp(api)
    await loaded()
    await waitFor(() => expect(feedCards().map((a) => a.dataset.postId)).toEqual([RECORDED.id, TEXT.id]), { timeout: 4000 })
    const card = feedCards()[0]
    await waitFor(() => expect(within(card).getAllByTestId('v8-reaction-picture').some((i) => i.getAttribute('src') === '/clip1.jpg')).toBe(true))
    expect(within(card).getByTestId('v8-corner-frame').dataset.written).toBeUndefined()
    expect(within(card).getByTestId('v8-reaction-open').getAttribute('aria-label')).toBe('Watch Marcus Example’s reaction to Marcus Example’s video')
    expect(within(card).getByTestId('post-caption').textContent).toBe('Such a cutie')
    expect(within(card).getAllByText('Such a cutie')).toHaveLength(1)
  })

  it('a reaction whose original is no longer live is still shown, with the app’s own words for it, and never folded', async () => {
    const { api } = consolidatedApi({ list: [R2, RX, TEXT], toOut: [R2.id], gone: RX.id })
    renderApp(api)
    await loaded()
    await waitFor(() => expect(feedCards().map((a) => a.dataset.postId)).toEqual([R2.id, RX.id, TEXT.id]), { timeout: 4000 })
    const rx = feedCards().find((a) => a.dataset.postId === RX.id)!
    expect(within(rx).queryByTestId('v8-corner-frame')).toBeNull()
    expect(within(rx).getByTestId('v8-reaction-view').textContent).toContain(RX.body)
    expect(within(rx).getByTestId('like-action')).toBeTruthy()
  })
})

describe.each(['light', 'dark'] as const)('chosen colours and stories on Home, %s skin', (skin) => {
  beforeEach(() => {
    window.localStorage.setItem(THEME_KEY, skin)
    resetThemeForTests()
  })
  const card = (id: string) => screen.getAllByTestId('post').find((c) => c.dataset.postId === id)!

  it('a words post sits on the colour its creator chose (a picture post has none behind it), and a story says its read time in the link to it', async () => {
    const story = Array(700).fill('word').join(' ')
    renderApp(makeApi({ extras: { [PHOTO.id]: { skin: 'berry', story }, [TEXT.id]: { skin: 'midnight', story: null } } }))
    await loaded()
    const { POST_SKINS } = await import('../postSkins')
    const words = () => within(card(TEXT.id)).getByTestId('v8-cover')
    await waitFor(() => expect(words().style.getPropertyValue('--v8f-words')).toBe(POST_SKINS.midnight[skin].field))
    expect(words().style.getPropertyValue('--v8f-words-t')).toBe(POST_SKINS.midnight[skin].text)
    expect(card(PHOTO.id).innerHTML).not.toContain(POST_SKINS.berry[skin].field)
    const kicker = within(card(PHOTO.id)).getByTestId('v8-card-story')
    expect(kicker.textContent).toBe('Story · 3 min read')
    expect(kicker.closest('a')?.getAttribute('href')).toBe(`/app/post/${PHOTO.id}`)
    expect(within(card(TEXT.id)).queryByTestId('v8-card-story')).toBeNull()
  })

  it('without the read (before 20270131600000) a words post keeps the standard blue and nothing says story', async () => {
    renderApp(makeApi())
    await loaded()
    await settle()
    expect(within(card(PHOTO.id)).queryByTestId('v8-card-story')).toBeNull()
    expect(within(card(TEXT.id)).getByTestId('v8-cover').style.getPropertyValue('--v8f-words')).toBe('')
  })
})

// The Reactions and Top reactions rails are not on Home. Their own behaviour stays covered here, rendered on their own.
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

describe('design_v3 off: Home exactly as before', () => {
  it('no v8 Clique, rails, reactor faces, corner frames or loading shapes; the reactions reads are never made', async () => {
    const api = makeApi({ switches: { designV2: false, designV3: false } })
    const reads = vi.fn(async () => [])
    ;(api as unknown as Record<string, unknown>).reactionsFeed = reads
    const spied = new Proxy(api as object, { get: (t, k: string) => (k === 'reactionsFeed' || k === 'topReactions' ? reads : (t as Record<string, unknown>)[k]) }) as AppApi
    renderApp(spied)
    await loaded()
    await settle()
    expect(document.documentElement.hasAttribute(DESIGN_V3_ATTRIBUTE)).toBe(false)
    for (const id of ['clique-fold', 'clique-capsule-v8', 'v8-reactions-rail', 'v8-home-top', 'v8-reaction-faces', 'v8-corner-frame', 'v8-feed-skeleton', 'v8-clique-skeleton', 'v8-rail-skeleton'])
      expect(screen.queryByTestId(id), id).toBeNull()
    expect(screen.getAllByTestId('post').every((p) => p.dataset.variant !== 'v8')).toBe(true)
    expect(document.querySelector('[class*="v8h-"], [class*="v8f-"]')).toBeNull()
    expect(reads).not.toHaveBeenCalled()
  })
})

// Founder, Dec 27: "colors change from home to clicking on the post" and "keep the size the same".
describe.each(['light', 'dark'] as const)('one post, the same colour and frame on its Home card and its own page, %s skin', (skin) => {
  beforeEach(() => {
    window.localStorage.setItem(THEME_KEY, skin)
    resetThemeForTests()
  })
  const look = (media: HTMLElement) => {
    const owner = media.closest<HTMLElement>('[style*="--pc"]')!
    return { ratio: media.style.getPropertyValue('--v8h-ratio'), colours: ['--pc', '--pt', '--pi'].map((v) => owner.style.getPropertyValue(v)) }
  }

  it.each([
    ['a video without a poster', { kind: 'video', width: 1920, height: 1080, description: null, durationMs: 12000, poster: false }, 16 / 9],
    ['a tall photo', { kind: 'photo', width: 900, height: 1600, description: 'Poster' }, 9 / 16],
  ])('%s', async (_what, media, ratio) => {
    const P = post('same-post', PRIYA, 'Morning run by the river', { media: media as unknown as Post['media'] })
    const api = makeApi({ switches: { videoPosts: true, videoPlayback: true } })
    const feed = async (before?: unknown) => (before ? [] : [P, TEXT])
    Object.assign(api as unknown as Record<string, unknown>, {
      homeFeed: feed,
      feed,
      post: async (id: string) => (id === P.id ? P : null),
      comments: async () => [],
      photoLinks: async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, { feed: `/${id}.jpg`, full: `/${id}.jpg` }])),
      videoLinks: async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, { src: '/run.mp4', poster: null }])),
    })
    renderApp(api)
    await loaded()
    const home = look(await screen.findByTestId('v8-card-media'))
    expect(Number(home.ratio)).toBeCloseTo(ratio, 5)
    const c = personColour(PRIYA.id)
    expect(home.colours).toEqual([c.ring, c.tint, c.ink])
    fireEvent.click(screen.getByText(P.body))
    expect(look(await screen.findByTestId('v8-post-hero'))).toEqual(home)
  })
})

// Two looks side by side (postLook.ts): either can be the one everyone sees, and ?posts= shows the other on one device.
describe.each(['cover', 'mix'] as const)('the post look: %s', (look) => {
  beforeEach(() => window.localStorage.setItem(POST_LOOK_KEY, look))
  afterEach(() => window.localStorage.removeItem(POST_LOOK_KEY))

  it(look === 'mix' ? 'who posted is above the photo, and who reacted, then the caption, are under it: nothing is on it' : 'who posted, the caption and who reacted are all on the photo', async () => {
    renderApp(makeApi())
    await loaded()
    await waitFor(() => expect(screen.getAllByTestId('post').find((c) => c.dataset.postId === PHOTO.id)?.dataset.variant).toBe('v8'))
    const photo = screen.getAllByTestId('post').find((c) => c.dataset.postId === PHOTO.id)!
    expect(photo.closest<HTMLElement>('[data-testid="post-flat"]')!.dataset.look).toBe(look)
    const faces = await within(photo).findByTestId('v8-reaction-faces')
    const cover = within(photo).getByTestId('v8-cover')
    expect(cover.contains(faces)).toBe(look === 'cover')
    if (look === 'mix') {
      const order = [cover, faces, within(photo).getByTestId('post-permalink'), within(photo).getByTestId('post-actions')]
      for (let i = 1; i < order.length; i++) expect(!!(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING), String(i)).toBe(true)
    }
    expect(cover.contains(within(photo).getByTestId('v8-card-chip'))).toBe(look === 'cover')
    expect(cover.contains(within(photo).getByTestId('post-permalink'))).toBe(look === 'cover')
    expect(within(photo).getAllByTestId('post-permalink')).toHaveLength(1)
    // The same row of actions, React in it, in both.
    expect(within(photo).getByTestId('post-actions').textContent).toContain('React')
    // A words post is its words on the cover in both.
    const text = screen.getAllByTestId('post').find((c) => c.dataset.postId === TEXT.id)!
    expect(within(text).getByTestId('v8-cover').contains(within(text).getByTestId('post-permalink'))).toBe(true)
  })
})

describe('which post look shows', () => {
  afterEach(() => {
    window.localStorage.removeItem(POST_LOOK_KEY)
    window.history.replaceState(null, '', '/')
  })
  it('the default, unless this device asked for the other; asking for the default again forgets it', () => {
    const other = DEFAULT_POST_LOOK === 'mix' ? 'cover' : 'mix'
    expect(postLook()).toBe(DEFAULT_POST_LOOK)
    window.history.replaceState(null, '', `/app?posts=${other}`)
    expect(postLook()).toBe(other)
    window.history.replaceState(null, '', '/app')
    expect(postLook()).toBe(other)
    window.history.replaceState(null, '', '/app?posts=nonsense')
    expect(postLook()).toBe(other)
    window.history.replaceState(null, '', `/app?posts=${DEFAULT_POST_LOOK}`)
    expect(postLook()).toBe(DEFAULT_POST_LOOK)
    expect(window.localStorage.getItem(POST_LOOK_KEY)).toBeNull()
  })
  it('the mix’s styles match nothing in the other look, and nothing of its own darkens a photo', () => {
    const mix = readFileSync(join(__dirname, 'mix.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    for (const [, sel] of mix.matchAll(/([^{}]+)\{/g)) if (!sel.trim().startsWith('@media')) expect(sel).toContain("[data-look='mix']")
    // Straight edges in the mix; the cover keeps its round ones.
    expect(mix).toMatch(/\.v8f-cover \{\s*--v8f-edge: 0px;/)
    expect(mix).toMatch(/\.v8rt\[data-size='home'\] \{\s*--r: 0px;\s*--q: 0px;/)
    expect(readFileSync(join(__dirname, 'feed.css'), 'utf8')).toMatch(/\.v8f-cover \{\s*--v8f-edge: 32px;/)
    expect(mix).not.toMatch(/gradient/)
    expect(mix).toMatch(/\.v8f-cover\[data-fit='fill'\] > \.v8f-foot \{\s*display: none;/)
  })

  it('straight edges across the members’ area: the shared sizes are square; round is only for people, buttons and labels', () => {
    const v8 = readFileSync('src/app/designV8.css', 'utf8')
    for (const t of ['xs', 's', 'm', 'l', 'xl']) expect(v8).toContain(`--v8-r-${t}: 0px;`)
    for (const t of ['xl', '2xl', '3xl', 'input', 'picture']) expect(v8).toContain(`--radius-${t}: 0px;`)
    expect(v8).toContain('--v8-r-pill: 999px;')
    // Every rule stays behind the members' switch, so the account screens keep their own shapes.
    expect(v8.slice(v8.indexOf('/* Straight edges, like the posts')).match(/^:root.*/gm)!.every((l) => l.startsWith(':root[data-design-v3]'))).toBe(true)
    expect(readFileSync('src/app/v8/reactionThumb.css', 'utf8')).not.toMatch(/--[rq]: [1-9]/)
  })
})

// Founder decision (Dec 29, 2026): offered from the very first visit, where a new member sees it.
describe('the offer to put Splitpost on the phone', () => {
  const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
  const onAndroid = () =>
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36')
  it('sits between Your Clique and the first post on the first visit', async () => {
    onAndroid()
    renderApp(makeApi())
    await loaded()
    const card = await screen.findByTestId('install-card')
    expect(before(screen.getByTestId('clique-card'), card)).toBe(true)
    expect(before(card, screen.getByTestId('home-feed'))).toBe(true)
  })
  it('comes before "Your feed is quiet" when a new member has no posts yet', async () => {
    onAndroid()
    const api = makeApi({ clique: [] })
    const none = async () => []
    const me = async () => ({ id: ME.id, username: ME.username, displayName: ME.displayName, complete: true, followingCount: 0, followerCount: 0, cliqueCount: 0, postCount: 0 })
    renderApp(new Proxy(api, { get: (t, k) => (k === 'homeFeed' || k === 'feed' || k === 'suggested' ? none : k === 'me' ? me : Reflect.get(t, k)) }))
    const card = await screen.findByTestId('install-card')
    expect(before(card, await screen.findByText('Your feed is quiet'))).toBe(true)
  })
})
