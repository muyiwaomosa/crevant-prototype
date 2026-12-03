// The typed input bundle (B2): text segments in use; the transcript and media
// slots exist, are always null and are switched off.
import { describe, expect, it } from 'vitest'
import { INPUT_SLOTS, assertSlotsOff, buildInput, inputText, type ClassifyInput } from './input.ts'

describe('the input bundle', () => {
  it('a text post is one body segment', () => {
    expect(buildInput({ input: 'Budget tips', content_type: 'text' })).toEqual({ segments: [{ kind: 'body', text: 'Budget tips' }], transcript: null, media: null })
  })
  it('a video without segments from the claim is its caption', () => {
    expect(buildInput({ input: 'Our first dance', content_type: 'video_caption' }).segments).toEqual([{ kind: 'video_caption', text: 'Our first dance' }])
  })
  it('segments from the claim are kept when they join to the hashed input, in order', () => {
    const b = buildInput({ input: 'Trip day\nA beach', content_type: 'photo_caption', segments: [{ kind: 'body', text: 'Trip day' }, { kind: 'photo_description', text: 'A beach' }] })
    expect(b.segments.map((s) => s.kind)).toEqual(['body', 'photo_description'])
    expect(inputText(b)).toBe('Trip day\nA beach')
  })
  it('unknown kinds, blank segments or a mismatch fall back to the whole input', () => {
    for (const segments of [[{ kind: 'transcript', text: 'Trip day\nA beach' }], [{ kind: 'body', text: 'Trip day' }], 'nope', [null]])
      expect(buildInput({ input: 'Trip day\nA beach', content_type: 'photo_caption', segments }).segments).toEqual([{ kind: 'body', text: 'Trip day\nA beach' }])
  })
  it('no words: no segments', () => {
    expect(buildInput({ input: '  ', content_type: 'photo_caption' }).segments).toEqual([])
  })
  it('the slots are off, the bundle is frozen, and a slot in use is refused', () => {
    expect(INPUT_SLOTS).toEqual({ transcript: false, media: false })
    expect(Object.isFrozen(INPUT_SLOTS)).toBe(true)
    const b = buildInput({ input: 'Budget tips', content_type: 'text' })
    expect(Object.isFrozen(b)).toBe(true)
    expect(() => assertSlotsOff(b)).not.toThrow()
    expect(() => assertSlotsOff({ ...b, transcript: { kind: 'transcript', text: 't', origin: 'creator' } } as ClassifyInput)).toThrow('input_slot_off:transcript')
    expect(() => assertSlotsOff({ ...b, media: [] } as ClassifyInput)).toThrow('input_slot_off:media')
  })
})
