// @vitest-environment jsdom
// SP-PRODUCT-003 v3.1 Package C: reactions ("React to this", formerly "Add your take"). The switch (reactions) is off on Staging until the
// founder turns it on; takes already made always show their original, or say it is gone.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import type { AppApi, Features, Post, PostMeta, PostReactionInfo, ReactionSetting } from './api'
import { toPostReactions } from './api'
import { AppApiProvider } from './AppApiContext'
import { PostMetaProvider, RepostButton } from './content'
import { PostReactionLines, ReactionSettingPanel, usePostReaction } from './reactions'
import { createMemberPost } from './publishingStore'

afterEach(() => cleanup())

const features = (over: Partial<Features>) =>
  vi.fn(async () => ({ ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true, ...over }) as Features)

function show(over: Partial<AppApi>, node: ReactNode) {
  const api = new Proxy(over, {
    get: (t, k: string) => (k in t ? t[k as keyof AppApi] : () => Promise.reject(new Error(`unexpected call: ${k}`))),
  }) as AppApi
  return render(
    <MemoryRouter>
      <AppApiProvider api={api}>
        <PostMetaProvider>{node}</PostMetaProvider>
      </AppApiProvider>
    </MemoryRouter>,
  )
}

const T = '11111111-1111-4111-8111-111111111111'
const O = '22222222-2222-4222-8222-222222222222'
const post = (id: string, over: Partial<Post> = {}): Post => ({
  id,
  author: { id: 'r1', username: 'rosa', displayName: 'Rosa Diaz' },
  body: 'My take',
  createdAt: '2026-12-12T10:00:00Z',
  likeCount: 0,
  commentCount: 0,
  likedByMe: false,
  authorInMyClique: false,
  isMine: false,
  ...over,
})
const grace = { id: 'g1', username: 'grace', displayName: 'Grace Ade' }
const info = (over: Partial<PostReactionInfo>): PostReactionInfo => ({ takes: 0, takeAllowed: false, reaction: null, ...over })
/** What the card's React to this button reads: whether the server allows a reaction here. */
function TakeAllowed({ id }: { id: string }) {
  const r = usePostReaction(id)
  return <span data-testid="take-allowed">{r?.takeAllowed === true ? 'allowed' : 'not yet'}</span>
}
const meta: PostMeta = { repostedByMe: false, repostCount: 0, savedByMe: false } as unknown as PostMeta

describe('Package C: reading what the server says about takes', () => {
  it('keeps the original only while it is available, and the creator while they are visible', () => {
    const r = toPostReactions({
      [T]: {
        takes: 0,
        take_allowed: false,
        reaction: {
          state: 'available',
          original_creator: { id: 'g1', username: 'grace', display_name: 'Grace Ade' },
          original: { id: O, author_id: 'g1', author_username: 'grace', author_display_name: 'Grace Ade', body: 'Original', created_at: '2026-12-11T10:00:00Z', media: null },
        },
      },
      [O]: { takes: '3', take_allowed: true, reaction: null },
      'not-a-uuid': { takes: 1 },
    })
    expect(Object.keys(r).sort()).toEqual([T, O].sort())
    expect(r[T].reaction?.original?.body).toBe('Original')
    expect(r[T].reaction?.originalCreator?.displayName).toBe('Grace Ade')
    expect(r[O]).toEqual({ takes: 3, takeAllowed: true, reaction: null })
    // An "available" answer without its original is never shown as available.
    const broken = toPostReactions({ [T]: { reaction: { state: 'available', original: null, original_creator: null } } })
    expect(broken[T].reaction).toEqual({ state: 'unavailable', originalCreator: null, original: null })
    expect(toPostReactions(null)).toEqual({})
    expect(toPostReactions([])).toEqual({})
  })
})

