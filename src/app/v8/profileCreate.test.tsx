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
    await waitFor(() => expect(tabNames()).toEqual(['Posts · 48', 'Reactions · 6']))
    expect(screen.getByTestId('profile-tabs').className).toBe('v8-seg v8p-tabs')
    const grid = await screen.findByTestId('profile-grid')
    expect(within(grid).getAllByTestId('grid-tile').map((t) => t.dataset.postId)).toEqual(['n1', 'n2'])
    expect(grid.textContent).toContain('A sketchbook in every bag')
    expect(grid.textContent).toContain('391')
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
    await waitFor(() => expect(tabNames()).toEqual(['Posts · 0', 'Reactions · 0']))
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
  it.each(SKINS)('%s: three number tiles, Edit profile and Your Clique, Posts, Reactions and Saved, then Settings and Help & support', async (skin) => {
    setSkin(skin)
    const { api } = makeApi(V3)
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
    expect(within(header).getByTestId('v8-profile-clique-link').getAttribute('href')).toBe('/app/clique')
    expect(within(header).queryByTestId('support-creator-button')).toBeNull()
    // Your own tabs carry no counts (the tiles say them).
    await waitFor(() => expect(tabNames()).toEqual(['Posts', 'Reactions', 'Saved']))
    expect(screen.getByRole('button', { name: 'Help & support' })).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: 'Saved' }))
    const saved = await screen.findByTestId('saved-grid')
    expect(within(saved).getAllByTestId('grid-tile').map((t) => t.dataset.postId)).toEqual(['s1'])
    fireEvent.click(screen.getByRole('tab', { name: 'Reactions' }))
    const rows = await screen.findByTestId('v8-reaction-rows')
    expect(await within(rows).findByText('You reacted to Priya')).toBeTruthy()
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
