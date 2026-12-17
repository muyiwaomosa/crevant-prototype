import type { PiecePlacement, SequencePieceInput, TakePiece } from './api'
import { EARLIER_REACTIONS_UNCHANGED } from './reactionQuestions'
import { MAX_PIECES, MAX_TOTAL_CLIP_MS, MIN_PAUSE_GAP_MS } from './takeSequence'

/**
 * SP-PRODUCT-004B: a recorded reaction as one timeline. No new table: the reaction is stored as an ordinary sequenced
 * take (social.take_segments through app_create_sequenced_reaction, up to ten pieces, clips five minutes in all), and
 * this file decides how a recording maps onto those pieces and how they play back.
 *
 * Recording: every segment (from Record or Resume to the next pause) is at least one piece of its own, so the last
 * segment can be undone. A segment is split into another piece whenever the original is played or paused during it,
 * so each piece has one state of the original:
 *
 *   alongside at X  the original played from X while this piece was recorded;
 *   pause at X      the original was paused at X (it had jumped there, or recording started with it paused);
 *   after           the original stayed paused exactly where the previous piece left it (a photo or text original:
 *                   simply the next piece). This keeps "paused twice at the same moment" within the server's rule
 *                   that pause points are at least a second apart.
 *
 * Playback goes through the pieces in order, the member's clip full frame and the original in its corner at the
 * moment and state each piece recorded, so the published reaction replays exactly what happened, joins included.
 */

/** A piece as recorded: how long the camera ran, and where the original was and whether it played meanwhile. */
export type RecordedPiece = { durationMs: number; originalAtMs: number; originalPlaying: boolean }

/** Two moments this close count as the same frame of the original. */
export const SAME_MOMENT_MS = 250

const clamp = (ms: number, max: number) => Math.min(Math.max(0, Math.round(ms)), Math.max(0, Math.round(max)))

/** Where the original stood when a piece ended. */
export function originalEnd(p: { originalAtMs: number; originalPlaying: boolean; durationMs: number }, originalMs: number): number {
  return p.originalPlaying ? clamp(p.originalAtMs + p.durationMs, originalMs) : clamp(p.originalAtMs, originalMs)
}

export type Encoded = { placement: PiecePlacement; atMs?: number }

/**
 * The stored placement of each recorded piece. For an original that isn't a video (no moments), every piece is
 * 'after'. Returns null when the server would refuse it (two pause points less than a second apart).
 */
export function encodePieces(pieces: RecordedPiece[], originalMs: number | null): Encoded[] | null {
  if (originalMs === null) return pieces.map(() => ({ placement: 'after' }))
  const out: Encoded[] = []
  const pauses: number[] = []
  pieces.forEach((p, i) => {
    const at = clamp(p.originalAtMs, originalMs)
    if (p.originalPlaying) return out.push({ placement: 'alongside', atMs: at })
    const prev = i > 0 ? pieces[i - 1] : null
    if (prev && Math.abs(originalEnd(prev, originalMs) - at) <= SAME_MOMENT_MS) return out.push({ placement: 'after' })
    pauses.push(at)
    out.push({ placement: 'pause', atMs: at })
  })
  const sorted = [...pauses].sort((a, b) => a - b)
  for (let i = 1; i < sorted.length; i++) if (sorted[i] - sorted[i - 1] < MIN_PAUSE_GAP_MS) return null
  return out
}

/** The pieces as app_create_sequenced_reaction takes them, given each clip's upload id (same order). */
export function pieceInputs(pieces: RecordedPiece[], originalMs: number | null, uploadIds: string[]): SequencePieceInput[] | null {
  const enc = encodePieces(pieces, originalMs)
  if (!enc) return null
  return enc.map((e, i) => ({ placement: e.placement, ...(e.atMs !== undefined ? { at_ms: e.atMs } : {}), upload_id: uploadIds[i] }))
}

export type StartRefusal = 'too_many' | 'too_long' | 'pause_too_close'

/** Whether a new piece can begin now with the original in this state (null: it can). */
export function cannotStart(pieces: RecordedPiece[], next: { originalAtMs: number; originalPlaying: boolean }, originalMs: number | null, recordedMs: number): StartRefusal | null {
  if (pieces.length >= MAX_PIECES) return 'too_many'
  if (recordedMs >= MAX_TOTAL_CLIP_MS) return 'too_long'
  if (encodePieces([...pieces, { ...next, durationMs: 1 }], originalMs) === null) return 'pause_too_close'
  return null
}

export const START_REFUSAL_TEXT: Record<StartRefusal, string> = {
  too_many: 'This reaction holds as much as it can. Tap Done to preview it.',
  too_long: "That's the 5-minute limit. Tap Done to preview your reaction.",
  pause_too_close: 'Let the original play a moment longer before pausing it there again.',
}

