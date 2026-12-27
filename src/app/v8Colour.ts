import { useEffect, useState } from 'react'
import { registerSessionCache } from './sessionCaches'

/**
 * v8 redesign (design_v3, founder-approved "v8" prototype, Dec 25, 2026): the colour behind a post, a Clique tile or a
 * card.
 *
 * - Light skin ("C, light but loud", the default): a fixed palette that rotates through the feed (V8_LIGHT_BLOCKS).
 * - Dark skin ("B, full colour"): a saturated field sampled from the item's own picture and tuned for AA text, ported
 *   from the prototype's build step (ui-proto-v8/build/cand.py and data.py field_b):
 *     1. up to four candidate colours: the picture downscaled to 90 x 60, quantised to 24 colours; colours under 1.2% of
 *        the picture, greyish (saturation < 0.14), near black (L < 0.12) or near white (L > 0.9) are skipped; the rest
 *        are ranked by sqrt(share) x saturation^1.3 (halved outside 0.2 < L < 0.8) and kept only 35 degrees of hue apart;
 *     2. each candidate's saturation is pushed into 0.72 to 0.86;
 *     3. it is darkened until white text reaches 4.6:1, or, for orange and yellow hues (22 to 75 degrees), lightened
 *        until navy text reaches 5.6:1;
 *     4. neighbours never repeat a hue: pickDistinct takes the next candidate when the first is within 50 degrees of
 *        the previous item's.
 *   Sampling runs in the browser on an offscreen canvas, in an idle callback, cached in memory and sessionStorage by
 *   media id. A picture that cannot be read (CORS-tainted canvas, a failed load), or one with no usable colour (grey or
 *   very dark), keeps the fixed palette colour (V8_DARK_BLOCKS). Rendering never waits: an item starts with its palette
 *   colour and swaps when the sample is in (V8ColourBlock fades the change).
 *
 * Only the look: no data, call or reward depends on it. Nothing here is used while design_v3 is off.
 */

export type V8Skin = 'light' | 'dark'

/** A block colour and the colours that sit on it. Every text pair is AA (designV8.test.tsx, v8Colour.test.ts). */
export type V8Field = {
  /** The block colour. */
  field: string
  /** Text on it: white or navy. */
  text: string
  /** The strip under a card (reactions), a step darker (white text) or lighter (navy text). */
  strip: string
  /** The counts pill and chips on the block (solid, so its contrast is known). */
  pill: string
  /** Hue in degrees, for neighbour de-duplication. */
  hue: number
  /** Where it came from. */
  source: 'palette' | 'sampled'
}

export const V8_WHITE = '#FFFFFF'
export const V8_INK = '#101A36'

// ---------------------------------------------------------------------------
// Pure colour helpers.

export type Rgb = readonly [number, number, number]

export function hexToRgb(hex: string): Rgb {
  const h = hex.replace('#', '')
  if (!/^[0-9a-f]{6}$/i.test(h)) throw new Error(`not a colour: ${hex}`)
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}

/** Rounds half to even, as Python's round() (so mixes match the prototype to the digit). */
export function roundHalfEven(x: number): number {
  const r = Math.round(x)
  return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r
}

export function rgbToHex(rgb: readonly number[]): string {
  return `#${rgb
    .slice(0, 3)
    .map((c) =>
      Math.max(0, Math.min(255, roundHalfEven(c)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')
    .toUpperCase()}`
}

/** WCAG 2 relative luminance. */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG 2 contrast ratio, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** a mixed toward b by t (0 is a, 1 is b), as the prototype's mix(). */
export function mixHex(a: string, b: string, t: number): string {
  const A = hexToRgb(a)
  const B = hexToRgb(b)
  return rgbToHex([0, 1, 2].map((i) => A[i] + (B[i] - A[i]) * t))
}

/** Hue (0 to 1), lightness, saturation, as Python's colorsys.rgb_to_hls. */
export function rgbToHls([r8, g8, b8]: Rgb): [number, number, number] {
  const r = r8 / 255
  const g = g8 / 255
  const b = b8 / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, l, 0]
  const d = max - min
  const s = l <= 0.5 ? d / (max + min) : d / (2 - max - min)
  const rc = (max - r) / d
  const gc = (max - g) / d
  const bc = (max - b) / d
  let h = r === max ? bc - gc : g === max ? 2 + rc - bc : 4 + gc - rc
  h = (((h / 6) % 1) + 1) % 1
  return [h, l, s]
}

