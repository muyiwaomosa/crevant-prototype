// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { COVER_COLOURS, PostTile, ProfileCover, coverFor, excerpt } from './tiles'
import type { Post } from './api'

afterEach(cleanup)

const LONG =
  'Reading list for December: "Small Things Like These", "Americanah" (again), and a cookbook I have been saving, "Jollof Road". Recommendations welcome, and thank you all.'

describe('text tiles (UX-17: clamped at a word boundary with an ellipsis)', () => {
  it('cuts a long post at a word boundary and ends it with an ellipsis', () => {
    const e = excerpt(LONG)
    expect(e.length).toBeLessThanOrEqual(141)
    expect(e.endsWith('…')).toBe(true)
    // The last word shown is whole: it is a word of the post followed by a space there.
    const words = e.slice(0, -1).split(' ')
    expect(LONG.startsWith(e.slice(0, -1))).toBe(true)
    expect(LONG[e.length - 1]).toMatch(/[\s,.;:!?"]/)
    expect(words.at(-1)).not.toBe('')
    // No dangling punctuation before the ellipsis.
    expect(e).not.toMatch(/[\s,;:]…$/)
  })

  it('keeps a short post whole, and collapses its line breaks', () => {
    expect(excerpt('Short and sweet.')).toBe('Short and sweet.')
    expect(excerpt('Two\n\nlines')).toBe('Two lines')
  })

  it('cuts a single very long word rather than show nothing', () => {
    expect(excerpt('x'.repeat(300))).toBe(`${'x'.repeat(140)}…`)
  })

  it('shows the excerpt in a clamped block inside the padding, and names the link with the same words', () => {
    const post = {
      id: '20000000-0000-4000-8000-000000000012',
      author: { id: 'a', username: 'ada', displayName: 'Ada Okafor' },
      body: LONG,
      createdAt: new Date().toISOString(),
      likeCount: 0,
      commentCount: 0,
      likedByMe: false,
      authorInMyClique: false,
      isMine: true,
      media: null,
    } as unknown as Post
    render(
      <MemoryRouter>
        <PostTile post={post} />
      </MemoryRouter>,
    )
    const tile = screen.getByTestId('post-tile')
    const text = screen.getByTestId('tile-text')
    expect(text.textContent).toBe(excerpt(LONG))
    expect(tile.getAttribute('aria-label')).toBe(`Post by Ada Okafor: ${excerpt(LONG)}`)
    expect(text.className).toMatch(/\bline-clamp-3\b/)
    // The padding is on the parent, so the clamp never lets part of another line show.
    expect(text.parentElement!.classList.contains('p-3')).toBe(true)
    expect(text.classList.contains('p-3')).toBe(false)
    expect(tile.className).toContain('@container')
  })
})

describe('the branded default cover (SP-UX-001 UX-10 step 1)', () => {
  const ids = Array.from({ length: 40 }, (_, i) => `00000000-0000-4000-8000-${String(i * 7919).padStart(12, '0')}`)

  it('is varied by member id, and the same every time for one member', () => {
    const variants = ids.map((id) => JSON.stringify(coverFor(id)))
    expect(new Set(variants).size).toBeGreaterThan(10)
    expect(ids.map((id) => JSON.stringify(coverFor(id)))).toEqual(variants)
  })

  it('uses the brand colours only: a cobalt field and the apricot seam', () => {
    const brand = new Set<string>(Object.values(COVER_COLOURS))
    for (const id of ids.slice(0, 8)) {
      const { container } = render(<ProfileCover id={id} />)
      const svg = container.querySelector('svg')!
      expect(svg.getAttribute('aria-hidden')).toBe('true')
      const colours = [...svg.querySelectorAll('[fill],[stroke]')].flatMap((el) => [el.getAttribute('fill'), el.getAttribute('stroke')]).filter((c) => c && c !== 'none')
      expect(colours.every((c) => brand.has(c!))).toBe(true)
      expect(colours).toContain(COVER_COLOURS.field)
      expect(colours).toContain(COVER_COLOURS.seam)
      cleanup()
    }
  })
})
