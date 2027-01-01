// A picture's shape and its frame, from the width and height stored with the post (so nothing jumps as it loads).
import { describe, expect, it } from 'vitest'
import type { Post } from '../api'
import { TILE_RATIO, frameRatio, shapeOf, tileShape } from './tileShape'

const video = (width: number, height: number) => ({ media: { kind: 'video', width, height, description: null, durationMs: 1000, poster: true } }) as Pick<Post, 'media'>
const photo = (width: number, height: number) => ({ media: { kind: 'photo', width, height, description: null } }) as Pick<Post, 'media'>

describe('picture shapes', () => {
  it('portrait, square and landscape from the stored width and height', () => {
    expect(tileShape(video(720, 1280))).toBe('portrait')
    expect(tileShape(photo(1080, 1350))).toBe('portrait')
    expect(tileShape(photo(1080, 1080))).toBe('square')
    expect(tileShape(photo(1200, 1100))).toBe('square')
    expect(tileShape(video(1280, 720))).toBe('landscape')
    expect(tileShape(photo(1600, 1200))).toBe('landscape')
    expect(tileShape(video(2400, 1000))).toBe('landscape')
  })
  it('no shape for a words post or an unknown size, so nothing is guessed', () => {
    expect(tileShape({ media: null } as Pick<Post, 'media'>)).toBeNull()
    expect(tileShape(video(0, 0))).toBeNull()
    expect(shapeOf(Number.NaN, 720)).toBeNull()
    expect(shapeOf(720, -1)).toBeNull()
  })
  it('portrait is 4:5, square 1:1 and landscape 16:9', () => {
    expect(TILE_RATIO).toEqual({ portrait: 0.8, square: 1, landscape: 16 / 9 })
  })
})

describe('the frame of a picture on its Home card and on its post page', () => {
  it('a photo keeps its own shape, so none of it is cut off; only one past 9:16 or 3:1 gets a frame of another shape', () => {
    expect(frameRatio(photo(1200, 1600).media, true)).toBe(0.75)
    expect(frameRatio(photo(900, 1600).media, true)).toBe(9 / 16)
    expect(frameRatio(photo(1080, 1080).media, true)).toBe(1)
    expect(frameRatio(photo(1600, 1200).media, true)).toBeCloseTo(4 / 3, 5)
    expect(frameRatio(photo(1600, 640).media, true)).toBe(2.5)
    expect(frameRatio(photo(720, 1600).media, true)).toBe(9 / 16)
    expect(frameRatio(photo(1600, 200).media, true)).toBe(3)
  })
  it('a landscape or square video keeps its own shape; a tall one stops at 4:5 and a very wide one at 1.91:1', () => {
    expect(frameRatio(video(1920, 1080).media, true)).toBeCloseTo(16 / 9, 5)
    expect(frameRatio(video(1080, 1080).media, true)).toBe(1)
    expect(frameRatio(video(720, 1280).media, true)).toBe(0.8)
    expect(frameRatio(video(3000, 1000).media, true)).toBe(1.91)
  })
  it('a picture of unknown size gets the ordinary 4:3 frame', () => {
    expect(frameRatio(video(0, 0).media, true)).toBeCloseTo(4 / 3, 5)
    expect(frameRatio(null, true)).toBeCloseTo(4 / 3, 5)
  })
})
