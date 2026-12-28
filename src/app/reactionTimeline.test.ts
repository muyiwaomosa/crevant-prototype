// SP-PRODUCT-004B: how a recording maps onto the existing sequenced-take pieces, and how they play back in sync.
import { describe, expect, it } from 'vitest'
import {
  cannotStart,
  clock,
  encodePieces,
  isRecordedReaction,
  isWrittenAtMoment,
  minuteAnnouncement,
  originalAt,
  pieceInputs,
  reactionTimeline,
  segmentAt,
  spokenTime,
} from './reactionTimeline'
import { MAX_PIECES } from './takeSequence'

const piece = (durationMs: number, originalAtMs: number, originalPlaying: boolean) => ({ durationMs, originalAtMs, originalPlaying })

describe('encodePieces', () => {
  it('the original playing is "alongside" from its moment; paused after a jump is "pause" at that moment', () => {
    expect(encodePieces([piece(4000, 0, true), piece(3000, 20_000, false)], 60_000)).toEqual([
      { placement: 'alongside', atMs: 0 },
      { placement: 'pause', atMs: 20_000 },
    ])
  })

  it('the original paused where the previous piece left it is "after" (no new pause point), so pausing it twice at one moment is allowed', () => {
    // Played 0 to 5 s while recording, paused at 5 s (still recording), played again, paused recording, resumed with it still paused.
    const pieces = [piece(5000, 0, true), piece(3000, 5000, false), piece(2000, 5000, true), piece(1500, 7000, false), piece(1000, 7000, false)]
    expect(encodePieces(pieces, 60_000)).toEqual([
      { placement: 'alongside', atMs: 0 },
      { placement: 'after' },
      { placement: 'alongside', atMs: 5000 },
      { placement: 'after' },
      { placement: 'after' },
    ])
  })

  it('a first piece with the original paused is a pause at its moment', () => {
    expect(encodePieces([piece(2000, 0, false)], 30_000)).toEqual([{ placement: 'pause', atMs: 0 }])
  })

  it('refuses two pause points less than a second apart (the server would)', () => {
    expect(encodePieces([piece(1000, 10_000, false), piece(1000, 30_000, true), piece(1000, 10_500, false)], 60_000)).toBeNull()
  })

  it('a photo or text original has no moments: every piece is "after"', () => {
    expect(encodePieces([piece(1000, 0, false), piece(1000, 0, false)], null)).toEqual([{ placement: 'after' }, { placement: 'after' }])
  })

  it('moments are kept inside the original', () => {
    expect(encodePieces([piece(1000, 99_999, true)], 30_000)).toEqual([{ placement: 'alongside', atMs: 30_000 }])
  })

  it('pieceInputs carries each clip in order', () => {
    expect(pieceInputs([piece(1000, 0, true), piece(1000, 1000, false)], 30_000, ['u1', 'u2'])).toEqual([
      { placement: 'alongside', at_ms: 0, upload_id: 'u1' },
      { placement: 'after', upload_id: 'u2' },
    ])
  })
})

describe('cannotStart', () => {
  it('stops at ten pieces, at five minutes, and before a pause point too close to another', () => {
    const ten = Array.from({ length: MAX_PIECES }, () => piece(1000, 0, true))
    expect(cannotStart(ten, { originalAtMs: 0, originalPlaying: true }, 60_000, 10_000)).toBe('too_many')
    expect(cannotStart([piece(1000, 0, true)], { originalAtMs: 0, originalPlaying: true }, 60_000, 300_000)).toBe('too_long')
    expect(cannotStart([piece(1000, 10_000, false), piece(1000, 30_000, true)], { originalAtMs: 10_400, originalPlaying: false }, 60_000, 2000)).toBe('pause_too_close')
    expect(cannotStart([piece(1000, 0, true)], { originalAtMs: 1000, originalPlaying: false }, 60_000, 1000)).toBeNull()
  })
})

