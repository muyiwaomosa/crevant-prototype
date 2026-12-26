// v8.3: a post tile's picture takes the post's own shape (founder, Dec 26: landscape shows as landscape everywhere).
import { describe, expect, it } from 'vitest'
import type { Post } from '../api'
import { TILE_ASPECT, TILE_RATIO, shapeOf, tileMediaHeight, tileShape } from './tileShape'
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
    const at = gridPlacements(4, ['landscape', 'portrait', null, 'square'], 174)
    expect(at[0]).toMatchObject({ column: 1, row: 1, shape: 'landscape', media: 98, span: 98 + V8_TILE_FOOT, tall: false })
    expect(at[1]).toMatchObject({ column: 2, row: 1, shape: 'portrait', media: 218, span: 218 + V8_TILE_FOOT, tall: true })
    expect(at[2]).toMatchObject({ column: 1, row: 1 + 98 + V8_TILE_FOOT + V8_TILE.gap, shape: null, media: null, span: V8_TILE.short })
    expect(at[3]).toMatchObject({ column: 2, row: 1 + 218 + V8_TILE_FOOT + V8_TILE.gap, shape: 'square', media: 174 })
  })
  it('follows the measured column width (a wider screen, taller pictures)', () => {
    expect(gridPlacements(1, ['landscape'], 320)[0].media).toBe(180)
    expect(gridPlacements(1, ['portrait'])[0].media).toBe(tileMediaHeight('portrait', V8_COLUMN_DEFAULT))
  })
})
