// classify-posts: the typed input bundle (SP-MVP-EXT-001 B2, founder
// direction Dec 3 section 4 "Short content and media").
//
// What a provider may receive about one post, as typed parts:
//   segments    the post's own words: the body (or, for a video, the video
//               caption, which is the body), then a photo description. These
//               are the ONLY parts in use.
//   transcript  an optional slot for a future spoken-word transcript. UNUSED
//               and SWITCHED OFF: always null; nothing produces one.
//   media       an optional slot for future image or video frame descriptors.
//               UNUSED and SWITCHED OFF: always null; no media is fetched,
//               decoded, sent or processed, and no paid service is involved.
// Turning a slot on needs a reviewed change to INPUT_SLOTS here AND a
// migration (intel.settings.input_slots is held to all-false by a check
// constraint in 20270109000000), after the founder assesses cost, privacy,
// accuracy and MVP value. Labels supported only by media would never count as
// explicit evidence for sensitive ids (validator rule, to be added with the slot).
//
// No member id, profile, focus area, interest, message or comment has a field here.
import type { ContentType } from './validator.ts'

export type SegmentKind = 'body' | 'photo_description' | 'video_caption'
export const SEGMENT_KINDS: readonly SegmentKind[] = ['body', 'photo_description', 'video_caption']

export interface TextSegment { readonly kind: SegmentKind; readonly text: string }
/** Reserved: a future transcript of a video's speech. */
export interface TranscriptSlot { readonly kind: 'transcript'; readonly text: string; readonly origin: 'creator' | 'automatic' }
/** Reserved: a future reference to an image or video frame (never the bytes). */
export interface MediaDescriptor { readonly kind: 'image' | 'video_frame'; readonly ref: string }

export interface ClassifyInput {
  readonly segments: readonly TextSegment[]
  /** Always null while INPUT_SLOTS.transcript is false. */
  readonly transcript: TranscriptSlot | null
  /** Always null while INPUT_SLOTS.media is false. */
  readonly media: readonly MediaDescriptor[] | null
}

/** The slot switches: both off. A reviewed change, never configuration. */
export const INPUT_SLOTS = Object.freeze({ transcript: false, media: false } as const)

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** The words a provider sees, in order (the same text the database hashes: intel.classifier_input). */
export function inputText(input: ClassifyInput): string {
  return input.segments.map((s) => s.text).join('\n')
}

/**
 * Builds the bundle for a claimed job. `segments` come from the database's
 * claim (20270109000000); they are used only when they join to exactly the
 * hashed input, else the whole input is one segment of the content type's
 * kind. Anything else the job carries (and any transcript or media a caller
 * tries to pass) is dropped while the slots are off.
 */
export function buildInput(job: { input: string; content_type: ContentType; segments?: unknown }): ClassifyInput {
  const fallbackKind: SegmentKind = job.content_type === 'video_caption' ? 'video_caption' : 'body'
  let segments: TextSegment[] = []
  if (Array.isArray(job.segments)) {
    segments = job.segments.flatMap((s) => (isObj(s) && typeof s.text === 'string' && s.text.trim() !== ''
      && SEGMENT_KINDS.includes(s.kind as SegmentKind) ? [{ kind: s.kind as SegmentKind, text: s.text }] : []))
    if (segments.map((s) => s.text).join('\n') !== job.input) segments = []
  }
  if (segments.length === 0 && job.input.trim() !== '') segments = [{ kind: fallbackKind, text: job.input }]
  return Object.freeze({ segments: Object.freeze(segments), transcript: null, media: null })
}

/** A provider calls this before sending: refuses any slot that is switched off. */
export function assertSlotsOff(input: ClassifyInput): void {
  if (input.transcript !== null && !INPUT_SLOTS.transcript) throw new Error('input_slot_off:transcript')
  if (input.media !== null && !INPUT_SLOTS.media) throw new Error('input_slot_off:media')
}
