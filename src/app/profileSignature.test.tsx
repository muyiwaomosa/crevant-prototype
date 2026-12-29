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
import { followedByLine } from './profileSignature'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { AppApi, Features, Member, Post } from './api'

/**
 * SP-PRODUCT-006A, workstream D: the Signature profile (Option C) with design_v2 on, now SP-PRODUCT-007 Porcelain (one
 * profile layout, the nonfinancial Support sheet), the Staging-only Support prototype behind it, and the mosaic. Against the real members area with an in-memory data layer that logs every call.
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

  it('Production URL: Support opens the nonfinancial sheet with no prototype link; the More menu has no paid Support option', async () => {
    flags.staging = true
    vi.stubGlobal('__CREVANT_STAGING_PREVIEW__', true)
    vi.stubEnv('VITE_SUPABASE_URL', PRODUCTION_URL)
    const { api } = makeApi(V2)
    renderAt('/app/u/grace', api)
    const row = await screen.findByTestId('signature-relationship-row')
    // Follow, + Clique and Support: one row of three.
    expect(within(row).getAllByRole('button')).toHaveLength(3)
    expect(within(row).getByTestId('support-creator-button').textContent).toBe('Support Grace Mensah')
    fireEvent.click(within(row).getByTestId('support-creator-button'))
    const sheet = await screen.findByTestId('support-creator-sheet')
    expect(within(sheet).getByTestId('support-share')).toBeTruthy()
    await act(async () => {})
    expect(screen.queryByTestId('support-prototype-button')).toBeNull()
    expect(screen.queryByTestId('support-prototype-sheet')).toBeNull()
    fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }))
    fireEvent.click(screen.getByTestId('profile-more-button'))
    const more = await screen.findByTestId('profile-more')
    // SP-PRODUCT-007 (founder, Dec 23): the paid Support option (membership interest, on in V2) is gone from the menu.
    expect(within(more).getByRole('button', { name: /Block/ })).toBeTruthy()
    expect(within(more).getByRole('button', { name: /Report/ })).toBeTruthy()
    await act(async () => {})
    expect(within(more).queryByTestId('support-button')).toBeNull()
    expect(more.textContent).not.toMatch(/Support|\$\d|a month|membership|pay/i)
    expect(screen.queryByTestId('membership-interest-sheet')).toBeNull()
  })

  it('a Staging URL on a build that is not a Staging build: no prototype', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', STAGING_SUPABASE_URL)
    const { api } = makeApi(V2)
    renderAt('/app/u/grace', api)
    fireEvent.click(await screen.findByTestId('support-creator-button'))
    await screen.findByTestId('support-creator-sheet')
    await act(async () => {})
    expect(screen.queryByTestId('support-prototype-button')).toBeNull()
  })

  it('Staging: the Support sheet links to the preview; paid options are "Coming later", nothing is collected, nothing is written', async () => {
    flags.staging = true
    vi.stubGlobal('__CREVANT_STAGING_PREVIEW__', true)
    vi.stubEnv('VITE_SUPABASE_URL', STAGING_SUPABASE_URL)
    const { api, log } = makeApi(V2)
    renderAt('/app/u/grace', api)
    fireEvent.click(await screen.findByTestId('support-creator-button'))
    const support = await screen.findByTestId('support-creator-sheet')
    // Loaded on demand (its own chunk), at the foot of the nonfinancial sheet, labelled Staging only.
    const button = await within(support).findByTestId('support-prototype-button')
    expect(button.textContent).toMatch(/Staging preview: paid support ideas/)
    expect(button.textContent).toMatch(/Staging only/)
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

describe('Support Creator (SP-PRODUCT-007, every build): functional and nonfinancial', () => {
  it('no money anywhere: no prices, payment, paid plans or "coming later"; no form fields; no intent read or written', async () => {
    const { api, log } = makeApi(V2)
    renderAt('/app/u/grace', api)
    const button = await screen.findByTestId('support-creator-button')
    await act(async () => {})
    const before = log.length
    fireEvent.click(button)
    const sheet = await screen.findByTestId('support-creator-sheet')
    expect(within(sheet).getByRole('heading', { name: 'Support Grace' })).toBeTruthy()
    expect(sheet.textContent).not.toMatch(/\$|€|£|\bpay|paid|price|money|tip\b|donat|subscri|membership|monthly|one-time|coming later|card|billing|checkout|wallet/i)
    expect(sheet.querySelectorAll('input, select, textarea')).toHaveLength(0)
    await act(async () => {})
    expect(log.slice(before).filter((k) => WRITES.test(k) || /support/i.test(k))).toEqual([])
  })

  it('Follow, then Add to Clique from the sheet: the profile\'s own follow and Clique logic, and the profile refreshes', async () => {
    const follow = vi.fn(async () => undefined)
    const cliqueAdd = vi.fn(async () => undefined)
    let following = false
    const { api } = makeApi(V2, {
      follow: vi.fn(async (...a: unknown[]) => {
        following = true
        return follow(...(a as []))
      }),
      cliqueAdd,
      member: async (u: string) => (u === ME.username ? member(ME) : u === GRACE.username ? member(GRACE, { followedByMe: following }) : null),
    })
    renderAt('/app/u/grace', api)
    fireEvent.click(await screen.findByTestId('support-creator-button'))
    const sheet = await screen.findByTestId('support-creator-sheet')
    const connect = within(sheet).getByTestId('support-connect')
    expect(within(connect).getByRole('heading').textContent).toBe('Follow Grace')
    // Eligibility: no Clique button before following (the Clique only takes creators you follow).
    expect(within(connect).queryByRole('button', { name: /Clique/ })).toBeNull()
    fireEvent.click(within(connect).getByRole('button', { name: 'Follow Grace Mensah' }))
    await waitFor(() => expect(follow).toHaveBeenCalled())
    const join = await within(connect).findByRole('button', { name: /Join Clique/ })
    fireEvent.click(join)
    await waitFor(() => expect(cliqueAdd).toHaveBeenCalledWith(GRACE.id))
    // The profile behind the sheet follows (it reloaded the member).
    await waitFor(() => expect(screen.getByTestId('profile-follow').textContent).toMatch(/Following/))
  })

  it('Share their profile, See their posts and See their reactions: real actions that close the sheet', async () => {
    const shared: unknown[] = []
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (d: unknown) => void shared.push(d) })
    try {
      const { api } = makeApi(V2)
      renderAt('/app/u/grace', api)
      fireEvent.click(await screen.findByTestId('support-creator-button'))
      let sheet = await screen.findByTestId('support-creator-sheet')
      fireEvent.click(within(sheet).getByTestId('support-share'))
      await waitFor(() => expect(shared).toEqual([{ title: 'Grace Mensah on Splitpost', url: `${window.location.origin}/app/u/grace` }]))
      await waitFor(() => expect(tabNames()).toEqual(['Posts', 'Reactions']))
      fireEvent.click(within(sheet).getByTestId('support-see-reactions'))
      await waitFor(() => expect(screen.queryByTestId('support-creator-sheet')).toBeNull())
      expect(screen.getByRole('tab', { name: 'Reactions' }).getAttribute('aria-selected')).toBe('true')
      fireEvent.click(screen.getByTestId('support-creator-button'))
      sheet = await screen.findByTestId('support-creator-sheet')
      fireEvent.click(within(sheet).getByTestId('support-see-posts'))
      await waitFor(() => expect(screen.queryByTestId('support-creator-sheet')).toBeNull())
      expect(screen.getByRole('tab', { name: 'Posts' }).getAttribute('aria-selected')).toBe('true')
    } finally {
      delete (navigator as { share?: unknown }).share
    }
  })

  it('never for the official account; never on your own profile', async () => {
    const OFFICIAL = { id: '00000000-0000-4000-8000-0000000000ff', username: 'splitpost', displayName: 'Splitpost' }
    const { api } = makeApi(V2, {
      officialAccount: async () => OFFICIAL as never,
      member: async (u: string) => (u === 'splitpost' ? member(OFFICIAL as typeof ME, { followedByMe: true }) : u === ME.username ? member(ME) : null),
    })
    renderAt('/app/u/splitpost', api)
    await screen.findByTestId('profile-actions')
    await act(async () => {})
    expect(screen.queryByTestId('support-creator-button')).toBeNull()
    cleanup()
    clearLoadCache()
    renderAt('/app/profile', makeApi(V2).api)
    await screen.findByTestId('profile-owner-actions')
    expect(screen.queryByTestId('support-creator-button')).toBeNull()
  })
})

describe('Signature profile (SP-PRODUCT-006A, design_v2 on)', () => {
  it('visitor: centred identity, Posts, Followers, Following compacted, Follow, + Clique and Support; tabs Posts and Reactions only, never Reposts or Saved', async () => {
    // profile_reposts on and reposts to show: still no Reposts tab for a visitor (Porcelain, 007E), and none is read.
    const { api, log } = makeApi({ ...V2, profileReposts: true }, { memberShares: async () => [post('r1', 'A repost')] })
    renderAt('/app/u/grace?tab=saved', api)
    const header = await screen.findByTestId('profile-header')
    expect(header.dataset.design).toBe('signature')
    expect(header.dataset.layout).toBe('centred')
    // No coloured band: the portrait, then the name, centred on the page's ground.
    expect(header.querySelector('[data-sig-band]')).toBeNull()
    const identity = within(header).getByTestId('profile-identity')
    expect(identity.className).toContain('items-center')
    expect(within(header).getByTestId('profile-picture').compareDocumentPosition(identity) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(header).getByRole('heading', { level: 1 }).className).toContain('font-display')
    expect(within(header).getByText('@grace')).toBeTruthy()
    expect(await within(header).findByText('Choir director in Accra.')).toBeTruthy()
    expect(within(header).getByRole('heading', { level: 1 }).textContent).toBe('Grace Mensah')
    expect(await within(header).findByTestId('member-website')).toBeTruthy()
    await waitFor(() => expect(screen.getAllByTestId('profile-stat').map((s) => s.textContent)).toEqual(['Posts128', 'Followers24.8K24,812', 'Following312']))
    expect(screen.getByTestId('profile-actions').dataset.context).toBe('visitor')
    expect(screen.getByTestId('profile-follow').textContent).toMatch(/^Follow/)
    expect(screen.getByTestId('profile-clique').textContent).toContain('Clique')
    expect(screen.queryByTestId('profile-edit')).toBeNull()
    expect(screen.queryByTestId('profile-insights')).toBeNull()
    expect(screen.getByTestId('support-creator-button')).toBeTruthy()
    await waitFor(() => expect(tabNames()).toEqual(['Posts', 'Reactions']))
    // ?tab=saved on someone else's profile shows Posts.
    expect(screen.getByRole('tab', { name: 'Posts' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.queryByTestId('profile-saved')).toBeNull()
    expect(screen.queryByTestId('profile-shared')).toBeNull()
    expect(log).not.toContain('memberShares')
    // The reaction tab uses the Splitpost reaction icon.
    expect(within(screen.getByRole('tab', { name: 'Reactions' })).getByTestId('splitpost-reaction-icon')).toBeTruthy()
  })

  it('visitor with ?tab=reposts: Posts (a visitor has no Reposts tab whatever the address says)', async () => {
    const { api } = makeApi({ ...V2, profileReposts: true }, { memberShares: async () => [post('r1', 'A repost')] })
    renderAt('/app/u/grace?tab=reposts', api)
    await waitFor(() => expect(tabNames()).toEqual(['Posts', 'Reactions']))
    expect(screen.getByRole('tab', { name: 'Posts' }).getAttribute('aria-selected')).toBe('true')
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

  it('owner: Edit profile, Share, Insights (not "Creator Insights"); the menu holds Settings and Help Shape Splitpost; tabs Posts, Reactions, Reposts, Saved', async () => {
    const { api } = makeApi(V2)
    renderAt('/app/profile', api)
    const actions = await screen.findByTestId('profile-owner-actions')
    expect(within(actions).getByTestId('profile-edit').getAttribute('href')).toBe('/app/profile?edit=1')
    expect(within(actions).getByTestId('profile-edit').textContent).toBe(' Edit profile')
    expect(within(actions).getByTestId('profile-share').tagName).toBe('BUTTON')
    expect(within(actions).getByRole('button', { name: 'Share profile' })).toBe(within(actions).getByTestId('profile-share'))
    expect(within(actions).getByTestId('profile-insights').getAttribute('href')).toBe('/app/insights')
    expect(within(actions).getByTestId('profile-insights').textContent).toBe(' Insights')
    expect(screen.queryByText(/Creator Insights/)).toBeNull()
    expect(screen.getByTestId('profile-header').dataset.layout).toBe('centred')
    expect(screen.queryByTestId('profile-follow')).toBeNull()
    expect(screen.queryByTestId('support-prototype-button')).toBeNull()
    fireEvent.click(screen.getByTestId('profile-owner-menu'))
    const menu = await screen.findByTestId('profile-owner-menu-items')
    expect(within(menu).getByRole('link', { name: 'Settings' }).getAttribute('href')).toBe('/app/settings')
    expect(within(menu).getByRole('link', { name: 'Help Shape Splitpost' }).getAttribute('href')).toBe('/app/feedback')
    await waitFor(() => expect(tabNames()).toEqual(['Posts', 'Reactions', 'Reposts', 'Saved']))
    // Four labelled tabs, each an icon over its label, sharing the row equally (no scrolling at 320px).
    const tabs = within(screen.getByTestId('profile-tabs')).getAllByRole('tab')
    for (const t of tabs) {
      expect(t.className).toMatch(/\bflex-1\b/)
      expect(t.className).toMatch(/\bflex-col\b/)
      expect(t.className).toMatch(/\bmin-w-0\b/)
      expect(t.querySelector('svg')).toBeTruthy()
    }
    expect(screen.getByTestId('profile-tabs').className).not.toMatch(/overflow-x-auto|overflow-x-scroll/)
    fireEvent.click(screen.getByRole('tab', { name: 'Reposts' }))
    // Only the owner sees Reposts now, so the note says no one else can.
    expect(await screen.findByTestId('profile-shared')).toBeTruthy()
    expect(screen.queryByTestId('profile-shared-visible')).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: 'Saved' }))
    expect(await screen.findByTestId('profile-saved-private')).toBeTruthy()
  })

  it('tokens: every --sig-* variable of the profile is a shared design_v2 token, no colour of its own; pairs pass WCAG AA in light and dark', () => {
    const css = readFileSync(join(__dirname, 'profileSignature.css'), 'utf8')
    const lightCss = readFileSync(join(__dirname, 'designV2.css'), 'utf8')
    const darkCss = readFileSync(join(__dirname, 'designV2Dark.css'), 'utf8')
    const blockOf = (src: string, open: string) => src.slice(src.indexOf(open), src.indexOf('}', src.indexOf(open)))
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, '')
    expect(rules).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i)
    expect(rules).not.toContain("data-theme='dark'")
    const light = blockOf(lightCss, ":root[data-design='v2'] {")
    const dark = blockOf(darkCss, ":root[data-design='v2'][data-theme='dark'] {")
    const color = (name: string, inDark: boolean, depth = 0): string => {
      const find = (src: string) => src.match(new RegExp(`--color-${name}:\\s*([^;]+);`, 'i'))?.[1].trim().toLowerCase()
      const v = (inDark ? find(dark) : undefined) ?? find(light)
      if (!v) throw new Error(`no token ${name}`)
      const ref = v.match(/^var\(--color-([a-z0-9-]+)\)$/)
      return ref && depth < 6 ? color(ref[1], inDark, depth + 1) : v
    }
    const lum = (hex: string) => {
      const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
    }
    const ratio = (a: string, b: string) => {
      const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m)
      return (x + 0.05) / (y + 0.05)
    }
    for (const open of ['.sig-profile {', '.sig-tokens {']) {
      const block = blockOf(rules, open)
      const vars = [...block.matchAll(/--sig-([a-z-]+):\s*([^;]+);/g)]
      expect(vars.length).toBeGreaterThan(8)
      for (const [, n, v] of vars) expect(v.trim(), `${open} --sig-${n}`).toMatch(/^var\(--color-[a-z0-9-]+\)$/)
      const of = (n: string, inDark: boolean) => color(block.match(new RegExp(`--sig-${n}:\\s*var\\(--color-([a-z0-9-]+)\\)`))![1], inDark)
      for (const inDark of [false, true]) {
        const pairs: Array<[string, string]> = [['on-cobalt', 'cobalt'], ['on-mint', 'mint'], ['ink', 'soft'], ['muted', 'soft']]
        if (open === '.sig-profile {') pairs.push(['ink', 'surface'], ['muted', 'surface'], ['accent', 'surface'])
        for (const [fg, bg] of pairs) {
          const [f, b] = [of(fg, inDark), of(bg, inDark)]
          if (/^#[0-9a-f]{6}$/.test(f) && /^#[0-9a-f]{6}$/.test(b)) expect(ratio(f, b), `${open} ${inDark ? 'dark' : 'light'} --sig-${fg} on --sig-${bg}`).toBeGreaterThanOrEqual(4.5)
          else throw new Error(`not a colour: ${f} / ${b}`)
        }
      }
    }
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

describe('Profile, premium redesign PR B (design_v3)', () => {
  const V3 = { ...V2, designV3: true, followLists: true, followListsPublic: true }
  const MONEY = /\$|€|£|\bpay|paid|price|donat|subscri|membership|monthly|a month|coming later|card number|billing|checkout|\d{1,2}\s?(?:January|February|March|April|May|June|July|August|September|October|November|December)/i
  const followers = async () => [
    { id: 'f1', username: 'lena', displayName: 'Lena Fischer', followedAt: ago(5), followedByMe: true },
    { id: 'f2', username: 'sam', displayName: 'Sam Okoro', followedAt: ago(6), followedByMe: false },
    { id: 'f3', username: 'noor', displayName: 'Noor Haddad', followedAt: ago(7), followedByMe: true },
  ]
  const countIn = (el: HTMLElement, text: string) => (el.textContent ?? '').split(text).length - 1

  it('visitor: the name once and @username once, Followed by, Follow, Add to Clique and Support in the new look (no Support card)', async () => {
    const { api, log } = makeApi(V3, { followList: followers })
    renderAt('/app/u/grace', api)
    const header = await screen.findByTestId('profile-header')
    await waitFor(() => expect(screen.getByTestId('profile-header').dataset.designV3).toBe('on'))
    // Never the username twice, never the name twice, anywhere on the page's header.
    // (Read out once; the bar's own @grace is decoration.)
    expect(within(header).getAllByText('@grace').filter((e) => !e.closest('[aria-hidden="true"]'))).toHaveLength(1)
    expect(within(header).getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['Grace Mensah'])
    expect(await within(header).findByTestId('profile-followed-by')).toBeTruthy()
    expect(screen.getByTestId('profile-followed-by').textContent).toBe('Followed by Lena Fischer and Noor Haddad')
    expect(screen.getByTestId('profile-follow').textContent).toMatch(/^Follow/)
    expect(screen.getByTestId('profile-clique').textContent).toContain('Clique')
    // Founder, Dec 24: the coming-soon card is gone; the Support button is back beside Follow and Clique, in the new look.
    expect(screen.queryByTestId('v3-support-card')).toBeNull()
    expect(screen.queryByTestId('v3-support-note')).toBeNull()
    expect(header.textContent).not.toContain('Prototype: Support is not available yet.')
    const row = screen.getByTestId('signature-relationship-row')
    const support = within(row).getByTestId('support-creator-button')
    expect(within(row).getAllByRole('button').map((b) => b.dataset.testid)).toEqual(['profile-follow', 'profile-clique', 'support-creator-button'])
    expect(support).toBe(within(row).getByRole('button', { name: 'Support Grace Mensah' }))
    // v8: the outline Support button beside Follow and Add to Clique.
    expect(support.className.split(/\s+/)).toContain('v8p-support')
    expect(row.textContent).not.toMatch(MONEY)
    // Nothing about support is read or written.
    expect(log.filter((k) => /support/i.test(k))).toEqual([])
    // The member's counts as one row, never a Clique's; then the tabs.
    await waitFor(() => expect(within(header).getByTestId('v8-stat-posts').textContent).toBe('120Posts'))
    expect(within(header).getByTestId('v8-stat-reactions').textContent).toBe('8Reactions')
    expect(within(header).queryByTestId('v8-stat-clique')).toBeNull()
    expect(within(screen.getByTestId('profile-tabs')).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Posts', 'Reactions'])
  })

  it('Staging (gate open): the Support sheet leads with one-time support and monthly membership, both "Coming later", then the free ways', async () => {
    flags.staging = true
    vi.stubGlobal('__CREVANT_STAGING_PREVIEW__', true)
    vi.stubEnv('VITE_SUPABASE_URL', STAGING_SUPABASE_URL)
    const { api, log } = makeApi(V3)
    renderAt('/app/u/grace', api)
    fireEvent.click(await screen.findByTestId('support-creator-button'))
    const sheet = await screen.findByTestId('support-creator-sheet')
    const lead = await within(sheet).findByTestId('support-prototype-lead')
    await act(async () => {})
    const before = log.length
    // The prototype's financial ideas first, then Follow / Clique, then share and browse.
    const body = lead.parentElement!
    // v8: the creator's portrait and @handle first, under the sheet's title.
    expect([...body.children].map((c) => c.getAttribute('data-testid') ?? c.tagName)).toEqual(['v8-support-head', 'support-prototype-lead', 'support-connect', 'UL'])
    expect(within(within(sheet).getByTestId('v8-support-head')).getByText('@grace')).toBeTruthy()
    // The saffron Preview tag, inside the Staging-only prototype.
    expect(within(lead).getByTestId('support-preview-tag').textContent).toBe('Preview')
    expect(within(lead).getByRole('heading', { level: 3, name: 'Support Grace directly' })).toBeTruthy()
    expect([...lead.querySelectorAll('[data-available]')].map((n) => [n.getAttribute('data-testid'), n.getAttribute('data-available')])).toEqual([
      ['support-option-one-time', 'later'],
      ['support-option-membership', 'later'],
    ])
    expect(within(lead).getAllByText('Coming later')).toHaveLength(2)
    expect(within(lead).getByTestId('support-prototype-note').textContent).toBe(SUPPORT_PREVIEW_NOTE)
    // Words only: no prices, payment fields, dates or controls; the foot link gives way to it.
    expect(lead.textContent).not.toMatch(/\$|€|£|\d+\s*(a|per)\s*month|card number|billing|checkout|by (January|February|March|spring|summer)/i)
    expect(lead.querySelectorAll('button, a, input, select, textarea, [role="button"]')).toHaveLength(0)
    expect(sheet.querySelectorAll('input, select, textarea')).toHaveLength(0)
    expect(within(sheet).queryByTestId('support-prototype-button')).toBeNull()
    expect(within(sheet).getByTestId('support-share')).toBeTruthy()
    expect(within(sheet).getByTestId('support-see-posts')).toBeTruthy()
    await act(async () => {})
    expect(log.slice(before).filter((k) => WRITES.test(k) || /support/i.test(k))).toEqual([])
  })

  it('gate closed (a Production URL, or not a Staging build): the Support sheet has no prototype at all', async () => {
    for (const [staging, url] of [
      [true, PRODUCTION_URL],
      [false, STAGING_SUPABASE_URL],
    ] as const) {
      flags.staging = staging
      vi.stubGlobal('__CREVANT_STAGING_PREVIEW__', staging)
      vi.stubEnv('VITE_SUPABASE_URL', url)
      const { api } = makeApi(V3)
      renderAt('/app/u/grace', api)
      fireEvent.click(await screen.findByTestId('support-creator-button'))
      const sheet = await screen.findByTestId('support-creator-sheet')
      await act(async () => {})
      await act(async () => {})
      for (const id of ['support-prototype-lead', 'support-prototype-button', 'support-option-one-time', 'support-option-membership']) expect(screen.queryByTestId(id), id).toBeNull()
      expect(sheet.textContent).not.toMatch(/\$|€|£|\bpay|paid|price|money|membership|monthly|one-time|coming later|card|billing|checkout/i)
      cleanup()
      clearLoadCache()
      vi.unstubAllGlobals()
    }
  })

  it('owner: Edit profile, Share, Insights and one Help & support row opening Help centre, Contact support and Report a problem', async () => {
    const { api } = makeApi(V3)
    renderAt('/app/profile', api)
    const toggle = await screen.findByTestId('v3-help-toggle')
    const header = screen.getByTestId('profile-header')
    expect(countIn(header, '@ada')).toBe(1)
    expect(screen.getByTestId('profile-edit')).toBeTruthy()
    expect(screen.queryByTestId('v3-support-card')).toBeNull()
    expect(screen.queryByTestId('support-creator-button')).toBeNull()
    expect(screen.queryByTestId('profile-followed-by')).toBeNull()
    // v8: one row named Help & support, its line under the name as the description.
    expect(toggle).toBe(screen.getByRole('button', { name: 'Help & support' }))
    expect(toggle.textContent).toBe('Help & supportGuides, contact and reporting')
    expect(document.getElementById(toggle.getAttribute('aria-describedby')!)!.textContent).toBe('Guides, contact and reporting')
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect((screen.getByTestId('v3-help-list') as HTMLElement).hidden).toBe(true)
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    const list = screen.getByTestId('v3-help-list')
    expect(list.hidden).toBe(false)
    expect(toggle.getAttribute('aria-controls')).toBe(list.id)
    expect(await within(list).findByRole('link', { name: 'Contact support' })).toBeTruthy()
    expect(within(list).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Help centre', '/app/help'],
      ['Contact support', '/app/feedback'],
      ['Report a problem', '/app/feedback'],
    ])
  })

  it('owner without feedback: Help & support holds the Help centre only (never a page that is not there)', async () => {
    const { api } = makeApi(V3, { feedbackAccess: async () => ({ available: false, founder: false }) })
    renderAt('/app/profile', api)
    fireEvent.click(await screen.findByTestId('v3-help-toggle'))
    expect(within(screen.getByTestId('v3-help-list')).getAllByRole('link').map((a) => a.textContent)).toEqual(['Help centre'])
  })

  it('no Followed by while the lists are closed, or when no one the member follows follows them', async () => {
    const closed = makeApi({ ...V2, designV3: true }, { followList: followers })
    renderAt('/app/u/grace', closed.api)
    await screen.findByTestId('support-creator-button')
    expect(screen.queryByTestId('profile-followed-by')).toBeNull()
    expect(closed.log).not.toContain('followList')
    cleanup()
    clearLoadCache()
    const none = makeApi(V3, { followList: async () => [{ id: 'f2', username: 'sam', displayName: 'Sam Okoro', followedAt: ago(6), followedByMe: false }] })
    renderAt('/app/u/grace', none.api)
    await screen.findByTestId('support-creator-button')
    await waitFor(() => expect(none.log).toContain('followList'))
    expect(screen.queryByTestId('profile-followed-by')).toBeNull()
  })

  it('design_v3 off: Support is the nonfinancial sheet button as before; no Help & support row, no card, no Followed by', async () => {
    const { api } = makeApi({ ...V2, followLists: true, followListsPublic: true }, { followList: followers })
    renderAt('/app/u/grace', api)
    expect(await screen.findByTestId('support-creator-button')).toBeTruthy()
    expect(screen.getByTestId('profile-header').dataset.designV3).toBeUndefined()
    for (const id of ['v3-support-card', 'profile-followed-by', 'v3-help-toggle']) expect(screen.queryByTestId(id), id).toBeNull()
  })

  it('tabs: exactly Posts and Saved on your own profile (no Reposts, no Reactions tab: v8.2), full labels', async () => {
    const { api } = makeApi(V3, { memberShares: async () => [post('s1', 'Reposted', GRACE)] })
    renderAt('/app/profile', api)
    await waitFor(() => expect(tabNames()).toEqual(['Posts', 'Saved']))
    expect(screen.queryByRole('tab', { name: 'Reposts' })).toBeNull()
    expect(screen.queryByTestId('profile-shared')).toBeNull()
    for (const t of within(screen.getByTestId('profile-tabs')).getAllByRole('tab')) expect(t.textContent).toBe(t.querySelector('span')!.textContent)
    // ?tab=reposts (an old address) opens Posts.
    cleanup()
    clearLoadCache()
    renderAt('/app/profile?tab=reposts', api)
    await waitFor(() => expect(tabNames()).toEqual(['Posts', 'Saved']))
    expect(screen.getByRole('tab', { name: 'Posts' }).getAttribute('aria-selected')).toBe('true')
  })

  it('design_v3 off: your own profile keeps every tab (Posts, Reactions, Reposts, Saved)', async () => {
    const { api } = makeApi({ ...V2, followLists: true, followListsPublic: true }, { memberShares: async () => [post('s1', 'Reposted', GRACE)] })
    renderAt('/app/profile', api)
    await waitFor(() => expect(tabNames()).toEqual(['Posts', 'Reactions', 'Reposts', 'Saved']))
  })

  it('followedByLine names two at most', () => {
    expect(followedByLine(['Ava'])).toBe('Followed by Ava')
    expect(followedByLine(['Ava', 'Leo'])).toBe('Followed by Ava and Leo')
    expect(followedByLine(['Ava', 'Leo', 'Mia'])).toBe('Followed by Ava, Leo and others you follow')
  })
})
