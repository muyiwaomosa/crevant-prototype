// v8.3: every reaction has a picture: a sequenced video reaction's is its first clip's poster (reactionPoster.ts).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { firstClipPoster, forgetSequencePosters, sequencePoster, wantsSequencePoster } from './reactionPoster'

afterEach(forgetSequencePosters)
const T1 = '10000000-0000-4000-8000-000000000001'
const T2 = '10000000-0000-4000-8000-000000000002'

describe('v8.3 sequenced reaction posters', () => {
  it('asks only for a sequenced video reaction that has a poster', () => {
    const m = { kind: 'video', source: 'sequence', width: null, height: null, hasPoster: true, durationSeconds: 30 } as const
    expect(wantsSequencePoster(m)).toBe(true)
    expect(wantsSequencePoster({ ...m, hasPoster: false })).toBe(false)
    expect(wantsSequencePoster({ ...m, source: 'post' })).toBe(false)
    expect(wantsSequencePoster({ ...m, kind: 'photo' })).toBe(false)
    expect(wantsSequencePoster(null)).toBe(false)
  })
  it('the first clip that has a poster', () => {
    expect(firstClipPoster(T1, { [`${T1}:1`]: { poster: null }, [`${T1}:2`]: { poster: 'p2' }, [`${T1}:3`]: { poster: 'p3' } })).toBe('p2')
    expect(firstClipPoster(T1, { [`${T2}:1`]: { poster: 'x' } })).toBeNull()
  })
  it('batches the tiles asking together into one read, and keeps the answer for the visit', async () => {
    const takeClipLinks = vi.fn(async (ids: string[]) => Object.fromEntries(ids.map((id) => [`${id}:1`, { src: 's', poster: `poster-${id.slice(-1)}` }])))
    const [a, b] = await Promise.all([sequencePoster({ takeClipLinks }, T1), sequencePoster({ takeClipLinks }, T2), sequencePoster({ takeClipLinks }, T1)])
    expect([a, b]).toEqual(['poster-1', 'poster-2'])
    expect(takeClipLinks).toHaveBeenCalledTimes(1)
    expect(takeClipLinks.mock.calls[0][0]).toEqual([T1, T2])
    expect(await sequencePoster({ takeClipLinks }, T1)).toBe('poster-1')
    expect(takeClipLinks).toHaveBeenCalledTimes(1)
  })
  it('a failed or missing read gives no picture (the Stacked art stands in), never an error', async () => {
    expect(await sequencePoster({ takeClipLinks: vi.fn(async () => Promise.reject(new Error('x'))) }, T1)).toBeNull()
    forgetSequencePosters()
    expect(await sequencePoster({}, T2)).toBeNull()
  })
})
