import { useEffect, useState } from 'react'
import type { AppApi, ReactionMediaInfo } from '../api'
import { useAppApi } from '../AppApiContext'

/**
 * v8.3 (founder, Dec 26: "for reaction thumbnail, there should be a default one anyway"): the picture of a sequenced
 * video reaction (take_sequencing: its clips are stored as pieces, not as the post's own media, so the post's poster
 * link has nothing to sign). Its first clip's poster, through the read the reaction player already uses
 * (takeClipLinks: post-media video-segment-links, which signs the clips and their posters exactly as post videos, for
 * live, visible takes only, and nothing while video playback or take_sequencing is off). No new read; no file is
 * loaded, only the poster image.
 *
 * Batched (every tile asking in the same moment shares one call, up to 100 reactions) and kept for the visit.
 * Hook into the Stacked reaction thumbnail (reactionThumb.tsx, PR 462): where the reaction's own picture is null and
 * its media is a sequence with a poster, use this as the front card's picture.
 */
const kept = new Map<string, string | null>()
const waiting = new Map<string, Array<(src: string | null) => void>>()
let queued: string[] = []
let timer: ReturnType<typeof setTimeout> | null = null

/** Only a sequenced video reaction that the database says has a poster is asked for. */
export function wantsSequencePoster(media: ReactionMediaInfo | null | undefined): boolean {
  return !!media && media.kind === 'video' && media.source === 'sequence' && media.hasPoster
}

/** The first clip (piece 1, 2, ...) that has a poster. */
export function firstClipPoster(takeId: string, clips: Record<string, { poster: string | null }>): string | null {
  for (let piece = 1; piece <= 10; piece++) {
    const p = clips[`${takeId}:${piece}`]?.poster
    if (p) return p
  }
  return null
}

async function flush(api: Pick<AppApi, 'takeClipLinks'>) {
  const ids = queued.splice(0, 100)
  timer = queued.length > 0 ? setTimeout(() => void flush(api), 0) : null
  let clips: Record<string, { poster: string | null }> = {}
  try {
    clips = api.takeClipLinks ? await api.takeClipLinks(ids) : {}
  } catch {
    clips = {}
  }
  for (const id of ids) {
    const src = firstClipPoster(id, clips)
    kept.set(id, src)
    for (const done of waiting.get(id) ?? []) done(src)
    waiting.delete(id)
  }
}

/** Asks for one take's poster (batched with the others asked in the same moment). */
export function sequencePoster(api: Pick<AppApi, 'takeClipLinks'>, takeId: string): Promise<string | null> {
  if (kept.has(takeId)) return Promise.resolve(kept.get(takeId) ?? null)
  return new Promise((resolve) => {
    const list = waiting.get(takeId)
    if (list) return void list.push(resolve)
    waiting.set(takeId, [resolve])
    queued.push(takeId)
    if (!timer) timer = setTimeout(() => void flush(api), 0)
  })
}

/** The poster of a sequenced video reaction, or null (not a sequence, no poster, or not yet known). */
export function useSequencePoster(takeId: string | null, media: ReactionMediaInfo | null | undefined): string | null {
  const api = useAppApi()
  const want = takeId !== null && wantsSequencePoster(media)
  const [src, setSrc] = useState<string | null>(() => (want && takeId ? (kept.get(takeId) ?? null) : null))
  useEffect(() => {
    if (!want || !takeId) return void setSrc(null)
    let live = true
    void sequencePoster(api, takeId).then((s) => live && setSrc(s))
    return () => {
      live = false
    }
  }, [api, takeId, want])
  return src
}

/** Tests only. */
export function forgetSequencePosters() {
  kept.clear()
  waiting.clear()
  queued = []
  if (timer) clearTimeout(timer)
  timer = null
}
