// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { COVER_ANGLE, COVER_COLOURS, PostTile, ProfileCover, coverFor, excerpt } from './tiles'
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

describe('the branded default cover (SP-UX-002 UX-37, option A "Split line")', () => {
  const ids = Array.from({ length: 40 }, (_, i) => `00000000-0000-4000-8000-${String(i * 7919).padStart(12, '0')}`)

  it('is the same drawing for every member: one split line at the logo angle', () => {
    expect(new Set(ids.map((id) => JSON.stringify(coverFor(id)))).size).toBe(1)
    expect(coverFor(ids[0]).angle).toBe(COVER_ANGLE)
  })

  it('is decorative: hidden from assistive technology, unfocusable and without text', () => {
    const { container } = render(<ProfileCover id={ids[0]} />)
    const svg = container.querySelector('svg')!
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(svg.getAttribute('focusable')).toBe('false')
    expect(svg.querySelector('text, title, image, foreignObject')).toBeNull()
    expect(svg.textContent).toBe('')
    // Fills its band from the centre, so the line keeps its angle at every width (no layout of its own).
    expect(svg.getAttribute('viewBox')).toBe('0 0 600 200')
    expect(svg.getAttribute('preserveAspectRatio')).toBe('xMidYMid slice')
    expect(svg.getAttribute('class')).toContain('h-full')
    expect(svg.getAttribute('class')).toContain('w-full')
  })

  it('a soft cobalt gradient and one fine split line, in brand colours only', () => {
    const { container } = render(<ProfileCover id={ids[1]} />)
    const svg = container.querySelector('svg')!
    const brand = new Set<string>(Object.values(COVER_COLOURS))
    const paints = [...svg.querySelectorAll('[stop-color],[stroke]')].map((el) => el.getAttribute('stop-color') ?? el.getAttribute('stroke'))
    expect(paints.every((c) => brand.has(c!))).toBe(true)
    const stops = [...svg.querySelectorAll('linearGradient stop')].map((el) => el.getAttribute('stop-color'))
    expect(stops).toEqual([COVER_COLOURS.raised, COVER_COLOURS.field, COVER_COLOURS.deep])
    const split = svg.querySelector('[data-testid="cover-split-line"]')!
    expect(split.getAttribute('transform')).toBe(`rotate(${COVER_ANGLE} 300 100)`)
    const lines = [...split.querySelectorAll('line')]
    expect(lines.map((l) => l.getAttribute('stroke'))).toEqual([COVER_COLOURS.line, COVER_COLOURS.lineSecond])
    expect(Number(split.getAttribute('stroke-width'))).toBeLessThanOrEqual(1.5)
    // No apricot seam, no shapes: only the two background rects and the line pair.
    expect(svg.querySelectorAll('circle, polygon, path')).toHaveLength(0)
    expect(svg.querySelectorAll('rect')).toHaveLength(2)
  })

  it('gives each cover its own gradient ids, so two on one page never share paint', () => {
    const { container } = render(
      <>
        <ProfileCover id={ids[0]} />
        <ProfileCover id={ids[0]} />
      </>,
    )
    const gradientIds = [...container.querySelectorAll('linearGradient, radialGradient')].map((g) => g.id)
    expect(new Set(gradientIds).size).toBe(4)
    for (const svg of container.querySelectorAll('svg')) {
      for (const rect of svg.querySelectorAll('rect')) {
        const ref = rect.getAttribute('fill')!.match(/^url\(#(.+)\)$/)![1]
        expect(svg.querySelector(`#${ref}`)).not.toBeNull()
      }
    }
  })
})