describe('reactionTimeline and originalAt: what was recorded is what plays', () => {
  // The original played for 5 s, was paused for 3 s while the member kept recording, then played on for 2 s.
  const stored = [
    { placement: 'alongside' as const, atMs: 0, durationMs: 5000 },
    { placement: 'after' as const, atMs: null, durationMs: 3000 },
    { placement: 'alongside' as const, atMs: 5000, durationMs: 2000 },
  ]
  const t = reactionTimeline(stored, 60_000)

  it('one timeline for the whole reaction, the joins not showing', () => {
    expect(t.totalMs).toBe(10_000)
    expect(t.segments.map((s) => s.startMs)).toEqual([0, 5000, 8000])
    expect(segmentAt(t, 6500)).toEqual({ i: 1, offsetMs: 1500 })
    expect(segmentAt(t, 10_000)).toEqual({ i: 2, offsetMs: 2000 })
  })

  it('the original plays, holds while it was paused, then plays on from the same frame', () => {
    expect(originalAt(t, 2000, 60_000)).toEqual({ atMs: 2000, playing: true })
    expect(originalAt(t, 6000, 60_000)).toEqual({ atMs: 5000, playing: false })
    expect(originalAt(t, 7900, 60_000)).toEqual({ atMs: 5000, playing: false })
    expect(originalAt(t, 9000, 60_000)).toEqual({ atMs: 6000, playing: true })
  })

  it('question 1 (default): after a join the original jumps to where it really was', () => {
    const jump = reactionTimeline([{ placement: 'alongside', atMs: 0, durationMs: 4000 }, { placement: 'alongside', atMs: 12_000, durationMs: 4000 }], 60_000)
    expect(originalAt(jump, 3900, 60_000).atMs).toBe(3900)
    expect(originalAt(jump, 4100, 60_000).atMs).toBe(12_100)
  })

  it('stops at the end of the original', () => {
    const late = reactionTimeline([{ placement: 'alongside', atMs: 9000, durationMs: 4000 }], 10_000)
    expect(originalAt(late, 3000, 10_000)).toEqual({ atMs: 10_000, playing: false })
  })
})

describe('isRecordedReaction', () => {
  const p = (placement: 'before' | 'after' | 'alongside' | 'pause', clip = true) => ({ placement, clip })
  it('clips that open at a moment of the original, with no intro, are a recorded reaction', () => {
    expect(isRecordedReaction([p('alongside'), p('after'), p('pause')])).toBe(true)
    expect(isRecordedReaction([p('after'), p('after')])).toBe(true)
  })
  it('question 6: reactions from the earlier editor (intros, text, a closing first) keep the earlier player', () => {
    expect(isRecordedReaction([p('before'), p('alongside')])).toBe(false)
    expect(isRecordedReaction([p('alongside'), p('after', false)])).toBe(false)
    expect(isRecordedReaction([p('after'), p('alongside')])).toBe(false)
    expect(isRecordedReaction([])).toBe(false)
    // The alternative would play every all-clip sequence in the new layout.
    expect(isRecordedReaction([p('before'), p('alongside')], false)).toBe(true)
  })
})

describe('words for screen readers', () => {
  it('times are said in minutes and seconds', () => {
    expect(spokenTime(27_400)).toBe('27 seconds')
    expect(spokenTime(60_000)).toBe('1 minute')
    expect(spokenTime(125_000)).toBe('2 minutes 5 seconds')
    expect(clock(65_000)).toBe('1:05')
  })
  it('the recording announces each whole minute, never each second', () => {
    expect(minuteAnnouncement(0, 59_000)).toBeNull()
    expect(minuteAnnouncement(59_900, 60_100)).toBe('Recording, 1 minute')
    expect(minuteAnnouncement(60_100, 61_000)).toBeNull()
    expect(minuteAnnouncement(119_000, 120_000)).toBe('Recording, 2 minutes')
  })
})

describe('isWrittenAtMoment', () => {
  const text = (placement: 'before' | 'after' | 'alongside' | 'pause', atMs: number | null, t: string | null = 'Look!') => ({ placement, atMs, text: t, clip: false })
  it('one text piece alongside the original at a moment: the Write screen\'s "Show at"', () => {
    expect(isWrittenAtMoment([text('alongside', 12_000)])).toBe(true)
    expect(isWrittenAtMoment([text('alongside', 0)])).toBe(true)
  })
  it('anything else keeps its own player: clips, several pieces, no moment, other placements, no words', () => {
    expect(isWrittenAtMoment([])).toBe(false)
    expect(isWrittenAtMoment([{ ...text('alongside', 12_000), clip: true }])).toBe(false)
    expect(isWrittenAtMoment([text('alongside', 12_000), text('after', null)])).toBe(false)
    expect(isWrittenAtMoment([text('alongside', null)])).toBe(false)
    expect(isWrittenAtMoment([text('pause', 12_000)])).toBe(false)
    expect(isWrittenAtMoment([text('before', null)])).toBe(false)
    expect(isWrittenAtMoment([text('alongside', 12_000, null)])).toBe(false)
    expect(isWrittenAtMoment([text('alongside', 12_000, '  ')])).toBe(false)
  })
})
