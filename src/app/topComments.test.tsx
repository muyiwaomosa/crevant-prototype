// @vitest-environment jsdom
// Founder request (Dec 24): top comments under a post in a feed, and "View all N comments".
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { AppApi, Comment, Conversation, ConversationComment } from './api'
import { AppApiProvider } from './AppApiContext'
import { AuthProvider } from '../auth/AuthProvider'
import type { SupabaseClient } from '@supabase/supabase-js'
import { TOP_COMMENTS, TopComments, pickTopComments } from './topComments'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const person = (n: number) => ({ id: `u${n}`, username: `user${n}`, displayName: `Person ${n}` })
const at = (m: number) => new Date(Date.UTC(2026, 11, 20, 12, m)).toISOString()
const cc = (id: string, m: number, over: Partial<ConversationComment> = {}): ConversationComment => ({
  id,
  parentId: null,
  rootId: null,
  author: person(Number(id.replace(/\D/g, '')) || 1),
  replyTo: null,
  body: `Comment ${id}`,
  createdAt: at(m),
  isMine: false,
  hidden: false,
  ...over,
})
const conv = (comments: ConversationComment[], pinnedId: string | null = null): Conversation => ({
  postId: 'p1',
  enabled: true,
  isCreator: false,
  state: 'none' as Conversation['state'],
  readAt: null,
  unread: 0,
  pinnedId,
  comments,
})

describe('which comments are the top ones (pure)', () => {
  it('two at most: the pinned comment first, then the most replied to, then the newest; replies and hidden comments never', () => {
    expect(TOP_COMMENTS).toBe(2)
    const comments = [
      cc('c1', 1),
      cc('c2', 2),
      cc('c3', 3),
      cc('c4', 4, { hidden: true }),
      cc('r1', 5, { parentId: 'c2', rootId: 'c2' }),
      cc('r2', 6, { parentId: 'r1', rootId: 'c2' }),
      cc('r3', 7, { parentId: 'c1', rootId: 'c1', hidden: true }),
    ]
    expect(pickTopComments({ conversation: conv(comments) }).map((c) => c.id)).toEqual(['c2', 'c3'])
    const pinned = pickTopComments({ conversation: conv(comments, 'c1') })
    expect(pinned.map((c) => [c.id, c.pinned])).toEqual([['c1', true], ['c2', false]])
    expect(pickTopComments({ conversation: conv([cc('c4', 4, { hidden: true }), cc('r1', 5, { parentId: 'c9', rootId: 'c9' })]) })).toEqual([])
  })

  it('without the conversation read: the newest two plain comments', () => {
    const plain: Comment[] = [1, 2, 3].map((n) => ({ id: `k${n}`, postId: 'p1', author: person(n), body: n === 3 ? '   ' : `Plain ${n}`, createdAt: at(n), isMine: false }))
    expect(pickTopComments({ comments: plain }).map((c) => c.id)).toEqual(['k2', 'k1'])
  })
})

function fakeAuthClient(): SupabaseClient {
  return {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'me' }, access_token: 't' } }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
  } as unknown as SupabaseClient
}
function renderIt(api: Partial<AppApi>, count: number, onViewAll = vi.fn(), opensSheet = false) {
  render(
    <AuthProvider client={fakeAuthClient()}>
      <MemoryRouter>
        <AppApiProvider api={api as AppApi}>
          <TopComments postId="p1" count={count} onViewAll={onViewAll} opensSheet={opensSheet} />
        </AppApiProvider>
      </MemoryRouter>
    </AuthProvider>,
  )
  return onViewAll
}

describe('the top comments under a card', () => {
  it('shows the two top comments with their authors, and View all opens the comments view', async () => {
    const conversation = vi.fn(async () => conv([cc('c1', 1), cc('c2', 2), cc('c3', 3), cc('r1', 4, { parentId: 'c1', rootId: 'c1' })]))
    const comments = vi.fn(async () => [])
    const onViewAll = renderIt({ conversation, comments }, 4)
    const items = await screen.findAllByTestId('top-comment')
    expect(items.map((li) => li.textContent)).toEqual(['Person 1 Comment c1', 'Person 3 Comment c3'])
    expect(screen.getByRole('link', { name: 'Person 1' }).getAttribute('href')).toBe('/app/u/user1')
    expect(screen.getByRole('list', { name: 'Top comments' })).toBeTruthy()
    expect(comments).not.toHaveBeenCalled()
    const all = screen.getByRole('button', { name: 'View all 4 comments' })
    expect(all.className.split(/\s+/)).toContain('min-h-11')
    expect(all.getAttribute('aria-haspopup')).toBeNull()
    fireEvent.click(all)
    expect(onViewAll).toHaveBeenCalledTimes(1)
  })

  it('falls back to the plain comments read where the conversation read is missing, and says "View 1 comment" for one', async () => {
    const comments = vi.fn(async (): Promise<Comment[]> => [{ id: 'k1', postId: 'p1', author: person(7), body: 'Only one', createdAt: at(1), isMine: false }])
    renderIt({ conversation: async () => null, comments }, 1, vi.fn(), true)
    expect((await screen.findByTestId('top-comment')).textContent).toBe('Person 7 Only one')
    expect(comments).toHaveBeenCalledWith('p1')
    const one = screen.getByRole('button', { name: 'View 1 comment' })
    expect(one.getAttribute('aria-haspopup')).toBe('dialog')
  })

  it('nothing for a post without comments, and a failed read leaves only the way in', async () => {
    const comments = vi.fn(async () => [])
    renderIt({ comments }, 0)
    expect(screen.queryByTestId('top-comments')).toBeNull()
    expect(comments).not.toHaveBeenCalled()
    cleanup()
    renderIt({ comments: async () => Promise.reject(new Error('down')) }, 3)
    await waitFor(() => expect(screen.getByRole('button', { name: 'View all 3 comments' })).toBeTruthy())
    expect(screen.queryByTestId('top-comment')).toBeNull()
  })
})