/** As Python's colorsys.hls_to_rgb, in 0 to 255. */
export function hlsToRgb(h: number, l: number, s: number): [number, number, number] {
  if (s === 0) return [l * 255, l * 255, l * 255]
  const m2 = l <= 0.5 ? l * (1 + s) : l + s - l * s
  const m1 = 2 * l - m2
  const v = (hue: number) => {
    const x = ((hue % 1) + 1) % 1
    if (x < 1 / 6) return m1 + (m2 - m1) * x * 6
    if (x < 0.5) return m2
    if (x < 2 / 3) return m1 + (m2 - m1) * (2 / 3 - x) * 6
    return m1
  }
  return [v(h + 1 / 3) * 255, v(h) * 255, v(h - 1 / 3) * 255]
}

export function hexToHls(hex: string): [number, number, number] {
  return rgbToHls(hexToRgb(hex))
}

export function hlsToHex(h: number, l: number, s: number): string {
  return rgbToHex(hlsToRgb(h, l, s))
}

/** The shortest distance between two hues, in degrees. */
export function hueGap(a: number, b: number): number {
  const d = Math.abs(a - b) % 360
  return Math.min(d, 360 - d)
}

// ---------------------------------------------------------------------------
// The field: a candidate colour tuned for text (prototype data.py field_b and one()).

export const V8_SAT_MIN = 0.72
export const V8_SAT_MAX = 0.86
/** White text on a sampled field: 4.6:1 (a margin over AA's 4.5). */
export const V8_WHITE_TARGET = 4.6
/** Navy text on an orange or yellow field: 5.6:1. */
export const V8_INK_TARGET = 5.6

/** Whether a hue (degrees) is orange or yellow, which keeps its colour only with navy text on a lighter field. */
export function isWarmHue(deg: number): boolean {
  return deg >= 22 && deg <= 75
}

/** Turns any colour into an AA field: saturated, then darkened for white text or, if warm, lightened for navy. */
export function fieldFromColour(hex: string): V8Field {
  const [h, , s0] = hexToHls(hex)
  const s = Math.min(V8_SAT_MAX, Math.max(s0, V8_SAT_MIN))
  let lw = 0.56
  while (contrastRatio(hlsToHex(h, lw, s), V8_WHITE) < V8_WHITE_TARGET && lw > 0) lw -= 0.005
  let field: string
  let text: string
  let strip: string
  let pill: string
  if (!isWarmHue(h * 360)) {
    field = hlsToHex(h, Math.max(0, lw), s)
    text = V8_WHITE
    strip = mixHex(field, '#000000', 0.2)
    pill = mixHex(field, '#000000', 0.22)
  } else {
    let li = 0.5
    while (contrastRatio(hlsToHex(h, li, s), V8_INK) < V8_INK_TARGET && li < 1) li += 0.005
    field = hlsToHex(h, Math.min(1, li), s)
    text = V8_INK
    strip = mixHex(field, V8_WHITE, 0.36)
    pill = mixHex(field, V8_WHITE, 0.4)
  }
  const hue = Math.round(hexToHls(field)[0] * 360)
  return { field, text, strip, pill, hue, source: 'sampled' }
}

// ---------------------------------------------------------------------------
// The fixed palettes.

/** Light skin: the five loud blocks, in the feed's rotation (prototype app.js LOUD). */
export const V8_LIGHT_BLOCKS: readonly V8Field[] = [
  { field: '#2447A6', text: V8_WHITE, strip: '#1E3A88', pill: '#1D3985', hue: 224, source: 'palette' },
  { field: '#FF6B4A', text: V8_INK, strip: '#FFA997', pill: '#FFAE9B', hue: 11, source: 'palette' },
  { field: '#FFC233', text: V8_INK, strip: '#FFDC8C', pill: '#FFDD8F', hue: 42, source: 'palette' },
  { field: '#A8D9CF', text: V8_INK, strip: '#CDE9E3', pill: '#D4ECE7', hue: 168, source: 'palette' },
  { field: '#6D5BD0', text: V8_WHITE, strip: '#594BAB', pill: '#5749A6', hue: 249, source: 'palette' },
]

