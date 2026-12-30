import { useEffect } from 'react'
import { useAppApi } from './AppApiContext'
import { useFeaturesState } from './onboarding'
import type { VideoPlayReport } from './api'

/**
 * Video measurement (video_measurement, 20270202000000; docs/VIDEO-MEASUREMENT.md): how long each play of a video lasted and how
 * much of its file the browser loaded, for the founder's totals. The server keeps no member, no post and no time of day.
 *
 * Apart from the video completion (videoSession.ts), which this neither reads nor changes. The players only say which video
 * they show (`measured`) and when the member chose to play it (`markChosen`); one listener for the whole app does the rest, so
 * with the switch off nothing listens and nothing is sent.
 */

/** Put on a <video> of a post, or of the clip at `piece` of a reaction. `chosen`: it only ever plays because someone pressed play. */
export function measured(postId: string | null | undefined, piece?: number | null, chosen = false): Record<string, string> {
  if (!postId) return {}
  return { 'data-measure-post': postId, ...(piece != null ? { 'data-measure-piece': String(piece) } : {}), ...(chosen ? { 'data-measure-chosen': '' } : {}) }
}
/** The member chose this video, rather than Home playing it by itself. */
export function markChosen(v: HTMLVideoElement) {
  v.dataset.measureChosen = ''
}

/** A play in progress is reported this often, and when it pauses, ends, or leaves the screen. */
export const PLAY_REPORT_MS = 30_000
/** A shorter play isn't one (a video that scrolls by). */
export const PLAY_MIN_MS = 1000
/** Between two time updates of a playing video; anything longer is a stall or a sleeping page. */
const STEP_MS = 1500

/** Adds the browser's loaded parts to what was loaded before (the browser drops parts of a long video as it goes). Seconds. */
export function addLoaded(parts: Array<[number, number]>, buffered: TimeRanges): Array<[number, number]> {
  const all = parts.slice()
  for (let i = 0; i < buffered.length; i++) all.push([buffered.start(i), buffered.end(i)])
  all.sort((a, b) => a[0] - b[0])
  const out: Array<[number, number]> = []
  for (const [s, e] of all) {
    const last = out[out.length - 1]
    if (last && s <= last[1]) last[1] = Math.max(last[1], e)
    else out.push([s, e])
  }
  return out
}

type Playing = { id: string; key: string; post: string; piece: number | null; watched: number; loaded: Array<[number, number]>; passed: number; at: number; clock: number; sentAt: number; sent: string }

/** Listens to every marked video on the page until the returned function is called. */
export function measureVideos(send: (r: VideoPlayReport) => void, now: () => number = () => performance.now()): () => void {
  const plays = new Map<HTMLVideoElement, Playing>()
  const seen = () => document.visibilityState === 'visible'

  const report = (v: HTMLVideoElement, p: Playing) => {
    p.loaded = addLoaded(p.loaded, v.buffered)
    if (p.watched < PLAY_MIN_MS) return
    const r: VideoPlayReport = {
      id: p.id,
      post: p.post,
      piece: p.piece,
      chosen: v.dataset.measureChosen !== undefined,
      watchedMs: Math.round(p.watched),
      loadedMs: Math.round(1000 * p.loaded.reduce((sum, [s, e]) => sum + e - s, 0)),
      passed: p.passed,
    }
    p.sentAt = now()
    const same = JSON.stringify(r)
    if (same === p.sent) return
    p.sent = same
    send(r)
  }
  const open = (v: HTMLVideoElement): Playing | null => {
    const post = v.dataset.measurePost
    if (!post) return null
    const key = `${post}:${v.dataset.measurePiece ?? ''}`
    const now0 = plays.get(v)
    if (now0?.key === key) return now0
    if (now0) report(v, now0)
    const p: Playing = {
      id: crypto.randomUUID(), key, post, piece: v.dataset.measurePiece === undefined ? null : Number(v.dataset.measurePiece),
      watched: 0, loaded: [], passed: 0, at: v.currentTime, clock: now(), sentAt: now(), sent: '',
    }
    plays.set(v, p)
    return p
  }
  /** Moves the clock on; time counts only while it plays on a page that is showing. */
  const tick = (v: HTMLVideoElement, p: Playing, playing: boolean) => {
    const t = now()
    const passedBy = t - p.clock
    const step = 1000 * (v.currentTime - p.at)
    if (playing && passedBy > 0 && passedBy <= STEP_MS && step > 0) {
      if (seen()) p.watched += passedBy
      // Whole minutes of the video it played through (never one it jumped over).
      const minute = Math.floor(v.currentTime / 60)
      if (step <= STEP_MS * Math.max(1, v.playbackRate || 1) && minute > Math.floor(p.at / 60) && minute < 30) p.passed |= 1 << minute
    }
    p.at = v.currentTime
    p.clock = t
  }
  const on = (e: Event) => {
    const v = e.target
    if (!(v instanceof HTMLVideoElement)) return
    if (e.type === 'play') {
      const p = open(v)
      if (p) tick(v, p, false)
      return
    }
    const p = plays.get(v)
    if (!p) return
    // A pause is told after the fact: the time up to it was played.
    tick(v, p, e.type !== 'seeking' && !v.seeking)
    if (e.type === 'pause' || e.type === 'ended' || now() - p.sentAt >= PLAY_REPORT_MS) report(v, p)
  }
  const all = () => plays.forEach((p, v) => report(v, p))
  const change = () => {
    if (!seen()) all()
  }
  // A player that left the page says nothing by itself.
  const sweep = setInterval(() => {
    plays.forEach((p, v) => {
      if (v.isConnected) return
      report(v, p)
      plays.delete(v)
    })
  }, 5000)
  const types = ['play', 'timeupdate', 'pause', 'ended', 'seeking']
  types.forEach((t) => document.addEventListener(t, on, true))
  document.addEventListener('visibilitychange', change)
  window.addEventListener('pagehide', all)
  return () => {
    all()
    clearInterval(sweep)
    types.forEach((t) => document.removeEventListener(t, on, true))
    document.removeEventListener('visibilitychange', change)
    window.removeEventListener('pagehide', all)
  }
}

/** Mounted once in the member area. Does nothing while the switch is off. */
export function VideoMeasurement() {
  const api = useAppApi()
  const on = useFeaturesState()?.videoMeasurement === true && !!api.videoPlay
  useEffect(() => {
    if (!on) return
    return measureVideos((r) => void api.videoPlay!(r))
  }, [api, on])
  return null
}
