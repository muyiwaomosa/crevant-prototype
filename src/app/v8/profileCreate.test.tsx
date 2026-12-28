// @vitest-environment jsdom
// Profile and Create (design_v3 only): someone else's profile (the tinted card, the name once, Follow, Add to Clique and
// Support, one row of numbers, Posts and Reactions in the classic grid), your own (Clique, Insights, Settings, Stories
// and Saved), the Support sheet, the Create sheet, the media-first composer with its preview, and the shared Sheet; in
// both skins, and with design_v3 off the page as before. Against the real members area with an in-memory data layer.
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
    // Commas inside :is(...) or :not(...) don't separate selectors.
    for (const s of selectors) for (const part of s.split(/,(?![^(]*\))/).map((x) => x.trim())) expect(part.startsWith(':root[data-design-v3]'), part).toBe(true)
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
  it.each(SKINS)('%s: the cover, the ringed portrait, the name once, @handle and Member since, Follow, Add to Clique and Support, the numbers, the tabs and the grid', async (skin) => {
    setSkin(skin)
    const { api, log } = makeApi(V3)
    renderAt('/app/u/noor', api)
    const header = await screen.findByTestId('profile-header')
    expect(header.dataset.design).toBe('v8')
    expect(document.documentElement.getAttribute(THEME_ATTRIBUTE)).toBe(skin === 'dark' ? 'dark' : null)
    expect(header.closest('[data-v8-profile]')).toBeTruthy()
    await waitFor(() => expect(header.querySelector('img[src="/cover.jpg"]')).toBeTruthy())
    expect(within(header).getAllByRole('heading', { level: 1 }).map((h) => [h.textContent, h.className])).toEqual([['Noor Haddad', 'v8p-name']])
    // Read out once (the bar's own @noor is decoration).
    expect(within(header).getAllByText('@noor').filter((e) => !e.closest('[aria-hidden="true"]'))).toHaveLength(1)
    expect(await within(header).findByTestId('profile-member-since')).toBeTruthy()
    expect(within(header).getByTestId('profile-member-since').textContent).toBe('Member since March 2026')
    expect(log).toContain('memberSince')
    const row = within(header).getByTestId('signature-relationship-row')
    expect(within(row).getAllByRole('button').map((b) => b.dataset.testid)).toEqual(['profile-follow', 'profile-clique', 'support-creator-button'])
    // Add to Clique in words (the Clique only takes people you follow: it says so first).
    expect(within(row).getByTestId('profile-clique').textContent).toBe('Add to Clique (Noor Haddad, follow first)')
    fireEvent.click(within(row).getByTestId('profile-clique'))
    expect(await within(header).findByTestId('relationship-notice')).toBeTruthy()
    expect(log.filter((k) => /^clique/.test(k))).toEqual([])
    // One row of numbers; nobody but its owner is ever told anything about a Clique.
    const stats = within(header).getByRole('list', { name: "Noor Haddad's numbers" })
    await waitFor(() => expect(within(stats).getAllByRole('listitem').map((li) => (li.firstElementChild!.getAttribute('aria-label')))).toEqual(['48 Posts', '6 Reactions', '1,240 Followers, see the list', '310 Following, see the list']))
    expect(within(stats).getByTestId('profile-followers-link').getAttribute('href')).toBe('/app/u/noor/followers')
    expect(within(stats).getByTestId('profile-following-link').getAttribute('href')).toBe('/app/u/noor/following')
    expect(stats.textContent).not.toMatch(/Clique/)
    expect(header.querySelector('a[href="/app/clique"]')).toBeNull()
    // The tabs hold content, never a count; Saved is yours alone and Stories needs one.
    expect(tabNames()).toEqual(['Posts', 'Reactions'])
    // Posts: her posts and her reactions together, a reaction told by its corner frame.
    const grid = await screen.findByTestId('profile-grid')
    await waitFor(() => expect(within(grid).getAllByTestId('grid-tile').map((t) => t.dataset.postId).sort()).toEqual(['n1', 'n2', 'r1']))
    await waitFor(() => expect(within(grid).getAllByTestId('grid-tile').filter((t) => t.dataset.kind === 'reaction').map((t) => t.dataset.postId)).toEqual(['r1']))
    expect(within(grid).getAllByTestId('v8-reaction-thumb')).toHaveLength(1)
    expect(within(grid).getByRole('link', { name: 'Photo by Noor Haddad: A sketchbook in every bag' }).getAttribute('href')).toBe('/app/post/n1')
    expect(within(grid).getByRole('link', { name: /^Post by Noor Haddad: Ten-minute prompt/ }).textContent).toContain('Ten-minute prompt')
    expect(within(grid).getByRole('link', { name: /^Reaction by Noor Haddad: Same bag, plus a sketchbook\. To .+’s post$/ }).getAttribute('href')).toBe('/app/post/r1')
  })

  it('a member of your Clique: the profile never says how many are in theirs', async () => {
    const { api } = makeApi(V3, { member: async () => member(NOOR, { followedByMe: true, inMyClique: true }) })
    renderAt('/app/u/noor', api)
    const stats = await screen.findByTestId('profile-counts')
    await screen.findByTestId('profile-grid')
    await act(async () => {})
    expect(screen.queryByTestId('v8-stat-clique')).toBeNull()
    expect(stats.textContent).not.toMatch(/Clique/)
  })

  it('a photo that can’t load never leaves an empty tile on a profile', async () => {
    // makeApi answers no photo links: n1's photo can't be shown.
    const { api } = makeApi(V3)
    renderAt('/app/u/noor', api)
    await waitFor(() => expect(within(screen.getByTestId('profile-grid')).getAllByTestId('grid-tile').length).toBeGreaterThan(1))
    const empty = () => {
      const tile = screen.getByTestId('profile-grid').querySelector('[data-post-id="n1"]')
      return !!tile && !tile.textContent && !tile.querySelector('img, svg')
    }
    await waitFor(() => expect(empty()).toBe(false))
  })

  it('a video tile shows its length once (the tile\'s own badge), and says it in its name', async () => {
    const LAND = { kind: 'video', width: 1920, height: 1080, description: null, durationMs: 31_000, poster: true } as never
    const { api } = makeApi({ ...V3, videoPosts: true, videoPlayback: true }, {
      memberPostsOfKind: async (id: string, kind: 'originals' | 'reactions', before?: unknown) => (before || id !== NOOR.id || kind !== 'originals' ? [] : [post('v1', 'Harbour at dusk', NOOR, LAND, 12)]),
    })
    renderAt('/app/u/noor', api)
    const grid = await screen.findByTestId('profile-grid')
    const tile = await waitFor(() => within(grid).getAllByTestId('grid-tile').find((t) => t.dataset.postId === 'v1')!)
    expect(tile.getAttribute('aria-label')).toBe('Video by Noor Haddad, 0:31: Harbour at dusk')
    expect(within(tile).getByTestId('video-thumb')).toBeTruthy()
    expect(within(tile).queryByTestId('video-thumb-badge')).toBeNull()
    expect((tile.textContent ?? '').split('0:31').length - 1).toBe(1)
  })

  it('posts and reactions merge newest first, and paging never lets an older post jump ahead of one still to load', async () => {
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

  it.each(SKINS)('%s: the Reactions number, the tab and the Support sheet all open the Reactions tab: her reactions only, in corner frames', async (skin) => {
    setSkin(skin)
    const { api } = makeApi(V3)
    renderAt('/app/u/noor', api)
    const tab = (name: string) => screen.getByRole('tab', { name })
    const shown = () => within(screen.getByTestId('v8-reactions-grid')).getAllByRole('link').map((l) => l.getAttribute('href'))
    fireEvent.click(await screen.findByRole('button', { name: '6 Reactions' }))
    await waitFor(() => expect(tab('Reactions').getAttribute('aria-selected')).toBe('true'))
    expect(shown()).toEqual(['/app/post/r1'])
    const grid = screen.getByTestId('v8-reactions-grid')
    expect(within(grid).getByRole('list', { name: "Noor Haddad's reactions" })).toBeTruthy()
    // Its words, and the original's creator in the corner.
    const thumb = await within(grid).findByTestId('v8-reaction-thumb')
    expect(thumb.textContent).toContain('Same bag, plus a sketchbook.')
    expect(within(thumb).getByTestId('v8-reaction-original').querySelector('.v8rt-corner-pic')!.childElementCount).toBe(1)
    fireEvent.click(screen.getByRole('button', { name: '48 Posts' }))
    await waitFor(() => expect(tab('Posts').getAttribute('aria-selected')).toBe('true'))
    fireEvent.click(tab('Reactions'))
    await waitFor(() => expect(tab('Reactions').getAttribute('aria-selected')).toBe('true'))
    fireEvent.click(tab('Posts'))
    fireEvent.click(screen.getByTestId('support-creator-button'))
    fireEvent.click(await screen.findByTestId('support-see-reactions'))
    await waitFor(() => expect(tab('Reactions').getAttribute('aria-selected')).toBe('true'))
    expect(shown()).toEqual(['/app/post/r1'])
  })

  it('Stories: a tab only when the post extras read has a story among her posts, listing just those', async () => {
    const extras = vi.fn(async (ids: string[]) => Object.fromEntries(ids.filter((i) => i === 'n2' || i === 'r1').map((i) => [i, { skin: null, story: i === 'n2' ? 'The longer story.' : '   ' }])))
    const { api } = makeApi(V3, { postExtras: extras as never })
    renderAt('/app/u/noor', api)
    await waitFor(() => expect(tabNames()).toEqual(['Posts', 'Reactions', 'Stories']))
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
  ])('Stories: no tab when the read %s', async (_, postExtras) => {
    const { api } = makeApi(V3, { postExtras: postExtras as never })
    renderAt('/app/u/noor', api)
    await screen.findByTestId('profile-grid')
    await act(async () => {})
    expect(tabNames()).toEqual(['Posts', 'Reactions'])
  })

  it.each(SKINS)("%s: a words tile shows its creator's chosen colour; the others keep their maker's own tint", async (skin) => {
    setSkin(skin)
    const { api } = makeApi(V3, { 
      postExtras: (async (ids: string[]) => (ids.includes('n2') ? { n2: { skin: 'midnight', story: null } } : {})) as never,
      memberPostsOfKind: async (_id: string, kind: string) => (kind === 'originals' ? [NOOR_POSTS[1], post('n3', 'No colour chosen')] : []),
    })
    renderAt('/app/u/noor', api)
    const grid = await screen.findByTestId('profile-grid')
    const { POST_SKINS } = await import('../postSkins')
    const words = (id: string) => within(grid.querySelector(`[data-post-id="${id}"]`) as HTMLElement).getByTestId('grid-tile-text-box')
    const probe = document.createElement('i')
    probe.style.background = POST_SKINS.midnight[skin].field
    probe.style.color = POST_SKINS.midnight[skin].text
    await waitFor(() => expect([words('n2').style.background, words('n2').style.color]).toEqual([probe.style.background, probe.style.color]))
    expect(words('n3').style.background).toBe('')
  })

  it('Reactions: an original no longer shown keeps the reaction, its link and its words, with whoever the server still names in the corner', async () => {
    const gone = (id: string, creator: typeof PRIYA | null) => [id, { takes: 0, takeAllowed: false, reaction: { state: 'removed', originalCreator: creator, original: null } }]
    const { api } = makeApi(V3, {
      memberPostsOfKind: async (_id: string, kind: string) => (kind === 'reactions' ? [post('r1', 'Same bag.'), post('r2', 'Still laughing.')] : []),
      postReactions: async (ids: string[]) => Object.fromEntries([gone('r1', PRIYA), gone('r2', null)].filter(([id]) => ids.includes(id as string))),
    })
    renderAt('/app/u/noor?tab=reactions', api)
    const grid = await screen.findByTestId('v8-reactions-grid')
    await waitFor(() => expect(within(grid).getAllByTestId('v8-reaction-thumb')).toHaveLength(2))
    expect(within(grid).getByRole('link', { name: 'Reaction by Noor Haddad: Same bag. The original post isn’t available' }).getAttribute('href')).toBe('/app/post/r1')
    expect(within(grid).getByRole('link', { name: 'Reaction by Noor Haddad: Still laughing. The original post isn’t available' }).getAttribute('href')).toBe('/app/post/r2')
    const [named, unnamed] = within(grid).getAllByTestId('v8-reaction-thumb')
    expect([named.textContent, unnamed.textContent]).toEqual([expect.stringContaining('Same bag.'), expect.stringContaining('Still laughing.')])
    const corner = (t: HTMLElement) => within(t).getByTestId('v8-reaction-original').querySelector('.v8rt-corner-pic')!
    expect(corner(named).childElementCount).toBe(1)
    expect(within(grid).queryAllByTestId('v8-reaction-picture')).toHaveLength(0)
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
    const stats = await screen.findByTestId('profile-counts')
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
  it.each(SKINS)('%s: the numbers with your Clique, Edit profile, Insights (Settings is in the top bar), Posts, Reactions, Stories and Saved, then Settings and Help & support', async (skin) => {
    setSkin(skin)
    const { api } = makeApi(V3, { postExtras: (async (ids: string[]) => (ids.includes('mr1') ? { mr1: { skin: null, story: 'How the leaf went.' } } : {})) as never })
    renderAt('/app/profile', api)
    const header = await screen.findByTestId('profile-header')
    expect(header.dataset.context).toBe('owner')
    expect(await within(header).findByTestId('profile-member-since')).toBeTruthy()
    expect(within(header).getByTestId('profile-member-since').textContent).toBe('Member since December 2026')
    const stats = within(header).getByRole('list', { name: 'Your numbers' })
    // Your Clique once, as its number (a link to it); no "Your Clique" button beside Edit profile.
    expect((await within(stats).findByRole('link', { name: '2 in your Clique' })).getAttribute('href')).toBe('/app/clique')
    await waitFor(() => expect(within(stats).getByTestId('v8-stat-posts').textContent).toBe('3Posts'))
    expect(within(header).getByRole('link', { name: 'Edit profile' }).getAttribute('href')).toBe('/app/profile?edit=1')
    expect(within(header).getByRole('link', { name: 'Insights' }).getAttribute('href')).toBe('/app/insights')
    expect(within(header).queryByRole('link', { name: 'Settings' })).toBeNull()
    expect(within(header).queryByTestId('v8-profile-clique-link')).toBeNull()
    expect(within(header).queryByTestId('support-creator-button')).toBeNull()
    await waitFor(() => expect(tabNames()).toEqual(['Posts', 'Reactions', 'Stories', 'Saved']))
    const grid = await screen.findByTestId('profile-grid')
    await waitFor(() => expect(within(grid).getAllByTestId('grid-tile').map((t) => t.dataset.postId).sort()).toEqual(['m1', 'mr1']))
    fireEvent.click(screen.getByRole('tab', { name: 'Stories' }))
    expect(within(await screen.findByTestId('v8-stories-grid')).getAllByTestId('grid-tile').map((t) => t.dataset.postId)).toEqual(['mr1'])
    expect(screen.getByRole('button', { name: 'Help & support' })).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: 'Saved' }))
    const saved = await screen.findByTestId('saved-grid')
    expect(within(saved).getAllByTestId('grid-tile').map((t) => t.dataset.postId)).toEqual(['s1'])
    fireEvent.click(screen.getByRole('tab', { name: 'Reactions' }))
    const mine = within(await screen.findByTestId('v8-reactions-grid')).getByRole('list', { name: 'Your reactions' })
    expect(within(mine).getAllByTestId('grid-tile').map((t) => t.getAttribute('href'))).toEqual(['/app/post/mr1'])
  })

  it('Saved: a post that can no longer be shown is not an empty tile, and can still be removed', async () => {
    const { api } = makeApi(V3, { savedPosts: async (before?: unknown) => (before ? [] : [post('gone', '', PRIYA)]) })
    renderAt('/app/profile?tab=saved', api)
    const saved = await screen.findByTestId('saved-grid')
    expect(within(saved).getByRole('button', { name: /^Remove from Saved/ })).toBeTruthy()
    const tile = saved.querySelector('[data-post-id="gone"]')
    expect(!!tile && !tile.textContent && !tile.querySelector('img, svg')).toBe(false)
  })

  it('without the relationships read: no Clique number, so the "Your Clique" button stays the way there', async () => {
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

  it.each(SKINS)('%s: the media-first composer: New post, Post at the top right, the photo with Change, the caption, Topic, the feed preview; never "Show first to your Clique"', async (skin) => {
    setSkin(skin)
    const { api, log } = makeApi(CREATE, { uploadPhoto: vi.fn(async () => ({ uploadId: 'up1' })) as never, createPhotoPost: vi.fn(async () => ({ id: 'new1' })) as never })
    renderAt('/app/new', api)
    await screen.findByTestId('post-composer')
    await waitFor(() => expect(screen.getByTestId('post-composer').dataset.design).toBe('v8'))
    const bar = within(screen.getByTestId('composer-bar'))
    expect(bar.getByRole('heading', { level: 1 }).textContent).toBe('New post')
    // Close goes to Home (a link while nothing is written; a Discard question once something is).
    expect(bar.getByRole('link', { name: 'Close' }).getAttribute('href')).toBe('/app')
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

  // Founder decision (Dec 28, 2026): a post needs a topic, so Discover knows where it belongs.
  const TOPICS = [{ slug: 'food', label: 'Food & cooking' }, { slug: 'music', label: 'Music' }]
  async function writePhoto(extra: Record<string, unknown>) {
    const createPhotoPost = vi.fn(async () => 'new1')
    const setPostTopic = vi.fn(async () => undefined)
    const made = makeApi(CREATE, { uploadPhoto: vi.fn(async () => ({ uploadId: 'up1' })) as never, createPhotoPost: createPhotoPost as never, setPostTopic: setPostTopic as never, ...extra } as never)
    renderAt('/app/new', made.api)
    await screen.findByTestId('post-composer')
    fireEvent.change(await screen.findByTestId('media-input'), { target: { files: [new File([new Uint8Array(2000)], 'a.jpg', { type: 'image/jpeg' })] } })
    const layer = await screen.findByTestId('review-layer')
    const publish = within(layer).getByTestId('composer-publish') as HTMLButtonElement
    await waitFor(() => expect(publish.disabled).toBe(false))
    return { layer, publish, createPhotoPost, setPostTopic }
  }

  it('Post with no topic asks for one (the picker opens, says why, takes focus) and publishes nothing; with one it posts', async () => {
    const { layer, publish, createPhotoPost } = await writePhoto({ topics: (async () => TOPICS) as never })
    const row = await within(layer).findByTestId('composer-topic')
    expect(row.textContent).toBe('TopicPick one so the right people find it')
    expect(within(layer).queryByTestId('composer-topic-ask')).toBeNull()
    fireEvent.click(publish)
    const ask = await within(layer).findByTestId('composer-topic-ask')
    expect(ask.getAttribute('role')).toBe('alert')
    expect(ask.textContent).toBe('Pick a topic to post. It helps the right people find it.')
    await waitFor(() => expect(document.activeElement).toBe(ask))
    expect(createPhotoPost).not.toHaveBeenCalled()
    // From the preview too: Post there comes back to the picker.
    fireEvent.click(within(layer).getByTestId('v8-preview-open'))
    fireEvent.click(await within(layer).findByTestId('v8-preview-post'))
    await waitFor(() => expect(within(layer).queryByTestId('v8-compose-preview')).toBeNull())
    expect(createPhotoPost).not.toHaveBeenCalled()
    fireEvent.click(within(within(layer).getByTestId('composer-topic-panel')).getAllByRole('button')[0])
    fireEvent.click(await screen.findByRole('button', { name: /Food & cooking/ }))
    await waitFor(() => expect(within(layer).queryByTestId('composer-topic-ask')).toBeNull())
    fireEvent.click(publish)
    await waitFor(() => expect(createPhotoPost).toHaveBeenCalledTimes(1))
  })

  it('topics that can’t be read never keep a post back', async () => {
    const { publish, createPhotoPost } = await writePhoto({ topics: (async () => Promise.reject(new Error('offline'))) as never })
    fireEvent.click(publish)
    await waitFor(() => expect(createPhotoPost).toHaveBeenCalledTimes(1))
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