/** Dark skin: the fixed fields used until (or instead of) a sample, each AA with white (prototype contrast8.py). */
export const V8_DARK_BLOCKS: readonly V8Field[] = [
  { field: '#2160C0', text: V8_WHITE, strip: '#1A4D9A', pill: '#1A4B96', hue: 216, source: 'palette' },
  { field: '#D34022', text: V8_WHITE, strip: '#A9331B', pill: '#A5321B', hue: 10, source: 'palette' },
  { field: '#15845A', text: V8_WHITE, strip: '#116A48', pill: '#106746', hue: 157, source: 'palette' },
  { field: '#6D4ACB', text: V8_WHITE, strip: '#573BA2', pill: '#553A9E', hue: 256, source: 'palette' },
  { field: '#B0481C', text: V8_WHITE, strip: '#8D3A16', pill: '#893816', hue: 18, source: 'palette' },
  { field: '#2373D9', text: V8_WHITE, strip: '#1C5CAE', pill: '#1B5AA9', hue: 214, source: 'palette' },
]

/** The palette colour for the item at `index` in a list (wraps, negative-safe). */
export function paletteField(index: number, skin: V8Skin): V8Field {
  const list = skin === 'light' ? V8_LIGHT_BLOCKS : V8_DARK_BLOCKS
  const i = Number.isFinite(index) ? Math.trunc(index) : 0
  return list[((i % list.length) + list.length) % list.length]
}

/** Light skin: the Clique tile and capsule rings cycle seafoam, saffron, coral (navy text on each). */
export const V8_LIGHT_RINGS: readonly string[] = ['#A8D9CF', '#FFC233', '#FF6B4A']

/**
 * The ring colour (and its badge text) for the item at `index`. Light: the cycle above. Dark: the item's own field
 * (pass useV8Field's result), so the ring matches its sampled colour.
 */
export function ringFor(index: number, skin: V8Skin, field?: V8Field): { ring: string; text: string } {
  if (skin === 'dark') {
    const f = field ?? paletteField(index, 'dark')
    return { ring: f.field, text: f.text }
  }
  const i = Number.isFinite(index) ? Math.trunc(index) : 0
  return { ring: V8_LIGHT_RINGS[((i % 3) + 3) % 3], text: V8_INK }
}

/**
 * Neighbour de-duplication (prototype pickB): the first field, unless its hue is within `gap` degrees of the previous
 * item's, in which case the first candidate far enough away (or the first, if none is).
 */
export function pickDistinct(fields: readonly V8Field[], previousHue: number | null | undefined, gap = 50): V8Field | null {
  if (!fields.length) return null
  if (previousHue === null || previousHue === undefined || hueGap(fields[0].hue, previousHue) >= gap) return fields[0]
  return fields.find((f) => hueGap(f.hue, previousHue) >= gap) ?? fields[0]
}

// ---------------------------------------------------------------------------
// Candidates from pixels (prototype cand.py).

export const V8_SAMPLE_W = 90
export const V8_SAMPLE_H = 60

export type V8Candidate = { colour: string; hue: number; weight: number }

type Cluster = { r: number; g: number; b: number; n: number }

/**
 * Quantises RGBA pixels to at most `colours` clusters: a 512-bin histogram (3 bits a channel), its bins merged greedily,
 * largest first, into the nearest cluster within reach (a stand-in for PIL's quantize; tested against the prototype).
 */