describe('Package C: a take on a card', () => {
  it('embeds the original, credits its creator, and links to it', async () => {
    const api = {
      features: features({ reactions: true, reactionsAvailable: true }),
      postReactions: vi.fn(async () => ({
        [T]: info({ reaction: { state: 'available' as const, originalCreator: grace, original: { id: O, author: grace, body: 'The original', createdAt: '2026-12-11T10:00:00Z', media: null } } }),
      })),
    }
    show(api, <PostReactionLines post={post(T)} />)
    const embed = await screen.findByTestId('reaction-embed')
    expect(embed.getAttribute('data-state')).toBe('available')
    expect(screen.getByTestId('reaction-attribution').textContent).toContain('A reaction to a post by Grace Ade')
    expect(screen.getByTestId('reaction-original').getAttribute('href')).toBe(`/app/post/${O}`)
    expect(screen.getByTestId('reaction-original').textContent).toContain('The original')
    // WCAG 2.5.3 Label in Name: no aria-label replacing the visible words; the link's name is what it shows, with
    // "Original post" read first.
    const link = screen.getByRole('link', { name: /^Original post: Grace Ade · .*The original/ })
    expect(link.hasAttribute('aria-label')).toBe(false)
  })

  it('says the original is gone when it was deleted, still crediting its creator; shows nothing of a blocked one', async () => {
    const removed = { features: features({ reactionsAvailable: true }), postReactions: vi.fn(async () => ({ [T]: info({ reaction: { state: 'removed' as const, originalCreator: grace, original: null } }) })) }
    show(removed, <PostReactionLines post={post(T)} />)
    expect((await screen.findByTestId('reaction-original-gone')).textContent).toBe('The original post is no longer available.')
    expect(screen.getByTestId('reaction-attribution').textContent).toContain('Grace Ade')
    expect(screen.queryByTestId('reaction-original')).toBeNull()
    cleanup()
    const blocked = { features: features({ reactionsAvailable: true }), postReactions: vi.fn(async () => ({ [T]: info({ reaction: { state: 'unavailable' as const, originalCreator: null, original: null } }) })) }
    show(blocked, <PostReactionLines post={post(T)} />)
    expect((await screen.findByTestId('reaction-original-gone')).textContent).toBe("The original post isn't available.")
    expect(screen.queryByTestId('reaction-attribution')).toBeNull()
  })

  it('links to the takes on a post that has some, with the switch off too', async () => {
    const api = { features: features({ reactions: false, reactionsAvailable: true }), postReactions: vi.fn(async () => ({ [O]: info({ takes: 2 }) })) }
    show(api, <PostReactionLines post={post(O)} />)
    const link = await screen.findByTestId('post-takes-link')
    expect(link.textContent).toBe('2 reactions')
    expect(link.getAttribute('href')).toBe(`/app/post/${O}/takes`)
  })

  it('reads nothing before the migration (app_features does not name reactions)', async () => {
    const api = { features: features({}), postReactions: vi.fn(async () => ({})) }
    show(api, <PostReactionLines post={post(O)} />)
    await waitFor(() => expect(api.features).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 60))
    expect(api.postReactions).not.toHaveBeenCalled()
    expect(screen.queryByTestId('reaction-embed')).toBeNull()
  })
})

