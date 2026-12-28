// SP-PRODUCT-007 (Porcelain amendment, media consistency): one frame for every photo and video in a feed card.
// Both fill the card's width, share the same corner radius and margin, and hold the same shape bounds and height
// cap, so a photo and a video in the same feed line up. What is inside differs only in how it fits: a photo
// outside the bounds is cropped from the centre (SP-UX-003 UX-04, opens whole on tap); a video is never cropped,
// it sits whole inside the frame on the media surface, so nothing is distorted or cut.

/** UX-35: the shape a feed media frame reserves, held between 4:5 and 1.91:1. */
export const MEDIA_RATIO_MIN = 4 / 5
export const MEDIA_RATIO_MAX = 1.91
/** The tallest a feed media frame gets: 80% of the screen, and 680px on wide screens (SP-UX-003 UX-04). */
export const MEDIA_MAX_HEIGHT = 'min(80vh, 680px)'

/** The frame's shape for media of the given natural ratio (width / height), and whether it was held in bounds. */
export function mediaFrameRatio(r: number | null | undefined): { ratio: number; clamped: boolean } {
  // No usable shape (an older or partial record): a calm 4:3 frame.
  if (r === null || r === undefined || !Number.isFinite(r) || r <= 0) return { ratio: 4 / 3, clamped: true }
  const ratio = Math.min(MEDIA_RATIO_MAX, Math.max(MEDIA_RATIO_MIN, r))
  return { ratio, clamped: ratio !== r }
}
