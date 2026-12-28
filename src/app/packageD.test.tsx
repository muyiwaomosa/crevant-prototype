// @vitest-environment jsdom
// SP-PRODUCT-003 v3.1 Package D: enhanced conversations. The switch (conversations) is off on Staging until the
// founder turns it on; the post page then shows comments exactly as before.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import type { AppApi, Conversation, ConversationComment, Features, Post } from './api'
import { AppApiProvider } from './AppApiContext'
import { PostMetaProvider } from './content'
import { ConversationSection, TakeCommentLine } from './conversations'
import { createMemberPost } from './publishingStore'

afterEach(() => cleanup())

const features = (over: Partial<Features>) =>
  vi.fn(async () => ({ ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true, ...over }) as Features)

function show(over: Partial<AppApi>, node: ReactNode, at = '/app/post/p') {
  const api = new Proxy(over, {
    get: (t, k: string) => (k in t ? t[k as keyof AppApi] : () => Promise.reject(new Error(`unexpected call: ${k}`))),
  }) as AppApi
  return render(
    <MemoryRouter initialEntries={[at]}>
      <AppApiProvider api={api}>
        <PostMetaProvider>{node}</PostMetaProvider>
      </AppApiProvider>
    </MemoryRouter>,
  )
}

const P = '11111111-1111-4111-8111-111111111111'
const C1 = '22222222-2222-4222-8222-222222222222'
const C2 = '33333333-3333-4333-8333-333333333333'
const R1 = '44444444-4444-4444-8444-444444444444'
const ana = { id: 'a1', username: 'ana', displayName: 'Ana Ruiz' }
const ben = { id: 'b1', username: 'ben', displayName: 'Ben Ode' }
const grace = { id: 'g1', username: 'grace', displayName: 'Grace Ade' }
const post = (over: Partial<Post> = {}): Post => ({
  id: P,
  author: grace,
  body: 'A post',
  createdAt: '2026-12-12T08:00:00Z',
  likeCount: 0,
  commentCount: 3,
  likedByMe: false,
  authorInMyClique: false,
  isMine: false,
  ...over,
})
const comment = (id: string, over: Partial<ConversationComment> = {}): ConversationComment => ({
  id,
  parentId: null,
  rootId: null,
  author: ana,
  replyTo: null,
  body: `Comment ${id.slice(0, 2)}`,
  createdAt: '2026-12-12T09:00:00Z',
  isMine: false,
  hidden: false,
  ...over,
})
const conv = (over: Partial<Conversation> = {}): Conversation => ({
  postId: P,
  enabled: true,
  isCreator: false,
  state: 'none',
  readAt: '2026-12-12T09:30:00Z',
  unread: 1,
  pinnedId: C2,
  comments: [
    comment(C1),
    comment(C2, { author: ben, createdAt: '2026-12-12T09:10:00Z' }),
    comment(R1, { parentId: C1, rootId: C1, author: ben, replyTo: ana, createdAt: '2026-12-12T10:00:00Z', body: 'A reply' }),
  ],
  ...over,
})
const on = features({ conversations: true, conversationsAvailable: true })

