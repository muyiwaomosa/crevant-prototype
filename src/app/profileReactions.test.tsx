// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AuthProvider } from '../auth/AuthProvider'
import MemberRoutes from './MemberRoutes'
import { clearLoadCache } from './loadCache'
import type { AppApi, DiscoverTopic, Features, Member, MemberPostCounts, Post, PostCursor } from './api'

/**
 * SP-PRODUCT-005F part 1 (profile_reactions): a profile's Posts and Reactions tabs list originals and reactions apart,
 * the stats row counts what they list, and the corrected stats row. Off, the profile exactly as before.
 */

const ME = { id: '00000000-0000-4000-8000-000000000001', username: 'ada', displayName: 'Ada Okafor' }
const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()
const CREATOR = { id: '00000000-0000-4000-8000-000000000021', username: 'grace', displayName: 'Grace Mensah' }

const post = (id: string, body: string, author = CREATOR, topic?: string): Post => ({
  id,
  author,
  body,
  createdAt: ago(3),
  likeCount: 0,
  commentCount: 0,
  likedByMe: false,
  authorInMyClique: false,
  isMine: author.id === ME.id,
  media: null,
  topic,
})

const member = (who: { id: string; username: string; displayName: string }): Member => ({
  ...who,
  postCount: 1,
  followerCount: 3,
  followingCount: 2,
  followedByMe: false,
  inMyClique: false,
  isMe: who.id === ME.id,
})

const TOPICS: DiscoverTopic[] = [
  { id: 'int.food', label: 'Food & cooking', legacySlug: 'food', source: 'taxonomy' },
  { id: 'int.money', label: 'Money & business', legacySlug: 'money', source: 'taxonomy' },
]

type Over = Partial<AppApi>
function makeApi(switches: Partial<Features>, over: Over = {}) {
  const calls: Record<string, number> = {}
  const count = (k: string) => (calls[k] = (calls[k] ?? 0) + 1)
  const known: Partial<AppApi> = {
    accessState: async () => ({ status: 'active', expiresAt: null }),
    ownProfile: async () => ({ ...ME, createdAt: ago(48) }) as never,
    me: async () => ({ id: ME.id, username: ME.username, displayName: ME.displayName, complete: true, followingCount: 2, followerCount: 4, cliqueCount: 0, postCount: 1 }),
    myMilestones: async () => ({ welcomeCompletedAt: ago(40), tourCompletedAt: ago(40), tourDismissedAt: null }) as never,
    myDetails: async () => ({ identity: 'both', bio: null, followReason: null, topics: ['food'], onboarded: true }) as never,
    feedbackAccess: async () => ({ available: true, founder: false }),
    moderationAccess: async () => ({ available: true, moderator: false }),
    features: async () => ({ ads: false, sharing: true, videoPosts: false, videoPlayback: false, photos: true, rewards: true, ...switches }) as Features,
    topics: async () => [
      { slug: 'food', label: 'Food & cooking' },
      { slug: 'money', label: 'Money & business' },
    ],
    myNotices: async () => [],
    relationships: async () => [],
    unseenCreators: async () => [],
    following: async () => [],
    postMeta: async () => ({}),
    photoLinks: async () => ({}),
    avatarLinks: async () => ({}),
    coverLinks: async () => ({}),
    discoverEmptyReason: async () => null,
    discoverSettings: async () => null,
    discoverFeed: async () => [],
    homeFeed: async () => {
      count('homeFeed')
      return [post('p1', 'A post on Home')]
    },
    homePriority: async () => [],
    discoverTopics: async () => {
      count('discoverTopics')
      return TOPICS
    },
    discoverTopicPosts: async (t: DiscoverTopic) => {
      count('discoverTopicPosts')
      return [post('t1', `A post about ${t.label}`, CREATOR, t.legacySlug ?? undefined)]
    },
    discoverPeopleCards: async (q?: string) => {
      count('discoverPeopleCards')
      return q
        ? [{ ...CREATOR, statement: null, statementSource: null, postingTopics: [], reason: 'new_to_explore', followedByMe: false, inMyClique: false }]
        : []
    },
    searchPosts: async () => [],
    member: async (u: string) => {
      count('member')
      return u === ME.username ? member(ME) : u === CREATOR.username ? member(CREATOR) : null
    },
    memberPosts: async (id: string) => {
      count('memberPosts')
      return id === CREATOR.id ? [post('g1', 'Grace on her choir')] : []
    },
    memberDetails: async () => null,
    memberWebsite: async () => null,
    memberShares: async () => [],
    post: async (id: string) => post(id, `The post ${id}`),
    comments: async () => [],
    noteOpen: async () => undefined,
    noteSearch: async () => undefined,
    ...over,
  }
  const api = new Proxy(known, { get: (t, k: string) => (k in t ? t[k as keyof AppApi] : async () => null) }) as AppApi
  return { api, calls }
}

