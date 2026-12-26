// v8.3: a post tile's picture takes the post's own shape (founder, Dec 26: landscape shows as landscape everywhere).
import { describe, expect, it } from 'vitest'
import type { Post } from '../api'
import { TILE_ASPECT, TILE_RATIO, shapeOf, tileMediaHeight, tileShape, type TileShape } from './tileShape'
import { V8_COLUMN_DEFAULT, V8_TILE, V8_TILE_FOOT, gridPlacements } from './discover'

const video = (width: number, height: number) => ({ media: { kind: 'video', width, height, description: null, durationMs: 1000, poster: true } }) as Pick<Post, 'media'>
const photo = (width: number, height: number) => ({ media: { kind: 'photo', width, height, description: null } }) as Pick<Post, 'media'>

describe('v8.3 tile shapes', () => {
  it('portrait, square and landscape from the stored width and height', () => {
    expect(tileShape(video(720, 1280))).toBe('portrait')
    expect(tileShape(photo(1080, 1350))).toBe('portrait')
    expect(tileShape(photo(1080, 1080))).toBe('square')
    expect(tileShape(photo(1200, 1100))).toBe('square')
    expect(tileShape(video(1280, 720))).toBe('landscape')
    expect(tileShape(photo(1600, 1200))).toBe('landscape')
    expect(tileShape(video(2400, 1000))).toBe('landscape')
  })
  it('no shape for a words post or an unknown size, so the tile keeps the grid rhythm', () => {
    expect(tileShape({ media: null } as Pick<Post, 'media'>)).toBeNull()
    expect(tileShape(video(0, 0))).toBeNull()
    expect(shapeOf(Number.NaN, 720)).toBeNull()
    expect(shapeOf(720, -1)).toBeNull()
  })
  it('4:5, 1:1 and 16:9 pictures in the column', () => {
    expect(TILE_RATIO).toEqual({ portrait: 0.8, square: 1, landscape: 16 / 9 })
    expect(TILE_ASPECT).toEqual({ portrait: '4 / 5', square: '1 / 1', landscape: '16 / 9' })
    expect(tileMediaHeight('portrait', 174)).toBe(218)
    expect(tileMediaHeight('square', 174)).toBe(174)
    expect(tileMediaHeight('landscape', 174)).toBe(98)
    // A landscape tile is wider than tall; a portrait one taller than wide.
    expect(tileMediaHeight('landscape', 200)).toBeLessThan(200)
    expect(tileMediaHeight('portrait', 200)).toBeGreaterThan(200)
  })
})

describe('v8.3 Discover grid placements with shapes', () => {
  it('without shapes: the prototype rhythm, unchanged (tall, short, short, tall)', () => {
    const at = gridPlacements(4)
    expect(at.map((a) => a.span)).toEqual([V8_TILE.tall, V8_TILE.short, V8_TILE.short, V8_TILE.tall])
    expect(at.map((a) => a.column)).toEqual([1, 2, 1, 2])
    expect(at.every((a) => a.shape === null && a.media === null)).toBe(true)
  })
  it('a picture tile is its picture in its own shape plus the footer; a words tile keeps tall or short', () => {
    const at = gridPlacements(4, ['square', 'portrait', null, 'square'], 174)
    expect(at[0]).toMatchObject({ column: 1, row: 1, shape: 'square', media: 174, span: 174 + V8_TILE_FOOT, tall: false, wide: false })
    expect(at[1]).toMatchObject({ column: 2, row: 1, shape: 'portrait', media: 218, span: 218 + V8_TILE_FOOT, tall: true, wide: false })
    expect(at[2]).toMatchObject({ column: 1, row: 1 + 174 + V8_TILE_FOOT + V8_TILE.gap, shape: null, media: null, span: V8_TILE.short })
    expect(at[3]).toMatchObject({ column: 2, row: 1 + 218 + V8_TILE_FOOT + V8_TILE.gap, shape: 'square', media: 174 })
  })
  it('follows the measured column width (a wider screen, taller pictures)', () => {
    expect(gridPlacements(1, ['square'], 320)[0].media).toBe(320)
    expect(gridPlacements(1, ['portrait'])[0].media).toBe(tileMediaHeight('portrait', V8_COLUMN_DEFAULT))
    // A landscape picture is as wide as the grid: both columns and the gap between them.
    expect(gridPlacements(1, ['landscape'], 320)[0].media).toBe(tileMediaHeight('landscape', 320 * 2 + V8_TILE.gap))
  })
})

