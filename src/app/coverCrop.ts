/**
 * v8.3 (founder, Dec 26): "Let's add the option to add a thumbnail to posts, especially video posts. Different posts
 * have different sizes and thumbnail size will differ, so we should give the ideal portrait and landscape sizes."
 *
 * A video's cover (its poster) is the picture people see before it plays: in Home's card, Discover's tiles, profile
 * grids and the player itself. It is stored in the video's existing poster slot (same bucket, same path, the same photo
 * checks as every poster and photo: a full decode under limits and a fresh encode of at most 800 px), so it always has
 * the video's own shape: the player shows the cover, then the video, in the same frame.
 *
 * What the feed does with that shape (src/app/v8/HomeCard.tsx frameRatio, src/app/mediaFrame.ts): Home holds a
 * picture post between 4:5 (portrait) and 1.91:1 (landscape), filling the frame from the centre; a taller video
 * (9:16) shows its middle 4:5 in Home and whole on the post page. Discover's tiles fill fixed boxes from the centre.
 * The sizes below are guidance only: whatever is chosen is cropped to the video's shape here and checked as a photo.
 */

import { TILE_LANDSCAPE_FROM, TILE_RATIO, TILE_SQUARE_FROM, shapeOf } from './v8/tileShape'

export type CoverShape = 'full-portrait' | 'portrait' | 'square' | 'landscape'

export type CoverGuide = {
  shape: CoverShape
  /** Plain words: "Full portrait (9:16)". */
  label: string
  /** The ideal size to make or choose: "1080 x 1920". */
  ideal: string
  /** What Home and Discover show of it, where that differs from the whole picture. */
  note: string | null
  /**
   * v8.3: the shape a post tile shows it in (Discover, an interest's Top and New, profiles, Trending: tileShape.ts), as
   * width / height, when that crops it noticeably; the picker marks that part. null when the tile shows it whole.
   */
  tile: number | null
}

/** The four sizes the app's frames use, for the member's reference. */
export const COVER_SIZES: ReadonlyArray<{ shape: CoverShape; label: string; ideal: string }> = [
  { shape: 'portrait', label: 'Portrait (4:5)', ideal: '1080 x 1350' },
  { shape: 'full-portrait', label: 'Full portrait (9:16)', ideal: '1080 x 1920' },
  { shape: 'square', label: 'Square (1:1)', ideal: '1080 x 1080' },
  { shape: 'landscape', label: 'Landscape (16:9)', ideal: '1920 x 1080' },
]

/** Width over height, or a calm 4:3 for an unusable size (as mediaFrameRatio does). */
export function ratioOf(width: number | null | undefined, height: number | null | undefined): number {
  if (!width || !height || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return 4 / 3
  return width / height
}

/** The guidance for a video of this shape: the nearest of the four sizes, and what Home and the tiles show of it. */
export function coverGuide(ratio: number): CoverGuide {
  const r = Number.isFinite(ratio) && ratio > 0 ? ratio : 4 / 3
  // The tile's own shape for this picture (the same thresholds as tileShape.ts), marked when it crops more than 6%.
  const t = TILE_RATIO[shapeOf(r, 1) ?? 'landscape']
  const tile = Math.abs(r / t - 1) > 0.06 ? t : null
  if (r < 0.7) {
    return { shape: 'full-portrait', label: 'Full portrait (9:16)', ideal: '1080 x 1920', note: 'Home and Discover show the middle 4:5 (1080 x 1350), so keep faces and words there.', tile }
  }
  if (r < TILE_SQUARE_FROM) return { shape: 'portrait', label: 'Portrait (4:5)', ideal: '1080 x 1350', note: tile ? 'Discover shows the middle 4:5, so keep faces and words there.' : null, tile }
  if (r < TILE_LANDSCAPE_FROM) return { shape: 'square', label: 'Square (1:1)', ideal: '1080 x 1080', note: tile ? 'Discover shows the middle square, so keep faces and words there.' : null, tile }
  return {
    shape: 'landscape',
    label: 'Landscape (16:9)',
    ideal: '1920 x 1080',
    note: r > 1.91 ? 'Home shows the middle 1.91:1 and Discover the middle 16:9, so keep faces and words there.' : tile ? 'Discover shows the middle 16:9, so keep faces and words there.' : null,
    tile,
  }
}

/** The cover's own size: the video's shape, its long edge 1280 (as the automatic poster), in even numbers. */
export function coverOutputSize(ratio: number): { width: number; height: number } {
  const r = Number.isFinite(ratio) && ratio > 0 ? ratio : 4 / 3
  const even = (n: number) => Math.max(64, Math.round(n / 2) * 2)
  return r >= 1 ? { width: 1280, height: even(1280 / r) } : { width: even(1280 * r), height: 1280 }
}

export type Crop = { x: number; y: number; width: number; height: number }

/**
 * The part of a picture (imgW x imgH) a cover of `ratio` takes: the largest such rectangle, made smaller by `zoom`
 * (1 to 4), centred on (cx, cy) in the picture's own pixels and kept inside it.
 */
export function cropFor(imgW: number, imgH: number, ratio: number, zoom = 1, cx = imgW / 2, cy = imgH / 2): Crop {
  const r = Number.isFinite(ratio) && ratio > 0 ? ratio : 4 / 3
  const z = Math.min(4, Math.max(1, Number.isFinite(zoom) ? zoom : 1))
  let width = imgW
  let height = imgW / r
  if (height > imgH) {
    height = imgH
    width = imgH * r
  }
  width /= z
  height /= z
  const x = Math.min(imgW - width, Math.max(0, cx - width / 2))
  const y = Math.min(imgH - height, Math.max(0, cy - height / 2))
  return { x, y, width, height }
}

/** Moves a crop's centre by a drag of (dx, dy) screen pixels over a frame `frameW` wide: the picture follows the finger. */
export function panCentre(crop: Crop, frameW: number, dx: number, dy: number): { cx: number; cy: number } {
  const scale = crop.width / Math.max(1, frameW)
  return { cx: crop.x + crop.width / 2 - dx * scale, cy: crop.y + crop.height / 2 - dy * scale }
}

/** Seconds as m:ss for the scrubber's label. */
export function clockOf(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** What the poster check accepts: a JPEG of at most 1.5 MB (post-media image.ts MAX_INPUT_BYTES). */
export const COVER_MAX_BYTES = 1_500_000
/** Pictures that can be chosen as a cover (decoded by the browser; HEIC is not, everywhere). */
export const COVER_ACCEPT = 'image/jpeg,image/png,image/webp'
