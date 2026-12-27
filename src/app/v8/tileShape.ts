// v8.3 (founder, Dec 26: "for landscape videos, the size needs to be reflected in other parts of the app"): a post tile's
// picture takes the shape of the post's own photo or video, so a landscape video shows as landscape everywhere.
//
// The shape comes from the width and height stored with the post (media_uploads, verified by the server when the photo
// or video was posted; see api.ts mediaFromRow), never from the picture itself, so a tile knows its height before the
// picture loads and nothing jumps.
//
// Three shapes, the same everywhere a post shows as a tile (Discover's grids, an interest's Top and New, the profile
// grids, Home's Trending) and the same as the Thumbnail picker's guidance (coverCrop.ts):
//   portrait  (narrower than 0.9:1)  4:5    a 9:16 video shows its middle 4:5, as on the Home card
//   square    (0.9:1 to 1.2:1)       1:1
//   landscape (1.2:1 and wider)      16:9   in Discover's grids (V8Grid), across both columns at the grid's full width
//                                           (founder, Dec 26: "a landscape video should show in that size and fill the
//                                           screen, while portrait can take up 2 spaces"); the columns start again below it
// A words post (no picture) keeps the grid's tall and short rhythm.
//
// v8.3 fallback: an older or partial record has no width and height. Its tile then learns the shape from the picture
// once it loads (the photo's or poster's natural size, or the video frame's size; useLearnedShapes below), and the grid
// places it again in that shape. No read is made for it: the picture is the one the tile shows anyway.
import { useCallback, useState } from 'react'
import type { Post } from '../api'

export type TileShape = 'portrait' | 'square' | 'landscape'

/** The picture's ratio (width / height) for each shape. */
export const TILE_RATIO: Record<TileShape, number> = { portrait: 4 / 5, square: 1, landscape: 16 / 9 }
/** Where one shape ends and the next begins (width / height). */
export const TILE_SQUARE_FROM = 0.9
export const TILE_LANDSCAPE_FROM = 1.2

/** The shape of a picture of this width and height; null when either is unknown (an older or partial record). */
export function shapeOf(width: number | null | undefined, height: number | null | undefined): TileShape | null {
  if (!width || !height || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null
  const r = width / height
  return r >= TILE_LANDSCAPE_FROM ? 'landscape' : r >= TILE_SQUARE_FROM ? 'square' : 'portrait'
}

/** A post's tile shape: its photo's or video's own; null for a words post or a picture of unknown size. */
export function tileShape(post: Pick<Post, 'media'>): TileShape | null {
  const m = post.media
  return m ? shapeOf(m.width, m.height) : null
}

/** The picture's height (px) in a tile this wide. */
export function tileMediaHeight(shape: TileShape, width: number): number {
  return Math.round(width / TILE_RATIO[shape])
}

/** CSS aspect-ratio for a shape ("4 / 5", "1 / 1", "16 / 9"). */
export const TILE_ASPECT: Record<TileShape, string> = { portrait: '4 / 5', square: '1 / 1', landscape: '16 / 9' }

/**
 * Shapes learned from loaded pictures, by post, for tiles whose record has no width and height. `shapeFor` gives the
 * stored shape first, else the learned one; `learn` takes a loaded picture's natural size (ignored when unknown).
 */
export function useLearnedShapes(): { shapeFor: (post: Pick<Post, 'id' | 'media'>) => TileShape | null; learn: (id: string, width: number, height: number) => void } {
  const [learned, setLearned] = useState<Record<string, TileShape>>({})
  const learn = useCallback((id: string, width: number, height: number) => {
    const shape = shapeOf(width, height)
    if (shape) setLearned((l) => (l[id] === shape ? l : { ...l, [id]: shape }))
  }, [])
  const shapeFor = (post: Pick<Post, 'id' | 'media'>) => tileShape(post) ?? learned[post.id] ?? null
  return { shapeFor, learn }
}

/**
 * The shape of a picture post's media frame on the Home card, and on its post page (the same framing, so opening a post
 * never crops or zooms the picture): a portrait is shown square (cropped from the centre), or 4:5 in the immersive card. */
export function frameRatio(media: Post['media'], dark: boolean): number {
  const w = media?.width ?? 0
  const h = media?.height ?? 0
  const r = w > 0 && h > 0 ? w / h : 4 / 3
  return Math.min(1.91, Math.max(dark ? 0.8 : 1, r))
}
