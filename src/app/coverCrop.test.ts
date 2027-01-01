// v8.3 Thumbnail: the guidance sizes, the crop frame and the output size (pure parts of src/app/coverPicker.tsx).
import { describe, expect, it } from 'vitest'
import { COVER_SIZES, clockOf, coverGuide, coverOutputSize, cropFor, panCentre, ratioOf } from './coverCrop'
import { MEDIA_RATIO_MAX, MEDIA_RATIO_MIN } from './mediaFrame'

describe('the ideal sizes, as plain guidance', () => {
  it('lists portrait 1080 x 1350 (4:5), full portrait 1080 x 1920 (9:16), square 1080 x 1080 and landscape 1920 x 1080 (16:9)', () => {
    expect(COVER_SIZES.map((s) => `${s.label} ${s.ideal}`)).toEqual([
      'Portrait (4:5) 1080 x 1350',
      'Full portrait (9:16) 1080 x 1920',
      'Square (1:1) 1080 x 1080',
      'Landscape (16:9) 1920 x 1080',
    ])
  })
  it('names the nearest size for the video and what Discover shows of it (Home shows it whole)', () => {
    expect(MEDIA_RATIO_MIN).toBe(0.8)
    expect(MEDIA_RATIO_MAX).toBe(1.91)
    expect(coverGuide(720 / 1280)).toMatchObject({ shape: 'full-portrait', ideal: '1080 x 1920' })
    expect(coverGuide(720 / 1280).note).toMatch(/Home shows all of it\. Discover shows the middle/)
    expect(coverGuide(4 / 5)).toEqual({ shape: 'portrait', label: 'Portrait (4:5)', ideal: '1080 x 1350', note: null, tile: null })
    expect(coverGuide(3 / 4).shape).toBe('portrait')
    expect(coverGuide(1)).toMatchObject({ shape: 'square', ideal: '1080 x 1080', note: null })
    expect(coverGuide(1280 / 720)).toMatchObject({ shape: 'landscape', ideal: '1920 x 1080', note: null })
    expect(coverGuide(4 / 3).shape).toBe('landscape')
    // Wider than Discover's tile: the middle shows there.
    expect(coverGuide(2.4).note).toMatch(/^Discover shows the middle 16:9/)
    expect(coverGuide(Number.NaN).shape).toBe('landscape')
  })
})

describe('the crop frame matches the video', () => {
  it('a ratio from the size, or 4:3 when unusable', () => {
    expect(ratioOf(1280, 720)).toBeCloseTo(16 / 9)
    expect(ratioOf(0, 720)).toBeCloseTo(4 / 3)
    expect(ratioOf(null, undefined)).toBeCloseTo(4 / 3)
  })
  it('takes the largest rectangle of the video\'s shape from the photo, centred, and keeps it inside when moved or zoomed', () => {
    // A landscape photo, a portrait 9:16 cover: full height, centred.
    const c = cropFor(4000, 3000, 9 / 16)
    expect(c.height).toBe(3000)
    expect(c.width).toBeCloseTo(1687.5)
    expect(c.x).toBeCloseTo((4000 - 1687.5) / 2)
    expect(c.y).toBe(0)
    // A portrait photo, a landscape cover: full width.
    const l = cropFor(3000, 4000, 16 / 9)
    expect(l.width).toBe(3000)
    expect(l.height).toBeCloseTo(1687.5)
    // Zoom halves each side; never past 4x or below 1x.
    expect(cropFor(4000, 3000, 1, 2).width).toBe(1500)
    expect(cropFor(4000, 3000, 1, 10).width).toBe(750)
    expect(cropFor(4000, 3000, 1, 0.2).width).toBe(3000)
    // Moved past an edge: held inside the photo.
    expect(cropFor(4000, 3000, 1, 1, -500, 99999)).toMatchObject({ x: 0, y: 0 })
    expect(cropFor(4000, 3000, 1, 2, 99999, 99999)).toMatchObject({ x: 2500, y: 1500 })
  })
  it('a drag moves the picture with the finger', () => {
    const c = cropFor(2000, 2000, 1, 2)
    // The frame is 300 px wide and shows 1000 photo pixels: a 30 px drag right moves the centre 100 px left.
    expect(panCentre(c, 300, 30, 0)).toEqual({ cx: 900, cy: 1000 })
  })
  it('the cover comes out at the video\'s shape, its long edge 1280 (as the automatic poster), in even numbers', () => {
    expect(coverOutputSize(16 / 9)).toEqual({ width: 1280, height: 720 })
    expect(coverOutputSize(9 / 16)).toEqual({ width: 720, height: 1280 })
    expect(coverOutputSize(4 / 5)).toEqual({ width: 1024, height: 1280 })
    expect(coverOutputSize(1)).toEqual({ width: 1280, height: 1280 })
    // Within what the poster check takes: at most 1600 px a side and 2.56 megapixels.
    for (const r of [9 / 16, 4 / 5, 1, 16 / 9, 1.91]) {
      const o = coverOutputSize(r)
      expect(Math.max(o.width, o.height)).toBeLessThanOrEqual(1600)
      expect(o.width * o.height).toBeLessThanOrEqual(2_560_000)
    }
  })
  it('the scrubber reads m:ss', () => {
    expect(clockOf(0)).toBe('0:00')
    expect(clockOf(65.7)).toBe('1:05')
    expect(clockOf(299.9)).toBe('4:59')
    expect(clockOf(Number.NaN)).toBe('0:00')
  })
})

