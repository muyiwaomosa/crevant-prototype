import { useEffect, useState } from 'react'
import type { AppApi, ReactionMediaInfo } from '../api'
import { useAppApi } from '../AppApiContext'
import { registerSessionCache } from '../sessionCaches'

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
/** A take's first clip as a picture: its poster (the first clip that has one), else the first clip's file for its own
 * still frame (videoFrame.tsx). Null: the take has no clips (a words reaction), or the read is off or failed. */
export type TakeClipPicture = { poster: string | null; frame: string | null }
const kept = new Map<string, TakeClipPicture | null>()
const waiting = new Map<string, Array<(pic: TakeClipPicture | null) => void>>()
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

/** The first clip (piece 1, 2, ...) that has a file. */
export function firstClipFrame(takeId: string, clips: Record<string, { src?: string | null }>): string | null {
  for (let piece = 1; piece <= 10; piece++) {
    const s = clips[`${takeId}:${piece}`]?.src
    if (s) return s
  }
  return null
}

/** The take's first clip as a picture, or null when it has no clips. */
export function firstClipPicture(takeId: string, clips: Record<string, { poster: string | null; src?: string | null }>): TakeClipPicture | null {
  const poster = firstClipPoster(takeId, clips)
  const frame = firstClipFrame(takeId, clips)
  return poster || frame ? { poster, frame: poster ? null : frame } : null
}

async function flush(api: Pick<AppApi, 'takeClipLinks'>) {
  const ids = queued.splice(0, 100)
  timer = queued.length > 0 ? setTimeout(() => void flush(api), 0) : null
  let clips: Record<string, { poster: string | null; src?: string | null }> = {}
  try {
    clips = api.takeClipLinks ? await api.takeClipLinks(ids) : {}
  } catch {
    clips = {}
  }
  for (const id of ids) {
    const pic = firstClipPicture(id, clips)
    kept.set(id, pic)
    for (const done of waiting.get(id) ?? []) done(pic)
    waiting.delete(id)
  }
}

/** Asks for one take's first clip (batched with the others asked in the same moment, and kept for the visit). */
export function takeClipPicture(api: Pick<AppApi, 'takeClipLinks'>, takeId: string): Promise<TakeClipPicture | null> {
  if (kept.has(takeId)) return Promise.resolve(kept.get(takeId) ?? null)
  return new Promise((resolve) => {
    const list = waiting.get(takeId)
    if (list) return void list.push(resolve)
    waiting.set(takeId, [resolve])
    queued.push(takeId)
    if (!timer) timer = setTimeout(() => void flush(api), 0)
  })
}

/** Asks for one take's poster (batched with the others asked in the same moment). */
export async function sequencePoster(api: Pick<AppApi, 'takeClipLinks'>, takeId: string): Promise<string | null> {
  return (await takeClipPicture(api, takeId))?.poster ?? null
}

/** A sequenced video reaction's first clip as a picture: its poster, else (founder, Dec 31: blank blue tiles) the clip's
 * file for its own still frame, as any video without a poster shows. Asked whether or not the database says a poster is
 * there. Null: not a sequenced video, no clip to show, or not yet known. */
export function useSequencePicture(takeId: string | null, media: ReactionMediaInfo | null | undefined): TakeClipPicture | null {
  return useTakeClipPicture(takeId !== null && media?.kind === 'video' && media.source === 'sequence' ? takeId : null) ?? null
}

/** The poster of a sequenced video reaction, or null (not a sequence, no poster, or not yet known). */
export function useSequencePoster(takeId: string | null, media: ReactionMediaInfo | null | undefined): string | null {
  const pic = useTakeClipPicture(takeId !== null && wantsSequencePoster(media) ? takeId : null)
  return pic?.poster ?? null
}

/**
 * v8.3 (founder, Dec 27: a recorded video reaction's thumbnail showed only its words): a take with no media of its own
 * (Trending, Discover's grids: thumbFromTake) may be a recorded video reaction, whose video is its clips. Nothing the
 * tiles already hold says which (app_post_reactions carries no media), so the take's clip links are asked for, in the
 * same batched, kept read as above (one call for every tile of the moment; post-media video-segment-links answers
 * nothing for a words reaction). Only while take_sequencing is on: without it no take has clips.
 * Undefined while unknown, null for no clips (a true words reaction), else the first clip's poster or frame.
 */
export function useTakeClipPicture(takeId: string | null): TakeClipPicture | null | undefined {
  const api = useAppApi()
  const [got, setGot] = useState<{ id: string; pic: TakeClipPicture | null } | null>(() => (takeId && kept.has(takeId) ? { id: takeId, pic: kept.get(takeId) ?? null } : null))
  useEffect(() => {
    if (!takeId) return
    let live = true
    void takeClipPicture(api, takeId).then((pic) => live && setGot({ id: takeId, pic }))
    return () => {
      live = false
    }
  }, [api, takeId])
  if (!takeId) return null
  if (got && got.id === takeId) return got.pic
  return kept.has(takeId) ? (kept.get(takeId) ?? null) : undefined
}

/** Tests only. */
export function forgetSequencePosters() {
  kept.clear()
  waiting.clear()
  queued = []
  if (timer) clearTimeout(timer)
  timer = null
}
// What one account may see of a take is not another's: forgotten on sign-out with the other account caches.
registerSessionCache(forgetSequencePosters)