describe('Package C: the repost menu', () => {
  const server = (on: boolean, allowed: boolean) => ({
    features: features({ reactions: on, reactionsAvailable: true }),
    postMeta: vi.fn(async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, meta]))),
    postReactions: vi.fn(async () => ({ [O]: info({ takeAllowed: allowed }) })),
    repost: vi.fn(async () => undefined),
  })

  it('with reactions on and a take allowed: Repost is still one tap (React to this is its own button, founder decision Dec 17)', async () => {
    const api = server(true, true)
    show(api, <RepostButton post={post(O)} />)
    await waitFor(() => expect(api.postMeta).toHaveBeenCalled())
    await waitFor(() => expect(screen.getByTestId('repost-action').hasAttribute('disabled')).toBe(false))
    const button = screen.getByTestId('repost-action')
    expect(button.getAttribute('aria-haspopup')).toBeNull()
    fireEvent.click(button)
    await waitFor(() => expect(api.repost).toHaveBeenCalledTimes(1))
    expect(screen.queryByTestId('repost-menu')).toBeNull()
    expect(screen.queryByText('React to this')).toBeNull()
  })

  it('SP-PRODUCT-004: one failed read of take availability does not hide React to this until the page is reopened', async () => {
    const api = server(true, true)
    let fail = true
    const ok = api.postReactions
    api.postReactions = vi.fn(async () => {
      if (fail) {
        fail = false
        throw new Error('network')
      }
      return ok()
    })
    show(api, <TakeAllowed id={O} />)
    await screen.findByTestId('take-allowed')
    await waitFor(() => expect(api.postReactions).toHaveBeenCalledTimes(2), { timeout: 6000 })
    await waitFor(() => expect(screen.getByTestId('take-allowed').textContent).toBe('allowed'), { timeout: 6000 })
    expect(api.postReactions).toHaveBeenCalledTimes(2)
  }, 10000)

  it('with reactions off, or a take not allowed: the repost button reposts at once, as before', async () => {
    for (const [on, allowed] of [[false, true], [true, false]] as const) {
      const api = server(on, allowed)
      show(api, <RepostButton post={post(O)} />)
      await waitFor(() => expect(api.postMeta).toHaveBeenCalled())
      await new Promise((r) => setTimeout(r, 60))
      const button = await screen.findByTestId('repost-action')
      expect(button.getAttribute('aria-haspopup')).toBeNull()
      expect(screen.queryByTestId('repost-menu')).toBeNull()
      cleanup()
    }
  })
})

describe('Package C: publishing a take', () => {
  it('goes through app_create_reaction in one step, with the media the post would carry', async () => {
    const api = {
      createReaction: vi.fn(async () => T),
      createPost: vi.fn(async () => 'x'),
      createPhotoPost: vi.fn(async () => 'x'),
    } as unknown as AppApi
    await expect(createMemberPost(api, { text: 'My take', requestId: 'rq1', reactionTo: O, photo: { uploadId: 'u1', description: '' } })).resolves.toBe(T)
    expect(api.createReaction).toHaveBeenCalledWith(O, 'My take', 'rq1', { uploadId: 'u1', description: '' })
    expect(api.createPost).not.toHaveBeenCalled()
    expect(api.createPhotoPost).not.toHaveBeenCalled()
    await createMemberPost(api, { text: 'Text only', requestId: 'rq2', reactionTo: O })
    expect(api.createReaction).toHaveBeenLastCalledWith(O, 'Text only', 'rq2', null)
  })
})

describe('Package C: the creator setting', () => {
  it('offers everyone, followers or nobody while reactions is on, and saves the choice', async () => {
    const state = { allow: 'everyone' as ReactionSetting }
    const api = {
      features: features({ reactions: true, reactionsAvailable: true }),
      reactionSetting: vi.fn(async () => state.allow),
      setReactionSetting: vi.fn(async (a: ReactionSetting) => void (state.allow = a)),
    }
    show(api, <ReactionSettingPanel />)
    const nobody = (await screen.findByTestId('reaction-setting-nobody')).querySelector('input') as HTMLInputElement
    await waitFor(() => expect(nobody.disabled).toBe(false))
    fireEvent.click(nobody)
    await waitFor(() => expect(api.setReactionSetting).toHaveBeenCalledWith('nobody'))
    expect(nobody.checked).toBe(true)
  })

  it('is not shown while reactions is off', async () => {
    const api = { features: features({ reactions: false, reactionsAvailable: true }), reactionSetting: vi.fn(async () => 'everyone' as const), setReactionSetting: vi.fn() }
    show(api, <ReactionSettingPanel />)
    await waitFor(() => expect(api.features).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 30))
    expect(screen.queryByTestId('reaction-setting')).toBeNull()
    expect(api.reactionSetting).not.toHaveBeenCalled()
  })
})
