// @vitest-environment jsdom
// v8 redesign, Profile + Create (design_v3 only): someone else's profile (cover, the ringed portrait, the name once,
// "@handle • topic • Member since", Follow, Add to Clique and Support, Posts and Reactions with their counts, the
// masonry and the reaction rows), your own profile (the three number tiles, Posts, Reactions and Saved, Settings and
// Help & support), the Support sheet's head and Preview tag, the Create sheet's colour tiles, the media-first composer
// with Post at the top right and the feed preview, and the app's shared Sheet in the v8 look; in both skins, and with
// design_v3 off the page exactly as before. Against the real members area with an in-memory data layer.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AuthProvider } from '../../auth/AuthProvider'
import MemberRoutes from '../MemberRoutes'
import { clearLoadCache } from '../loadCache'
import { clearSessionCaches } from '../sessionCaches'
import { forgetKeptGrids } from '../profileGrid'
import { THEME_ATTRIBUTE, THEME_KEY, resetThemeForTests } from '../theme'
import { DESIGN_ATTRIBUTE, DESIGN_V3_ATTRIBUTE } from '../designV2'
import type { AppApi, Features, Member, Post } from '../api'
import { memberSinceLabel } from './profileCreateSkin'
import { videoLimitLabel } from './createV8'

vi.mock('../photoPrep', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../photoPrep')>()
  return {
    ...actual,
    preparePhoto: vi.fn(async () => ({ blob: new Blob(['jpeg'], { type: 'image/jpeg' }), preview: 'blob:preview', width: 1600, height: 1200 })),
  }
})

const ME = { id: '00000000-0000-4000-8000-000000000001', username: 'ada', displayName: 'Ada Okafor' }
const NOOR = { id: '00000000-0000-4000-8000-000000000031', username: 'noor', displayName: 'Noor Haddad' }
const PRIYA = { id: '00000000-0000-4000-8000-000000000032', username: 'priya', displayName: 'Priya Shah' }
const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()
const PHOTO = { kind: 'photo', width: 1200, height: 1500, description: null } as never

const post = (id: string, body: string, author = NOOR, media: Post['media'] = null, likes = 0): Post => ({
  id,
  author,
  body,
  createdAt: ago(3),
  likeCount: likes,
  commentCount: 0,
  likedByMe: false,
  authorInMyClique: false,
  isMine: author.id === ME.id,
  media,
})
const member = (who: typeof ME, extra: Partial<Member> = {}): Member => ({
  ...who,
  postCount: 7,
  followerCount: 1240,
  followingCount: 310,
  followedByMe: false,
  inMyClique: false,
  isMe: who.id === ME.id,
  ...extra,
})
const NOOR_POSTS = [post('n1', 'A sketchbook in every bag', NOOR, PHOTO, 391), post('n2', 'Ten-minute prompt: the view from your window.', NOOR, null, 88)]
const NOOR_REACTIONS = [post('r1', 'Same bag, plus a sketchbook.', NOOR, null, 2100)]
const MY_POSTS = [post('m1', 'Three things that went okay today', ME, null, 54)]
const MY_REACTIONS = [post('mr1', 'Drew a leaf.', ME, null, 22)]
const SAVED = [post('s1', 'Draw one leaf, life-size', NOOR, PHOTO, 109)]

function makeApi(switches: Partial<Features>, over: Partial<AppApi> & Record<string, unknown> = {}) {
  const log: string[] = []
  const known: Partial<AppApi> & Record<string, unknown> = {
    accessState: async () => ({ status: 'active', expiresAt: null }),
    ownProfile: async () => ({ ...ME, createdAt: ago(48) }) as never,
    me: async () => ({ id: ME.id, username: ME.username, displayName: ME.displayName, complete: true, followingCount: 4, followerCount: 5, cliqueCount: 2, postCount: 1 }),
    myMilestones: async () => ({ welcomeCompletedAt: ago(40), tourCompletedAt: ago(40), tourDismissedAt: null }) as never,
    myDetails: async () => ({ identity: 'both', bio: null, followReason: null, topics: [], onboarded: true }) as never,
    feedbackAccess: async () => ({ available: true, founder: false }),
    moderationAccess: async () => ({ available: true, moderator: false }),
    features: async () =>
      ({ ads: false, sharing: true, videoPosts: false, videoPlayback: false, photos: true, rewards: true, profileGrid: true, profileReactions: true, ...switches }) as Features,
    myNotices: async () => [],
    relationships: async () => [
      { ...PRIYA, followedByMe: true, inMyClique: true },
      { ...NOOR, followedByMe: true, inMyClique: true },
    ] as never,
    unseenCreators: async () => [],
    following: async () => [],
    postMeta: async () => ({}),
    photoLinks: async () => ({}),
    avatarLinks: async () => ({}),
    coverLinks: async (ids: string[]) => (ids.includes(NOOR.id) ? { [NOOR.id]: { url: '/cover.jpg', focalX: 0.5, focalY: 0.5, updatedAt: null } } : {}),
    videoLinks: async () => ({}),
    photoStatus: async () => true,
    member: async (u: string) => (u === ME.username ? member(ME, { followerCount: 5, followingCount: 4 }) : u === NOOR.username ? member(NOOR) : null),
    memberPosts: async (id: string) => (id === NOOR.id ? NOOR_POSTS : MY_POSTS),
    memberPostsOfKind: async (id: string, kind: 'originals' | 'reactions', before?: unknown) =>
      before ? [] : id === NOOR.id ? (kind === 'originals' ? NOOR_POSTS : NOOR_REACTIONS) : kind === 'originals' ? MY_POSTS : MY_REACTIONS,
    memberPostCounts: async (id: string) => (id === NOOR.id ? { originals: 48, reactions: 6, reposts: 0 } : { originals: 3, reactions: 2, reposts: 0 }),
    memberDetails: async (id: string) => ({ identity: null, bio: id === NOOR.id ? 'A sketchbook in every bag.' : null, followReason: null, topics: [] }) as never,
    memberWebsite: async () => null,
    memberShares: async () => [],
    savedPosts: async (before?: unknown) => (before ? [] : SAVED),
    supportIntent: async () => null,
    postReactions: async (ids: string[]) =>
      Object.fromEntries(
        ids.map((i) => [
          i,
          {
            takes: 0,
            takeAllowed: false,
            reaction: i === 'r1' || i === 'mr1' ? ({ state: 'available', originalCreator: PRIYA, original: { id: 'o1', author: PRIYA, body: 'Original', createdAt: ago(9), media: null } } as never) : null,
          },
        ]),
      ),
    memberSince: async (id: string) => (id === NOOR.id ? '2026-03-14T10:00:00Z' : id === ME.id ? '2026-12-02T10:00:00Z' : null),
    ...over,
  }
  const api = new Proxy(known, {
    get: (t, k: string) => {
      const f = k in t ? (t[k] as unknown) : async () => null
      if (typeof f !== 'function') return f
      return (...args: unknown[]) => {
        log.push(k)
        return (f as (...a: unknown[]) => unknown)(...args)
      }
    },
    has: (t, k) => k in t,
  }) as unknown as AppApi
  return { api, log }
}