export function quantise(rgba: ArrayLike<number>, colours = 24): Array<{ colour: Rgb; count: number }> {
  const bins = new Map<number, Cluster>()
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue
    const r = rgba[i]
    const g = rgba[i + 1]
    const b = rgba[i + 2]
    const k = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5)
    const c = bins.get(k)
    if (c) {
      c.r += r
      c.g += g
      c.b += b
      c.n++
    } else bins.set(k, { r, g, b, n: 1 })
  }
  const sorted = [...bins.values()].sort((a, b) => b.n - a.n)
  const clusters: Cluster[] = []
  const REACH = 40 * 40
  for (const bin of sorted) {
    const mean: Rgb = [bin.r / bin.n, bin.g / bin.n, bin.b / bin.n]
    let best = -1
    let bestD = Infinity
    for (let j = 0; j < clusters.length; j++) {
      const c = clusters[j]
      const d = (c.r / c.n - mean[0]) ** 2 + (c.g / c.n - mean[1]) ** 2 + (c.b / c.n - mean[2]) ** 2
      if (d < bestD) {
        bestD = d
        best = j
      }
    }
    if (best >= 0 && (bestD <= REACH || clusters.length >= colours)) {
      const c = clusters[best]
      c.r += bin.r
      c.g += bin.g
      c.b += bin.b
      c.n += bin.n
    } else clusters.push({ ...bin })
  }
  return clusters.map((c) => ({ colour: [c.r / c.n, c.g / c.n, c.b / c.n] as Rgb, count: c.n }))
}

/** Up to `n` candidate colours, strongest first, at least 35 degrees of hue apart. Empty for grey or dark pictures. */
export function pickCandidates(rgba: ArrayLike<number>, n = 4): V8Candidate[] {
  const q = quantise(rgba)
  const total = q.reduce((t, c) => t + c.count, 0)
  if (!total) return []
  const cs: V8Candidate[] = []
  for (const { colour, count } of q) {
    const hex = rgbToHex(colour)
    const [h, l, s] = hexToHls(hex)
    const share = count / total
    if (share < 0.012 || s < 0.14 || l < 0.12 || l > 0.9) continue
    cs.push({ colour: hex, hue: h * 360, weight: Math.sqrt(share) * s ** 1.3 * (l > 0.2 && l < 0.8 ? 1 : 0.5) })
  }
  cs.sort((a, b) => b.weight - a.weight)
  const out: V8Candidate[] = []
  for (const c of cs) if (out.every((o) => hueGap(c.hue, o.hue) > 35)) out.push(c)
  return out.slice(0, n)
}

/** The fields for a picture's pixels: up to four, strongest first; empty when the picture has no usable colour. */
export function fieldsFromPixels(rgba: ArrayLike<number>, n = 4): V8Field[] {
  return pickCandidates(rgba, n).map((c) => fieldFromColour(c.colour))
}

// ---------------------------------------------------------------------------
// In the browser: load, sample, cache.

const STORE_PREFIX = 'splitpost.v8field.'
/** Sampled fields by media id ([] means "no usable colour": the palette). Failures (null) stay in memory only. */
const memory = new Map<string, V8Field[] | null>()
const inflight = new Map<string, Promise<V8Field[] | null>>()

function isField(v: unknown): v is V8Field {
  const f = v as V8Field
  return !!f && typeof f.field === 'string' && /^#[0-9A-F]{6}$/i.test(f.field) && (f.text === V8_WHITE || f.text === V8_INK) && typeof f.hue === 'number'
}

/** What is known for a media id without sampling: the fields, [] (no colour), null (failed), or undefined (unknown). */
export function cachedFields(id: string): V8Field[] | null | undefined {
  if (memory.has(id)) return memory.get(id)
  try {
    const raw = window.sessionStorage.getItem(STORE_PREFIX + id)
    if (raw) {
      const v: unknown = JSON.parse(raw)
      if (Array.isArray(v) && v.every(isField)) {
        const fields = v.map((f) => ({ ...f, source: 'sampled' as const }))
        memory.set(id, fields)
        return fields
      }
    }
  } catch {
    // No storage (private browsing) or a damaged entry: sample again.
  }
  return undefined
}

function remember(id: string, fields: V8Field[] | null) {
  memory.set(id, fields)
  if (fields === null) return
  try {
    window.sessionStorage.setItem(STORE_PREFIX + id, JSON.stringify(fields))
  } catch {
    // Storage full or unavailable: memory only.
  }
}

/** Runs `fn` when the browser is idle (or soon, where idle callbacks are missing). */
export function whenIdle(fn: () => void): () => void {
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (h: number) => void }
  if (typeof w.requestIdleCallback === 'function') {
    const h = w.requestIdleCallback(fn, { timeout: 2000 })
    return () => w.cancelIdleCallback?.(h)
  }
  const t = window.setTimeout(fn, 1)
  return () => window.clearTimeout(t)
}

