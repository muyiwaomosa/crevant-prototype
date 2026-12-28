import { REACTION_MAX_SECONDS } from './videoPrep'

/**
 * SP-PRODUCT-004 3.3 preparation (take_sequencing): the rules and the playback order for a sequenced take, written
 * ahead of the table so the founder's decisions (docs/sp-product-004/TAKES.md, D1 to D4) only change constants here.
 * Nothing reads or writes the database yet, and nothing in the app uses this until 3.3 is approved and built.
 *
 * A piece is a recorded clip or a line of text, placed before or after the original, alongside it from a point, or
 * at a point where the original pauses, the piece plays, and the original resumes.
 */

export type Placement = 'before' | 'after' | 'alongside' | 'pause'
export type Piece = {
  placement: Placement
  /** Milliseconds into the original: required for alongside and pause, absent otherwise. */
  atMs?: number
  /** A recorded clip and its length, or a line of text (exactly one). */
  clip?: { uploadId: string; durationMs: number }
  text?: string
}

/** D2: at most this many pieces. */
export const MAX_PIECES = 10
/** D2: all recorded clips together, no longer than one video may be. */
export const MAX_TOTAL_CLIP_MS = REACTION_MAX_SECONDS * 1000
/** Pause points at least this far apart, so the original isn't stopped every moment. */
export const MIN_PAUSE_GAP_MS = 1000
/** A text piece stays on screen this long (alongside, or while the original is paused). */
export const TEXT_SHOW_MS = 4000
export const MAX_TEXT = 280

export type SequenceProblem =
  | 'empty'
  | 'too_many'
  | 'needs_one_kind'
  | 'text_too_long'
  | 'point_needed'
  | 'point_not_allowed'
  | 'point_outside'
  | 'pauses_too_close'
  | 'clips_too_long'
  | 'text_not_allowed'
  | 'needs_clip'

/** Every problem with a set of pieces against an original of the given length (empty when it can be published). */
/**
 * clipRequired (founder decision, Dec 27, "limit reactions to video"): a new reaction must carry at least one clip of
 * the reactor's own; lines of text may go with the clips, never stand alone. The app's editor asks for it; off, the
 * rules as they were (the server still accepts a sequence of text alone).
 */
export function sequenceProblems(pieces: Piece[], originalMs: number, opts: { textAllowed?: boolean; clipRequired?: boolean } = {}): SequenceProblem[] {
  const out = new Set<SequenceProblem>()
  const textAllowed = opts.textAllowed ?? true // D4
  if (pieces.length === 0) out.add('empty')
  if (pieces.length > MAX_PIECES) out.add('too_many')
  let clipMs = 0
  for (const p of pieces) {
    const hasClip = p.clip !== undefined
    const hasText = p.text !== undefined && p.text.trim() !== ''
    if (hasClip === hasText) out.add('needs_one_kind')
    if (hasText && !textAllowed) out.add('text_not_allowed')
    if (hasText && [...p.text!.trim()].length > MAX_TEXT) out.add('text_too_long')
    if (hasClip) clipMs += Math.max(0, p.clip!.durationMs)
    const pointed = p.placement === 'alongside' || p.placement === 'pause'
    if (pointed && p.atMs === undefined) out.add('point_needed')
    if (!pointed && p.atMs !== undefined) out.add('point_not_allowed')
    if (pointed && p.atMs !== undefined && (p.atMs < 0 || p.atMs > originalMs)) out.add('point_outside')
  }
  if (clipMs > MAX_TOTAL_CLIP_MS) out.add('clips_too_long')
  if (opts.clipRequired && pieces.length > 0 && !pieces.some((p) => p.clip !== undefined)) out.add('needs_clip')
  const pauses = pieces.filter((p) => p.placement === 'pause' && p.atMs !== undefined).map((p) => p.atMs!).sort((a, b) => a - b)
  for (let i = 1; i < pauses.length; i++) if (pauses[i] - pauses[i - 1] < MIN_PAUSE_GAP_MS) out.add('pauses_too_close')
  return [...out]
}

