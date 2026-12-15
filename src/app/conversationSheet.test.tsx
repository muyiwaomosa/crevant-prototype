// @vitest-environment jsdom
// SP-PRODUCT-004 slide-up conversations (concept approved Dec 15): with design_v2 and conversations on, a card's
// comment control opens the whole conversation in a sheet over the post. Off either switch, comments stay inline.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import type { AppApi, Conversation, ConversationComment, Features, Post } from './api'
import { AppApiProvider } from './AppApiContext'
import { PostMetaProvider } from './content'
import { ConversationSheet } from './conversationSheet'
import { PostItem } from './components'
import { ToastProvider } from '../components/ui'

afterEach(() => cleanup())

const features = (over: Partial<Features>) =>
  vi.fn(async () => ({ ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true, ...over }) as Features)

function show(over: Partial<AppApi>, node: ReactNode) {
  // Anything else the card asks for answers empty, so only what is under test matters.
  const api = new Proxy(over, {
    get: (t, k: string) => (k in t ? t[k as keyof AppApi] : async () => null),
  }) as AppApi
  return render(
    <MemoryRouter initialEntries={['/app']}>
      <AppApiProvider api={api}>
        <ToastProvider>
          <PostMetaProvider>{node}</PostMetaProvider>
        </ToastProvider>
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
  body: 'A post about the ridge at first light',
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
  unread: 0,
  pinnedId: C2,
  comments: [
    comment(C1),
    comment(C2, { author: ben, createdAt: '2026-12-12T09:10:00Z' }),
    comment(R1, { parentId: C1, rootId: C1, author: ben, replyTo: ana, createdAt: '2026-12-12T10:00:00Z', body: 'A reply' }),
  ],
  ...over,
})

describe('The conversation sheet', () => {
  it('is a dialog titled Conversation with the same threads (pinned first), mute, and the comment box after the threads', async () => {
    const onClose = vi.fn()
    const onCount = vi.fn()
    let state = conv()
    const api = {
      features: features({ conversations: true, conversationsAvailable: true }),
      conversation: vi.fn(async () => state),
      markConversationRead: vi.fn(async () => undefined),
      setConversationState: vi.fn(async (_p: string, s: Conversation['state']) => void (state = { ...state, state: s })),
      addConversationComment: vi.fn(async () => 'new-id'),
    }
    show(api, <ConversationSheet post={post()} count={3} onClose={onClose} onCount={onCount} />)
    const sheet = screen.getByRole('dialog', { name: 'Conversation' })
    expect(within(sheet).getByText('3 comments')).toBeTruthy()
    const threads = await within(sheet).findByTestId('conversation-threads')
    expect(within(threads).getAllByTestId('comment').map((r) => r.getAttribute('data-comment-id'))).toEqual([C2, C1, R1])
    // The sheet's title is the only heading; the box comes after the threads in reading and focus order.
    expect(within(sheet).queryByRole('heading', { name: 'Comments' })).toBeNull()
    const box = within(sheet).getByTestId('conversation-composer')
    expect(threads.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await waitFor(() => expect(onCount).toHaveBeenCalledWith(3))
    // Mute works as on the post page.
    fireEvent.click(within(sheet).getByTestId('conversation-mute'))
    await waitFor(() => expect(api.setConversationState).toHaveBeenCalledWith(P, 'muted'))
    // Writing goes through the same function as on the post page.
    fireEvent.change(within(box).getByRole('textbox'), { target: { value: 'Lovely light' } })
    fireEvent.click(within(box).getByRole('button', { name: 'Comment' }))
    await waitFor(() => expect(api.addConversationComment).toHaveBeenCalledWith(P, 'Lovely light', expect.any(String)))
    fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalled()
  })
})

describe('A card in a list', () => {
  const apiWith = (f: Partial<Features>) => ({
    features: features(f),
    conversation: vi.fn(async () => conv()),
    markConversationRead: vi.fn(async () => undefined),
    comments: vi.fn(async () => []),
  })

  it('design_v2 and conversations on: the comment control opens the sheet over the post; Escape closes it and focus returns', async () => {
    show(apiWith({ designV2: true, conversations: true, conversationsAvailable: true }), <PostItem post={post()} linkToPost />)
    await act(async () => {})
    const toggle = await screen.findByTestId('comment-toggle')
    await waitFor(() => expect(toggle.getAttribute('aria-haspopup')).toBe('dialog'))
    toggle.focus()
    fireEvent.click(toggle)
    const sheet = await screen.findByTestId('conversation-sheet')
    expect(await within(sheet).findByTestId('conversation-threads')).toBeTruthy()
    expect(screen.queryByTestId('inline-comments')).toBeNull()
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByTestId('conversation-sheet')).toBeNull())
    expect(document.activeElement).toBe(toggle)
  })

  it('either switch off: comments open under the card as before', async () => {
    for (const f of [{ designV2: false, conversations: true, conversationsAvailable: true }, { designV2: true, conversations: false, conversationsAvailable: true }]) {
      show(apiWith(f), <PostItem post={post()} linkToPost />)
      await act(async () => {})
      const toggle = await screen.findByTestId('comment-toggle')
      expect(toggle.getAttribute('aria-haspopup')).toBeNull()
      fireEvent.click(toggle)
      expect(await screen.findByTestId('inline-comments')).toBeTruthy()
      expect(screen.queryByTestId('conversation-sheet')).toBeNull()
      cleanup()
    }
  })
})
