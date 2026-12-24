// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { Post, PostReactionInfo } from './api'
import { CliqueCapsule, HomeTitle, newFrom } from './designV2Home'
import { foldReactions } from './reactionRail'
import type { StripMember } from './ux13Layout'

const member = (id: string, name: string, username: string, unseenCount: number) =>
  ({ id, displayName: name, username, inMyClique: true, unseenCount }) as unknown as StripMember
const capsule = (clique: StripMember[]) =>
  render(
    <MemoryRouter>
      <CliqueCapsule clique={clique} samples={new Set()} />
    </MemoryRouter>,
  )

beforeEach(() => window.sessionStorage.clear())
afterEach(cleanup)

describe('design v6: Your Clique (design_v2)', () => {
  it('sums up who has something new, and opens into portraits that lead to each catch-up', () => {
    capsule([member('a', 'Jordan Lee', 'jordan', 3), member('b', 'Ava Martin', 'ava', 0)])
    const toggle = screen.getByRole('button', { name: /Your Clique/ })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(screen.getByTestId('clique-summary').textContent).toBe('New from Jordan')
    expect(screen.getByTestId('clique-count').textContent).toBe('3 new posts')
    expect(screen.queryAllByTestId('clique-portrait')).toHaveLength(0)
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('link', { name: 'Jordan Lee has 3 new posts' }).getAttribute('href')).toBe('/app/catch-up/jordan')
    expect(screen.getByRole('link', { name: 'Ava Martin has nothing new' }).getAttribute('href')).toBe('/app/catch-up/ava')
    expect(screen.getAllByTestId('unseen-dot')).toHaveLength(1)
    expect(screen.getByRole('link', { name: 'Edit Clique' }).getAttribute('href')).toBe('/app/clique')
    // Coming back from a catch-up finds it as it was left.
    cleanup()
    capsule([member('a', 'Jordan Lee', 'jordan', 3)])
    expect(screen.getAllByTestId('clique-portrait')).toHaveLength(1)
  })

  it('shows no count when all is seen, and marks a capped count', () => {
    capsule([member('a', 'Jordan Lee', 'jordan', 0)])
    expect(screen.getByTestId('clique-summary').textContent).toBe('All caught up')
    expect(screen.queryByTestId('clique-count')).toBeNull()
    cleanup()
    capsule([member('a', 'Jordan Lee', 'jordan', 10), member('b', 'Ava Martin', 'ava', 1)])
    expect(screen.getByTestId('clique-count').textContent).toBe('11+ new posts')
    expect(newFrom(['Jordan', 'Ava', 'Kofi'])).toBe('New from Jordan +2')
  })

  it('says what the Clique is, and offers Add, when it is empty', () => {
    capsule([])
    expect(screen.getByTestId('clique-hint').textContent).toMatch(/never want to miss/)
    expect(screen.getByRole('link', { name: 'Add to Clique' }).getAttribute('href')).toBe('/app/clique')
    expect(screen.queryByTestId('clique-toggle')).toBeNull()
  })

  it('titles Home with the day', () => {
    render(<HomeTitle now={new Date(2026, 11, 24, 12)} />)
    expect(screen.getByTestId('home-date').textContent).toBe('Thursday 24 December')
    expect(screen.getByRole('heading', { level: 1, name: 'Today' })).toBeTruthy()
  })
})

describe('design v6: Clique reactions to one post fold into one rail', () => {
  const post = (id: string, author: string, extra: Partial<Post> = {}) => ({ id, author: { id: author }, authorInMyClique: true, isMine: false, ...extra }) as unknown as Post
  const on = (original: string, state = 'available') => ({ takes: 0, takeAllowed: true, reaction: { state, original: state === 'available' ? { id: original } : null } }) as unknown as PostReactionInfo
  const fold = (posts: Post[], info: Record<string, PostReactionInfo>) => foldReactions(posts, (id) => info[id])

  it("stands at the newest take's place, keeps the feed's order and lists the rest nowhere else", () => {
    const { rails, folded } = fold([post('x', 'z'), post('t1', 'a'), post('y', 'z'), post('t2', 'b'), post('t1', 'a')], { t1: on('o'), t2: on('o') })
    expect([...rails.keys()]).toEqual(['t1'])
    expect(rails.get('t1')!.takes.map((t) => t.id)).toEqual(['t1', 't2'])
    expect([...folded]).toEqual(['t2'])
  })

  it('leaves ordinary cards alone: one person, different originals, a missing original, others and the member', () => {
    const none = (posts: Post[], info: Record<string, PostReactionInfo>) => {
      const r = fold(posts, info)
      expect(r.rails.size + r.folded.size).toBe(0)
    }
    none([post('t1', 'a'), post('t2', 'a')], { t1: on('o'), t2: on('o') })
    none([post('t1', 'a'), post('t2', 'b')], { t1: on('o'), t2: on('p') })
    none([post('t1', 'a'), post('t2', 'b')], { t1: on('o', 'removed'), t2: on('o', 'removed') })
    none([post('t1', 'a'), post('t2', 'b', { authorInMyClique: false })], { t1: on('o'), t2: on('o') })
    none([post('t1', 'a'), post('t2', 'b', { isMine: true })], { t1: on('o'), t2: on('o') })
    none([post('t1', 'a'), post('t2', 'b')], { t1: on('o') })
  })
})