describe('v8.3 a landscape picture spans both columns (founder, Dec 26: "it should show in that size and fill the screen")', () => {
  const end = (a: { row: number; span: number }) => a.row + a.span
  const covers = (a: { column: number; wide: boolean }, column: number) => a.wide || a.column === column
  /** No two tiles share a cell: where their columns meet, their rows never do. */
  function expectNoOverlap(at: ReturnType<typeof gridPlacements>) {
    for (let i = 0; i < at.length; i++)
      for (let j = i + 1; j < at.length; j++) {
        const sameColumn = [1, 2].some((c) => covers(at[i], c) && covers(at[j], c))
        if (sameColumn) expect(at[i].row >= end(at[j]) || at[j].row >= end(at[i]), `tiles ${i} and ${j} overlap`).toBe(true)
      }
  }

  it('full width at 16:9, below both columns; both columns start again below it, left first, in reading order', () => {
    const W = 174
    const full = W * 2 + V8_TILE.gap
    const at = gridPlacements(5, ['portrait', null, 'landscape', 'portrait', 'square'], W)
    expect(at[2]).toMatchObject({ wide: true, column: 1, shape: 'landscape', tall: false, media: tileMediaHeight('landscape', full), span: tileMediaHeight('landscape', full) + V8_TILE_FOOT })
    expect(at[2].media! / full).toBeCloseTo(9 / 16, 2)
    // It starts below the lower of the two columns above it (the portrait, 218 + 80, is taller than the words tile).
    expect(at[2].row).toBe(1 + 218 + V8_TILE_FOOT + V8_TILE.gap)
    expect(at[2].row).toBeGreaterThanOrEqual(Math.max(end(at[0]), end(at[1])))
    // Then left, right again, both from just below it.
    expect(at[3]).toMatchObject({ column: 1, row: end(at[2]) + V8_TILE.gap, wide: false, shape: 'portrait', tall: true })
    expect(at[4]).toMatchObject({ column: 2, row: end(at[2]) + V8_TILE.gap, wide: false, shape: 'square' })
    expectNoOverlap(at)
  })

  it('portrait and square stay one column; words tiles keep the rhythm from the landscape on', () => {
    const at = gridPlacements(6, ['landscape', null, null, null, null, 'square'])
    expect(at.map((a) => a.wide)).toEqual([true, false, false, false, false, false])
    expect(at.slice(1).map((a) => a.column)).toEqual([1, 2, 1, 2, 1])
    expect(at.slice(1, 5).map((a) => a.span)).toEqual([V8_TILE.tall, V8_TILE.short, V8_TILE.short, V8_TILE.tall])
    expectNoOverlap(at)
  })

  it('two landscapes in a row stack, each full width', () => {
    const at = gridPlacements(3, ['landscape', 'landscape', 'portrait'])
    expect(at[1]).toMatchObject({ wide: true, row: end(at[0]) + V8_TILE.gap })
    expect(at[2]).toMatchObject({ wide: false, column: 1, row: end(at[1]) + V8_TILE.gap })
    expectNoOverlap(at)
  })

  it('never overlaps and keeps reading order, whatever the mix', () => {
    const kinds: Array<TileShape | null> = ['portrait', 'square', 'landscape', null]
    let seed = 7
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
    for (let n = 0; n < 200; n++) {
      const shapes = Array.from({ length: 1 + Math.floor(rand() * 14) }, () => kinds[Math.floor(rand() * kinds.length)])
      const at = gridPlacements(shapes.length, shapes, 150 + Math.floor(rand() * 200))
      expectNoOverlap(at)
      at.forEach((a, i) => {
        // A full-width tile comes after everything before it, and everything after it comes below it.
        if (a.wide) at.slice(0, i).forEach((b) => expect(a.row).toBeGreaterThanOrEqual(end(b)))
        if (a.wide) at.slice(i + 1).forEach((b) => expect(b.row).toBeGreaterThanOrEqual(end(a)))
        expect(a.wide).toBe(shapes[i] === 'landscape')
      })
    }
  })
})
