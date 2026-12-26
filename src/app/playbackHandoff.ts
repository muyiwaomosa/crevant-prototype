/**
 * Playback hand-off (founder report, Dec 26): a video watched for a few seconds on Home carries on from the same moment
 * when the member opens the post, and the post page's moment carries back to Home on Back.
 *
 * Every member-app video player (PostVideo) writes where it was when it leaves the screen (the route changes, so the
 * player unmounts), and the next player of the same post and the same file reads it once. Entries live in memory only,
 * expire after HANDOFF_TTL_MS, and are consumed once. A different file (another clip of the same post) never matches.
 *
 * Nothing here counts anything: the players decide what a resumed play is, by the rules they already have (an app
 * started play counts nothing; a play the member started carries on as a member play, as pressing play would).
 */

import { useContext } from 'react'
import { UNSAFE_LocationContext } from 'react-router-dom'

export type PlaybackHandoff = {
  /** Seconds into the video. */
  time: number
  muted: boolean
  playing: boolean
  /** Whether the member had engaged with it (pressed play, turned the sound on, moved the timeline). */
  engaged: boolean
  /** When it was written (ms since epoch). */
  at: number
}

export const HANDOFF_TTL_MS = 30_000
/** Below this there is nothing worth carrying over (the video had barely started). */
export const HANDOFF_MIN_S = 0.5

const store = new Map<string, PlaybackHandoff & { path: string }>()

/** The file a link points to, without the signature (query) or a media fragment: signed links change, files don't. */
export function mediaPath(src: string): string {
  const cut = src.search(/[?#]/)
  return cut === -1 ? src : src.slice(0, cut)
}

/** Where a post's video was. Nothing is written for a video that barely started, ended, or has no usable time. */
export function writeHandoff(postId: string, src: string, state: Omit<PlaybackHandoff, 'at'>, now = Date.now()): void {
  if (!Number.isFinite(state.time) || state.time < HANDOFF_MIN_S) return
  store.set(postId, { ...state, at: now, path: mediaPath(src) })
}

/** The hand-off for this post and file, once: it is removed when read. Expired entries are dropped; another file's is left. */
export function takeHandoff(postId: string, src: string, now = Date.now()): PlaybackHandoff | null {
  const hit = store.get(postId)
  if (!hit) return null
  if (now - hit.at > HANDOFF_TTL_MS || now < hit.at) {
    store.delete(postId)
    return null
  }
  if (hit.path !== mediaPath(src)) return null
  store.delete(postId)
  return { time: hit.time, muted: hit.muted, playing: hit.playing, engaged: hit.engaged, at: hit.at }
}

/** For tests and sign-out. */
export function clearHandoffs(): void {
  store.clear()
}

/**
 * Whether the page is this post's own page (/app/post/:id): only there does a hand-off carry on playing by itself.
 * Anywhere else (Home on Back) a player only takes the moment. Outside a router (a test harness): never.
 */
export function useIsPostPage(postId: string | null | undefined): boolean {
  const pathname = useContext(UNSAFE_LocationContext)?.location?.pathname ?? ''
  return !!postId && pathname.replace(/\/+$/, '').endsWith(`/post/${postId}`)
}
