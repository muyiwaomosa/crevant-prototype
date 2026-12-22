// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AuthProvider } from '../auth/AuthProvider'
import { STAGING_SUPABASE_URL } from '../auth/config'
import MemberRoutes from './MemberRoutes'
import { clearLoadCache } from './loadCache'
import { forgetKeptGrids, mosaicLayout } from './profileGrid'
import { SUPPORT_PREVIEW_NOTE, supportPrototypeGate } from './supportPrototype'
import type { AppApi, Features, Member, Post } from './api'

/**
 * SP-PRODUCT-006A, workstream D: the Signature profile (Option C) with design_v2 on, the Staging-only Support
 * prototype, and the mosaic. Against the real members area with an in-memory data layer that logs every call.
 */

// The build-time Staging flag (vite.config.ts compiles it in); tests set it per case: both the exported flag and the
// compiled-in constant that isSupportPrototypeEnabled reads first, as a real Staging build defines both.
const flags = vi.hoisted(() => ({ staging: false }))
vi.mock('../build-flags', async (importOriginal) => {
  const real = await importOriginal<typeof import('../build-flags')>()
  return {
    ...real,
    get STAGING_PREVIEW_BUILD() {
      return flags.staging
    },
  }
})

const PRODUCTION_URL = 'https://abcdefghijklmnopqrst.supabase.co'
const ME = { id: '00000000-0000-4000-8000-000000000001', username: 'ada', displayName: 'Ada Okafor' }
const GRACE = { id: '00000000-0000-4000-8000-000000000021', username: 'grace', displayName: 'Grace Mensah' }
const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()

const post = (id: string, body: string, author = GRACE, media: Post['media'] = null): Post => ({
  id,
  author,
  body,
  createdAt: ago(3),
  likeCount: 0,
  commentCount: 0,
  likedByMe: false,
  authorInMyClique: false,
  isMine: author.id === ME.id,
  media,
})
const VIDEO = { kind: 'video', width: 720, height: 1280, description: null, durationMs: 42000, poster: true } as const
const PHOTO = { kind: 'photo', width: 1200, height: 900, description: null } as never

const member = (who: typeof ME, extra: Partial<Member> = {}): Member => ({
  ...who,
  postCount: 9,
  followerCount: 24812,
  followingCount: 312,
  followedByMe: false,
  inMyClique: false,
  isMe: who.id === ME.id,
  ...extra,
})

const GRACE_POSTS = [
  post('g1', 'A photo', GRACE, PHOTO),
  post('g2', 'A video', GRACE, VIDEO),
  post('g3', 'Words only: a long thought about choirs and why rehearsals matter.'),
  post('g4', 'My reaction'),
  post('g5', 'Another photo', GRACE, PHOTO),
  post('g6', 'Another thought'),
  post('g7', 'Second block, first post', GRACE, PHOTO),
  post('g8', 'Second block, second'),
  post('g9', 'Second block, third'),
]

const WRITES = /^(follow|unfollow|clique|recordSupport|supportInterest|save|unsave|like|unlike|repost|unrepost|recordShare|shareLink|mute|unmute|block|report|send)/

