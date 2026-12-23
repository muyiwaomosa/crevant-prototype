import { useEffect } from 'react'
import type { AppApi } from './api'
import { useAppApi } from './AppApiContext'
import { posterFromLink } from './videoPrep'

/**
 * SP-PRODUCT-007 Porcelain video thumbnails, P2 (docs/sp-product-007/VIDEO-THUMBNAILS.md; 20270130600000).
 *
 * A video published without a poster gets one later from its owner's own browser: on a visit to their own profile, at
 * most three of their posterless videos, one at a time, newest first. Each one: its signed link (the same the owner
 * already plays), the metadata and one frame (never the whole file, never played), then the existing poster upload,
 * which the server checks like any photo and accepts once, only from the owner. Viewers never make posters; grids never
 * load videos for this; nothing here records a view or anything that earns points. Skipped under Save Data, in a
 * hidden tab, and where the server doesn't offer the list.
 */
export const BACKFILL_PER_VISIT = 3
/** Waits for the profile to settle first, so the backfill never competes with what the owner is looking at. */
export const BACKFILL_DELAY_MS = 4_000

/** Data saver or a hidden tab: no backfill on this visit. */
export function backfillAllowed(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false
  if (document.visibilityState === 'hidden') return false
  const c = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
  return c?.saveData !== true
}

type BackfillApi = Pick<AppApi, 'videoLinks' | 'uploadVideoPoster' | 'myVideosWithoutPoster'>

/** One visit's backfill: how many posters were added (at most three). Never throws. */
export async function backfillPosters(
  api: BackfillApi,
  { capture = posterFromLink, cancelled = () => false }: { capture?: (src: string) => Promise<Blob | null>; cancelled?: () => boolean } = {},
): Promise<number> {
  if (!api.myVideosWithoutPoster) return 0
  let added = 0
  try {
    const missing = (await api.myVideosWithoutPoster()).slice(0, BACKFILL_PER_VISIT)
    if (missing.length === 0 || cancelled()) return 0
    const links = await api.videoLinks(missing.map((m) => m.postId))
    for (const m of missing) {
      if (cancelled()) break
      const link = links[m.postId]
      // No link (playback off, or the post went away), or it has a poster after all: nothing to do.
      if (!link?.src || link.poster) continue
      const jpeg = await capture(link.src)
      if (!jpeg || cancelled()) continue
      try {
        await api.uploadVideoPoster(m.uploadId, jpeg)
        added += 1
      } catch {
        // Refused (already has one, removed, or a bad frame): the next visit tries the rest.
      }
    }
  } catch {
    // The list or the links failed: nothing changes, and the next visit tries again.
  }
  return added
}

/** Runs one backfill shortly after the owner opens their own profile; never for anyone else's. */
export function usePosterBackfill(own: boolean) {
  const api = useAppApi()
  useEffect(() => {
    if (!own || !api.myVideosWithoutPoster || !backfillAllowed()) return
    let stop = false
    const t = setTimeout(() => void backfillPosters(api, { cancelled: () => stop }), BACKFILL_DELAY_MS)
    return () => {
      stop = true
      clearTimeout(t)
    }
  }, [api, own])
}
