import { afterEach, describe, expect, it } from 'vitest'
import { HANDOFF_TTL_MS, clearHandoffs, mediaPath, takeHandoff, writeHandoff } from './playbackHandoff'

const state = { time: 12.5, muted: true, playing: true, engaged: false }
const SRC = 'https://cdn.test/storage/v1/object/sign/videos/p1/clip.mp4?token=abc'

describe('playback hand-off store', () => {
  afterEach(() => clearHandoffs())

  it('hands a post’s moment to the next player of the same file, once', () => {
    writeHandoff('p1', SRC, state, 1000)
    expect(takeHandoff('p1', SRC, 2000)).toEqual({ ...state, at: 1000 })
    // Consumed: a second player (or a second read) starts as today.
    expect(takeHandoff('p1', SRC, 2000)).toBeNull()
  })

  it('matches the file, not the signature: a re-signed link of the same file still matches', () => {
    writeHandoff('p1', SRC, state, 1000)
    expect(takeHandoff('p1', 'https://cdn.test/storage/v1/object/sign/videos/p1/clip.mp4?token=fresh#t=0.1', 1500)?.time).toBe(12.5)
    expect(mediaPath('https://a.test/x.mp4?t=1#t=2')).toBe('https://a.test/x.mp4')
    expect(mediaPath('https://a.test/x.mp4')).toBe('https://a.test/x.mp4')
  })

  it('ignores another file of the same post (another clip), and leaves the entry for the right one', () => {
    writeHandoff('p1', SRC, state, 1000)
    expect(takeHandoff('p1', 'https://cdn.test/storage/v1/object/sign/videos/p1/other.mp4?token=abc', 1500)).toBeNull()
    expect(takeHandoff('p2', SRC, 1500)).toBeNull()
    expect(takeHandoff('p1', SRC, 1500)?.time).toBe(12.5)
  })

  it('expires after 30 seconds', () => {
    expect(HANDOFF_TTL_MS).toBe(30_000)
    writeHandoff('p1', SRC, state, 1000)
    expect(takeHandoff('p1', SRC, 1000 + HANDOFF_TTL_MS + 1)).toBeNull()
    // Dropped, not kept for later.
    expect(takeHandoff('p1', SRC, 1000)).toBeNull()
    writeHandoff('p1', SRC, state, 1000)
    expect(takeHandoff('p1', SRC, 1000 + HANDOFF_TTL_MS)?.time).toBe(12.5)
  })

  it('writes nothing for a video that barely started or has no usable time; the latest write wins', () => {
    writeHandoff('p1', SRC, { ...state, time: 0.2 }, 1000)
    expect(takeHandoff('p1', SRC, 1000)).toBeNull()
    writeHandoff('p1', SRC, { ...state, time: Number.NaN }, 1000)
    expect(takeHandoff('p1', SRC, 1000)).toBeNull()
    writeHandoff('p1', SRC, { ...state, time: 4 }, 1000)
    writeHandoff('p1', SRC, { ...state, time: 9, muted: false, engaged: true }, 1100)
    expect(takeHandoff('p1', SRC, 1200)).toEqual({ time: 9, muted: false, playing: true, engaged: true, at: 1100 })
  })
})
