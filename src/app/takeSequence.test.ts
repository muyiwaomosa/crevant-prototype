import { describe, expect, it } from 'vitest'
import { MAX_PIECES, MAX_TOTAL_CLIP_MS, MODES, TEXT_SHOW_MS, inPlaybackOrder, playbackSteps, sequenceProblems, type Piece, type Placement } from './takeSequence'

const clip = (ms: number) => ({ uploadId: 'u', durationMs: ms })

describe('SP-PRODUCT-004 3.3 preparation: what makes a sequenced take publishable', () => {
  it('accepts a simple before, pause and after take', () => {
    const pieces: Piece[] = [
      { placement: 'before', clip: clip(3000) },
      { placement: 'pause', atMs: 5000, text: 'Watch this bit' },
      { placement: 'after', clip: clip(4000) },
    ]
    expect(sequenceProblems(pieces, 20000)).toEqual([])
  })

  it('refuses empty, too many, both or neither kind, and text over the limit', () => {
    expect(sequenceProblems([], 10000)).toContain('empty')
    expect(sequenceProblems(Array.from({ length: MAX_PIECES + 1 }, () => ({ placement: 'after' as const, text: 'x' })), 10000)).toContain('too_many')
    expect(sequenceProblems([{ placement: 'after', text: 'x', clip: clip(1000) }], 10000)).toContain('needs_one_kind')
    expect(sequenceProblems([{ placement: 'after', text: '   ' }], 10000)).toContain('needs_one_kind')
    expect(sequenceProblems([{ placement: 'after', text: 'a'.repeat(281) }], 10000)).toContain('text_too_long')
    expect(sequenceProblems([{ placement: 'after', text: 'hi' }], 10000, { textAllowed: false })).toContain('text_not_allowed')
  })

  it('needs a point for alongside and pause, inside the original, and no point otherwise', () => {
    expect(sequenceProblems([{ placement: 'pause', text: 'x' }], 10000)).toContain('point_needed')
    expect(sequenceProblems([{ placement: 'before', atMs: 0, text: 'x' }], 10000)).toContain('point_not_allowed')
    expect(sequenceProblems([{ placement: 'alongside', atMs: 12000, text: 'x' }], 10000)).toContain('point_outside')
    expect(sequenceProblems([{ placement: 'alongside', atMs: -1, text: 'x' }], 10000)).toContain('point_outside')
  })

  it('keeps pauses at least a second apart and all clips within one video length', () => {
    expect(sequenceProblems([{ placement: 'pause', atMs: 2000, text: 'a' }, { placement: 'pause', atMs: 2500, text: 'b' }], 10000)).toContain('pauses_too_close')
    expect(sequenceProblems([{ placement: 'pause', atMs: 2000, text: 'a' }, { placement: 'pause', atMs: 3000, text: 'b' }], 10000)).toEqual([])
    expect(sequenceProblems([{ placement: 'before', clip: clip(MAX_TOTAL_CLIP_MS) }, { placement: 'after', clip: clip(1) }], 10000)).toContain('clips_too_long')
  })
})

describe('SP-PRODUCT-004 3.3 preparation: playback order', () => {
  it('plays before, the original in stretches broken at each pause, then after; the original is always whole', () => {
    const pieces: Piece[] = [
      { placement: 'after', text: 'thanks' },
      { placement: 'pause', atMs: 8000, clip: clip(2000) },
      { placement: 'before', clip: clip(3000) },
      { placement: 'pause', atMs: 4000, text: 'here' },
      { placement: 'alongside', atMs: 6000, text: 'look left' },
    ]
    expect(playbackSteps(pieces, 10000)).toEqual([
      { kind: 'piece', index: 2, ms: 3000 },
      { kind: 'original', fromMs: 0, toMs: 4000, alongside: [] },
      { kind: 'piece', index: 3, ms: TEXT_SHOW_MS },
      { kind: 'original', fromMs: 4000, toMs: 8000, alongside: [{ index: 4, atMs: 6000 }] },
      { kind: 'piece', index: 1, ms: 2000 },
      { kind: 'original', fromMs: 8000, toMs: 10000, alongside: [] },
      { kind: 'piece', index: 0, ms: TEXT_SHOW_MS },
    ])
  })

  it('a pause at the very start or end, and alongside at the very end, still play the original once, whole', () => {
    const steps = playbackSteps(
      [
        { placement: 'pause', atMs: 0, text: 'first' },
        { placement: 'pause', atMs: 10000, text: 'last' },
        { placement: 'alongside', atMs: 10000, text: 'end' },
      ],
      10000,
    )
    expect(steps).toEqual([
      { kind: 'piece', index: 0, ms: TEXT_SHOW_MS },
      { kind: 'original', fromMs: 0, toMs: 10000, alongside: [{ index: 2, atMs: 10000 }] },
      { kind: 'piece', index: 1, ms: TEXT_SHOW_MS },
    ])
    const covered = steps.filter((s) => s.kind === 'original').reduce((t, s) => t + (s.kind === 'original' ? s.toMs - s.fromMs : 0), 0)
    expect(covered).toBe(10000)
  })
})

describe('modes and playback order', () => {
  it('offers five modes, two of which need a video original', () => {
    expect(MODES.map((m) => m.id)).toEqual(['before', 'after', 'both', 'alongside', 'interactive'])
    expect(MODES.filter((m) => m.needsVideo).map((m) => m.id)).toEqual(['alongside', 'interactive'])
  })
  it('orders pieces before, then by moment, then after, keeping the member\'s order within each', () => {
    const order = inPlaybackOrder([
      { placement: 'after', n: 1 },
      { placement: 'pause', atMs: 9000, n: 2 },
      { placement: 'before', n: 3 },
      { placement: 'alongside', atMs: 2000, n: 4 },
      { placement: 'before', n: 5 },
      { placement: 'after', n: 6 },
    ] as Array<{ placement: Placement; atMs?: number; n: number }>)
    expect(order.map((p) => p.n)).toEqual([3, 5, 4, 2, 1, 6])
  })
})