const SESSION = { access_token: 't', refresh_token: 'r', user: { id: ME.id, email: 'ada@example.test' } }
const auth = {
  auth: {
    getSession: async () => ({ data: { session: SESSION }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
  },
} as unknown as SupabaseClient

let here = ''
function Probe() {
  const l = useLocation()
  here = l.pathname + l.search
  return null
}

function renderAt(path: string | string[], api: AppApi) {
  for (const k of [`splitpost.tour.${ME.id}`, `splitpost.welcome.${ME.id}`]) window.localStorage.setItem(k, 'seen')
  window.localStorage.setItem(`splitpost.first-steps.${ME.id}`, 'hidden')
  const entries = Array.isArray(path) ? path : [path]
  return render(
    <AuthProvider client={auth}>
      <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
        <Probe />
        <Routes>
          <Route path="/app/*" element={<MemberRoutes api={api} />} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  )
}

// jsdom has no scrolling.
beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  clearLoadCache()
  window.localStorage.clear()
  window.sessionStorage.clear()
})

const ON = { profileReactions: true }
const ORIGINAL_ME = post('o-me', 'My original', ME)
const REACTION_ME = post('r-me', 'My reaction', ME)
const ORIGINAL_G = post('o-g', 'Grace original')
const REACTION_G = post('r-g', 'Grace reaction')

/** The server's two lists: originals and reactions never overlap. */
function kindsApi(
  lists: Record<string, { originals: Post[]; reactions: Post[] }> = {
    [ME.id]: { originals: [ORIGINAL_ME], reactions: [REACTION_ME] },
    [CREATOR.id]: { originals: [ORIGINAL_G], reactions: [REACTION_G] },
  },
) {
  return vi.fn(async (id: string, kind: 'originals' | 'reactions', before?: PostCursor) => (before ? [] : (lists[id]?.[kind] ?? [])))
}
const ids = (root: HTMLElement) => within(root).queryAllByTestId('post').map((p) => p.dataset.postId)
const tabNames = () => within(screen.getByTestId('profile-tabs')).getAllByRole('tab').map((t) => t.textContent)

describe('profile_reactions off', () => {
  it('the profile as before: no Reactions tab, no new calls, the counts row unchanged', async () => {
    const ofKind = kindsApi()
    const counts = vi.fn(async (): Promise<MemberPostCounts> => ({ originals: 1, reactions: 1, reposts: 0 }))
    const { api } = makeApi({}, { memberPostsOfKind: ofKind, memberPostCounts: counts })
    renderAt('/app/profile', api)
    await screen.findByTestId('profile-tabs')
    await waitFor(() => expect(tabNames()).toEqual(['Posts', 'Reposts', 'Saved']))
    expect(ofKind).not.toHaveBeenCalled()
    expect(counts).not.toHaveBeenCalled()
    expect(screen.getByTestId('profile-counts').textContent).toBe('Followers3Following2')
    expect(screen.getByTestId('profile-counts').dataset.layout).toBeUndefined()
    cleanup()
    renderAt('/app/u/grace?tab=reactions', api)
    await screen.findByRole('heading', { name: 'Grace Mensah' })
    expect(screen.queryByTestId('profile-tabs')).toBeNull()
    await waitFor(() => expect(ids(screen.getByTestId('profile-posts'))).toEqual(['g1']))
  })
})