function makeApi(switches: Partial<Features>, over: Partial<AppApi> = {}) {
  const log: string[] = []
  const known: Partial<AppApi> = {
    accessState: async () => ({ status: 'active', expiresAt: null }),
    ownProfile: async () => ({ ...ME, createdAt: ago(48) }) as never,
    me: async () => ({ id: ME.id, username: ME.username, displayName: ME.displayName, complete: true, followingCount: 2, followerCount: 4, cliqueCount: 0, postCount: 1 }),
    myMilestones: async () => ({ welcomeCompletedAt: ago(40), tourCompletedAt: ago(40), tourDismissedAt: null }) as never,
    myDetails: async () => ({ identity: 'both', bio: null, followReason: null, topics: [], onboarded: true }) as never,
    feedbackAccess: async () => ({ available: true, founder: false }),
    moderationAccess: async () => ({ available: true, moderator: false }),
    features: async () =>
      ({ ads: false, sharing: true, videoPosts: true, videoPlayback: true, photos: true, rewards: true, profileGrid: true, profileReactions: true, ...switches }) as Features,
    myNotices: async () => [],
    relationships: async () => [],
    unseenCreators: async () => [],
    following: async () => [],
    postMeta: async () => ({}),
    photoLinks: async () => ({}),
    avatarLinks: async () => ({}),
    coverLinks: async () => ({}),
    videoLinks: async () => ({}),
    member: async (u: string) => (u === ME.username ? member(ME) : u === GRACE.username ? member(GRACE) : null),
    memberPosts: async (id: string) => (id === GRACE.id ? GRACE_POSTS : [post('m1', 'Mine', ME)]),
    memberPostsOfKind: async (id: string, kind: 'originals' | 'reactions', before?: unknown) =>
      before ? [] : kind === 'originals' ? (id === GRACE.id ? GRACE_POSTS : [post('m1', 'Mine', ME)]) : [],
    memberPostCounts: async (id: string) => (id === GRACE.id ? { originals: 120, reactions: 8, reposts: 0 } : { originals: 1, reactions: 0, reposts: 0 }),
    memberDetails: async () => ({ identity: null, bio: 'Choir director in Accra.', followReason: null, topics: [] }) as never,
    memberWebsite: async () => 'https://example.com/grace',
    memberShares: async () => [],
    savedPosts: async () => [],
    supportIntent: async () => null,
    postReactions: async (ids: string[]) =>
      Object.fromEntries(ids.map((i) => [i, { takes: 0, takeAllowed: false, reaction: i === 'g4' ? ({ state: 'live', originalCreator: null, original: null } as never) : null }])),
    ...over,
  }
  const api = new Proxy(known, {
    get: (t, k: string) => {
      const f = k in t ? (t[k as keyof AppApi] as unknown) : async () => null
      if (typeof f !== 'function') return f
      return (...args: unknown[]) => {
        log.push(k)
        return (f as (...a: unknown[]) => unknown)(...args)
      }
    },
  }) as AppApi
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

const V2 = { designV2: true, ux13Layout: true, ux13Navigation: true, membershipInterest: true }
const tabNames = () => within(screen.getByTestId('profile-tabs')).getAllByRole('tab').map((t) => t.textContent)

beforeEach(() => {
  flags.staging = false
  vi.stubEnv('VITE_SUPABASE_URL', '')
})
afterEach(() => {
  cleanup()
  clearLoadCache()
  forgetKeptGrids()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  window.localStorage.clear()
})

describe('Support Creator prototype: the Staging gate', () => {
  it('is open only for the Staging project URL on a Staging build', () => {
    expect(supportPrototypeGate(STAGING_SUPABASE_URL, true)).toBe(true)
    expect(supportPrototypeGate(`${STAGING_SUPABASE_URL}/`, true)).toBe(true)
    expect(supportPrototypeGate(PRODUCTION_URL, true)).toBe(false)
    expect(supportPrototypeGate(STAGING_SUPABASE_URL, false)).toBe(false)
    expect(supportPrototypeGate('', true)).toBe(false)
    expect(supportPrototypeGate(undefined, true)).toBe(false)
    expect(supportPrototypeGate(`${STAGING_SUPABASE_URL}.evil.example`, true)).toBe(false)
  })

  it('Production URL: no prototype; Support stays in the More menu exactly as today', async () => {
    flags.staging = true
    vi.stubGlobal('__CREVANT_STAGING_PREVIEW__', true)
    vi.stubEnv('VITE_SUPABASE_URL', PRODUCTION_URL)
    const { api } = makeApi(V2)
    renderAt('/app/u/grace', api)
    const row = await screen.findByTestId('signature-relationship-row')
    expect(within(row).getAllByRole('button')).toHaveLength(2)
    expect(screen.queryByTestId('support-prototype-button')).toBeNull()
    fireEvent.click(screen.getByTestId('profile-more-button'))
    const more = await screen.findByTestId('profile-more')
    expect(await within(more).findByTestId('support-button')).toBeTruthy()
  })

  it('a Staging URL on a build that is not a Staging build: no prototype', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', STAGING_SUPABASE_URL)
    const { api } = makeApi(V2)
    renderAt('/app/u/grace', api)
    await screen.findByTestId('signature-relationship-row')
    await act(async () => {})
    expect(screen.queryByTestId('support-prototype-button')).toBeNull()
  })

  it('Staging: the mint Support opens the preview; paid options are "Coming later", nothing is collected, nothing is written', async () => {
    flags.staging = true
    vi.stubGlobal('__CREVANT_STAGING_PREVIEW__', true)
    vi.stubEnv('VITE_SUPABASE_URL', STAGING_SUPABASE_URL)
    const { api, log } = makeApi(V2)
    renderAt('/app/u/grace', api)
    const button = await screen.findByTestId('support-prototype-button')
    expect(button.className).toContain('sig-btn-mint')
    expect(button.querySelector('svg')).toBeTruthy()
    await act(async () => {})
    const before = log.length
    fireEvent.click(button)
    const sheet = await screen.findByTestId('support-prototype-sheet')
    expect(within(sheet).getByTestId('support-prototype-note').textContent).toBe(SUPPORT_PREVIEW_NOTE)
    expect(within(sheet).getByTestId('support-option-one-time').dataset.available).toBe('later')
    expect(within(sheet).getByTestId('support-option-membership').dataset.available).toBe('later')
    expect(within(sheet).getAllByText('Coming later')).toHaveLength(2)
    expect(within(sheet).getByTestId('support-option-engagement').dataset.available).toBe('free')
    expect(within(sheet).getByTestId('support-option-share').dataset.available).toBe('free')
    // No prices, no payment fields, no promised dates.
    expect(sheet.textContent).not.toMatch(/\$|€|£|\d+\s*(a|per)\s*month|card number|billing|by (January|February|March|spring|summer)/i)
    expect(sheet.querySelectorAll('input, select, textarea')).toHaveLength(0)
    fireEvent.click(within(sheet).getByTestId('support-prototype-notify'))
    expect((await within(sheet).findByTestId('support-prototype-confirmation')).textContent).toMatch(/nothing was recorded or sent/)
    await act(async () => {})
    expect(log.slice(before).filter((k) => WRITES.test(k) || /support/i.test(k))).toEqual([])
  })
})

