// @vitest-environment jsdom
// v8 redesign, the "other" bucket (design_v3): the post page, Top reactions (every state), the React sheet, Settings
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
import { V8_ON_MEDIA_BAR, clock, shortCount, splitHeadline } from './otherShared'
import { TOP_REACTIONS_PATH } from './topReactionsPath'

const css = readFileSync(join(__dirname, 'other.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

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
  it('splitHeadline: the first line, a sentence, or a break at punctuation; the rest goes to the body', () => {
    expect(splitHeadline('Figs\nfrom the market')).toEqual({ head: 'Figs', rest: 'from the market' })
    expect(splitHeadline('First light over the ridge, after a four-hour climb in the dark.')).toEqual({ head: 'First light over the ridge', rest: 'after a four-hour climb in the dark.' })
    expect(splitHeadline('Short one.')).toEqual({ head: 'Short one.', rest: '' })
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
  it('v8 layout: the headline, the counts pill, React, and the reactions rail; the status bar goes dark over the photo', async () => {
    setSkin(skin)
    renderApp(api(), `/app/post/${ORIGINAL.id}`)
    await waitFor(() => expect(screen.getByTestId('post').getAttribute('data-variant')).toBe('v8-detail'))
    const article = screen.getByTestId('post')
    expect(document.querySelector('[data-v8-page="post"]')).toBeTruthy()
    expect(within(article).getByTestId('post-caption').textContent).toContain('First light over the ridge')
    expect(within(article).getByTestId('post-actions')).toBeTruthy()
    expect(screen.getByTestId('nav-back').getAttribute('aria-label')).toBeTruthy()
    const rail = await screen.findByTestId('v8-post-reactions')
    // The rail draws its heading before the reaction count is read: wait for the count itself.
    await waitFor(() => expect(within(rail).getByRole('heading').textContent).toBe('1 reaction'))
    await waitFor(() => expect(meta.content).toBe(V8_ON_MEDIA_BAR))
  })
  it('v8.1 blog reading page: a story under the hero and headline, set for reading, with hidden ad slots; then the counts and reactions', async () => {
    setSkin(skin)
    const story = ['The furnace was heated seven times hotter.', '## Into the fire', '> We will not serve your gods.', 'They walked in the flames, unbound.', 'A fourth figure walked with them.', 'Not a hair of their heads was singed.', '---', 'They came out without even the smell of smoke.'].join('\n\n')
    const extras = vi.fn(async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, { skin: 'saffron', story }])))
    renderApp(makeApi({ ...V3, reactions: true, reactionsAvailable: true }, { ...(api() as unknown as Record<string, unknown>), postExtras: extras } as never), `/app/post/${ORIGINAL.id}`)
    const read = await screen.findByTestId('v8-post-story')
    const article = screen.getByTestId('post')
    expect(article.hasAttribute('data-story')).toBe(true)
    expect(screen.getByTestId('v8-post-readtime').textContent).toContain('1 min read')
    // Hero, headline, then the story, then the counts.
    const hero = within(article).getByTestId('v8-post-hero')
    const cap = within(article).getByTestId('post-caption')
    const actions = within(article).getByTestId('post-actions')
    expect(hero.compareDocumentPosition(cap) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(cap.compareDocumentPosition(read) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(read.contains(actions)).toBe(true)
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
    await waitFor(() => expect(within(rail).getByRole('heading').textContent).toBe('1 reaction'))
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
  // FA-05 applies to the post page under design_v3 (founder decision, Dec 25 2026, "Hybrid"): the media fully first, the
  // author line and the caption after it, below its bottom edge; a video at the full width with its controls clear.
  it.each(['photo', 'video'] as const)('FA-05: a %s post’s media comes first, the author line and the caption after it', async (kind) => {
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
    // Reading order: media, author line, caption, the counts pill; none of them inside the media block.
    expect(after(media, who) && after(who, caption) && after(caption, actions)).toBe(true)
    for (const n of [who, caption, actions]) expect(hero.contains(n)).toBe(false)
  })
  // v8.3 (founder, Dec 27: the picture "magnified" when a post was opened): the post page frames the picture exactly as
  // the Home card does (tileShape.ts frameRatio from the stored width and height).
  it.each([
    ['a landscape photo', { kind: 'photo', width: 1920, height: 1080, description: 'Poster' }, '1.778'],
    ['a portrait photo', { kind: 'photo', width: 1080, height: 1920, description: 'Tall' }, '0.800'],
    ['a landscape video', { kind: 'video', width: 1280, height: 720, description: null, durationMs: 3000, poster: true }, '1.778'],
    ['a portrait video', { kind: 'video', width: 720, height: 1280, description: null, durationMs: 3000, poster: true }, '0.800'],
  ])('v8.3: %s keeps the Home card’s shape on its page', async (_name, media, ratio) => {
    setSkin(skin)
    const post: Post = { ...ORIGINAL, media: media as unknown as Post['media'] }
    renderApp(makeApi({ ...V3, reactions: true }, { post: async () => post, postTakes: async () => [], comments: async () => [], videoLinks: async () => ({}) } as never), `/app/post/${ORIGINAL.id}`)
    const hero = await screen.findByTestId('v8-post-hero')
    const { frameRatio } = await import('./tileShape')
    expect(hero.dataset.ratio).toBe(ratio)
    expect(hero.style.getPropertyValue('--v8o-ratio')).toBe(String(frameRatio(post.media, true)))
    expect(frameRatio(post.media, true).toFixed(3)).toBe(ratio)
  })
})

describe('the post page’s media first (FA-05 on the post page, founder decision Dec 25 2026): other.css', () => {
  const rule = (selector: string) => {
    const at = css.indexOf(`${selector} {`)
    expect(at, selector).toBeGreaterThan(-1)
    return css.slice(at, css.indexOf('}', at))
  }
  it('the author line and the caption start below the media: no pull-up over it', () => {
    expect(css).not.toMatch(/\.v8o-post-body[^{]*\{[^}]*margin-top:\s*-/)
    expect(rule(":root[data-design-v3] .v8o-post[data-media='photo'] .v8o-post-body,\n:root[data-design-v3] .v8o-post[data-media='video'] .v8o-post-body")).toMatch(/margin-top: 0;/)
  })
  it('v8.3 (founder, Dec 27: "keep the size the same"): the photo and the video keep the Home card’s shape and framing, full width, never a taller cropped hero', () => {
    const frame = rule(":root[data-design-v3] .v8o-hero [data-testid='post-photo'],\n:root[data-design-v3] .v8o-hero [data-testid='post-video'] > [data-ratio]")
    expect(frame).toMatch(/aspect-ratio: var\(--v8o-ratio\) !important;/)
    expect(frame).toMatch(/width: 100% !important;/)
    expect(frame).toMatch(/height: auto !important;/)
    expect(frame).toMatch(/min-height: 0 !important;/)
    expect(frame).toMatch(/max-height: none !important;/)
    // The old taller hero (a fixed height and minimum that cropped and zoomed a landscape picture) is gone.
    expect(css).not.toMatch(/min-height: 420px/)
    expect(css).not.toMatch(/min\(62vh, 520px\)/)
    expect(css).not.toMatch(/min\(70vh, 600px\)/)
    // A video fills that frame as on the Home card (cover); full screen still shows it whole.
    expect(rule(':root[data-design-v3] .v8o-hero video')).toMatch(/object-fit: cover;/)
    expect(rule(':root[data-design-v3] .v8o-hero video:fullscreen')).toMatch(/object-fit: contain;/)
    expect(css).not.toMatch(/\.v8o-hero \[data-testid='post-video'\] \{/)
  })
  it('nothing covers a video’s controls; a photo keeps only a short soft edge', () => {
    expect(rule(":root[data-design-v3] .v8o-post[data-media='video'] .v8o-hero-fade")).toMatch(/display: none;/)
    expect(rule(':root[data-design-v3] .v8o-hero-fade')).toMatch(/height: 56px;/)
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

describe.each(['light', 'dark'] as const)('Activity, New posts, %s skin', (skin) => {
  it('a New posts view lists them ("posted"); opening one marks it read', async () => {
    setSkin(skin)
    const marked: string[][] = []
    renderApp(feedApi({ ...V3, ...FEED_SWITCHES }, { readThrough: null, items: [newPost('n1', 1, true), newPost('n2', 30, false)] }, { markActivityRead: async (k: string[]) => void marked.push(k) } as never), '/app/activity')
    const chip = await screen.findByTestId('activity-filter-posts')
    expect(chip.textContent).toBe('New posts')
    fireEvent.click(chip)
    const rows = await screen.findAllByTestId('activity-row')
    expect(rows).toHaveLength(2)
    expect(rows[0].getAttribute('data-kind')).toBe('post')
    expect(rows[0].textContent).toContain('Marcus Bell posted')
    expect(rows[0].getAttribute('data-unread')).toBe('true')
    fireEvent.click(within(rows[0]).getByRole('link'))
    await waitFor(() => expect(marked).toEqual([['n1']]))
  })
  it('the read fails: no New posts view (it shows only when the read answers)', async () => {
    setSkin(skin)
    renderApp(feedApi({ ...V3, ...FEED_SWITCHES }, null, { activityNewPosts: async () => { throw new Error('boom') } } as never), '/app/activity')
    await screen.findByTestId('activity-filter')
    await act(async () => new Promise((r) => setTimeout(r, 20)))
    expect(screen.queryByTestId('activity-filter-posts')).toBeNull()
  })
  it('null: no New posts view', async () => {
    setSkin(skin)
    renderApp(feedApi({ ...V3, ...FEED_SWITCHES }, null), '/app/activity')
    await screen.findByTestId('activity-filter')
    await act(async () => new Promise((r) => setTimeout(r, 20)))
    expect(screen.queryByTestId('activity-filter-posts')).toBeNull()
  })
})

describe('Activity with design_v3 off', () => {
  it('the new-posts read is never made and there is no New posts view', async () => {
    const read = vi.fn(async () => ({ readThrough: null, items: [newPost('n1', 1, true)] }))
    renderApp(feedApi({ designV2: true, ...FEED_SWITCHES }, null, { activityNewPosts: read } as never), '/app/activity')
    await screen.findByTestId('activity-filter')
    await act(async () => new Promise((r) => setTimeout(r, 20)))
    expect(read).not.toHaveBeenCalled()
    expect(screen.queryByTestId('activity-filter-posts')).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// Splitpost v8.3: the reaction view (reactionView.tsx). Stacked by default (nothing covers anything), picture in
// picture on request (remembered on this device), the original at its own shape and never cropped.
describe.each(['light', 'dark'] as const)('the reaction view, %s skin', (skin) => {
  const LANDSCAPE: Post = { ...ORIGINAL, id: '00000000-0000-4000-b000-000000000084', body: 'Rehearsal, from the back row.', media: { kind: 'video', width: 1920, height: 1080, description: null, durationMs: 2000, poster: false } as never }
  const TEXT: Post = { ...ORIGINAL, id: '00000000-0000-4000-b000-000000000104', body: 'Hot take: the best bread is the one you share.', media: null }
  const VIDEO_REACTION: Post = { ...REACTION, id: '00000000-0000-4000-b000-000000000085', body: 'I followed the lowest sound. It was the toaster.', media: { kind: 'video', width: 720, height: 1280, description: null, durationMs: 6000, poster: false } as never }
  const PHOTO_REACTION: Post = { ...REACTION, id: '00000000-0000-4000-b000-000000000086', media: { kind: 'photo', path: 'p/r.jpg', width: 1080, height: 1350, alt: null } as never }
  const WORDS: Post = { ...REACTION, id: '00000000-0000-4000-b000-000000000087', body: 'Wild garlic pesto, every spring.', media: null }
  const asOriginal = (p: Post) => ({ id: p.id, author: p.author, body: p.body, createdAt: p.createdAt, media: p.media })
  const open = (reaction: Post, original: Post, switches: Partial<Features> = {}, extra: Record<string, unknown> = {}) => {
    setSkin(skin)
    renderApp(
      makeApi(
        { ...V3, reactions: true, reactionsAvailable: true, reactionIdentity: true, takeV2: true, videoPosts: true, videoPlayback: true, ...switches },
        {
          post: async (id: string) => (id === reaction.id ? reaction : id === original.id ? original : null),
          postTakes: async () => [],
          postReactions: async (ids: string[]) => Object.fromEntries(ids.map((i) => [i, i === reaction.id ? { takes: 0, takeAllowed: false, reaction: { state: 'available', originalCreator: original.author, original: asOriginal(original) } } : { takes: 0, takeAllowed: false, reaction: null }])) as never,
          comments: async () => [],
          ...extra,
        } as never,
      ),
      `/app/post/${reaction.id}`,
    )
  }
  const frame = () => screen.findByTestId('v8-reaction-frame')

  it('a video reaction to a landscape video: stacked by default, the original full width at 16:9 and never cropped, the reaction under it', async () => {
    open(VIDEO_REACTION, LANDSCAPE)
    const f = await frame()
    expect(f.dataset.layout).toBe('stacked')
    expect(f.dataset.shape).toBe('landscape')
    expect(f.dataset.flow).toBe('stack')
    const original = within(f).getByTestId('v8-rxf-original')
    const reaction = within(f).getByTestId('v8-rxf-reaction')
    expect(Number(original.style.aspectRatio)).toBeCloseTo(16 / 9, 3)
    expect(Number(reaction.style.aspectRatio)).toBeCloseTo(4 / 3, 3)
    // Each in its own cell: the original comes first and nothing sits over it (no window in this layout).
    expect(original.compareDocumentPosition(reaction) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(f).queryByTestId('v8-rxf-swap')).toBeNull()
    // The original's video and photo are fitted (contain) in their frame; the CSS says so for every place it can show.
    expect(css).toMatch(/\.v8o-rxf-media, \.v8o-rxf-main\) video \{[^}]*object-fit: contain/)
    expect(css).toMatch(/\.v8o-rxf-cell\[data-side='original'\], \.v8o-rxf-main\) img \{[^}]*object-fit: contain !important/)
    // The reaction's video plays and counts as before; the original's plays here as a preview.
    expect(within(original).getByTestId('post-video')).toBeTruthy()
    expect(within(reaction).getByTestId('post-video')).toBeTruthy()
    // The chips: the original's links to its page; both say whose and what.
    const chip = within(original).getByRole('link', { name: 'Open Marcus Bell’s original video' })
    expect(chip.getAttribute('href')).toBe(`/app/post/${LANDSCAPE.id}`)
    expect(within(reaction).getByTestId('v8-rxf-reaction-chip-sub').textContent).toBe('Video reaction')
    // The colour block: who reacted to what, and the words in capitals.
    expect(screen.getByTestId('v8-reacted-to').textContent).toContain('reacted to “Rehearsal, from the back row.”')
    expect(screen.getByTestId('post-caption').textContent).toContain('I followed the lowest sound. It was the toaster.')
    await noViolations(screen.getByTestId('post'))
  })

  it('picture in picture on request: remembered on this device; the frame keeps the original’s shape; the window swaps and moves', async () => {
    open(VIDEO_REACTION, LANDSCAPE)
    await frame()
    fireEvent.click(screen.getByRole('button', { name: 'Picture in picture' }))
    expect(window.localStorage.getItem('splitpost.reaction_layout')).toBe('pip')
    const f = screen.getByTestId('v8-reaction-frame')
    expect(f.dataset.layout).toBe('pip')
    expect(Number(f.style.getPropertyValue('--rxf-r'))).toBeCloseTo(16 / 9, 3)
    const pip = within(f).getByTestId('v8-rxf-swap')
    // The window keeps its own shape (the portrait reaction's), and is small (30% of the width, CSS).
    expect(Number(pip.dataset.ratio)).toBeCloseTo(9 / 16, 2)
    expect(css).toMatch(/\.v8o-rxf-pip \{[^}]*width: 30%/)
    expect(pip.getAttribute('aria-label')).toBe('Show Theo Adeyemi’s video reaction larger')
    expect(pip.dataset.corner).toBe('top-right')
    fireEvent.click(pip)
    expect(f.dataset.main).toBe('reaction')
    expect(screen.getByTestId('v8-rxf-status').textContent).toBe('Showing Theo Adeyemi’s video reaction larger')
    expect(within(f).getByTestId('v8-rxf-swap').getAttribute('aria-label')).toBe('Show Marcus Bell’s original video larger')
    fireEvent.click(screen.getByTestId('v8-rxf-move'))
    expect(within(f).getByTestId('v8-rxf-swap').dataset.corner).toBe('bottom-right')
    cleanup()
    // Opened again: picture in picture, as last chosen.
    open(VIDEO_REACTION, LANDSCAPE)
    expect((await frame()).dataset.layout).toBe('pip')
    fireEvent.click(screen.getByTestId('reaction-layout-stacked'))
    expect(window.localStorage.getItem('splitpost.reaction_layout')).toBeNull()
    expect(screen.getByTestId('v8-reaction-frame').dataset.layout).toBe('stacked')
  })

  it('a photo reaction to a portrait photo: side by side at the original’s height; Swap puts the reaction first', async () => {
    open(PHOTO_REACTION, ORIGINAL)
    const f = await frame()
    expect(f.dataset.flow).toBe('side')
    expect(f.dataset.shape).toBe('portrait')
    expect(Number(within(f).getByTestId('v8-rxf-original').style.aspectRatio)).toBeCloseTo(0.8, 3)
    expect(Number(within(f).getByTestId('v8-rxf-reaction').style.aspectRatio)).toBeCloseTo(0.8, 3)
    expect(within(f).getByRole('img', { name: 'Marcus Bell’s original photo' })).toBeTruthy()
    expect(within(f).getByRole('img', { name: 'Theo Adeyemi’s photo reaction' })).toBeTruthy()
    const swap = screen.getByRole('button', { name: 'Swap Marcus Bell’s original and Theo Adeyemi’s reaction' })
    fireEvent.click(swap)
    expect(f.dataset.first).toBe('reaction')
    const cells = within(f).getByTestId('v8-rxf-cells').children
    expect(cells[0].getAttribute('data-side')).toBe('reaction')
    expect(screen.getByTestId('v8-rxf-status').textContent).toBe('Theo Adeyemi’s reaction first')
  })

  it('a written reaction: the original alone (no window, no layout row), the words in the colour block', async () => {
    open(WORDS, ORIGINAL)
    const f = await frame()
    expect(within(f).queryByTestId('v8-rxf-reaction')).toBeNull()
    expect(screen.queryByTestId('reaction-layout-bar')).toBeNull()
    expect(screen.getByTestId('post-caption').textContent).toContain('Wild garlic pesto, every spring.')
  })

  it('a reaction to a written post: the original’s words on its colour, linking to it; Stacked only (a window would cover the words)', async () => {
    open(PHOTO_REACTION, TEXT)
    const f = await frame()
    expect(f.dataset.shape).toBe('text')
    const card = within(f).getByTestId('v8-rxf-original')
    expect(card.getAttribute('href')).toBe(`/app/post/${TEXT.id}`)
    expect(card.getAttribute('aria-label')).toBe('Open Marcus Bell’s original post: Hot take: the best bread is the one you share.')
    expect(within(card).getByTestId('v8-rxf-words').textContent).toBe(TEXT.body)
    expect(screen.queryByTestId('reaction-layout-pip')).toBeNull()
    window.localStorage.setItem('splitpost.reaction_layout', 'pip')
    cleanup()
    open(PHOTO_REACTION, TEXT)
    expect((await frame()).dataset.layout).toBe('stacked')
  })

  it('the 50/50 chip only while live_points and reaction_identity are both on', async () => {
    open(PHOTO_REACTION, ORIGINAL)
    await frame()
    expect(screen.queryByTestId('v8-split-chip')).toBeNull()
    cleanup()
    open(PHOTO_REACTION, ORIGINAL, { livePoints: true })
    await frame()
    expect(await screen.findByTestId('v8-split-chip')).toBeTruthy()
  })

  // v8.3 (founder, Dec 26: "why are 2 reaction videos showing? This part needs to be simplified"): the page's stage plays
  // the reaction with its original; under the actions there is no second copy (the take's embed and its identity line).
  it('one original on the page: no take embed or identity line under the actions (the stage shows both people and both videos)', async () => {
    open(VIDEO_REACTION, LANDSCAPE)
    const f = await frame()
    const page = screen.getByTestId('post')
    await act(async () => new Promise((r) => setTimeout(r, 20)))
    expect(within(page).queryByTestId('reaction-embed')).toBeNull()
    expect(within(page).queryByTestId('reaction-identity')).toBeNull()
    expect(within(page).queryByTestId('reaction-original-card')).toBeNull()
    // Two videos in all: the original's (in the frame, once) and the reaction's.
    expect(within(page).getAllByTestId('post-video')).toHaveLength(2)
    expect(within(within(f).getByTestId('v8-rxf-original')).getAllByTestId('post-video')).toHaveLength(1)
    expect(within(page).getAllByRole('link', { name: 'Open Marcus Bell’s original video' })).toHaveLength(1)
    // The colour block still says who reacted to what, once.
    expect(within(page).getAllByTestId('v8-reacted-to')).toHaveLength(1)
  })

  it('a reaction that shares a comment still quotes it, once, in the colour block', async () => {
    const quoted = { state: 'available', author: MARCUS, comment: { id: '00000000-0000-4000-c000-000000000001', postId: LANDSCAPE.id, body: 'Front row next time.', createdAt: ago(5) } }
    open(VIDEO_REACTION, LANDSCAPE, { conversationsAvailable: true }, { takeComments: async (ids: string[]) => Object.fromEntries(ids.map((i) => [i, quoted])) })
    await frame()
    const quote = await screen.findByTestId('take-comment')
    expect(quote.textContent).toContain('Front row next time.')
    expect(screen.getAllByTestId('take-comment')).toHaveLength(1)
    expect(screen.getByTestId('v8-reaction-box').contains(quote)).toBe(true)
    expect(screen.queryByTestId('reaction-embed')).toBeNull()
  })

  it('a recorded reaction: its own player plays it with the original, once; nothing repeats it under the actions', async () => {
    const pieces = [
      { position: 1, placement: 'alongside', atMs: 0, text: null, clip: true, durationMs: 5000 },
      { position: 2, placement: 'after', atMs: null, text: null, clip: true, durationMs: 3000 },
    ]
    open(VIDEO_REACTION, LANDSCAPE, { takeSequencing: true }, {
      takeSegments: async (ids: string[]) => (ids.includes(VIDEO_REACTION.id) ? { [VIDEO_REACTION.id]: pieces } : {}),
      takeClipLinks: async () => ({ [`${VIDEO_REACTION.id}:1`]: { src: 'https://x.test/1.mp4', poster: null }, [`${VIDEO_REACTION.id}:2`]: { src: 'https://x.test/2.mp4', poster: null } }),
      videoLinks: async (ids: string[]) => Object.fromEntries(ids.map((i) => [i, { src: `https://x.test/${i}.mp4`, poster: null }])),
    })
    const stage = await screen.findByTestId('v8-reaction-stage')
    const page = screen.getByTestId('post')
    await within(stage).findByTestId('recorded-reaction')
    await act(async () => new Promise((r) => setTimeout(r, 20)))
    expect(screen.queryByTestId('v8-reaction-frame')).toBeNull()
    expect(within(page).getAllByTestId('recorded-reaction')).toHaveLength(1)
    expect(within(page).getAllByTestId('reaction-player')).toHaveLength(1)
    expect(within(page).getAllByTestId('reaction-original')).toHaveLength(1)
    expect(within(page).getAllByTestId('watch-original')).toHaveLength(1)
    expect(within(page).queryByTestId('reaction-embed')).toBeNull()
    // Who reacted to whom: said once, by the stage's own header.
    expect(within(page).getAllByTestId('reaction-identity')).toHaveLength(1)
    expect(stage.contains(within(page).getByTestId('reaction-identity'))).toBe(true)
    // The actions are still there, after the stage.
    expect(within(page).getByTestId('post-actions')).toBeTruthy()
  })
})

describe('the reaction view with design_v3 off', () => {
  it('is today’s classic reaction post: no v8 frame or layout row', async () => {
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
    expect(screen.queryByTestId('v8-reaction-frame')).toBeNull()
    expect(screen.queryByTestId('reaction-layout-bar')).toBeNull()
  })
})