describe('the Thumbnail sheet\'s text is readable in both skins (WCAG AA 4.5:1)', async () => {
  const { readFileSync } = await import('node:fs')
  const { contrastRatio } = await import('./v8Colour')
  const css = readFileSync(new URL('./designV8.css', import.meta.url), 'utf8')
  const block = (start: string, from = 0) => css.slice(css.indexOf(start, from), css.indexOf('}', css.indexOf(start, from)))
  // The skin tokens: the light block that sets the surfaces (the first :root block holds the brand constants).
  const light = block(':root[data-design-v3] {', css.lastIndexOf(':root[data-design-v3] {', css.indexOf('--v8-surf:')))
  const dark = block(":root[data-design-v3][data-theme='dark'] {")
  const token = (b: string, name: string) => b.match(new RegExp(`--v8-${name}:\\s*(#[0-9a-fA-F]{6})`))![1]
  it.each([['light', light], ['dark', dark]])('%s', (_skin, b) => {
    // The guide box (on --v8-surf): its words, sizes and the highlighted size; the problem line and links (on the sheet).
    for (const fg of ['ink', 'ink2', 'link']) expect(contrastRatio(token(b, fg), token(b, 'surf'))).toBeGreaterThanOrEqual(4.5)
    for (const fg of ['ink', 'ink2', 'link', 'kick']) expect(contrastRatio(token(b, fg), token(b, 'sheet'))).toBeGreaterThanOrEqual(4.5)
    // The scrubber's labels and the Use button.
    expect(contrastRatio(token(b, 'primaryt'), token(b, 'primary'))).toBeGreaterThanOrEqual(4.5)
  })
  it('the "Choose a photo" button on the dark stage', () => {
    expect(contrastRatio('#101a36', '#ffffff')).toBeGreaterThanOrEqual(4.5)
  })
})

describe('v8.3 the Thumbnail picker marks what a post tile shows (tileShape.ts)', () => {
  it('marks the middle 4:5 of a 9:16 video, the middle 16:9 of a 4:3 one, and nothing when the tile shows it whole', () => {
    expect(coverGuide(9 / 16).tile).toBeCloseTo(4 / 5)
    expect(coverGuide(9 / 16).note).toMatch(/Discover shows the middle/)
    expect(coverGuide(4 / 3)).toMatchObject({ shape: 'landscape', note: expect.stringMatching(/Discover shows the middle 16:9/) })
    expect(coverGuide(4 / 3).tile).toBeCloseTo(16 / 9)
    expect(coverGuide(16 / 9).tile).toBeNull()
    expect(coverGuide(1920 / 1088).tile).toBeNull()
    expect(coverGuide(1).tile).toBeNull()
    expect(coverGuide(1.1)).toMatchObject({ shape: 'square', tile: 1 })
    expect(coverGuide(2.4).note).toMatch(/Discover shows the middle 16:9/)
  })
  it('uses the tiles\' thresholds: square from 0.9:1, landscape from 1.2:1', () => {
    expect(coverGuide(0.89).shape).toBe('portrait')
    expect(coverGuide(0.9).shape).toBe('square')
    expect(coverGuide(1.19).shape).toBe('square')
    expect(coverGuide(1.2).shape).toBe('landscape')
  })
})