describe('Signature profile (SP-PRODUCT-006A, design_v2 on)', () => {
  it('visitor: band identity, Posts, Followers, Following compacted, Follow and + Clique; tabs Posts and Reactions, never Saved', async () => {
    const { api } = makeApi(V2)
    renderAt('/app/u/grace?tab=saved', api)
    const header = await screen.findByTestId('profile-header')
    expect(header.dataset.design).toBe('signature')
    expect(within(header).getByRole('heading', { level: 1 }).textContent).toBe('Grace Mensah')
    expect(await within(header).findByTestId('member-website')).toBeTruthy()
    await waitFor(() => expect(screen.getAllByTestId('profile-stat').map((s) => s.textContent)).toEqual(['Posts128', 'Followers24.8K24,812', 'Following312']))
    expect(screen.getByTestId('profile-actions').dataset.context).toBe('visitor')
    expect(screen.getByTestId('profile-follow').textContent).toMatch(/^Follow/)
    expect(screen.getByTestId('profile-clique').textContent).toContain('Clique')
    expect(screen.queryByTestId('profile-edit')).toBeNull()
    expect(screen.queryByTestId('profile-insights')).toBeNull()
    await waitFor(() => expect(tabNames()).toEqual(['Posts', 'Reactions']))
    // ?tab=saved on someone else's profile shows Posts.
    expect(screen.getByRole('tab', { name: 'Posts' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.queryByTestId('profile-saved')).toBeNull()
  })

  it('visitor: "+ Clique" before following explains and sends nothing; after following it adds to the Clique', async () => {
    const cliqueAdd = vi.fn(async () => undefined)
    const { api } = makeApi(V2, { cliqueAdd, follow: vi.fn(async () => undefined) })
    renderAt('/app/u/grace', api)
    const clique = await screen.findByTestId('profile-clique')
    expect(clique.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(clique)
    expect((await screen.findByTestId('relationship-notice')).textContent).toBe('Follow Grace Mensah first, then add them to your Clique.')
    expect(cliqueAdd).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('profile-follow'))
    await waitFor(() => expect(screen.getByTestId('profile-follow').textContent).toMatch(/Following/))
    const add = screen.getByTestId('profile-clique')
    expect(add.getAttribute('aria-disabled')).toBeNull()
    fireEvent.click(add)
    await waitFor(() => expect(cliqueAdd).toHaveBeenCalledWith(GRACE.id))
  })

  it('owner: Edit Profile, Share Profile, Creator Insights; the menu holds Settings and Help Shape Splitpost; tabs Posts, Reactions, Reposts, Saved', async () => {
    const { api } = makeApi(V2)
    renderAt('/app/profile', api)
    const actions = await screen.findByTestId('profile-owner-actions')
    expect(within(actions).getByTestId('profile-edit').getAttribute('href')).toBe('/app/profile?edit=1')
    expect(within(actions).getByTestId('profile-share').tagName).toBe('BUTTON')
    expect(within(actions).getByTestId('profile-insights').getAttribute('href')).toBe('/app/insights')
    expect(screen.queryByTestId('profile-follow')).toBeNull()
    expect(screen.queryByTestId('support-prototype-button')).toBeNull()
    fireEvent.click(screen.getByTestId('profile-owner-menu'))
    const menu = await screen.findByTestId('profile-owner-menu-items')
    expect(within(menu).getByRole('link', { name: 'Settings' }).getAttribute('href')).toBe('/app/settings')
    expect(within(menu).getByRole('link', { name: 'Help Shape Splitpost' }).getAttribute('href')).toBe('/app/feedback')
    await waitFor(() => expect(tabNames()).toEqual(['Posts', 'Reactions', 'Reposts', 'Saved']))
    fireEvent.click(screen.getByRole('tab', { name: 'Saved' }))
    expect(await screen.findByTestId('profile-saved-private')).toBeTruthy()
  })

  it('owner without a picture (FA-01): no "Add profile picture" button; the camera on the picture stays', async () => {
    const { api } = makeApi(V2, { avatarLinks: async () => ({}) })
    renderAt('/app/profile', api)
    await screen.findByTestId('profile-owner-actions')
    expect(screen.getByTestId('profile-header').dataset.design).toBe('signature')
    // The picture has finished loading as "none": the camera offers to add one.
    const camera = await screen.findByTestId('profile-picture-camera')
    await act(async () => {})
    expect(camera.getAttribute('aria-label')).toBe('Add profile picture')
    expect(screen.queryByTestId('profile-add-picture')).toBeNull()
    expect(within(screen.getByTestId('profile-actions')).queryByRole('button', { name: /Add profile picture/ })).toBeNull()
  })

  it('owner: Help Shape Splitpost only where feedback exists', async () => {
    const { api } = makeApi(V2, { feedbackAccess: async () => ({ available: false, founder: false }) })
    renderAt('/app/profile', api)
    fireEvent.click(await screen.findByTestId('profile-owner-menu'))
    const menu = await screen.findByTestId('profile-owner-menu-items')
    expect(within(menu).getByRole('link', { name: 'Settings' })).toBeTruthy()
    expect(within(menu).queryByRole('link', { name: 'Help Shape Splitpost' })).toBeNull()
  })

  it('the mosaic: featured tiles alternate sides in blocks of six; video, reaction and text tiles keep their marks', async () => {
    const { api } = makeApi({ ...V2, reactionsAvailable: true, reactionIdentity: true })
    renderAt('/app/u/grace', api)
    await waitFor(() => expect(screen.getByTestId('profile-grid').dataset.layout).toBe('mosaic'))
    const grid = screen.getByTestId('profile-grid')
    const tiles = within(grid).getAllByTestId('grid-tile')
    expect(tiles.map((t) => t.dataset.postId)).toEqual(GRACE_POSTS.map((p) => p.id))
    expect(tiles.map((t) => t.parentElement!.dataset.span)).toEqual(['featured-left', 'small', 'small', 'small', 'small', 'small', 'featured-right', 'small', 'small'])
    expect(tiles[0].dataset.featured).toBe('true')
    expect(tiles[0].parentElement!.className).toMatch(/\bcol-span-2\b.*\brow-span-2\b/)
    expect(tiles[6].parentElement!.className).toContain('col-start-2')
    expect(within(tiles[1]).getByTestId('video-thumb-badge').textContent).toBe('0:42')
    const reaction = await within(tiles[3]).findByTestId('grid-tile-reaction')
    expect(reaction.className).toContain('sig-mark-mint')
    expect(within(reaction).getByTestId('splitpost-reaction-icon')).toBeTruthy()
    expect(tiles[3].getAttribute('aria-label')).toMatch(/^Reaction by Grace Mensah/)
    for (const i of [0, 1, 2, 4, 5]) expect(within(tiles[i]).queryByTestId('grid-tile-badges')).toBeNull()
    expect(within(tiles[2]).getByTestId('grid-tile-text').textContent).toContain('Words only')
    for (const t of tiles) expect(t.className).toContain('sig-tile')
  })

  it('design_v2 off: the profile exactly as before (no Signature header, square grid)', async () => {
    const { api } = makeApi({ ux13Layout: true, ux13Navigation: true })
    renderAt('/app/u/grace', api)
    await screen.findByTestId('profile-grid')
    await act(async () => {})
    const header = screen.getByTestId('profile-header')
    expect(header.dataset.design).toBeUndefined()
    expect(screen.queryByTestId('signature-relationship-row')).toBeNull()
    expect((await screen.findByTestId('profile-grid')).dataset.layout).toBeUndefined()
  })
})

describe('mosaicLayout', () => {
  it('blocks of six, featured tile alternating left and right; no featured tile in a block of fewer than three', () => {
    expect(mosaicLayout(0)).toEqual([])
    expect(mosaicLayout(2)).toEqual(['small', 'small'])
    expect(mosaicLayout(3)).toEqual(['featured-left', 'small', 'small'])
    expect(mosaicLayout(8)).toEqual(['featured-left', 'small', 'small', 'small', 'small', 'small', 'small', 'small'])
    expect(mosaicLayout(13)[6]).toBe('featured-right')
    expect(mosaicLayout(13)[12]).toBe('small')
    expect(mosaicLayout(15)[12]).toBe('featured-left')
  })
})