/** Loads a picture for reading (CORS anonymous) and returns its downscaled pixels, or null if it cannot be read. */
export function readPixels(src: string): Promise<Uint8ClampedArray | null> {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined') return resolve(null)
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    img.onload = () => {
      try {
        const w = V8_SAMPLE_W
        const h = V8_SAMPLE_H
        const canvas: OffscreenCanvas | HTMLCanvasElement = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h })
        const ctx = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
        if (!ctx) return resolve(null)
        ctx.drawImage(img, 0, 0, w, h)
        // Throws SecurityError on a CORS-tainted canvas.
        resolve(ctx.getImageData(0, 0, w, h).data)
      } catch {
        resolve(null)
      }
    }
    img.onerror = () => resolve(null)
    img.src = src
  })
}

/** For tests: replace how pixels are read, and forget every cached sample. */
let pixelReader: (src: string) => Promise<ArrayLike<number> | null> = readPixels
export function setPixelReaderForTests(reader: ((src: string) => Promise<ArrayLike<number> | null>) | null): void {
  pixelReader = reader ?? readPixels
}
export function resetV8ColourForTests(): void {
  memory.clear()
  inflight.clear()
  decided.clear()
  try {
    for (let i = window.sessionStorage.length - 1; i >= 0; i--) {
      const k = window.sessionStorage.key(i)
      if (k?.startsWith(STORE_PREFIX) || k?.startsWith(DECIDED_PREFIX)) window.sessionStorage.removeItem(k)
    }
  } catch {
    // Nothing stored.
  }
}

/**
 * The sampled fields for a picture (for a video, pass its poster), by media id: from the cache, or sampled once in an
 * idle callback. Resolves to [] for a picture with no usable colour and null when it could not be read; in both cases
 * the caller keeps the palette colour. Never rejects.
 */
export function sampleFields(id: string, src: string | null | undefined): Promise<V8Field[] | null> {
  const known = cachedFields(id)
  if (known !== undefined) return Promise.resolve(known)
  if (!src) return Promise.resolve(null)
  const running = inflight.get(id)
  if (running) return running
  const p = new Promise<V8Field[] | null>((resolve) => {
    whenIdle(() => {
      pixelReader(src)
        .then((px) => (px ? fieldsFromPixels(px) : null))
        .catch(() => null)
        .then((fields) => {
          remember(id, fields)
          inflight.delete(id)
          resolve(fields)
        })
    })
  })
  inflight.set(id, p)
  return p
}

/**
 * The sampled fields for a picture by media id: undefined while unknown (sampling), [] for no usable colour, null when
 * it could not be read. Nothing is sampled without an id and a source.
 */
export function useSampledFields(id: string | null | undefined, src: string | null | undefined): V8Field[] | null | undefined {
  const on = !!id && !!src
  const [state, setState] = useState<{ id: string; fields: V8Field[] | null } | null>(() => {
    if (!on || !id) return null
    const known = cachedFields(id)
    return known === undefined ? null : { id, fields: known }
  })
  useEffect(() => {
    if (!on || !id) return
    let live = true
    void sampleFields(id, src).then((f) => {
      if (live) setState({ id, fields: f })
    })
    return () => {
      live = false
    }
  }, [on, id, src])
  if (!on || !id) return undefined
  if (state && state.id === id) return state.fields
  return cachedFields(id)
}

/**
 * The field for one item. Light skin: the rotating palette colour, never sampled. Dark skin: the palette colour first
 * (or the cached sample at once), then the sampled field once it is in. `avoidHue` is the previous item's hue, so
 * neighbours differ. Pass the poster for a video, and nothing at all for a text post (it keeps the palette colour).
 */
export function useV8Field({ id, src, index, skin, avoidHue }: { id: string | null | undefined; src?: string | null; index: number; skin: V8Skin; avoidHue?: number | null }): V8Field {
  const fallback = paletteField(index, skin)
  const sample = skin === 'dark' && !!id && !!src
  const fields = useSampledFields(sample ? id : null, sample ? src : null)
  if (!sample || !fields?.length) return fallback
  return pickDistinct(fields, avoidHue) ?? fallback
}

