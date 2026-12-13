// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { CliqueBand } from './designV2Home'
import type { StripMember } from './ux13Layout'

const member = (id: string, name: string, username: string, unseenCount: number) =>
  ({ id, displayName: name, username, inMyClique: true, unseenCount }) as unknown as StripMember

afterEach(cleanup)

describe('SP-PRODUCT-004 Phase 2: the My Clique band (design_v2)', () => {
  it('links each Clique member to their catch-up, names them for screen readers and counts unseen posts', () => {
    render(
      <MemoryRouter>
        <CliqueBand clique={[member('a', 'Jordan Lee', 'jordan', 3), member('b', 'Ava Martin', 'ava', 0)]} samples={new Set()} />
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { name: 'My Clique' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Jordan Lee has 3 new posts' }).getAttribute('href')).toBe('/app/catch-up/jordan')
    expect(screen.getByRole('link', { name: 'Ava Martin has nothing new' }).getAttribute('href')).toBe('/app/catch-up/ava')
    expect(screen.getAllByTestId('unseen-badge').map((b) => b.textContent)).toEqual(['3'])
    expect(screen.getByRole('link', { name: 'Edit Clique' }).getAttribute('href')).toBe('/app/clique')
  })

  it('says what the Clique is, and offers Add, when it is empty', () => {
    render(
      <MemoryRouter>
        <CliqueBand clique={[]} samples={new Set()} />
      </MemoryRouter>,
    )
    expect(screen.getByTestId('clique-hint').textContent).toMatch(/never want to miss/)
    expect(screen.getByRole('link', { name: 'Add to Clique' }).getAttribute('href')).toBe('/app/clique')
    expect(screen.queryAllByTestId('clique-ring')).toHaveLength(0)
  })
})
