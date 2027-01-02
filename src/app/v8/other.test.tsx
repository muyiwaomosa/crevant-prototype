// @vitest-environment jsdom
// v8 redesign, the "other" bucket (design_v3): the post page, an opened reaction (Cinema cards), Top reactions (every state), the React sheet, Settings
// Appearance (Light by default, Dark, Match device kept), Insights, Your Clique and the shared helpers, in both skins,
// against the real members area; and design_v3 off unchanged.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import axe from 'axe-core'
import { AuthProvider } from '../../auth/AuthProvider'
import MemberRoutes from '../MemberRoutes'
import { clearLoadCache } from '../loadCache'
import { clearSessionCaches } from '../sessionCaches'
import type { AppApi, Features, Post } from '../api'
import { DESIGN_ATTRIBUTE, DESIGN_V3_ATTRIBUTE } from '../designV2'
import { THEME_ATTRIBUTE, THEME_KEY, effectiveThemeChoice, resetThemeForTests, themeChosen } from '../theme'
import { V8_ON_MEDIA_BAR, clock, shortCount } from './otherShared'
import { TOP_REACTIONS_PATH } from './topReactionsPath'

const read = (file: string) => readFileSync(join(__dirname, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const css = read('other.css')
const feedCss = read('feed.css')

const ME = { id: '00000000-0000-4000-8000-000000000001', username: 'ada', displayName: 'Ada Okafor' }
const MARCUS = { id: '00000000-0000-4000-8000-000000000002', username: 'marcus', displayName: 'Marcus Bell' }
const THEO = { id: '00000000-0000-4000-8000-000000000003', username: 'theo', displayName: 'Theo Adeyemi' }
const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()
const ORIGINAL: Post = {
  id: '00000000-0000-4000-b000-000000000001',
  author: MARCUS,
  body: 'First light over the ridge, after a four-hour climb in the dark.',
  createdAt: ago(6),
  likeCount: 19,
  commentCount: 2,
  likedByMe: false,
  authorInMyClique: false,
  isMine: false,
  media: { kind: 'photo', path: 'p/ridge.jpg', width: 1080, height: 1350, alt: 'A ridge at first light' } as never,
  topic: 'food',
}
const REACTION: Post = { ...ORIGINAL, id: '00000000-0000-4000-b000-000000000013', author: THEO, body: 'Same ridge, two winters ago.', likeCount: 27000, createdAt: ago(3) }

type Top = Record<string, unknown>
function makeApi(switches: Partial<Features>, extra: Partial<AppApi> = {}): AppApi {
  const known: Partial<AppApi> = {
    accessState: async () => ({ status: 'active', expiresAt: null }),
    ownProfile: async () => ({ ...ME, createdAt: ago(48) }) as never,
    me: async () => ({ id: ME.id, username: ME.username, displayName: ME.displayName, complete: true, followingCount: 2, followerCount: 4, cliqueCount: 0, postCount: 1 }),
    myMilestones: async () => ({ welcomeCompletedAt: ago(40), tourCompletedAt: ago(40), tourDismissedAt: null }) as never,
    myDetails: async () => ({ identity: 'both', bio: null, followReason: null, topics: ['food'], onboarded: true }) as never,
    feedbackAccess: async () => ({ available: true, founder: false }),
    moderationAccess: async () => ({ available: true, moderator: false }),
    livePointsInstalled: async () => true, // these databases have the engine
    features: async () => ({ ads: false, sharing: true, videoPosts: false, videoPlayback: false, photos: true, rewards: true, ...switches }) as Features,
    myNotices: async () => [],
    relationships: async () => [],
    unseenCreators: async () => [],
    following: async () => [],
    homeFeed: async () => [],
    homePriority: async () => [],
    avatarLinks: async () => ({}),
    photoLinks: async () => ({}),
    videoLinks: async () => ({}),
    ...extra,
  }
  return new Proxy(known, { get: (t, k: string) => (k in t ? t[k as keyof AppApi] : async () => null) }) as AppApi
}
const SESSION = { access_token: 't', refresh_token: 'r', user: { id: ME.id, email: 'ada@example.test' } }
const auth = {
  auth: {
    getSession: async () => ({ data: { session: SESSION }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
  },
} as unknown as SupabaseClient
function renderApp(api: AppApi, path: string) {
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
async function noViolations(el: Element) {
  const r = await axe.run(el, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } })
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' ')}`)).toEqual([])
}
function setSkin(skin: 'light' | 'dark') {
  window.localStorage.setItem(THEME_KEY, skin)
  resetThemeForTests()
}
const V3 = { designV2: true, designV3: true }

let meta: HTMLMetaElement
beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
  meta = document.createElement('meta')
  meta.name = 'theme-color'
  meta.content = '#faf7f1'
  document.head.appendChild(meta)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  meta.remove()
  clearLoadCache()
  clearSessionCaches()
  window.localStorage.clear()
  window.sessionStorage.clear()
  resetThemeForTests()
  for (const a of [DESIGN_V3_ATTRIBUTE, DESIGN_ATTRIBUTE, THEME_ATTRIBUTE]) document.documentElement.removeAttribute(a)
})

/** A selector list split at its top-level commas (not those inside :is() or :has()). */
function topLevel(list: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ''
  for (const ch of list) {
    if (ch === '(') depth += 1
    if (ch === ')') depth -= 1
    if (ch === ',' && depth === 0) {
      out.push(cur.trim())
      cur = ''
    } else cur += ch
  }
  out.push(cur.trim())
  return out
}

describe('shared helpers', () => {
  it('shortCount, clock', () => {
    expect([shortCount(9), shortCount(999), shortCount(3500), shortCount(27000), shortCount(1_200_000)]).toEqual(['9', '999', '3.5k', '27k', '1.2M'])
    expect([clock(6), clock(24), clock(65), clock(300)]).toEqual(['0:06', '0:24', '1:05', '5:00'])
  })
  it('theme: Light is the default only with design_v3 on and nothing chosen; Match device stays a choice', () => {
    expect(effectiveThemeChoice('system', false, true)).toBe('light')
    expect(effectiveThemeChoice('system', false, false)).toBe('system')
    expect(effectiveThemeChoice('system', true, true)).toBe('system')
    expect(effectiveThemeChoice('dark', true, true)).toBe('dark')
    expect(themeChosen()).toBe(false)
    window.localStorage.setItem(THEME_KEY, 'system')
    expect(themeChosen()).toBe(true)
  })
  it('every rule in other.css is gated on design_v3, and every animation is off with reduced motion', () => {
    const selectors = [...css.matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim()).filter((s) => !s.startsWith('@'))
    expect(selectors.length).toBeGreaterThan(100)
    for (const s of selectors) {
      if (/^(from|to|\d+%)$/.test(s)) continue
      for (const part of topLevel(s)) expect(part.startsWith(':root[data-design-v3]'), part).toBe(true)
    }
    for (const m of css.matchAll(/@keyframes ([\w-]+)/g)) expect(m[1]).toMatch(/^v8o-/)
    const reduced = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/g)].map((m) => m[1]).join('\n')
    for (const sel of ["[data-v8-page]", "[data-testid='toast']", '.v8o-skel']) expect(reduced).toContain(sel)
  })
})

describe.each(['light', 'dark'] as const)('Top reactions, %s skin', (skin) => {
  const item = (rank: number): Top => ({
    id: `${REACTION.id.slice(0, -2)}${10 + rank}`,
    createdAt: ago(rank),
    body: 'Same ridge, two winters ago. Still the best.',
    media: { kind: 'video', source: 'post', width: 1080, height: 1920, hasPoster: true, durationSeconds: 6 },
    reactor: THEO,
    original: { id: ORIGINAL.id, creator: MARCUS, media: ORIGINAL.media },
    splitWithUsername: MARCUS.username,
    likeCount: 27000 - rank,
    likedByMe: false,
    rank,
    windowLikeCount: 27000 - rank,
  })
  it('the list: hero and rows, the three windows as tabs, the plain 50/50 label only under live_points and reaction_identity', async () => {
    setSkin(skin)
    const calls: string[] = []
    const api = makeApi({ ...V3, reactions: true, livePoints: true, reactionIdentity: true }, { topReactions: async (w: string) => (calls.push(w), [item(1), item(2), item(3)]) } as never)
    renderApp(api, TOP_REACTIONS_PATH)
    await waitFor(() => expect(screen.getByTestId('v8-top-list').textContent).toContain('50/50'))
    const list = screen.getByTestId('v8-top-list')
    expect(screen.getByRole('heading', { level: 1, name: 'Top reactions' })).toBeTruthy()
    expect(within(list).getByTestId('v8-top-hero')).toBeTruthy()
    expect(within(list).getAllByTestId('v8-top-row')).toHaveLength(2)
    expect(list.textContent).toContain('50/50')
    expect(list.textContent).not.toMatch(/with @/)
    const tabs = screen.getAllByRole('tab').map((t) => t.textContent)
    expect(tabs).toEqual(['Today', 'This week', 'All-time'])
    fireEvent.click(screen.getByTestId('v8-top-tab-week'))
    await waitFor(() => expect(calls).toContain('week'))
    expect(screen.getByTestId('v8-top-tab-week').getAttribute('aria-selected')).toBe('true')
    expect(screen.getByTestId('v8-top-foot').textContent).toBe('Ranked by likes on each reaction.')
    await noViolations(screen.getByTestId('v8-top-list'))
  })
  it('without live_points the 50/50 label is left out', async () => {
    setSkin(skin)
    renderApp(makeApi({ ...V3, reactions: true }, { topReactions: async () => [item(1), item(2)] } as never), TOP_REACTIONS_PATH)
    const list = await screen.findByTestId('v8-top-list')
    expect(list.textContent).not.toContain('50/50')
  })
  it('empty (nothing qualifies yet) is its own designed state, not the error', async () => {
    setSkin(skin)
    renderApp(makeApi({ ...V3, reactions: true }, { topReactions: async () => [] } as never), TOP_REACTIONS_PATH)
    const empty = await screen.findByTestId('v8-top-empty')
    expect(empty.textContent).toContain('Nothing here yet')
    expect(screen.queryByTestId('v8-top-error')).toBeNull()
  })
  it('error: a note and Try again, which reads again', async () => {
    setSkin(skin)
    let n = 0
    renderApp(makeApi({ ...V3, reactions: true }, { topReactions: async () => { n += 1; if (n === 1) throw new Error('boom'); return [] } } as never), TOP_REACTIONS_PATH)
    await screen.findByTestId('v8-top-error')
    expect(screen.queryByTestId('v8-top-empty')).toBeNull()
    fireEvent.click(screen.getByTestId('v8-top-retry'))
    await screen.findByTestId('v8-top-empty')
  })
  it('the read missing (null) or reactions off: unavailable, quietly', async () => {
    setSkin(skin)
    renderApp(makeApi({ ...V3, reactions: true }, { topReactions: async () => null } as never), TOP_REACTIONS_PATH)
    const unavailable = await screen.findByTestId('v8-top-unavailable')
    // One plain, truthful line: nothing about Home (on member Production the Home rails are hidden too).
    expect(unavailable.textContent).toBe('Top reactions isn’t available right now.')
    expect(unavailable.textContent).not.toMatch(/Home/)
    cleanup()
    clearLoadCache()
    renderApp(makeApi({ ...V3, reactions: false }, { topReactions: async () => [item(1)] } as never), TOP_REACTIONS_PATH)
    await screen.findByTestId('v8-top-unavailable')
  })
})

describe('Top reactions with design_v3 off', () => {
  it('the address is not found, as before', async () => {
    renderApp(makeApi({ reactions: true }, { topReactions: async () => [] } as never), TOP_REACTIONS_PATH)
    await screen.findByTestId('member-bar')
    await act(async () => new Promise((r) => setTimeout(r, 20)))
    expect(screen.queryByTestId('v8-top-list')).toBeNull()
    expect(screen.queryByTestId('v8-top-empty')).toBeNull()
    expect(screen.queryByTestId('v8-top-unavailable')).toBeNull()
  })
})

describe.each(['light', 'dark'] as const)('the post page, %s skin', (skin) => {
  const api = () =>
    makeApi(
      { ...V3, reactions: true, reactionsAvailable: true, takeV2: true, videoPosts: true },
      {
        post: async (id: string) => (id === ORIGINAL.id ? ORIGINAL : null),
        postTakes: async () => [REACTION],
        postReactions: async () => ({ [ORIGINAL.id]: { takes: 1, takeAllowed: true, reaction: null } }) as never,
        comments: async () => [],
        videoStatus: async () => ({ enabled: true, canTest: false, maxSeconds: 300, maxBytes: 1e9, maxSourceBytes: 1e9, dailyLimit: 10, postedToday: 0, memberCapBytes: 1e10, memberUsedBytes: 0 }),
      } as never,
    )
  it('the calm layout: the caption, the actions with React, and the reactions; the top is the page’s own ground, so the status bar stays light', async () => {
    setSkin(skin)
    renderApp(api(), `/app/post/${ORIGINAL.id}`)
    await waitFor(() => expect(screen.getByTestId('post').getAttribute('data-variant')).toBe('v8-detail'))
    const article = screen.getByTestId('post')
    expect(document.querySelector('[data-v8-page="post"]')).toBeTruthy()
    expect(within(article).getByTestId('post-caption').textContent).toContain('First light over the ridge')
    const actions = within(article).getByTestId('post-actions')
    expect(within(actions).getByTestId('like-action')).toBeTruthy()
    expect(within(actions).getByTestId('comment-count').textContent).toBe('2 comments')
    expect(await within(actions).findByRole('button', { name: 'React' })).toBeTruthy()
    expect(screen.getByTestId('nav-back').getAttribute('aria-label')).toBeTruthy()
    const rail = await screen.findByTestId('v8-post-reactions')
    // The rail draws its heading before the reaction count is read: wait for the count itself.
    await waitFor(() => expect(within(rail).getByRole('heading').textContent).toBe('Reactions, 1'))
    const item = within(rail).getByRole('link', { name: 'Theo Adeyemi’s photo reaction' })
    expect(item.getAttribute('href')).toBe(`/app/post/${REACTION.id}`)
    expect(within(rail).getByRole('button', { name: 'Add your reaction' })).toBeTruthy()
    expect(meta.content).not.toBe(V8_ON_MEDIA_BAR)
    await noViolations(article)
  })
  it('v8.1 blog reading page: a story under the photo, the caption and the actions, set for reading, with hidden ad slots; then the reactions', async () => {
    setSkin(skin)
    const story = ['The furnace was heated seven times hotter.', '## Into the fire', '> We will not serve your gods.', 'They walked in the flames, unbound.', 'A fourth figure walked with them.', 'Not a hair of their heads was singed.', '---', 'They came out without even the smell of smoke.'].join('\n\n')
    const extras = vi.fn(async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, { skin: 'saffron', story }])))
    renderApp(makeApi({ ...V3, reactions: true, reactionsAvailable: true }, { ...(api() as unknown as Record<string, unknown>), postExtras: extras } as never), `/app/post/${ORIGINAL.id}`)
    const read = await screen.findByTestId('v8-post-story')
    const article = screen.getByTestId('post')
    expect(article.hasAttribute('data-story')).toBe(true)
    expect(screen.getByTestId('v8-post-readtime').textContent).toContain('1 min read')
    // The photo, the caption on it, the actions, the story, then the reactions.
    const hero = within(article).getByTestId('v8-post-hero')
    const cap = within(article).getByTestId('post-caption')
    const actions = within(article).getByTestId('post-actions')
    const order = [hero, cap, actions, read, await within(article).findByTestId('v8-post-reactions')]
    order.slice(1).forEach((el, k) => expect(order[k].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING, String(k)).toBeTruthy())
    expect(within(read).getByRole('heading', { name: 'Into the fire' })).toBeTruthy()
    expect(read.querySelector('blockquote')?.textContent).toContain('We will not serve your gods.')
    expect(read.querySelectorAll('hr')).toHaveLength(1)
    const slots = read.querySelectorAll('[data-ad-slot]')
    expect(slots.length).toBe(1)
    for (const sl of slots) expect((sl as HTMLElement).hidden && sl.childNodes.length === 0).toBe(true)
    expect(extras).toHaveBeenCalledWith([ORIGINAL.id])
  })

  it('without a story (or without the read) the post page is as before: no reading section', async () => {
    setSkin(skin)
    renderApp(api(), `/app/post/${ORIGINAL.id}`)
    await waitFor(() => expect(screen.getByTestId('post').getAttribute('data-variant')).toBe('v8-detail'))
    await act(async () => new Promise((r) => setTimeout(r, 40)))
    expect(screen.queryByTestId('v8-post-story')).toBeNull()
    expect(screen.queryByTestId('v8-post-readtime')).toBeNull()
    expect(document.querySelector('[data-ad-slot]')).toBeNull()
  })

  it('React opens the sheet with the real ways (no points text); Escape closes it', async () => {
    setSkin(skin)
    renderApp(api(), `/app/post/${ORIGINAL.id}`)
    await waitFor(() => expect(screen.getByTestId('post').getAttribute('data-variant')).toBe('v8-detail'))
    const react = await screen.findByRole('button', { name: /^React/ })
    fireEvent.click(react)
    const sheet = await screen.findByTestId('v8-react-sheet')
    expect(within(sheet).getByTestId('v8-react-upload')).toBeTruthy()
    // A reaction is a video (founder decision, Dec 27): no Write.
    expect(within(sheet).queryByTestId('v8-react-write')).toBeNull()
    // Record only with take_capture, live_camera and video posts.
    expect(within(sheet).queryByTestId('v8-react-record')).toBeNull()
    expect(sheet.textContent).not.toMatch(/point|50\/50/i)
    fireEvent.keyDown(sheet, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByTestId('v8-react-sheet')).toBeNull())
  })
  it('a reaction is a video (Dec 27): the React sheet offers exactly Record (Film one now) and Video (From library), nothing in words or photos', async () => {
    setSkin(skin)
    renderApp(
      makeApi(
        { ...V3, reactions: true, reactionsAvailable: true, takeV2: true, videoPosts: true, takeCapture: true, liveCamera: true },
        {
          post: async (id: string) => (id === ORIGINAL.id ? ORIGINAL : null),
          postTakes: async () => [REACTION],
          postReactions: async () => ({ [ORIGINAL.id]: { takes: 1, takeAllowed: true, reaction: null } }) as never,
          comments: async () => [],
          videoStatus: async () => ({ enabled: true, canTest: false, maxSeconds: 300, maxBytes: 1e9, maxSourceBytes: 1e9, dailyLimit: 10, postedToday: 0, memberCapBytes: 1e10, memberUsedBytes: 0 }),
        } as never,
      ),
      `/app/post/${ORIGINAL.id}`,
    )
    await waitFor(() => expect(screen.getByTestId('post').getAttribute('data-variant')).toBe('v8-detail'))
    fireEvent.click(await within(screen.getByTestId('post-actions')).findByRole('button', { name: /^React/ }))
    const sheet = await screen.findByTestId('v8-react-sheet')
    const ways = within(within(sheet).getByRole('group', { name: 'Ways to react' })).getAllByRole('button')
    expect(ways.map((b) => b.dataset.testid)).toEqual(['v8-react-record', 'v8-react-upload'])
    expect(ways.map((b) => b.textContent)).toEqual(['RecordFilm one now', 'VideoFrom library'])
    expect(sheet.textContent).not.toMatch(/Write|In your words|a photo|Photo/)
  })
  it('a reaction is a video (Dec 27): with video posts off, the post page offers no React (no dead sheet), and its reactions still show', async () => {
    setSkin(skin)
    renderApp(
      makeApi(
        { ...V3, reactions: true, reactionsAvailable: true, takeV2: true },
        {
          post: async (id: string) => (id === ORIGINAL.id ? ORIGINAL : null),
          postTakes: async () => [REACTION],
          postReactions: async () => ({ [ORIGINAL.id]: { takes: 1, takeAllowed: true, reaction: null } }) as never,
          comments: async () => [],
          videoStatus: async () => ({ enabled: false, canTest: false, maxSeconds: 300, maxBytes: 1e9, maxSourceBytes: 1e9, dailyLimit: 10, postedToday: 0, memberCapBytes: 1e10, memberUsedBytes: 0 }),
        } as never,
      ),
      `/app/post/${ORIGINAL.id}`,
    )
    await waitFor(() => expect(screen.getByTestId('post').getAttribute('data-variant')).toBe('v8-detail'))
    const rail = await screen.findByTestId('v8-post-reactions')
    await waitFor(() => expect(within(rail).getByRole('heading').textContent).toBe('Reactions, 1'))
    await act(async () => new Promise((r) => setTimeout(r, 40)))
    expect(screen.queryByTestId('v8-react')).toBeNull()
    expect(screen.queryByTestId('v8-add-yours')).toBeNull()
    expect(screen.queryByTestId('v8-react-sheet')).toBeNull()
  })
  // Founder report (Production, Dec 26): React after opening a video post did nothing until he went back and reacted
  // from Home. The sheet was drawn inside the page, and the page's entry animation (filled with a transform) made the
  // page the containing block of the fixed sheet: it sat at the foot of the page, out of sight, under a dim scrim.
  it.each(['video post', 'story'] as const)('React on a %s’s page opens the reaction screen for that original, as from Home', async (kind) => {
    setSkin(skin)
    const video: Post = { ...ORIGINAL, media: { kind: 'video', width: 1920, height: 1080, description: null, durationMs: 4000, poster: true } as Post['media'] }
    const post = kind === 'video post' ? video : ORIGINAL
    const story = 'The market opens at seven.\n\n## The figs\n\nThey never make it home.'
    renderApp(
      makeApi(
        { ...V3, reactions: true, reactionsAvailable: true, takeV2: true, videoPosts: true, takeCapture: true, liveCamera: true },
        {
          postTakes: async () => [REACTION],
          comments: async () => [],
          videoStatus: async () => ({ enabled: true, canTest: false, maxSeconds: 300, maxBytes: 1e9, maxSourceBytes: 1e9, dailyLimit: 10, postedToday: 0, memberCapBytes: 1e10, memberUsedBytes: 0 }),
          post: async (id: string) => (id === ORIGINAL.id ? post : null),
          postReactions: async () => ({ [ORIGINAL.id]: { takes: 1, takeAllowed: true, reaction: null } }) as never,
          postExtras: async (ids: string[]) => (kind === 'story' ? Object.fromEntries(ids.map((id) => [id, { skin: null, story }])) : {}),
        } as never,
      ),
      `/app/post/${ORIGINAL.id}`,
    )
    await waitFor(() => expect(screen.getByTestId('post').getAttribute('data-variant')).toBe('v8-detail'))
    if (kind === 'story') await screen.findByTestId('v8-post-story')
    fireEvent.click(await within(screen.getByTestId('post-actions')).findByRole('button', { name: /^React/ }))
    const sheet = await screen.findByTestId('v8-react-sheet')
    // Drawn at the end of the page, never inside the post page (whose entry animation would hold it).
    expect(sheet.parentElement).toBe(document.body)
    expect(document.querySelector('[data-v8-page="post"]')?.contains(sheet)).toBe(false)
    expect(screen.getByTestId('v8-scrim').parentElement).toBe(document.body)
    fireEvent.click(await within(sheet).findByTestId('v8-react-record'))
    const flow = await screen.findByTestId('reaction-flow')
    expect(flow.getAttribute('data-how')).toBe('record')
    expect(screen.queryByTestId('v8-react-sheet')).toBeNull()
    expect(screen.queryByTestId('take-unavailable')).toBeNull()
  })
  it('React stays closed to your own post on its page, the same rule as Home', async () => {
    setSkin(skin)
    renderApp(
      makeApi(
        { ...V3, reactions: true, reactionsAvailable: true, takeV2: true, videoPosts: true },
        { ...(api() as unknown as Record<string, unknown>), post: async () => ({ ...ORIGINAL, author: ME, isMine: true }), postReactions: async () => ({ [ORIGINAL.id]: { takes: 1, takeAllowed: true, reaction: null } }) } as never,
      ),
      `/app/post/${ORIGINAL.id}`,
    )
    await waitFor(() => expect(screen.getByTestId('post').getAttribute('data-variant')).toBe('v8-detail'))
    await act(async () => new Promise((r) => setTimeout(r, 40)))
    expect(screen.queryByTestId('v8-react')).toBeNull()
    expect(screen.queryByTestId('v8-add-yours')).toBeNull()
  })
  // The calmer look (founder approved, Dec 28): who it is by, the media with nothing over it, the actions, the caption.
  it.each(['photo', 'video'] as const)('a %s post: the author line, the media with the caption on it, then the actions', async (kind) => {
    setSkin(skin)
    const post: Post = kind === 'photo' ? ORIGINAL : { ...ORIGINAL, media: { kind: 'video', width: 1280, height: 720, description: null, durationMs: 3000, poster: true } as Post['media'] }
    renderApp(
      makeApi({ ...V3, reactions: true }, { post: async () => post, postTakes: async () => [], comments: async () => [], videoLinks: async () => ({}) } as never),
      `/app/post/${ORIGINAL.id}`,
    )
    await waitFor(() => expect(screen.getByTestId('post').getAttribute('data-variant')).toBe('v8-detail'))
    const article = screen.getByTestId('post')
    expect(article.getAttribute('data-media')).toBe(kind)
    const hero = within(article).getByTestId('v8-post-hero')
    const media = within(hero).getByTestId(kind === 'photo' ? 'post-photo' : 'post-video')
    const who = within(article).getByTestId('v8-post-who')
    const caption = within(article).getByTestId('post-caption')
    const actions = within(article).getByTestId('post-actions')
    const after = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    expect(after(who, media) && after(media, caption) && after(caption, actions)).toBe(true)
    // Nothing else is drawn in the media's box.
    expect(hero.children).toHaveLength(1)
    expect(hero.children[0].contains(media)).toBe(true)
    expect(caption.textContent).toBe(post.body)
  })
  // v8.3 (founder, Dec 27: the picture "magnified" when a post was opened): the post page frames the picture exactly as
  // the Home card does (tileShape.ts frameRatio from the stored width and height).
  it.each([
    ['a landscape photo', { kind: 'photo', width: 1920, height: 1080, description: 'Poster' }, '1.778'],
    ['a portrait photo', { kind: 'photo', width: 1080, height: 1920, description: 'Tall' }, '0.563'],
    ['a phone’s 3:4 photo', { kind: 'photo', width: 1200, height: 1600, description: 'Phone' }, '0.750'],
    ['a landscape video', { kind: 'video', width: 1280, height: 720, description: null, durationMs: 3000, poster: true }, '1.778'],
    ['a portrait video', { kind: 'video', width: 720, height: 1280, description: null, durationMs: 3000, poster: true }, '0.563'],
  ])('v8.3: %s keeps the Home card’s shape on its page', async (_name, media, ratio) => {
    setSkin(skin)
    const post: Post = { ...ORIGINAL, media: media as unknown as Post['media'] }
    renderApp(makeApi({ ...V3, reactions: true }, { post: async () => post, postTakes: async () => [], comments: async () => [], videoLinks: async () => ({}) } as never), `/app/post/${ORIGINAL.id}`)
    const hero = await screen.findByTestId('v8-post-hero')
    const { frameRatio } = await import('./tileShape')
    expect(hero.dataset.ratio).toBe(ratio)
    expect(hero.style.getPropertyValue('--v8h-ratio')).toBe(String(frameRatio(post.media)))
    expect(frameRatio(post.media).toFixed(3)).toBe(ratio)
  })
})

describe('the post page’s media: feed.css', () => {
  it('the photo and the video keep the Home card’s shape at full width, with no cap that would crop them', () => {
    const at = feedCss.indexOf(':root[data-design-v3] .v8f-media [data-media-frame] {')
    expect(at).toBeGreaterThan(-1)
    const frame = feedCss.slice(at, feedCss.indexOf('}', at))
    expect(frame).toMatch(/aspect-ratio: var\(--v8h-ratio\) !important;/)
    expect(frame).toMatch(/max-height: none !important;/)
  })
  it('a photo is whole inside its frame, never cropped', () => {
    const at = feedCss.indexOf(":root[data-design-v3] .v8f-media [data-testid='post-photo'] img {")
    expect(at).toBeGreaterThan(-1)
    expect(feedCss.slice(at, feedCss.indexOf('}', at))).toMatch(/object-fit: contain;/)
  })
  it('a video is whole inside its frame too, and so is the cover it hands over from', () => {
    expect(feedCss).toMatch(/\.v8f-media video\[data-fit\],\s*:root\[data-design-v3\] \.v8f-media img\[data-testid='post-video-handoff-cover'\] \{\s*object-fit: contain;/)
  })
  it('every rule is gated on design_v3', () => {
    const selectors = [...feedCss.matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim()).filter((x) => !x.startsWith('@') && !/^(from|to|\d+%)$/.test(x))
    for (const x of selectors) for (const part of topLevel(x)) expect(part.startsWith(':root[data-design-v3]'), part).toBe(true)
  })
})

describe('page entry animations never leave a transform behind: other.css', () => {
  // A filled transform makes the page the containing block of everything fixed in it (the React sheet, its scrim and
  // the comment bar), which then sat at the foot of a long page instead of the screen (founder report, Dec 26).
  it('the pushed page and the tab page fill backwards only', () => {
    for (const sel of ['[data-v8-page]', '[data-v8-tab-page]']) {
      const at = css.indexOf(`:root[data-design-v3] ${sel} {`)
      expect(at, sel).toBeGreaterThan(-1)
      const body = css.slice(at, css.indexOf('}', at))
      expect(body).toMatch(/animation: v8o-[\w-]+ .* backwards;/)
      expect(body).not.toMatch(/\b(both|forwards)\b/)
    }
  })
})

describe('the reading page: other.css', () => {
  it('the story is set at about 65 characters with generous leading; ad slots never show', () => {
    expect(css).toMatch(/\.v8s-story\s*\{[^}]*max-width:\s*65ch/)
    expect(css).toMatch(/\.v8s-story\s*\{[^}]*font:\s*400 18px\/1\.72/)
    expect(css).toMatch(/\[data-ad-slot\]\s*\{[^}]*display:\s*none\s*!important/)
  })
})

describe('the post page with design_v3 off', () => {
  it('today’s post page: no v8 variant, wrapper or rail', async () => {
    renderApp(
      makeApi({ reactions: true }, { post: async () => ORIGINAL, postTakes: async () => [REACTION], comments: async () => [] } as never),
      `/app/post/${ORIGINAL.id}`,
    )
    const article = await screen.findByTestId('post')
    expect(article.getAttribute('data-variant')).not.toBe('v8-detail')
    expect(document.querySelector('[data-v8-page]')).toBeNull()
    expect(screen.queryByTestId('v8-post-reactions')).toBeNull()
    expect(meta.content).toBe('#faf7f1')
  })
})

describe('Settings, Appearance', () => {
  it('design_v3 on, nothing chosen: Light is checked and the app is light, even on a dark device', async () => {
    const before = window.matchMedia
    window.matchMedia = ((q: string) => ({ matches: q.includes('dark'), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as never
    resetThemeForTests()
    onTestFinished(() => {
      window.matchMedia = before
    })
    renderApp(makeApi(V3), '/app/settings')
    const section = await screen.findByTestId('settings-appearance')
    expect((within(section).getByTestId('theme-light') as HTMLInputElement).checked).toBe(true)
    expect(document.documentElement.getAttribute(THEME_ATTRIBUTE)).toBeNull()
    expect(within(section).getByRole('group', { name: 'Theme' })).toBeTruthy()
    // Match device is kept, as an explicit choice; it then follows the (dark) device.
    fireEvent.click(within(section).getByTestId('theme-system'))
    expect(window.localStorage.getItem(THEME_KEY)).toBe('system')
    await waitFor(() => expect(document.documentElement.getAttribute(THEME_ATTRIBUTE)).toBe('dark'))
    fireEvent.click(within(section).getByTestId('theme-light'))
    await waitFor(() => expect(document.documentElement.getAttribute(THEME_ATTRIBUTE)).toBeNull())
    expect(section.textContent).toContain('Saved on this device. Text size follows your device')
    await noViolations(section)
  })
  it.each(['light', 'dark'] as const)('%s: the v8 back bar, Appearance first, every row of the list kept', async (skin) => {
    setSkin(skin)
    renderApp(makeApi(V3), '/app/settings')
    await screen.findByTestId('v8-settings-bar')
    expect((screen.getByTestId(`theme-${skin}`) as HTMLInputElement).checked).toBe(true)
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeTruthy()
    expect(screen.getByTestId('settings-list')).toBeTruthy()
    const order = [screen.getByTestId('settings-appearance'), screen.getByTestId('settings-list')]
    expect(order[0].compareDocumentPosition(order[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
  it('design_v3 off: today’s page header and Appearance (with design_v2), Match device by default', async () => {
    renderApp(makeApi({ designV2: true }), '/app/settings')
    await screen.findByTestId('theme-system')
    expect(screen.queryByTestId('v8-settings-bar')).toBeNull()
    expect((screen.getByTestId('theme-system') as HTMLInputElement).checked).toBe(true)
    fireEvent.click(screen.getByTestId('theme-system'))
    expect(window.localStorage.getItem(THEME_KEY)).toBeNull()
  })
})

describe.each(['light', 'dark'] as const)('Insights and Your Clique, %s skin', (skin) => {
  it('Insights: the v8 bar and the big title with today’s words', async () => {
    setSkin(skin)
    renderApp(makeApi(V3), '/app/insights')
    await screen.findByTestId('v8-insights-bar')
    expect(screen.getByRole('heading', { level: 1, name: 'Insights' })).toBeTruthy()
    expect(screen.getByText('How your posts are doing. Only you see this.')).toBeTruthy()
    expect(document.querySelector('[data-v8-page="insights"]')).toBeTruthy()
  })
  it('Your Clique: Manage Clique bar, today’s subtitle, Add to Clique to Discover creators; no reorder or suggestions', async () => {
    setSkin(skin)
    renderApp(makeApi({ ...V3, cliqueLoyalty: true }), '/app/clique')
    await screen.findByTestId('v8-clique-bar')
    expect(screen.getByRole('heading', { level: 1, name: 'Your Clique' })).toBeTruthy()
    expect(screen.getByText(/The creators you choose to keep closest, from the people you follow\./)).toBeTruthy()
    const add = await screen.findByTestId('v8-clique-add')
    expect(add.getAttribute('href')).toBe('/app/discover?tab=creators&from=clique')
    expect(document.body.textContent).not.toMatch(/Drag to reorder|Suggested for your Clique/i)
  })
})

describe('Insights and Your Clique with design_v3 off', () => {
  it('no v8 bar or wrapper', async () => {
    renderApp(makeApi({}), '/app/insights')
    await screen.findByRole('heading', { level: 1, name: 'Insights' })
    expect(screen.queryByTestId('v8-insights-bar')).toBeNull()
    expect(document.querySelector('[data-v8-page]')).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// The v8 small reads (insightsTotals, activityNewPosts): shown when they answer, hidden when they answer null.

const TOTALS = {
  days: 28,
  totals: { likes: 1200, comments: 48, saves: 64, reactions: 17, reposts: 21 },
  previous: { likes: 1000, comments: 48, saves: 55, reactions: 20, reposts: 18 },
  dailyReactions: [
    { day: '2026-12-20', count: 2 },
    { day: '2026-12-21', count: 5 },
  ],
}

describe.each(['light', 'dark'] as const)('Insights trends, %s skin', (skin) => {
  it('the four totals against the period before, and the daily reactions; no points words', async () => {
    setSkin(skin)
    const asked: Array<number | null> = []
    renderApp(makeApi(V3, { insightsTotals: async (d: number | null) => (asked.push(d), TOTALS) } as never), '/app/insights')
    const t = await screen.findByTestId('v8-insights-trends')
    expect(asked).toEqual([28])
    expect(within(t).getByTestId('v8-trend-likes').textContent).toContain('1.2k')
    expect(within(t).getByTestId('v8-trend-likes').textContent).toContain('+20% vs previous 28 days')
    expect(within(t).getByTestId('v8-trend-comments').textContent).toContain('Same as previous 28 days')
    expect(within(t).getByTestId('v8-trend-reactions').textContent).toContain('−15% vs previous 28 days')
    expect(within(t).getByRole('img').getAttribute('aria-label')).toMatch(/^Reactions each day, last 28 days: /)
    expect(t.textContent).not.toMatch(/point|50\/50|\$/i)
    await noViolations(t)
  })
  it('null (not on this database, or switched off): the section is left out', async () => {
    setSkin(skin)
    renderApp(makeApi(V3, { insightsTotals: async () => null } as never), '/app/insights')
    await screen.findByTestId('v8-insights-bar')
    await waitFor(() => expect(screen.queryByTestId('v8-insights-trends-loading')).toBeNull())
    expect(screen.queryByTestId('v8-insights-trends')).toBeNull()
  })
})

describe('Insights trends with design_v3 off', () => {
  it('never read, never shown', async () => {
    const read = vi.fn(async () => TOTALS)
    renderApp(makeApi({}, { insightsTotals: read } as never), '/app/insights')
    await screen.findByRole('heading', { level: 1, name: 'Insights' })
    await act(async () => new Promise((r) => setTimeout(r, 20)))
    expect(read).not.toHaveBeenCalled()
    expect(screen.queryByTestId('v8-insights-trends')).toBeNull()
  })
})

const FEED_SWITCHES = { activityCentre: true, activityCentreAvailable: true, activityFeed: true }
const newPost = (key: string, h: number, unread: boolean) => ({ key, kind: 'post', at: ago(h), actor: MARCUS, postId: ORIGINAL.id, commentId: null, excerpt: 'First light over the ridge', unread, media: null })
const feedApi = (switches: Partial<Features>, newPosts: unknown, extra: Partial<AppApi> = {}) =>
  makeApi(switches, {
    activityFeed: async () => ({ readThrough: null, items: [] }),
    activitySummary: async () => ({ fresh: 0, unreadReplies: 0 }),
    activityNewPosts: async () => newPosts,
    ...extra,
  } as never)

describe.each(['light', 'dark'] as const)('Activity, new posts among the notifications, %s skin', (skin) => {
  const liked = { key: 'l1', kind: 'like', at: ago(2), actor: THEO, postId: ORIGINAL.id, commentId: null, excerpt: null, unread: false, media: null }
  const withLike = { activityFeed: async () => ({ readThrough: null, items: [liked] }) }
  it('new posts are listed with the notifications, newest first, with no view of their own; opening one marks it read', async () => {
    setSkin(skin)
    const marked: string[][] = []
    renderApp(feedApi({ ...V3, ...FEED_SWITCHES }, { readThrough: null, items: [newPost('n1', 1, true), newPost('n2', 30, false)] }, { ...withLike, markActivityRead: async (k: string[]) => void marked.push(k) } as never), '/app/activity')
    await waitFor(() => expect(screen.getAllByTestId('activity-row')).toHaveLength(3))
    const rows = screen.getAllByTestId('activity-row')
    expect(rows.map((r) => r.getAttribute('data-kind'))).toEqual(['post', 'like', 'post'])
    expect(rows[0].textContent).toContain('Marcus Bell shared a new post')
    expect(rows[0].getAttribute('data-unread')).toBe('true')
    expect(rows[0].textContent).toContain('Unread')
    expect(screen.queryByTestId('activity-filter-posts')).toBeNull()
    await noViolations(screen.getByTestId('activity-feed'))
    const link = within(rows[0]).getByRole('link')
    expect(link.getAttribute('href')).toBe(`/app/post/${ORIGINAL.id}`)
    fireEvent.click(link)
    await waitFor(() => expect(marked).toEqual([['n1']]))
  })
  it.each([
    ['fails', async () => { throw new Error('boom') }],
    ['answers null', async () => null],
  ])('the new-posts read %s: the notifications alone, with no error', async (_name, activityNewPosts) => {
    setSkin(skin)
    renderApp(feedApi({ ...V3, ...FEED_SWITCHES }, null, { ...withLike, activityNewPosts } as never), '/app/activity')
    await screen.findByTestId('activity-row')
    await act(async () => new Promise((r) => setTimeout(r, 20)))
    expect(screen.getAllByTestId('activity-row').map((r) => r.getAttribute('data-kind'))).toEqual(['like'])
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('Activity with design_v3 off', () => {
  it('the new-posts read is never made and no new post is listed', async () => {
    const read = vi.fn(async () => ({ readThrough: null, items: [newPost('n1', 1, true)] }))
    renderApp(feedApi({ designV2: true, ...FEED_SWITCHES }, null, { activityNewPosts: read } as never), '/app/activity')
    await screen.findByTestId('activity-filter')
    await act(async () => new Promise((r) => setTimeout(r, 20)))
    expect(read).not.toHaveBeenCalled()
    expect(screen.queryByTestId('activity-row')).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// An opened reaction as Cinema cards (reactionCinema.tsx, cinemaCards.tsx): the reaction and its original as two cards,
// with one control for both.
describe.each(['light', 'dark'] as const)('an opened reaction (Cinema cards), %s skin', (skin) => {
  const LANDSCAPE: Post = { ...ORIGINAL, id: '00000000-0000-4000-b000-000000000084', body: 'Rehearsal, from the back row.', media: { kind: 'video', width: 1920, height: 1080, description: null, durationMs: 2000, poster: false } as never }
  const TEXT: Post = { ...ORIGINAL, id: '00000000-0000-4000-b000-000000000104', body: 'Hot take: the best bread is the one you share.', media: null }
  const VIDEO_REACTION: Post = { ...REACTION, id: '00000000-0000-4000-b000-000000000085', body: 'I followed the lowest sound. It was the toaster.', media: { kind: 'video', width: 720, height: 1280, description: null, durationMs: 6000, poster: false } as never }
  const PHOTO_REACTION: Post = { ...REACTION, id: '00000000-0000-4000-b000-000000000086', media: { kind: 'photo', path: 'p/r.jpg', width: 1080, height: 1350, description: 'The same ridge under snow' } as never }
  const WORDS: Post = { ...REACTION, id: '00000000-0000-4000-b000-000000000087', body: 'Wild garlic pesto, every spring.', media: null }
  const SECOND: Post = { ...REACTION, id: '00000000-0000-4000-b000-000000000088', author: { ...THEO, id: '00000000-0000-4000-8000-000000000009', username: 'ines', displayName: 'Ines Duarte' }, body: 'Mine was the kettle.', media: VIDEO_REACTION.media }
  const asOriginal = (p: Post) => ({ id: p.id, author: p.author, body: p.body, createdAt: p.createdAt, media: p.media })
  const VIDEO_STATUS = { enabled: true, canTest: false, maxSeconds: 300, maxBytes: 1e9, maxSourceBytes: 1e9, dailyLimit: 10, postedToday: 0, memberCapBytes: 1e10, memberUsedBytes: 0 }
  const LINKS = { videoLinks: async (ids: string[]) => Object.fromEntries(ids.map((i) => [i, { src: `https://x.test/${i}.mp4`, poster: `https://x.test/${i}.jpg` }])) }
  const open = (reaction: Post, original: Post, switches: Partial<Features> = {}, extra: Record<string, unknown> = {}, allowed = false) => {
    setSkin(skin)
    const posts = [reaction, original, SECOND]
    renderApp(
      makeApi(
        { ...V3, reactions: true, reactionsAvailable: true, reactionIdentity: true, takeV2: true, videoPosts: true, videoPlayback: true, ...switches },
        {
          post: async (id: string) => posts.find((p) => p.id === id) ?? null,
          postTakes: async () => [],
          postReactions: async (ids: string[]) => Object.fromEntries(ids.map((i) => [i, i === original.id ? { takes: 1, takeAllowed: allowed, reaction: null } : { takes: 0, takeAllowed: false, reaction: { state: 'available', originalCreator: original.author, original: asOriginal(original) } }])) as never,
          comments: async () => [],
          ...extra,
        } as never,
      ),
      `/app/post/${reaction.id}`,
    )
  }
  const player = () => screen.findByTestId('reaction-player')
  /** jsdom plays nothing: play and pause as a browser reports them. */
  const media = () => {
    const playing = new Set<HTMLMediaElement>()
    vi.spyOn(HTMLMediaElement.prototype, 'paused', 'get').mockImplementation(function (this: HTMLMediaElement) {
      return !playing.has(this)
    })
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async function (this: HTMLMediaElement) {
      if (playing.has(this)) return
      playing.add(this)
      this.dispatchEvent(new Event('play'))
    })
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
      if (playing.delete(this)) this.dispatchEvent(new Event('pause'))
    })
    return { playing, play }
  }
  const videoOf = async (side: 'own' | 'original') =>
    waitFor(() => {
      const v = screen.getByTestId(`reaction-${side}`).querySelector('video')
      expect(v).toBeTruthy()
      return v as HTMLVideoElement
    })

  it('names both people, each linked, with the reaction first; the words, the actions and the original’s page are there; dark to the top', async () => {
    open(VIDEO_REACTION, LANDSCAPE)
    const p = await player()
    expect(p.getAttribute('aria-label')).toBe('Theo Adeyemi’s reaction to Marcus Bell’s video')
    expect(p.dataset.lead).toBe('reaction')
    expect(within(p).getByRole('link', { name: 'Theo Adeyemi’s profile' }).getAttribute('href')).toBe('/app/u/theo')
    expect(within(p).getByRole('link', { name: 'Open Marcus Bell’s video' }).getAttribute('href')).toBe(`/app/post/${LANDSCAPE.id}`)
    expect(within(screen.getByTestId('reaction-own')).getByTestId('post-video')).toBeTruthy()
    expect(within(screen.getByTestId('reaction-original')).getByTestId('post-video')).toBeTruthy()
    expect(screen.getByTestId('post-caption').textContent).toBe('I followed the lowest sound. It was the toaster.')
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy()
    expect(within(p).getByRole('button', { name: /^More options for this post by Theo Adeyemi/ })).toBeTruthy()
    await waitFor(() => expect(meta.content).toBe(V8_ON_MEDIA_BAR))
    await noViolations(screen.getByTestId('post'))
  })

  it('long words from the reactor open in full on a tap; short ones have no More', async () => {
    const long = 'I kept going back to the bridge. '.repeat(8).trim()
    open({ ...VIDEO_REACTION, body: long }, LANDSCAPE)
    await player()
    const more = screen.getByRole('button', { name: 'More' })
    expect(screen.getByTestId('post-caption').hasAttribute('data-open')).toBe(false)
    fireEvent.click(more)
    expect(more.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByTestId('post-caption').hasAttribute('data-open')).toBe(true)
    cleanup()
    open(VIDEO_REACTION, LANDSCAPE)
    await player()
    expect(screen.queryByTestId('v8-cinema-caption-more')).toBeNull()
  })

  it('until it is known how the reaction was made, an empty stage with Close: never another look first; the reactions are read once', async () => {
    let settle: (v: Record<string, unknown>) => void = () => {}
    const takeSegments = vi.fn(() => new Promise<Record<string, unknown>>((r) => (settle = r)))
    const postTakes = vi.fn(async () => [])
    open(VIDEO_REACTION, LANDSCAPE, { takeSequencing: true }, { takeSegments, postTakes })
    const wait = await screen.findByTestId('v8-reaction-loading')
    expect(within(wait).getByRole('button', { name: 'Close' })).toBeTruthy()
    expect(within(wait).getByRole('status').textContent).toBe('Loading reaction')
    expect(screen.queryByTestId('reaction-player')).toBeNull()
    expect(document.querySelector('[data-variant="reaction"]')).toBeNull()
    await waitFor(() => expect(takeSegments).toHaveBeenCalled())
    settle({})
    await player()
    expect(screen.queryByTestId('v8-reaction-loading')).toBeNull()
    expect(postTakes.mock.calls.filter((c: unknown[]) => c[0] === LANDSCAPE.id)).toEqual([[LANDSCAPE.id]])
  })

  it('words on a card: their links open, and a tap on them shows the card full, then both again', async () => {
    open({ ...VIDEO_REACTION, media: null, body: 'Read https://example.com/bread first' } as Post, LANDSCAPE)
    const p = await player()
    const words = within(screen.getByTestId('reaction-own')).getByText(/first/)
    expect(within(words).getByRole('link').getAttribute('href')).toBe('https://example.com/bread')
    fireEvent.click(words)
    expect(p.dataset.full).toBe('reaction')
    fireEvent.click(words)
    expect(p.dataset.full).toBeUndefined()
  })

  it('one control plays both videos from the start, pauses both, and rests the shorter original at its end; neither has controls of its own', async () => {
    const { playing } = media()
    open(VIDEO_REACTION, LANDSCAPE, {}, LINKS)
    const own = await videoOf('own')
    const theirs = await videoOf('original')
    for (const [v, seconds] of [[own, 6], [theirs, 2]] as const) {
      expect(v.controls).toBe(false)
      Object.defineProperty(v, 'duration', { value: seconds })
    }
    expect(playing.size).toBe(0)
    fireEvent.click(screen.getByRole('button', { name: 'Play Theo Adeyemi’s reaction to Marcus Bell’s video' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Pause' })).toBeTruthy())
    expect([...playing].sort()).toEqual([own, theirs].sort())
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Resume' })).toBeTruthy())
    expect(playing.size).toBe(0)
    // Moving along the reaction moves the original with it; past its 2 seconds the original rests at its end.
    const bar = screen.getByRole('slider', { name: 'Reaction timeline' })
    fireEvent.change(bar, { target: { value: '1500' } })
    expect([own.currentTime, theirs.currentTime]).toEqual([1.5, 1.5])
    fireEvent.change(bar, { target: { value: '5000' } })
    expect([own.currentTime, theirs.currentTime]).toEqual([5, 2])
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }))
    await waitFor(() => expect(playing.has(own)).toBe(true))
    expect(playing.has(theirs)).toBe(false)
  })

  it('swap puts the original first without remounting either video; a tap shows one full, a second brings both back; each is said', async () => {
    open(VIDEO_REACTION, LANDSCAPE, {}, LINKS)
    const p = await player()
    const videos = [await videoOf('own'), await videoOf('original')]
    const said = () => screen.getByTestId('reaction-announce').textContent
    fireEvent.click(screen.getByRole('button', { name: 'Swap Theo’s reaction and Marcus’s video' }))
    expect(p.dataset.lead).toBe('original')
    expect(said()).toBe('Marcus’s video first')
    fireEvent.click(screen.getByRole('button', { name: 'Show Theo’s reaction full' }))
    expect(p.dataset.full).toBe('reaction')
    expect(said()).toBe('Showing Theo’s reaction')
    fireEvent.click(screen.getByRole('button', { name: 'Show Marcus’s video' }))
    expect(p.dataset.full).toBe('original')
    fireEvent.click(screen.getAllByRole('button', { name: 'Show both' })[0])
    expect(p.dataset.full).toBeUndefined()
    expect(said()).toBe('Showing both')
    expect([await videoOf('own'), await videoOf('original')]).toEqual(videos)
    expect(videos.every((v) => v.isConnected)).toBe(true)
  })

  it('the original’s sound goes full, lowered, muted, and is remembered on this device; the reaction’s own sound is untouched', async () => {
    open(VIDEO_REACTION, LANDSCAPE, {}, LINKS)
    const own = await videoOf('own')
    const theirs = await videoOf('original')
    const button = screen.getByTestId('reaction-original-sound')
    const seen = new Set<string>()
    for (let k = 0; k < 3; k++) {
      fireEvent.click(button)
      const level = button.dataset.level!
      seen.add(level)
      expect(button.getAttribute('aria-label')).toBe(`Marcus Bell’s sound: ${level}`)
      expect(theirs.muted).toBe(level === 'muted')
      if (level === 'lowered') expect(theirs.volume).toBeLessThan(1)
      expect([own.muted, own.volume]).toEqual([false, 1])
    }
    expect([...seen].sort()).toEqual(['full', 'lowered', 'muted'])
    while (button.dataset.level !== 'muted') fireEvent.click(button)
    cleanup()
    open(VIDEO_REACTION, LANDSCAPE, {}, LINKS)
    await player()
    expect(screen.getByTestId('reaction-original-sound').dataset.level).toBe('muted')
  })

  it('like, comment and share the reaction; React answers the original, only where its creator allows it', async () => {
    const like = vi.fn(async () => undefined)
    open(VIDEO_REACTION, LANDSCAPE, {}, { like, postMeta: async () => ({}), videoStatus: async () => VIDEO_STATUS }, true)
    await player()
    const actions = screen.getByTestId('post-actions')
    fireEvent.click(within(actions).getByTestId('like-action'))
    await waitFor(() => expect(like).toHaveBeenCalledWith(VIDEO_REACTION.id))
    expect(within(actions).getByTestId('like-action').getAttribute('aria-pressed')).toBe('true')
    expect(within(actions).getByTestId('comment-count').textContent).toBe('2 comments')
    expect(await within(actions).findByRole('button', { name: 'Share' })).toBeTruthy()
    expect(screen.getByRole('textbox', { name: /comment/i })).toBeTruthy()
    fireEvent.click(await within(actions).findByRole('button', { name: 'React to Marcus Bell’s video' }))
    const sheet = await screen.findByTestId('v8-react-sheet')
    expect(sheet.textContent).toContain('React to Marcus’s video.')
    cleanup()
    clearLoadCache()
    open(VIDEO_REACTION, LANDSCAPE, {}, { videoStatus: async () => VIDEO_STATUS }, false)
    await player()
    await act(async () => new Promise((r) => setTimeout(r, 40)))
    expect(screen.queryByTestId('v8-react')).toBeNull()
  })

  it('the other reactions to the same post: Next opens the next one, and they are listed below without this one', async () => {
    open(VIDEO_REACTION, LANDSCAPE, {}, { postTakes: async () => [VIDEO_REACTION, SECOND] })
    await player()
    await waitFor(() => expect(screen.getByTestId('v8-cinema-count').textContent).toBe('1 of 2'))
    const more = await screen.findByTestId('v8-post-reactions')
    expect(within(more).getAllByTestId('v8-reaction-item').map((a) => a.getAttribute('href'))).toEqual([`/app/post/${SECOND.id}`])
    expect((screen.getByRole('button', { name: 'Previous reaction' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Next reaction' }))
    await waitFor(() => expect(screen.getByTestId('post').getAttribute('data-post-id')).toBe(SECOND.id))
    expect((await player()).getAttribute('aria-label')).toBe('Ines Duarte’s reaction to Marcus Bell’s video')
  })

  it('a photo reaction (legacy) to a photo: both pictures with their descriptions, no play, sound or clock', async () => {
    open(PHOTO_REACTION, ORIGINAL)
    const p = await player()
    expect(p.dataset.state).toBe('still')
    expect(within(screen.getByTestId('reaction-own')).getByRole('img', { name: 'The same ridge under snow' })).toBeTruthy()
    expect(within(screen.getByTestId('reaction-original')).getByRole('img', { name: 'Photo by Marcus Bell' })).toBeTruthy()
    expect(within(p).getByRole('link', { name: 'Open Marcus Bell’s photo' }).getAttribute('href')).toBe(`/app/post/${ORIGINAL.id}`)
    for (const id of ['reaction-toggle', 'reaction-original-sound', 'reaction-scrubber']) expect(screen.queryByTestId(id)).toBeNull()
    fireEvent.click(screen.getByTestId('v8-cinema-swap'))
    expect(p.dataset.lead).toBe('original')
  })

  it('a written reaction (legacy): its words on its card, once', async () => {
    open(WORDS, ORIGINAL)
    await player()
    expect(screen.getByTestId('reaction-own').textContent).toContain('Wild garlic pesto, every spring.')
    expect(screen.getAllByText('Wild garlic pesto, every spring.')).toHaveLength(1)
  })

  it('a reaction to a written post: the original’s words on its card, linking to it', async () => {
    open(PHOTO_REACTION, TEXT)
    await player()
    const card = screen.getByTestId('reaction-original')
    expect(card.textContent).toContain(TEXT.body)
    expect(within(card).getByTestId('watch-original').getAttribute('href')).toBe(`/app/post/${TEXT.id}`)
  })

  it('an original that is gone: no Cinema cards; the page says so and keeps the reaction, its actions and a way back', async () => {
    open(PHOTO_REACTION, ORIGINAL, {}, { postReactions: async (ids: string[]) => Object.fromEntries(ids.map((i) => [i, { takes: 0, takeAllowed: false, reaction: { state: 'removed', originalCreator: MARCUS, original: null } }])) })
    const stage = await screen.findByTestId('v8-reaction-stage')
    await waitFor(() => expect(stage.textContent).toMatch(/no longer available|removed|deleted/i))
    expect(screen.queryByTestId('reaction-player')).toBeNull()
    expect(stage.textContent).toContain(PHOTO_REACTION.body)
    expect(within(stage).getAllByRole('link', { name: /Theo Adeyemi/ }).length).toBeGreaterThan(0)
    expect(within(screen.getByTestId('post-actions')).getByTestId('like-action')).toBeTruthy()
    expect(screen.getByTestId('nav-back')).toBeTruthy()
  })

  it('the 50/50 chip only while live_points and reaction_identity are both on', async () => {
    open(PHOTO_REACTION, ORIGINAL)
    await player()
    expect(screen.queryByTestId('reaction-split-badge')).toBeNull()
    cleanup()
    open(PHOTO_REACTION, ORIGINAL, { livePoints: true })
    await player()
    fireEvent.click(await screen.findByTestId('reaction-split-badge'))
    expect(screen.getByTestId('reaction-split-explanation').textContent).toContain('Marcus Bell')
  })

  // Founder, Dec 26: "why are 2 reaction videos showing? This part needs to be simplified".
  it('each video is on the page once: no take embed or identity line under the actions', async () => {
    open(VIDEO_REACTION, LANDSCAPE)
    await player()
    const page = screen.getByTestId('post')
    await act(async () => new Promise((r) => setTimeout(r, 20)))
    for (const id of ['reaction-embed', 'reaction-identity', 'reaction-original-card']) expect(within(page).queryByTestId(id)).toBeNull()
    expect(within(page).getAllByTestId('post-video')).toHaveLength(2)
    expect(within(page).getAllByTestId('watch-original')).toHaveLength(1)
  })

  it('a reaction that shares a comment still quotes it, once, linking to it', async () => {
    const quoted = { state: 'available', author: MARCUS, comment: { id: '00000000-0000-4000-c000-000000000001', postId: LANDSCAPE.id, body: 'Front row next time.', createdAt: ago(5) } }
    open(VIDEO_REACTION, LANDSCAPE, { conversationsAvailable: true }, { takeComments: async (ids: string[]) => Object.fromEntries(ids.map((i) => [i, quoted])) })
    await player()
    const quote = await screen.findByTestId('take-comment')
    expect(quote.textContent).toContain('Front row next time.')
    expect(quote.textContent).toContain('Marcus Bell')
    expect(screen.getAllByTestId('take-comment')).toHaveLength(1)
    expect(screen.getByTestId('post').contains(quote)).toBe(true)
  })

  it('a recorded reaction: its clips play in order as one sequence with the original, once', async () => {
    const { playing } = media()
    const pieces = [
      { position: 1, placement: 'alongside', atMs: 0, text: null, clip: true, durationMs: 5000 },
      { position: 2, placement: 'after', atMs: null, text: null, clip: true, durationMs: 3000 },
    ]
    open(VIDEO_REACTION, LANDSCAPE, { takeSequencing: true }, {
      ...LINKS,
      takeSegments: async (ids: string[]) => (ids.includes(VIDEO_REACTION.id) ? { [VIDEO_REACTION.id]: pieces } : {}),
      takeClipLinks: async () => ({ [`${VIDEO_REACTION.id}:1`]: { src: 'https://x.test/1.mp4', poster: null }, [`${VIDEO_REACTION.id}:2`]: { src: 'https://x.test/2.mp4', poster: null } }),
    })
    const clips = await waitFor(() => {
      const list = within(screen.getByTestId('reaction-own')).getAllByTestId('reaction-clip') as HTMLVideoElement[]
      expect(list).toHaveLength(2)
      return list
    })
    const page = screen.getByTestId('post')
    expect(within(page).getAllByTestId('reaction-player')).toHaveLength(1)
    expect(within(page).getAllByTestId('reaction-original-video')).toHaveLength(1)
    expect(within(page).getAllByTestId('watch-original')).toHaveLength(1)
    expect(within(page).queryByTestId('reaction-embed')).toBeNull()
    expect(within(page).queryByTestId('post-video')).toBeNull()
    fireEvent.click(screen.getByTestId('reaction-toggle'))
    await waitFor(() => expect(playing.has(clips[0])).toBe(true))
    expect(playing.has(screen.getByTestId('reaction-original-video') as HTMLVideoElement)).toBe(true)
    expect(playing.has(clips[1])).toBe(false)
    playing.delete(clips[0])
    fireEvent.ended(clips[0])
    await waitFor(() => expect(playing.has(clips[1])).toBe(true))
    expect(playing.has(clips[0])).toBe(false)
    playing.delete(clips[1])
    fireEvent.ended(clips[1])
    await waitFor(() => expect(screen.getByRole('button', { name: 'Watch Theo Adeyemi\'s reaction to Marcus Bell\'s video again' })).toBeTruthy())
    expect(within(page).getByTestId('post-actions')).toBeTruthy()
  })
})

describe('an opened reaction with design_v3 off', () => {
  it('is today’s classic reaction post: no Cinema cards', async () => {
    const PHOTO_REACTION: Post = { ...REACTION, id: '00000000-0000-4000-b000-000000000086', media: { kind: 'photo', path: 'p/r.jpg', width: 1080, height: 1350, alt: null } as never }
    renderApp(
      makeApi(
        { reactions: true, reactionsAvailable: true, reactionIdentity: true },
        {
          post: async (id: string) => (id === PHOTO_REACTION.id ? PHOTO_REACTION : null),
          postReactions: async () => ({ [PHOTO_REACTION.id]: { takes: 0, takeAllowed: false, reaction: { state: 'available', originalCreator: MARCUS, original: { id: ORIGINAL.id, author: MARCUS, body: ORIGINAL.body, createdAt: ORIGINAL.createdAt, media: ORIGINAL.media } } } }) as never,
          comments: async () => [],
        } as never,
      ),
      `/app/post/${PHOTO_REACTION.id}`,
    )
    await waitFor(() => expect(screen.getByTestId('post').getAttribute('data-post-id')).toBe(PHOTO_REACTION.id))
    await waitFor(() => expect(screen.queryByTestId(/^reaction-(immersive|split-card|embed)$/)).toBeTruthy())
    expect(screen.getByTestId('post').getAttribute('data-v8')).toBeNull()
    expect(screen.queryByTestId('v8-cinema-swap')).toBeNull()
    expect(document.querySelector('.cine')).toBeNull()
  })
})