// ---------------------------------------------------------------------------
// One post, one colour (founder, Dec 27 2026: "colors change from home to clicking on the post").
//
// Every surface that shows a post (the Home card, the post or reaction page, the Trending card, the Discover tile)
// used to work out its colour on its own: its own palette slot (the card's place in its list), its own neighbour to
// avoid, and on the post page a video was never sampled at all. So one post could be blue on Home, orange on its page
// and green in Trending. Now the first surface to settle a post's colour records it, by post id (and skin, for a
// palette colour), and every surface reads that record first. Only the first showing may avoid its neighbour's hue.

const DECIDED_PREFIX = 'splitpost.v8post.'
const decided = new Map<string, V8Field>()

/** A stable palette slot for a post, from its id. */
export function postSlot(postId: string): number {
  let h = 0
  for (let i = 0; i < postId.length; i++) h = (h * 31 + postId.charCodeAt(i)) | 0
  return Math.abs(h)
}

/** The colour already settled for a post in this skin, if any. */
export function decidedPostField(postId: string, skin: V8Skin): V8Field | undefined {
  const k = `${postId}|${skin}`
  const hit = decided.get(k)
  if (hit) return hit
  try {
    const raw = window.sessionStorage.getItem(DECIDED_PREFIX + k)
    if (raw) {
      const v: unknown = JSON.parse(raw)
      if (isField(v) && typeof (v as V8Field).strip === 'string' && typeof (v as V8Field).pill === 'string') {
        decided.set(k, v)
        return v
      }
    }
  } catch {
    // No storage, or a damaged entry: settle it again.
  }
  return undefined
}

/** Forgets every settled post colour (on sign-out, with the other account caches). */
function forgetPostFields() {
  decided.clear()
  try {
    for (let i = window.sessionStorage.length - 1; i >= 0; i--) {
      const k = window.sessionStorage.key(i)
      if (k?.startsWith(DECIDED_PREFIX)) window.sessionStorage.removeItem(k)
    }
  } catch {
    // Nothing stored.
  }
}
registerSessionCache(forgetPostFields)

function decidePostField(postId: string, skin: V8Skin, field: V8Field) {
  const k = `${postId}|${skin}`
  if (decided.has(k)) return
  decided.set(k, field)
  try {
    window.sessionStorage.setItem(DECIDED_PREFIX + k, JSON.stringify(field))
  } catch {
    // Memory only.
  }
}

/**
 * A post's colour, the same wherever it shows. `skin` is the skin it is coloured in ('dark' for a picture, which is
 * sampled in both skins). `sampleId` names the picture's sample (`post:<id>`; null for a words post), and `src` is the
 * picture to sample: undefined while it is still coming (the colour is not settled yet), null when there is none to
 * sample (a video without a poster: its palette colour is settled). Until settled the post shows its palette colour for
 * this place; once settled, by whichever surface is first, that colour is kept for the post everywhere.
 */
export function usePostField({
  postId,
  sampleId,
  src,
  index,
  skin,
  avoidHue,
}: {
  postId: string
  sampleId: string | null
  src: string | null | undefined
  index: number
  skin: V8Skin
  avoidHue?: number | null
}): V8Field {
  const sampling = skin === 'dark' && !!sampleId && !!src
  const fields = useSampledFields(sampling ? sampleId : null, sampling ? src : null)
  const known = decidedPostField(postId, skin)
  if (known) return known
  // A picture's palette colour (while its sample is coming, or when it has none to sample: a video without a poster)
  // comes from the post itself, not its place, so it is the same on every surface and in every visit. A words post
  // keeps the list's rotation (its place) until its colour is settled.
  const fallback = paletteField(sampleId ? postSlot(postId) : index, skin)
  const settled = sampling ? fields !== undefined : !(skin === 'dark' && !!sampleId && src === undefined)
  const field = sampling && fields?.length ? (pickDistinct(fields, avoidHue) ?? fallback) : fallback
  if (settled) decidePostField(postId, skin, field)
  return field
}