const SESSION = { access_token: 't', refresh_token: 'r', user: { id: ME.id, email: 'ada@example.test' } }
const auth = {
  auth: {
    getSession: async () => ({ data: { session: SESSION }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
  },
} as unknown as SupabaseClient

function renderAt(path: string, api: AppApi) {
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

const V3 = { designV2: true, designV3: true, ux13Layout: true, ux13Navigation: true, followLists: true, followListsPublic: true, reactions: true, reactionsAvailable: true }
const OFF = { designV2: true, ux13Layout: true, ux13Navigation: true, followLists: true, followListsPublic: true, reactions: true, reactionsAvailable: true }
const SKINS = ['light', 'dark'] as const
const tabNames = () => within(screen.getByTestId('profile-tabs')).getAllByRole('tab').map((t) => t.textContent)
const setSkin = (skin: 'light' | 'dark') => {
  window.localStorage.setItem(THEME_KEY, skin)
  resetThemeForTests()
}

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
})
afterEach(() => {
  cleanup()
  clearLoadCache()
  clearSessionCaches()
  forgetKeptGrids()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  window.localStorage.clear()
  window.sessionStorage.clear()
  resetThemeForTests()
  document.documentElement.removeAttribute(DESIGN_V3_ATTRIBUTE)
  document.documentElement.removeAttribute(DESIGN_ATTRIBUTE)
  document.documentElement.removeAttribute(THEME_ATTRIBUTE)
})

describe('the words', () => {
  it('Member since: month and year, from an ISO time; nothing for a missing or unreadable one', () => {
    expect(memberSinceLabel('2026-03-14T10:00:00Z')).toBe('Member since March 2026')
    expect(memberSinceLabel('2026-12-02')).toBe('Member since December 2026')
    expect(memberSinceLabel(null)).toBeNull()
    expect(memberSinceLabel('')).toBeNull()
    expect(memberSinceLabel('soon')).toBeNull()
  })

  it("the Video tile's line is the server's own limit", () => {
    expect(videoLimitLabel(300)).toBe('Up to 5 min')
    expect(videoLimitLabel(60)).toBe('Up to 1 min')
    expect(videoLimitLabel(90)).toBe('Up to 90s')
    expect(videoLimitLabel(null)).toBe('Record one')
    expect(videoLimitLabel(0)).toBe('Record one')
  })
})

describe('the styles', () => {
  const files = ['profile-create.css', '../../components/sheet-v8.css'].map((f) => [f, readFileSync(join(__dirname, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')] as const)
  it.each(files)('%s applies only under design_v3: every selector starts with :root[data-design-v3]', (_, css) => {
    const selectors = [...css.matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim()).filter((s) => !s.startsWith('@'))
    expect(selectors.length).toBeGreaterThan(10)
    for (const s of selectors) for (const part of s.split(',').map((x) => x.trim())) expect(part.startsWith(':root[data-design-v3]'), part).toBe(true)
  })

  it('motion is off under prefers-reduced-motion, and every control has a visible focus ring', () => {
    const css = files[0][1]
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/)
    for (const c of ['.v8c-tile', '.v8c-post', '.v8c-chip', '.v8c-row', '.v8c-btn', '.v8p-row']) expect(css, c).toMatch(new RegExp(`\\${c}:focus-visible`))
    // The shared Sheet animates only when motion is welcome.
    expect(files[1][1]).toMatch(/@media \(prefers-reduced-motion: no-preference\)\s*\{\s*:root\[data-design-v3\] \[data-sheet-part='panel'\] \{\s*animation/)
  })
})

describe("someone else's profile", () => {
  it.each(SKINS)('%s: the cover, the ringed portrait, the name once, @handle and Member since, Follow, Add to Clique and Support, counted tabs and the masonry', async (skin) => {
    setSkin(skin)
    const { api, log } = makeApi(V3)
    renderAt('/app/u/noor', api)
    const header = await screen.findByTestId('profile-header')
    expect(header.dataset.design).toBe('v8')
    expect(document.documentElement.getAttribute(THEME_ATTRIBUTE)).toBe(skin === 'dark' ? 'dark' : null)
    expect(header.closest('[data-v8-profile]')).toBeTruthy()
    await waitFor(() => expect(header.querySelector('img[src="/cover.jpg"]')).toBeTruthy())
    expect(within(header).getAllByRole('heading', { level: 1 }).map((h) => [h.textContent, h.className])).toEqual([['Noor Haddad', 'v8p-name']])
    expect((header.textContent ?? '').split('@noor').length - 1).toBe(1)
    expect(await within(header).findByTestId('profile-member-since')).toBeTruthy()
    expect(within(header).getByTestId('profile-member-since').textContent).toBe('Member since March 2026')
    expect(log).toContain('memberSince')
    expect(within(header).getByTestId('profile-counts').textContent).toBe('1,240\u00a0followers310\u00a0following')
    const row = within(header).getByTestId('signature-relationship-row')
    expect(within(row).getAllByRole('button').map((b) => b.dataset.testid)).toEqual(['profile-follow', 'profile-clique', 'support-creator-button'])
    // Add to Clique in words (the Clique only takes people you follow: it says so first).
    expect(within(row).getByTestId('profile-clique').textContent).toBe('Add to Clique (Noor Haddad, follow first)')
    fireEvent.click(within(row).getByTestId('profile-clique'))
    expect(await within(header).findByTestId('relationship-notice')).toBeTruthy()
    expect(log.filter((k) => /^clique/.test(k))).toEqual([])
    // v8.2: the counts are the tile row only (Posts and Reactions; no Clique tile on someone else's profile) …
    const stats = await within(header).findByTestId('v8-own-stats')
    await waitFor(() => expect(within(stats).getByTestId('v8-stat-posts').textContent).toBe('48Posts'))
    expect(within(stats).getByTestId('v8-stat-reactions').textContent).toBe('6Reactions')
    expect(within(stats).queryByTestId('v8-stat-clique')).toBeNull()
    expect(stats.getAttribute('aria-label')).toBe("Noor Haddad's numbers")
    // … and the tabs hold content, never a count: no Reactions tab, and with no stories (the read answers nothing) and no
    // Saved (yours alone), Posts is the only list, a heading in the v8 type.
    expect(screen.queryByTestId('profile-tabs')).toBeNull()
    expect(screen.getByTestId('profile-posts-heading').className).toBe('v8p-posts-head')
    expect(document.body.textContent).not.toMatch(/Posts · |Reactions · /)
    // Posts: her posts and her reactions together, each reaction marked as one.
    const grid = await screen.findByTestId('profile-grid')
    await waitFor(() => expect(within(grid).getAllByTestId('grid-tile').map((t) => t.dataset.postId).sort()).toEqual(['n1', 'n2', 'r1']))
    const marked = within(grid).getAllByTestId('grid-tile').filter((t) => t.querySelector('[data-mark="reaction"]'))
    expect(marked.map((t) => t.dataset.postId)).toEqual(['r1'])
    // v8.3: a picture tile takes its photo's own shape (tileShape.ts); a words tile has none.
    const shapeOf = (id: string) => within(grid).getAllByTestId('grid-tile').find((t) => t.dataset.postId === id)!.dataset.shape
    expect([shapeOf('n1'), shapeOf('n2')]).toEqual(['portrait', undefined])
    expect(grid.textContent).toContain('A sketchbook in every bag')
    expect(grid.textContent).toContain('391')
  })

  it('v8.3 a video tile shows its length once (the tile\'s own badge), in the video\'s own shape', async () => {
    const LAND = { kind: 'video', width: 1920, height: 1080, description: null, durationMs: 31_000, poster: true } as never
    const { api } = makeApi({ ...V3, videoPosts: true, videoPlayback: true }, {
      memberPostsOfKind: async (id: string, kind: 'originals' | 'reactions', before?: unknown) => (before || id !== NOOR.id || kind !== 'originals' ? [] : [post('v1', 'Harbour at dusk', NOOR, LAND, 12)]),
    })
    renderAt('/app/u/noor', api)
    const grid = await screen.findByTestId('profile-grid')
    const tile = await waitFor(() => within(grid).getAllByTestId('grid-tile').find((t) => t.dataset.postId === 'v1')!)
    expect(tile.dataset.shape).toBe('landscape')
    expect(within(tile).getByTestId('video-thumb')).toBeTruthy()
    expect(within(tile).queryByTestId('video-thumb-badge')).toBeNull()
    expect((tile.textContent ?? '').split('0:31').length - 1).toBe(1)
  })

  it('v8.2 posts and reactions merge newest first, and paging never lets an older post jump ahead of one still to load', async () => {
    const { mergePages } = await import('./profileV8')
    const at = (id: string, h: number) => ({ ...post(id, id), createdAt: new Date(Date.UTC(2026, 11, 25, 12) - h * 3600_000).toISOString() })
    const a = [at('a1', 1), at('a2', 5)]
    const b = [at('b1', 2), at('b2', 3), at('b3', 9)]
    // Both lists have more: nothing older than the later of their oldest loaded posts (a2, 5h) shows yet.
    let m = mergePages({ posts: a, done: false }, { posts: b, done: false })
    expect(m.shown.map((p) => p.id)).toEqual(['a1', 'b1', 'b2', 'a2'])
    expect(m.next).toEqual(['a'])
    // The originals are done: the reactions still to come can only be older than b3, so everything shows.
    m = mergePages({ posts: a, done: true }, { posts: b, done: false })
    expect(m.shown.map((p) => p.id)).toEqual(['a1', 'b1', 'b2', 'a2', 'b3'])
    expect(m.next).toEqual(['b'])
    m = mergePages({ posts: a, done: true }, { posts: b, done: true })
    expect(m.next).toEqual([])
  })

  it.each(SKINS)('%s: v8.2 the Reactions tile filters Posts to her reactions and back; the Support sheet opens the same filter', async (skin) => {
    setSkin(skin)
    const { api } = makeApi(V3)
    renderAt('/app/u/noor', api)
    const tile = await screen.findByTestId('v8-stat-reactions')
    expect(tile.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(tile)
    const rows = await screen.findByTestId('v8-reaction-rows')
    expect(screen.getByTestId('profile-posts').dataset.filter).toBe('reactions')
    expect(screen.getByTestId('v8-reactions-filter').textContent).toContain('Showing reactions only')
    expect(screen.getByTestId('v8-stat-reactions').getAttribute('aria-pressed')).toBe('true')
    expect(within(rows).getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual(['/app/post/r1'])
    fireEvent.click(screen.getByTestId('v8-reactions-filter-all'))
    await waitFor(() => expect(screen.queryByTestId('v8-reaction-rows')).toBeNull())
    expect(screen.getByTestId('profile-posts').dataset.filter).toBe('all')
    // Tapping the pressed tile again also shows everything.
    fireEvent.click(screen.getByTestId('v8-stat-reactions'))
    await screen.findByTestId('v8-reaction-rows')
    fireEvent.click(screen.getByTestId('v8-stat-reactions'))
    await waitFor(() => expect(screen.queryByTestId('v8-reaction-rows')).toBeNull())
    fireEvent.click(screen.getByTestId('support-creator-button'))
    fireEvent.click(await screen.findByTestId('support-see-reactions'))
    expect(await screen.findByTestId('v8-reaction-rows')).toBeTruthy()
  })

  it('v8.2 Stories: a tab only when the post extras read has a story among her posts, listing just those', async () => {
    const extras = vi.fn(async (ids: string[]) => Object.fromEntries(ids.filter((i) => i === 'n2' || i === 'r1').map((i) => [i, { skin: null, story: i === 'n2' ? 'The longer story.' : '   ' }])))
    const { api } = makeApi(V3, { postExtras: extras as never })
    renderAt('/app/u/noor', api)
    await waitFor(() => expect(tabNames()).toEqual(['Posts', 'Stories']))
    fireEvent.click(screen.getByRole('tab', { name: 'Stories' }))
    const grid = await screen.findByTestId('v8-stories-grid')
    // An empty story (r1) is no story.
    expect(within(grid).getAllByTestId('grid-tile').map((t) => t.dataset.postId)).toEqual(['n2'])
    expect(within(grid).getByTestId('grid-tile').getAttribute('aria-label')).toMatch(/With a story$/)
    expect(grid.querySelector('[data-mark="story"]')?.textContent).toBe('Story')
  })

  it.each([
    ['answers no stories', async () => ({})],
    ['is missing (null)', async () => null],
  ])('v8.2 Stories: no tab when the read %s', async (_, postExtras) => {
    const { api } = makeApi(V3, { postExtras: postExtras as never })
    renderAt('/app/u/noor', api)
    await screen.findByTestId('profile-grid')
    await act(async () => {})
    expect(screen.queryByTestId('profile-tabs')).toBeNull()
    expect(screen.queryByRole('tab', { name: 'Stories' })).toBeNull()
  })

  it.each(SKINS)("%s: v8.1 a post tile shows its creator's chosen colour skin; the others stay Auto", async (skin) => {
    setSkin(skin)
    const { api } = makeApi(V3, { postExtras: (async (ids: string[]) => (ids.includes('n2') ? { n2: { skin: 'midnight', story: null } } : {})) as never })
    renderAt('/app/u/noor', api)
    await waitFor(() => expect(document.querySelector('[data-layout="v8-masonry"]')).toBeTruthy())
    const grid = document.querySelector('[data-layout="v8-masonry"]') as HTMLElement
    const { POST_SKINS } = await import('../postSkins')
    const tile = () => within(grid).getAllByTestId('grid-tile').find((t) => t.dataset.postId === 'n2')!
    await waitFor(() => expect(tile().getAttribute('style')?.toLowerCase()).toContain(`--v8-f: ${POST_SKINS.midnight[skin].field.toLowerCase()}`))
    const other = within(grid).getAllByTestId('grid-tile').find((t) => t.dataset.postId === 'n1')!
    expect(other.getAttribute('style')?.toLowerCase()).not.toContain(`--v8-f: ${POST_SKINS.midnight[skin].field.toLowerCase()}`)
  })

  it('Reactions: one coloured row per reaction, both creators named, the whole row a link to the reaction', async () => {
    const { api } = makeApi(V3)
    renderAt('/app/u/noor?tab=reactions', api)
    const rows = await screen.findByTestId('v8-reaction-rows')
    const items = await within(rows).findAllByRole('link')
    expect(items).toHaveLength(1)
    expect(items[0].getAttribute('href')).toBe('/app/post/r1')
    await waitFor(() => expect(rows.textContent).toContain('Noor → Priya'))
    expect(rows.textContent).toContain('2,100')
    // No 50/50 chip unless live points and reaction identity are both on.
    expect(within(rows).queryByTestId('reaction-split-badge')).toBeNull()
  })

  it('Reactions with live points and reaction identity on: the plain 50/50 chip, never "with @handle"', async () => {
    const { api } = makeApi({ ...V3, livePoints: true, reactionIdentity: true } as Partial<Features>)
    renderAt('/app/u/noor?tab=reactions', api)
    const rows = await screen.findByTestId('v8-reaction-rows')
    const chip = await within(rows).findByTestId('reaction-split-badge')
    expect(chip.querySelector('[aria-hidden="true"]:not(:empty)')?.textContent).toBe('50/50')
    expect(rows.textContent).not.toMatch(/50\/50 with/)
  })

  it.each([
    ['missing (the read is not deployed yet)', { memberSince: undefined }],
    ['null', { memberSince: async () => null }],
    ['failing', { memberSince: async () => Promise.reject(new Error('function app_member_since does not exist')) }],
  ])('Member since %s: the line is hidden and nothing else changes', async (_, over) => {
    const { api } = makeApi(V3, over as never)
    if (!(over as { memberSince?: unknown }).memberSince) delete (api as unknown as Record<string, unknown>).memberSince
    renderAt('/app/u/noor', api)
    const header = await screen.findByTestId('profile-header')
    await within(header).findByTestId('profile-counts')
    await act(async () => {})
    expect(within(header).queryByTestId('profile-member-since')).toBeNull()
    expect(within(header).getByTestId('profile-username').textContent).toBe('@noor')
  })

  it('empty posts: the existing empty line, in the v8 page', async () => {
    const { api } = makeApi(V3, { memberPostsOfKind: async () => [], memberPostCounts: async () => ({ originals: 0, reactions: 0, reposts: 0 }) })
    renderAt('/app/u/noor', api)
    await screen.findByTestId('profile-header')
    const stats = await screen.findByTestId('v8-own-stats')
    await waitFor(() => expect(within(stats).getByTestId('v8-stat-posts').textContent).toBe('0Posts'))
    expect(within(stats).getByTestId('v8-stat-reactions').textContent).toBe('0Reactions')
    expect(await screen.findByTestId('profile-posts-empty')).toBeTruthy()
    expect(screen.getByTestId('profile-posts-empty').textContent).not.toContain('Reactions tab')
    await waitFor(() => expect(screen.queryByTestId('grid-tile')).toBeNull())
  })

  it('design_v3 off: the profile exactly as before, no v8 class or marker anywhere', async () => {
    const { api, log } = makeApi(OFF)
    renderAt('/app/u/noor', api)
    const header = await screen.findByTestId('profile-header')
    await act(async () => {})
    expect(header.dataset.design).not.toBe('v8')
    expect(document.querySelector('[data-v8-profile], [class*="v8p"], [class*="v8c"], [data-sheet-part="panel"]')).toBeNull()
    expect(screen.queryByTestId('profile-member-since')).toBeNull()
    expect(log).not.toContain('memberSince')
    await waitFor(() => expect(tabNames()).toEqual(['Posts', 'Reactions']))
  })
})

describe('your own profile', () => {
  it.each(SKINS)('%s: three number tiles, Edit profile (the Clique tile is the way to your Clique), Posts, Stories and Saved, then Settings and Help & support', async (skin) => {
    setSkin(skin)
    const { api } = makeApi(V3, { postExtras: (async (ids: string[]) => (ids.includes('mr1') ? { mr1: { skin: null, story: 'How the leaf went.' } } : {})) as never })
    renderAt('/app/profile', api)
    const header = await screen.findByTestId('profile-header')
    expect(header.dataset.context).toBe('owner')
    expect(await within(header).findByTestId('profile-member-since')).toBeTruthy()
    expect(within(header).getByTestId('profile-member-since').textContent).toBe('Member since December 2026')
    const stats = await within(header).findByTestId('v8-own-stats')
    await waitFor(() => expect(within(stats).getByTestId('v8-stat-clique').textContent).toBe('2In your Clique'))
    expect(within(stats).getByTestId('v8-stat-posts').textContent).toBe('3Posts')
    expect(within(stats).getByTestId('v8-stat-reactions').textContent).toBe('2Reactions')
    expect(within(header).getByTestId('profile-edit')).toBeTruthy()
    // v8.2: your Clique once, as its tile (a link to it); no "Your Clique" button beside Edit profile.
    expect(within(stats).getByTestId('v8-stat-clique').getAttribute('href')).toBe('/app/clique')
    expect(within(header).queryByTestId('v8-profile-clique-link')).toBeNull()
    expect(within(header).queryByTestId('support-creator-button')).toBeNull()
    // Tabs hold content, never a count, and no Reactions tab (the Reactions tile filters Posts).
    await waitFor(() => expect(tabNames()).toEqual(['Posts', 'Stories', 'Saved']))
    const grid = await screen.findByTestId('profile-grid')
    await waitFor(() => expect(within(grid).getAllByTestId('grid-tile').map((t) => t.dataset.postId).sort()).toEqual(['m1', 'mr1']))
    fireEvent.click(screen.getByRole('tab', { name: 'Stories' }))
    expect(within(await screen.findByTestId('v8-stories-grid')).getAllByTestId('grid-tile').map((t) => t.dataset.postId)).toEqual(['mr1'])
    expect(screen.getByRole('button', { name: 'Help & support' })).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: 'Saved' }))
    const saved = await screen.findByTestId('saved-grid')
    expect(within(saved).getAllByTestId('grid-tile').map((t) => t.dataset.postId)).toEqual(['s1'])
    fireEvent.click(within(stats).getByTestId('v8-stat-reactions'))
    const rows = await screen.findByTestId('v8-reaction-rows')
    expect(screen.getByRole('tab', { name: 'Posts' }).getAttribute('aria-selected')).toBe('true')
    expect(await within(rows).findByText('You reacted to Priya')).toBeTruthy()
  })

  it('v8.2 without the relationships read: no Clique tile, so the "Your Clique" button stays the way there', async () => {
    const { api } = makeApi(V3, { relationships: async () => Promise.reject(new Error('offline')) })
    renderAt('/app/profile', api)
    const header = await screen.findByTestId('profile-header')
    const link = await within(header).findByTestId('v8-profile-clique-link')
    expect(link.getAttribute('href')).toBe('/app/clique')
    expect(within(header).queryByTestId('v8-stat-clique')).toBeNull()
  })
})

describe('the Support sheet', () => {
  it.each(SKINS)('%s: the shared Sheet in the v8 look, the portrait and @handle under "Support Noor", the free ways unchanged', async (skin) => {
    setSkin(skin)
    const { api, log } = makeApi(V3)
    renderAt('/app/u/noor', api)
    fireEvent.click(await screen.findByTestId('support-creator-button'))
    const sheet = await screen.findByTestId('support-creator-sheet')
    expect(sheet.dataset.sheetPart).toBe('panel')
    expect(within(sheet).getByRole('heading', { level: 2 }).dataset.sheetPart).toBe('title')
    expect(within(sheet).getByRole('heading', { level: 2 }).textContent).toBe('Support Noor')
    expect(within(sheet).getByRole('button', { name: 'Close' }).dataset.sheetPart).toBe('close')
    expect(within(within(sheet).getByTestId('v8-support-head')).getByText('@noor')).toBeTruthy()
    // Off Staging, no prototype and no Preview tag; no amounts anywhere.
    await act(async () => {})
    expect(within(sheet).queryByTestId('support-preview-tag')).toBeNull()
    expect(sheet.textContent).not.toMatch(/\$|€|£|\d+\s*(a|per)\s*month/)
    expect(log.filter((k) => /support/i.test(k))).toEqual([])
  })
})

describe('Create', () => {
  const CREATE = { ...V3, composerV2: true, liveCamera: true, visualFirst: true }
  it.each(SKINS)('%s: the Create sheet offers Library, Photo and Video as colour tiles (the server limit on Video), under the same names', async (skin) => {
    setSkin(skin)
    const { api } = makeApi({ ...CREATE, videoPosts: true }, { videoStatus: async () => ({ enabled: true, maxSeconds: 300, maxBytes: 1e9 }) as never })
    // Cameras are there (Photo and Video are offered only with a camera).
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: vi.fn() }, configurable: true })
    renderAt('/app', api)
    await screen.findByTestId('member-bar')
    await waitFor(() => expect(document.documentElement.getAttribute(DESIGN_V3_ATTRIBUTE)).toBe('on'))
    await act(async () => new Promise((r) => setTimeout(r, 20)))
    fireEvent.click(within(screen.getByTestId('member-bar')).getByRole('link', { name: 'Create' }))
    const sheet = await screen.findByRole('dialog', { name: 'Create a post' })
    expect(sheet.dataset.sheetPart).toBe('panel')
    const tiles = within(sheet).getByTestId('quick-picks')
    await waitFor(() => expect(within(tiles).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Library: choose a photo or video', 'Photo: take a photo', 'Video: record a video']))
    expect(within(tiles).getAllByRole('button').map((b) => b.className)).toEqual(['v8c-tile', 'v8c-tile', 'v8c-tile'])
    await waitFor(() => expect(within(tiles).getByTestId('quick-pick-video').textContent).toBe('VideoUp to 5 min'))
    expect(within(sheet).getByTestId('v8-create-sub').textContent).toBe('Quick Picks. Start with a photo or a video.')
    // Visual first: no Text post.
    expect(within(sheet).queryByTestId('quick-pick-text')).toBeNull()
    Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true })
  })

  it.each(SKINS)('%s: the media-first composer: New post, Post at the top right, the photo with Change, the caption, Interest, the feed preview; never "Show first to your Clique"', async (skin) => {
    setSkin(skin)
    const { api, log } = makeApi(CREATE, { uploadPhoto: vi.fn(async () => ({ uploadId: 'up1' })) as never, createPhotoPost: vi.fn(async () => ({ id: 'new1' })) as never })
    renderAt('/app/new', api)
    await screen.findByTestId('post-composer')
    await waitFor(() => expect(screen.getByTestId('post-composer').dataset.design).toBe('v8'))
    const bar = within(screen.getByTestId('composer-bar'))
    expect(bar.getByRole('heading', { level: 1 }).textContent).toBe('New post')
    // Back to Home (a link while nothing is written; a Discard question once something is).
    expect(bar.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/app')
    expect((bar.getByTestId('composer-publish') as HTMLButtonElement).textContent).toBe('Post')
    expect((bar.getByTestId('composer-publish') as HTMLButtonElement).disabled).toBe(true)
    expect((await screen.findByTestId('create-modes')).className).toBe('v8c-qp')
    fireEvent.change(await screen.findByTestId('media-input'), { target: { files: [new File([new Uint8Array(2000)], 'a.jpg', { type: 'image/jpeg' })] } })
    const layer = await screen.findByTestId('review-layer')
    expect(layer.dataset.design).toBe('v8')
    expect(within(layer).getByRole('heading', { level: 1, name: 'New post' })).toBeTruthy()
    expect(layer.getAttribute('role')).toBe('dialog')
    expect(layer.getAttribute('aria-labelledby')).toBe(within(layer).getByRole('heading', { level: 1 }).id)
    expect(within(layer).getByTestId('review-retake').getAttribute('aria-label')).toBe('Change photo')
    expect(within(layer).getByTestId('review-close').getAttribute('aria-label')).toBe('Back, remove photo')
    const caption = within(layer).getByLabelText('Caption')
    fireEvent.change(caption, { target: { value: 'Same mug, two years apart' } })
    expect(layer.textContent).not.toMatch(/Show first to your Clique/i)
    // The preview: the post as a v8 colour block with zero counts and the palette note; Edit comes back.
    fireEvent.click(within(layer).getByTestId('v8-preview-open'))
    const preview = await within(layer).findByTestId('v8-compose-preview')
    expect(within(preview).getByRole('heading', { name: 'Preview' })).toBeTruthy()
    expect(within(preview).getByTestId('v8-preview-card').textContent).toContain('Same mug, two years apart')
    expect(within(preview).getByTestId('v8-preview-photo').getAttribute('src')).toBe('blob:preview')
    // jsdom samples no photo, so both skins name the palette (the dark skin names the photo once it is sampled).
    expect(within(preview).getByTestId('v8-preview-note').textContent).toBe('The colour comes from the Splitpost palette, rotating through the feed.')
    fireEvent.click(within(preview).getByTestId('v8-preview-edit'))
    expect(within(layer).queryByTestId('v8-compose-preview')).toBeNull()
    // Post publishes through the same path, once.
    const publish = within(layer).getByTestId('composer-publish') as HTMLButtonElement
    await waitFor(() => expect(publish.disabled).toBe(false))
    fireEvent.click(publish)
    await waitFor(() => expect(log.filter((k) => k === 'createPhotoPost')).toHaveLength(1))
  })

  it.each(SKINS)('%s: v8.1 the colour picker (Auto and eight skins, live preview, arrow keys) and Add a story; both saved with the post', async (skin) => {
    setSkin(skin)
    const setPostExtras = vi.fn(async () => undefined)
    const { api } = makeApi(CREATE, {
      uploadPhoto: vi.fn(async () => ({ uploadId: 'up1' })) as never,
      createPhotoPost: vi.fn(async () => 'new1') as never,
      postExtras: (async () => ({})) as never,
      setPostExtras: setPostExtras as never,
    })
    renderAt('/app/new', api)
    await screen.findByTestId('post-composer')
    fireEvent.change(await screen.findByTestId('media-input'), { target: { files: [new File([new Uint8Array(2000)], 'a.jpg', { type: 'image/jpeg' })] } })
    const layer = await screen.findByTestId('review-layer')
    fireEvent.change(within(layer).getByLabelText('Caption'), { target: { value: 'Three boys in the fire' } })
    const picker = await within(layer).findByTestId('v8-skin-picker')
    const group = within(picker).getByRole('radiogroup', { name: 'Colour' })
    const radios = within(group).getAllByRole('radio')
    expect(radios.map((r) => r.getAttribute('aria-label'))).toEqual([
      'Auto: colour from your photo or the Splitpost palette', 'Cobalt skin', 'Seafoam skin', 'Coral skin', 'Saffron skin', 'Violet skin', 'Forest skin', 'Berry skin', 'Midnight skin',
    ])
    // Auto by default: today's behaviour.
    expect(radios[0].getAttribute('aria-checked')).toBe('true')
    expect(radios.filter((r) => r.tabIndex === 0)).toEqual([radios[0]])
    expect(within(picker).getByTestId('v8-skin-name').textContent).toBe('Auto · from your photo or the palette')
    expect(within(picker).getByTestId('v8-skin-preview').textContent).toContain('Three boys in the fire')
    const { POST_SKINS } = await import('../postSkins')
    fireEvent.click(within(picker).getByTestId('v8-skin-coral'))
    expect(within(picker).getByTestId('v8-skin-coral').getAttribute('aria-checked')).toBe('true')
    expect(within(picker).getByTestId('v8-skin-name').textContent).toBe('Coral')
    expect(within(picker).getByTestId('v8-skin-preview').getAttribute('style')).toContain(`--v8-f: ${POST_SKINS.coral[skin].field}`)
    fireEvent.keyDown(within(picker).getByTestId('v8-skin-coral'), { key: 'ArrowRight' })
    expect(within(picker).getByTestId('v8-skin-name').textContent).toBe('Saffron')
    expect(document.activeElement).toBe(within(picker).getByTestId('v8-skin-saffron'))
    fireEvent.keyDown(within(picker).getByTestId('v8-skin-saffron'), { key: 'ArrowLeft' })
    fireEvent.keyDown(within(picker).getByTestId('v8-skin-coral'), { key: 'ArrowLeft' })
    expect(within(picker).getByTestId('v8-skin-name').textContent).toBe('Seafoam')
    // The preview card uses the chosen skin.
    fireEvent.click(within(layer).getByTestId('v8-preview-open'))
    const preview = await within(layer).findByTestId('v8-compose-preview')
    expect(within(preview).getByTestId('v8-preview-card').outerHTML.toLowerCase()).toContain(`--v8-f: ${POST_SKINS.seafoam[skin].field.toLowerCase()}`)
    expect(within(preview).getByTestId('v8-preview-note').textContent).toContain('Seafoam')
    fireEvent.click(within(preview).getByTestId('v8-preview-edit'))
    // Add a story: collapsed until asked for, then a field with its read time and the limit.
    fireEvent.click(within(layer).getByTestId('v8-story-open'))
    const text = within(layer).getByTestId('v8-story-text')
    expect(within(layer).getByLabelText('Story')).toBe(text)
    fireEvent.change(text, { target: { value: '  It was hot.\n\n## Then\n\nThey walked out.  ' } })
    expect(within(layer).getByTestId('v8-story-count').textContent).toBe('1 min read · 38/20,000')
    const publish = within(layer).getByTestId('composer-publish') as HTMLButtonElement
    await waitFor(() => expect(publish.disabled).toBe(false))
    fireEvent.click(publish)
    await waitFor(() => expect(setPostExtras).toHaveBeenCalledWith('new1', 'seafoam', 'It was hot.\n\n## Then\n\nThey walked out.'))
  })

  it('v8.1 without the read (before 20270131600000): no colour picker and no story field; nothing saved', async () => {
    const setPostExtras = vi.fn(async () => undefined)
    const { api } = makeApi(CREATE, { uploadPhoto: vi.fn(async () => ({ uploadId: 'up1' })) as never, createPhotoPost: vi.fn(async () => 'new1') as never, setPostExtras: setPostExtras as never, homeFeed: (async () => []) as never, feed: (async () => []) as never })
    renderAt('/app/new', api)
    await screen.findByTestId('post-composer')
    fireEvent.change(await screen.findByTestId('media-input'), { target: { files: [new File([new Uint8Array(2000)], 'a.jpg', { type: 'image/jpeg' })] } })
    const layer = await screen.findByTestId('review-layer')
    fireEvent.change(within(layer).getByLabelText('Caption'), { target: { value: 'Hello' } })
    await act(async () => new Promise((r) => setTimeout(r, 30)))
    expect(within(layer).queryByTestId('v8-skin-picker')).toBeNull()
    expect(within(layer).queryByTestId('v8-story-open')).toBeNull()
    const publish = within(layer).getByTestId('composer-publish') as HTMLButtonElement
    await waitFor(() => expect(publish.disabled).toBe(false))
    fireEvent.click(publish)
    await act(async () => new Promise((r) => setTimeout(r, 30)))
    expect(setPostExtras).not.toHaveBeenCalled()
  })

  it.each(SKINS)('%s: v8.3 a video offers Thumbnail: a frame from the video or a photo, in a frame of the video\'s shape, with the ideal sizes', async (skin) => {
    setSkin(skin)
    const { api } = makeApi({ ...CREATE, videoPosts: true }, { videoStatus: async () => ({ enabled: true, maxSeconds: 300, maxBytes: 115343360 }) as never })
    renderAt('/app/new', api)
    await screen.findByTestId('post-composer')
    fireEvent.change(await screen.findByTestId('media-input'), { target: { files: [new File([new Uint8Array(2000)], 'clip.mp4', { type: 'video/mp4' })] } })
    const layer = await screen.findByTestId('review-layer')
    const row = await within(layer).findByTestId('cover-open')
    expect(row.textContent).toBe('ThumbnailChoose a cover from your video or a photo')
    expect(row.getAttribute('aria-haspopup')).toBe('dialog')
    fireEvent.click(row)
    // (The sheet is drawn on document.body since PR 463, so no ancestor holds it.)
    const sheet = await screen.findByRole('dialog', { name: 'Thumbnail' })
    expect(within(sheet).getAllByRole('tab').map((t) => `${t.textContent}:${t.getAttribute('aria-selected')}`)).toEqual(['From your video:true', 'From a photo:false'])
    // From the video: the scrubber over the video.
    expect(within(sheet).getByTestId('cover-video')).toBeTruthy()
    expect(within(sheet).getByTestId('cover-scrubber').getAttribute('type')).toBe('range')
    // The guidance: every ideal size, the video's own highlighted (no size known yet in jsdom: 4:3 reads as landscape).
    const guide = within(sheet).getByTestId('cover-guide')
    expect(guide.textContent).toContain('Best size for this video: 1920 x 1080')
    for (const size of ['Portrait (4:5)1080 x 1350', 'Full portrait (9:16)1080 x 1920', 'Square (1:1)1080 x 1080', 'Landscape (16:9)1920 x 1080']) expect(guide.textContent).toContain(size)
    expect(within(sheet).getByTestId('cover-frame').dataset.shape).toBe('landscape')
    // From a photo: choose one first (Use stays off until then).
    fireEvent.click(within(sheet).getByTestId('cover-mode-photo'))
    expect(within(sheet).getByTestId('cover-mode-photo').getAttribute('aria-selected')).toBe('true')
    expect(within(sheet).getByTestId('cover-choose-photo').textContent).toBe('Choose a photo')
    expect((within(sheet).getByTestId('cover-use') as HTMLButtonElement).disabled).toBe(true)
    expect(within(sheet).getByTestId('cover-file').getAttribute('accept')).toBe('image/jpeg,image/png,image/webp')
    fireEvent.change(within(sheet).getByTestId('cover-file'), { target: { files: [new File(['x'], 'a.heic', { type: 'image/heic' })] } })
    expect(within(sheet).getByTestId('cover-problem').textContent).toBe('Choose a JPEG, PNG or WebP photo.')
    // No automatic-cover choice until one was chosen.
    expect(within(sheet).queryByTestId('cover-automatic')).toBeNull()
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Thumbnail' })).toBeNull())
  })

  it('v8.3 a photo post has no Thumbnail row (the photo is its own picture)', async () => {
    const { api } = makeApi(CREATE, { uploadPhoto: vi.fn(async () => ({ uploadId: 'up1' })) as never })
    renderAt('/app/new', api)
    await screen.findByTestId('post-composer')
    fireEvent.change(await screen.findByTestId('media-input'), { target: { files: [new File([new Uint8Array(2000)], 'a.jpg', { type: 'image/jpeg' })] } })
    const layer = await screen.findByTestId('review-layer')
    await act(async () => new Promise((r) => setTimeout(r, 30)))
    expect(within(layer).queryByTestId('cover-open')).toBeNull()
  })

  it('design_v3 off: the Porcelain composer and its Review layer as before (Publish, Retake or Change, no preview)', async () => {
    const { api } = makeApi({ ...OFF, composerV2: true, liveCamera: true, visualFirst: true })
    renderAt('/app/new', api)
    await screen.findByTestId('post-composer')
    await act(async () => {})
    expect(screen.getByTestId('post-composer').dataset.design).toBeUndefined()
    fireEvent.change(await screen.findByTestId('media-input'), { target: { files: [new File([new Uint8Array(2000)], 'a.jpg', { type: 'image/jpeg' })] } })
    const layer = await screen.findByRole('dialog', { name: 'Review' })
    expect(layer.dataset.design).toBeUndefined()
    expect(within(layer).getByTestId('composer-publish').textContent).toBe('Publish')
    expect(within(layer).queryByTestId('v8-preview-open')).toBeNull()
    expect(document.querySelector('[class*="v8c"]')).toBeNull()
  })
})