describe('profile_reactions on', () => {
  it('your own profile: Posts | Reactions | Reposts | Saved; originals and reactions apart, never the same post', async () => {
    const ofKind = kindsApi()
    const { api } = makeApi(ON, { memberPostsOfKind: ofKind })
    renderAt('/app/profile', api)
    await screen.findByTestId('profile-tabs')
    await waitFor(() => expect(tabNames()).toEqual(['Posts', 'Reactions', 'Reposts', 'Saved']))
    await waitFor(() => expect(ids(screen.getByTestId('profile-posts'))).toEqual(['o-me']))
    expect(ofKind).toHaveBeenCalledWith(ME.id, 'originals', undefined)
    expect(ofKind).toHaveBeenCalledWith(ME.id, 'reactions', undefined)
    fireEvent.click(screen.getByRole('tab', { name: 'Reactions' }))
    const panel = await screen.findByTestId('profile-reactions')
    await waitFor(() => expect(ids(panel)).toEqual(['r-me']))
    expect(screen.getByRole('tab', { name: 'Reactions' }).getAttribute('aria-selected')).toBe('true')
    const posts = ids(screen.getByTestId('profile-posts'))
    expect(posts.filter((id) => ids(panel).includes(id))).toEqual([])
    // Saved is still yours only, with its private note.
    fireEvent.click(screen.getByRole('tab', { name: 'Saved' }))
    expect(await screen.findByTestId('profile-saved-private')).toBeTruthy()
  })

  it('arrow keys move between the tabs; with ux13_navigation the Reactions tab survives a reload (?tab=reactions)', async () => {
    const { api } = makeApi({ ...ON, ux13Navigation: true }, { memberPostsOfKind: kindsApi() })
    renderAt('/app/profile?tab=reactions', api)
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Reactions' }).getAttribute('aria-selected')).toBe('true'))
    expect(screen.getByTestId('profile-reactions').hidden).toBe(false)
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Reactions' }), { key: 'ArrowRight' })
    await waitFor(() => expect(here).toBe('/app/profile?tab=reposts'))
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Reposts' }), { key: 'ArrowLeft' })
    await waitFor(() => expect(here).toBe('/app/profile?tab=reactions'))
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Reactions' }), { key: 'ArrowLeft' })
    await waitFor(() => expect(here).toBe('/app/profile'))
  })

  it("another member's profile: Posts | Reactions (Reposts still only with profile_reposts), never Saved", async () => {
    const ofKind = kindsApi()
    const { api } = makeApi(ON, { memberPostsOfKind: ofKind })
    renderAt('/app/u/grace', api)
    await screen.findByRole('heading', { name: 'Grace Mensah' })
    await waitFor(() => expect(tabNames()).toEqual(['Posts', 'Reactions']))
    expect(screen.getByRole('tablist').getAttribute('aria-label')).toBe("Grace Mensah's profile")
    await waitFor(() => expect(ids(screen.getByTestId('profile-posts'))).toEqual(['o-g']))
    fireEvent.click(screen.getByRole('tab', { name: 'Reactions' }))
    await waitFor(() => expect(ids(screen.getByTestId('profile-reactions'))).toEqual(['r-g']))
    expect(screen.queryByTestId('profile-saved')).toBeNull()
    cleanup()
    clearLoadCache()
    const { api: reposts } = makeApi({ ...ON, profileReposts: true }, { memberPostsOfKind: kindsApi() })
    renderAt('/app/u/grace', reposts)
    await screen.findByRole('heading', { name: 'Grace Mensah' })
    await waitFor(() => expect(tabNames()).toEqual(['Posts', 'Reactions', 'Reposts']))
  })

  it('empty states, yours and theirs', async () => {
    const empty = kindsApi({ [ME.id]: { originals: [ORIGINAL_ME], reactions: [] }, [CREATOR.id]: { originals: [], reactions: [] } })
    const { api } = makeApi(ON, { memberPostsOfKind: empty })
    renderAt('/app/profile', api)
    fireEvent.click(await screen.findByRole('tab', { name: 'Reactions' }))
    const mine = await screen.findByTestId('profile-reactions-empty')
    expect(mine.textContent).toContain('No reactions yet')
    expect(mine.textContent).toContain('When you react to a post, your reaction shows here.')
    cleanup()
    renderAt('/app/u/grace', api)
    fireEvent.click(await screen.findByRole('tab', { name: 'Reactions' }))
    const theirs = await screen.findByTestId('profile-reactions-empty')
    expect(theirs.textContent).toContain('When Grace Mensah reacts to a post, it shows here.')
    expect(within(theirs).queryByRole('link')).toBeNull()
    expect(screen.getByTestId('profile-posts-empty').textContent).toContain("Grace Mensah hasn't shared an original post yet.")
  })

  it('the grid: originals and reactions as tiles, apart', async () => {
    const { api } = makeApi({ ...ON, profileGrid: true }, { memberPostsOfKind: kindsApi() })
    renderAt('/app/profile', api)
    const grid = await screen.findByTestId('profile-grid')
    await waitFor(() => expect(within(grid).getAllByTestId('grid-tile').map((t) => t.dataset.postId)).toEqual(['o-me']))
    fireEvent.click(screen.getByRole('tab', { name: 'Reactions' }))
    const panel = await screen.findByTestId('profile-reactions')
    await waitFor(() => expect(within(panel).getAllByTestId('grid-tile').map((t) => t.dataset.postId)).toEqual(['r-me']))
  })

  it('a server without the lists (null): today\'s Posts list and no Reactions tab; counts fall back to app_member', async () => {
    // makeApi answers null for every method it isn't given (memberPostsOfKind, memberPostCounts).
    const { api, calls } = makeApi(ON)
    renderAt('/app/u/grace', api)
    await screen.findByRole('heading', { name: 'Grace Mensah' })
    await waitFor(() => expect(ids(screen.getByTestId('profile-posts'))).toEqual(['g1']))
    expect(calls.memberPosts).toBeGreaterThan(0)
    expect(screen.queryByTestId('profile-tabs')).toBeNull()
    expect(screen.getByTestId('profile-counts').textContent).toBe('Followers3Following2Posts1')
  })

  it('Posts in the stats row is what the tabs list (originals and reactions), compact, in equal centred columns', async () => {
    const counts = vi.fn(async (): Promise<MemberPostCounts> => ({ originals: 7, reactions: 5, reposts: 9 }))
    const { api } = makeApi(ON, {
      memberPostsOfKind: kindsApi(),
      memberPostCounts: counts,
      member: async (u: string) => (u === 'grace' ? { ...member(CREATOR), followerCount: 12_500, followingCount: 999 } : member(ME)),
    })
    renderAt('/app/u/grace', api)
    await screen.findByRole('heading', { name: 'Grace Mensah' })
    const row = screen.getByTestId('profile-counts')
    await waitFor(() => expect(row.textContent).toBe('Followers12.5K12,500Following999Posts12'))
    expect(counts).toHaveBeenCalledWith(CREATOR.id)
    // The structure: a grid of equal columns, each the number over its label, centred, tabular figures.
    expect(row.dataset.layout).toBe('columns')
    expect(row.className).toMatch(/grid-flow-col/)
    expect(row.className).toMatch(/auto-cols-fr/)
    const cells = within(row).getAllByTestId('profile-stat')
    expect(cells).toHaveLength(3)
    for (const c of cells) {
      expect(c.className).toMatch(/flex-col-reverse/)
      expect(c.className).toMatch(/items-center/)
      expect(c.firstElementChild!.tagName).toBe('DT')
      expect(c.lastElementChild!.className).toMatch(/tabular-nums/)
    }
    // The exact figure is there for assistive technology, the compact one shown.
    expect(within(cells[0]).getByText('12.5K').getAttribute('aria-hidden')).toBe('true')
  })

  it('large numbers: 999, 1,000, 9,999, 12.5K, 1.2M; a linked figure keeps the exact number in its name', async () => {
    const values = [999, 1000, 9999, 12_500, 1_234_567]
    const shown: string[] = []
    for (const v of values) {
      const { api } = makeApi(
        { ...ON, followLists: true },
        { memberPostsOfKind: kindsApi(), member: async () => ({ ...member(ME), followerCount: v }) },
      )
      renderAt('/app/profile', api)
      const link = await screen.findByTestId('profile-followers-link')
      shown.push(link.textContent!)
      expect(link.getAttribute('aria-label')).toBe(`${v.toLocaleString('en-US')} followers, see the list`)
      cleanup()
      clearLoadCache()
    }
    expect(shown).toEqual(['999', '1,000', '9,999', '12.5K', '1.2M'])
  })
})