/** One step of playback. */
export type Step =
  | { kind: 'piece'; index: number; ms: number }
  | { kind: 'original'; fromMs: number; toMs: number; alongside: Array<{ index: number; atMs: number }> }

const pieceMs = (p: Piece) => (p.clip ? p.clip.durationMs : TEXT_SHOW_MS)

/**
 * The order things play in: pieces before (as listed), then the original in stretches broken at each pause point
 * (the pause's piece plays between stretches), with alongside pieces starting inside the stretch that holds their
 * point, then pieces after. The original is always played whole, from its own start to its own end.
 */
export function playbackSteps(pieces: Piece[], originalMs: number): Step[] {
  const steps: Step[] = []
  const indexed = pieces.map((p, index) => ({ p, index }))
  for (const { p, index } of indexed) if (p.placement === 'before') steps.push({ kind: 'piece', index, ms: pieceMs(p) })
  const pauses = indexed
    .filter(({ p }) => p.placement === 'pause' && p.atMs !== undefined)
    .sort((a, b) => a.p.atMs! - b.p.atMs! || a.index - b.index)
  const alongside = indexed.filter(({ p }) => p.placement === 'alongside' && p.atMs !== undefined)
  let from = 0
  const stretch = (to: number) => {
    steps.push({
      kind: 'original',
      fromMs: from,
      toMs: to,
      alongside: alongside
        .filter(({ p }) => p.atMs! >= from && (p.atMs! < to || (to === originalMs && p.atMs! === to)))
        .map(({ p, index }) => ({ index, atMs: p.atMs! })),
    })
    from = to
  }
  for (const { p, index } of pauses) {
    const at = Math.min(Math.max(p.atMs!, 0), originalMs)
    if (at > from) stretch(at)
    steps.push({ kind: 'piece', index, ms: pieceMs(p) })
  }
  if (from < originalMs || steps.every((s) => s.kind !== 'original')) stretch(originalMs)
  for (const { p, index } of indexed) if (p.placement === 'after') steps.push({ kind: 'piece', index, ms: pieceMs(p) })
  return steps
}

/**
 * The five ways to react (approved with D1 to D4). A mode only decides which pieces the editor offers to add; pieces
 * already added stay whatever the mode, so a member can mix them freely.
 */
export type ReactionMode = 'before' | 'after' | 'both' | 'alongside' | 'interactive'
export const MODES: Array<{ id: ReactionMode; label: string; hint: string; placements: Placement[]; needsVideo: boolean }> = [
  { id: 'before', label: 'Before', hint: 'Your intro, then the original.', placements: ['before'], needsVideo: false },
  { id: 'after', label: 'After', hint: 'The original, then your closing.', placements: ['after'], needsVideo: false },
  { id: 'both', label: 'Before and after', hint: 'An intro and a closing around the original.', placements: ['before', 'after'], needsVideo: false },
  { id: 'alongside', label: 'Picture in picture', hint: 'You, in a small window, while the original plays.', placements: ['alongside'], needsVideo: true },
  { id: 'interactive', label: 'Pause and comment', hint: 'The original pauses where you choose, you comment, and it carries on.', placements: ['pause'], needsVideo: true },
]

/** The order pieces play in, which is also the order they are published in: before, moments in time, after. */
export function inPlaybackOrder<T extends { placement: Placement; atMs?: number }>(pieces: T[]): T[] {
  const pointed = pieces.filter((p) => p.placement === 'alongside' || p.placement === 'pause')
  return [
    ...pieces.filter((p) => p.placement === 'before'),
    ...pointed.map((p, i) => ({ p, i })).sort((a, b) => (a.p.atMs ?? 0) - (b.p.atMs ?? 0) || a.i - b.i).map((x) => x.p),
    ...pieces.filter((p) => p.placement === 'after'),
  ]
}