describe('Package D: a conversation on the post page', () => {
  it('shows threads with the pinned one first, replies under their comment naming who they answer, and what is new', async () => {
    const api = { features: on, conversation: vi.fn(async () => conv()), markConversationRead: vi.fn(async () => undefined) }
    show(api, <ConversationSection post={post()} onChanged={async () => undefined} />)
    const threads = await screen.findByTestId('conversation-threads')
    const rows = within(threads).getAllByTestId('comment')
    expect(rows.map((r) => r.getAttribute('data-comment-id'))).toEqual([C2, C1, R1])
    expect(within(rows[0]).getByTestId('comment-pinned').textContent).toContain('Pinned by the creator')
    expect(within(rows[2]).getByTestId('comment-reply-to').textContent).toContain('Replying to Ana Ruiz')
    expect(within(rows[2]).getByTestId('comment-new')).toBeTruthy()
    expect(within(rows[0]).queryByTestId('comment-new')).toBeNull()
    expect(screen.getByTestId('conversation-unread').textContent).toContain('1 new reply')
    await waitFor(() => expect(api.markConversationRead).toHaveBeenCalledWith(P))
    // Not the creator: no pin or hide.
    expect(screen.queryByTestId('comment-pin')).toBeNull()
    expect(screen.queryByTestId('comment-hide')).toBeNull()
  })

  it('SP-PRODUCT-007H: once the conversation is marked read, the bell is told to read its count again', async () => {
    const heard = vi.fn()
    window.addEventListener('splitpost:conversation-read', heard)
    try {
      const api = { features: on, conversation: vi.fn(async () => conv()), markConversationRead: vi.fn(async () => undefined) }
      show(api, <ConversationSection post={post()} onChanged={async () => undefined} />)
      await waitFor(() => expect(heard).toHaveBeenCalledTimes(1))
      // A failed mark tells nobody.
      cleanup()
      heard.mockClear()
      const failing = { features: on, conversation: vi.fn(async () => conv()), markConversationRead: vi.fn(async () => Promise.reject(new Error('offline'))) }
      show(failing, <ConversationSection post={post()} onChanged={async () => undefined} />)
      await waitFor(() => expect(failing.markConversationRead).toHaveBeenCalled())
      await new Promise((r) => setTimeout(r, 20))
      expect(heard).not.toHaveBeenCalled()
    } finally {
      window.removeEventListener('splitpost:conversation-read', heard)
    }
  })

  it('follows and mutes, and replies to a comment directly', async () => {
    let state = conv({ unread: 0 })
    const api = {
      features: on,
      conversation: vi.fn(async () => state),
      markConversationRead: vi.fn(async () => undefined),
      setConversationState: vi.fn(async (_p: string, s: Conversation['state']) => void (state = { ...state, state: s })),
      addConversationComment: vi.fn(async () => 'new-id'),
    }
    show(api, <ConversationSection post={post()} onChanged={async () => undefined} />)
    fireEvent.click(await screen.findByTestId('conversation-follow'))
    await waitFor(() => expect(api.setConversationState).toHaveBeenCalledWith(P, 'following'))
    await waitFor(() => expect(screen.getByTestId('conversation-state').getAttribute('data-state')).toBe('following'))
    fireEvent.click(screen.getByTestId('conversation-mute'))
    await waitFor(() => expect(api.setConversationState).toHaveBeenLastCalledWith(P, 'muted'))
    const row = screen.getAllByTestId('comment').find((r) => r.getAttribute('data-comment-id') === C1)!
    fireEvent.click(within(row).getByTestId('comment-reply'))
    const box = await screen.findByTestId('reply-box')
    fireEvent.change(within(box).getByRole('textbox'), { target: { value: 'Agreed' } })
    fireEvent.click(within(box).getByRole('button', { name: 'Reply' }))
    await waitFor(() => expect(api.addConversationComment).toHaveBeenCalledWith(P, 'Agreed', expect.any(String), C1))
  })

  it('lets the creator pin and hide, and tells an author their comment was hidden', async () => {
    const api = {
      features: on,
      conversation: vi.fn(async () => conv({ isCreator: true, pinnedId: null })),
      markConversationRead: vi.fn(async () => undefined),
      pinComment: vi.fn(async () => undefined),
      hideComment: vi.fn(async () => undefined),
    }
    show(api, <ConversationSection post={post({ isMine: true, author: grace })} onChanged={async () => undefined} />)
    const rows = await screen.findAllByTestId('comment')
    const first = rows.find((r) => r.getAttribute('data-comment-id') === C1)!
    fireEvent.click(within(first).getByTestId('comment-pin'))
    await waitFor(() => expect(api.pinComment).toHaveBeenCalledWith(C1, true))
    fireEvent.click(within(first).getByTestId('comment-hide'))
    await waitFor(() => expect(api.hideComment).toHaveBeenCalledWith(C1, true))
    // A reply is never pinned.
    const reply = rows.find((r) => r.getAttribute('data-comment-id') === R1)!
    expect(within(reply).queryByTestId('comment-pin')).toBeNull()
    cleanup()

    const mine = { features: on, conversation: vi.fn(async () => conv({ comments: [comment(C1, { isMine: true, hidden: true })], pinnedId: null })), markConversationRead: vi.fn(async () => undefined) }
    show(mine, <ConversationSection post={post()} onChanged={async () => undefined} />)
    expect((await screen.findByTestId('comment-hidden')).textContent).toContain('Hidden by the creator')
    expect(screen.queryByTestId('comment-reply')).toBeNull()
  })

  it('brings a linked comment into view', async () => {
    const api = { features: on, conversation: vi.fn(async () => conv()), markConversationRead: vi.fn(async () => undefined) }
    show(api, <ConversationSection post={post()} onChanged={async () => undefined} />, `/app/post/${P}?comment=${R1}`)
    await waitFor(() => expect(document.getElementById(`comment-${R1}`)?.getAttribute('data-highlighted')).toBe('true'))
  })

  it('never offers sharing a comment as a reaction (founder decision, Dec 27: a reaction is a video), even with reactions on and a take allowed, in either layout', async () => {
    const api = {
      features: features({ conversations: true, conversationsAvailable: true, reactions: true, reactionsAvailable: true }),
      conversation: vi.fn(async () => conv()),
      markConversationRead: vi.fn(async () => undefined),
      postReactions: vi.fn(async () => ({ [P]: { takes: 0, takeAllowed: true, reaction: null } })),
      createCommentReaction: vi.fn(),
    }
    show(api, <ConversationSection post={post()} onChanged={async () => undefined} />)
    // The comments and their other actions are all there.
    await waitFor(() => expect(screen.getAllByTestId('comment-link').length).toBe(3))
    expect(screen.getAllByTestId('comment-reply').length).toBe(3)
    await new Promise((r) => setTimeout(r, 30))
    expect(screen.queryByTestId('comment-share-take')).toBeNull()
    expect(screen.queryByText(/Share as your reaction/)).toBeNull()
    cleanup()
    // design_v2: the comment's options sheet has no share action either.
    const v2 = { ...api, features: features({ designV2: true, conversations: true, conversationsAvailable: true, reactions: true, reactionsAvailable: true }) }
    show(v2, <ConversationSection post={post()} onChanged={async () => undefined} />)
    const more = await waitFor(() => {
      const b = screen.getAllByTestId('comment-more')
      expect(b.length).toBe(3)
      return b[0]
    })
    fireEvent.click(more)
    const options = await screen.findByTestId('comment-options')
    expect(within(options).getByTestId('comment-link')).toBeTruthy()
    expect(within(options).queryByTestId('comment-share-take')).toBeNull()
    expect(options.textContent ?? '').not.toMatch(/reaction/i)
    expect(api.createCommentReaction).not.toHaveBeenCalled()
  })
})