/** One step of playback: the clip at `index`, from `startMs` on the reaction's own clock. */
export type TimelineSegment = { index: number; startMs: number; durationMs: number; originalAtMs: number; originalPlaying: boolean }
export type Timeline = { segments: TimelineSegment[]; totalMs: number }

/** The reaction's timeline from its stored pieces (in their stored order). */
export function reactionTimeline(pieces: Array<{ placement: PiecePlacement; atMs: number | null; durationMs: number | null }>, originalMs: number | null): Timeline {
  const max = originalMs ?? 0
  let start = 0
  let prevEnd = 0
  const segments = pieces.map((p, index) => {
    const durationMs = Math.max(0, p.durationMs ?? 0)
    const pointed = (p.placement === 'alongside' || p.placement === 'pause') && p.atMs !== null
    const originalAtMs = pointed ? clamp(p.atMs!, max) : prevEnd
    const originalPlaying = p.placement === 'alongside' && originalMs !== null
    const seg = { index, startMs: start, durationMs, originalAtMs, originalPlaying }
    start += durationMs
    prevEnd = originalEnd(seg, max)
    return seg
  })
  return { segments, totalMs: start }
}

/** Which segment holds a moment of the reaction, and how far into it. */
export function segmentAt(t: Timeline, ms: number): { i: number; offsetMs: number } {
  if (t.segments.length === 0) return { i: 0, offsetMs: 0 }
  const at = Math.min(Math.max(0, ms), t.totalMs)
  for (let i = 0; i < t.segments.length; i++) {
    const s = t.segments[i]
    if (at < s.startMs + s.durationMs || i === t.segments.length - 1) return { i, offsetMs: Math.min(at - s.startMs, s.durationMs) }
  }
  return { i: 0, offsetMs: 0 }
}

/** Where the original should be at a moment of the reaction, and whether it is playing then. */
export function originalAt(t: Timeline, ms: number, originalMs: number | null): { atMs: number; playing: boolean } {
  const { i, offsetMs } = segmentAt(t, ms)
  const s = t.segments[i]
  if (!s) return { atMs: 0, playing: false }
  if (!s.originalPlaying) return { atMs: s.originalAtMs, playing: false }
  const at = clamp(s.originalAtMs + offsetMs, originalMs ?? 0)
  return { atMs: at, playing: originalMs === null ? false : at < originalMs }
}

/**
 * A reaction recorded on the 004B screen, rather than one built in the earlier editor: only clips, never an intro
 * ('before'), and it opens at a moment of the original (or, for a photo or text original, is only 'after' pieces).
 * The earlier editor always lists intros first and closings last, so this is its shape only in rare cases (a
 * picture-in-picture-only take); those then play in the new layout, with the same sync. With question 6 answered
 * otherwise (EARLIER_REACTIONS_UNCHANGED false), every all-clip sequence plays in the new layout.
 */
export function isRecordedReaction(pieces: Array<Pick<TakePiece, 'placement' | 'clip'>>, strict: boolean = EARLIER_REACTIONS_UNCHANGED): boolean {
  if (pieces.length === 0 || !pieces.every((p) => p.clip)) return false
  if (!strict) return true
  if (pieces.some((p) => p.placement === 'before')) return false
  const first = pieces[0].placement
  return first === 'alongside' || first === 'pause' || pieces.every((p) => p.placement === 'after')
}

/**
 * A written reaction shown at a moment of a video (the 004B Write screen's "Show at"): one text piece alongside the
 * original at that moment, nothing else. It plays in the synced player (the original, with the words over it from
 * that moment). The earlier editor could store the same single piece; it means the same and shows the same.
 */
export function isWrittenAtMoment(pieces: Array<Pick<TakePiece, 'placement' | 'clip' | 'text' | 'atMs'>>): boolean {
  if (pieces.length !== 1) return false
  const [p] = pieces
  return !p.clip && p.placement === 'alongside' && p.atMs !== null && typeof p.text === 'string' && p.text.trim() !== ''
}

/** m:ss */
export const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** "27 seconds", "1 minute", "2 minutes 5 seconds": for screen readers. */
export function spokenTime(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(s / 60)
  const r = s % 60
  const mins = m === 0 ? '' : m === 1 ? '1 minute' : `${m} minutes`
  const secs = r === 1 ? '1 second' : `${r} seconds`
  if (m === 0) return secs
  return r === 0 ? mins : `${mins} ${secs}`
}

/** What the recording's live region says when the time moves on: a whole minute, never each second. */
export function minuteAnnouncement(beforeMs: number, nowMs: number): string | null {
  const a = Math.floor(beforeMs / 60_000)
  const b = Math.floor(nowMs / 60_000)
  if (b <= a || b === 0) return null
  return `Recording, ${b === 1 ? '1 minute' : `${b} minutes`}`
}