describe('Package D: a shared comment in a take', () => {
  it('quotes the comment and links to it, or says it is gone and who wrote it', async () => {
    const api = {
      features: on,
      takeComments: vi.fn(async () => ({ [P]: { state: 'available' as const, author: ana, comment: { id: C1, postId: C2, body: 'Well said', createdAt: '2026-12-12T09:00:00Z' } } })),
    }
    show(api, <TakeCommentLine postId={P} />)
    const quote = await screen.findByTestId('take-comment')
    expect(quote.textContent).toContain('Well said')
    expect(quote.getAttribute('href')).toBe(`/app/post/${C2}?comment=${C1}`)
    cleanup()
    const gone = { features: on, takeComments: vi.fn(async () => ({ [P]: { state: 'removed' as const, author: ana, comment: null } })) }
    show(gone, <TakeCommentLine postId={P} />)
    expect((await screen.findByTestId('take-comment-gone')).textContent).toContain('no longer available')
  })

  it('reads nothing where the server does not have Package D', async () => {
    const api = { features: features({}), takeComments: vi.fn(async () => ({})) }
    show(api, <TakeCommentLine postId={P} />)
    await new Promise((r) => setTimeout(r, 60))
    expect(api.takeComments).not.toHaveBeenCalled()
  })

  it('publishes a shared comment through app_create_comment_reaction', async () => {
    const api = {
      createCommentReaction: vi.fn(async () => 'take-id'),
      createReaction: vi.fn(async () => 'x'),
      createPost: vi.fn(async () => 'x'),
    } as unknown as AppApi
    await expect(createMemberPost(api, { text: 'My take', requestId: 'rq1', reactionTo: P, reactionComment: C1 })).resolves.toBe('take-id')
    expect(api.createCommentReaction).toHaveBeenCalledWith(C1, 'My take', 'rq1', null)
    expect(api.createReaction).not.toHaveBeenCalled()
  })
})
