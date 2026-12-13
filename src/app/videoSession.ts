import { useCallback, useEffect, useRef } from 'react'
import type { AppApi, Post } from './api'
import { createCompletionTracker, pageVisible, type CompletionTracker } from './videoCompletion'

/**
 * Qualified video completion in the member app's player (SP-GAM-003,
 * docs/VIDEO-COMPLETION.md). On the first play of someone else's video, the
 * server opens a session (app_video_session_start). While the video plays and
 * the page is visible, the tracker records which parts of the video's own
 * timeline played. Those parts are reported every few seconds, when playback
 * pauses, when the page is hidden, and finally when the video ends or leaves
 * the screen (app_video_session_report). The server decides; the only thing
 * ever said is its own result (`onAward`). Playback reports are not proof
 * that anyone watched, and nothing here claims they are.
 *
 * Counting starts only once the server has opened the session (PTS-2): the
 * server measures real time from the session's start, so playback before its
 * answer (a slow connection) is never counted against it. Each part carries the
 * playback speed, and the server checks attention time (the part divided by
 * its speed) against real time, so 1.25x to 2x is ordinary viewing.
 *
 * Before the functions exist (null), nothing is tracked or sent.
 *
 * After the legacy handover (20270116000000, legacyRetired) the playback is
 * still reported (the Clique loyalty engine counts it through its own hook),
 * but no legacy award or daily limit is ever passed on: a session the server
 * closes as awarded or limited just ends quietly.
 */

export const REPORT_EVERY_MS = 8000

type Award = { status: 'recognized' | 'pending_review' | 'limit_reached'; points: number; clique: boolean }

export type VideoHandlers = {
  onPlay: () => void
  onTimeUpdate: () => void
  onPause: () => void
  onSeeking: () => void
  onEnded: () => void
}

export function useVideoCompletion(
  api: AppApi,
  post: Post,
  ref: React.RefObject<HTMLVideoElement | null>,
  onAward: (a: Award) => void,
  enabled = true,
  legacyRetired = false,
): VideoHandlers {
  const tracker = useRef<CompletionTracker>(createCompletionTracker())
  // undefined: not started; 'starting': waiting for the server; string: open; null: nothing more to do for this video.
  const session = useRef<string | null | undefined | 'starting'>(undefined)
  const lastReport = useRef(0)
  const sending = useRef<Promise<void>>(Promise.resolve())
  const active = enabled && !post.isMine
  const award = useRef(onAward)
  award.current = onAward
  const retired = useRef(legacyRetired)
  retired.current = legacyRetired

  const feed = useCallback(() => {
    const v = ref.current
    if (!v) return
    // Nothing counts until the session is open (the server's clock starts there).
    const open = typeof session.current === 'string' && session.current !== 'starting'
    tracker.current.onTime(v.currentTime * 1000, {
      playing: open && !v.paused && !v.ended,
      visible: pageVisible(),
      seeking: v.seeking,
      rate: v.playbackRate,
    })
  }, [ref])

  const report = useCallback(
    (final: boolean) => {
      const id = session.current
      if (typeof id !== 'string' || id === 'starting') return
      const intervals = tracker.current.take()
      if (intervals.length === 0 && !final) return
      lastReport.current = Date.now()
      // One report at a time, in order.
      sending.current = sending.current.then(async () => {
        if (session.current !== id) return
        try {
          const r = await api.videoSessionReport(id, intervals, final)
          if (!r) {
            session.current = null
            return
          }
          if (r.status === 'recognized' || r.status === 'pending_review' || r.status === 'limit_reached') {
            // Awarded (or qualified past a daily limit): this video is done.
            session.current = null
            if (!retired.current) award.current({ status: r.status, points: r.points, clique: r.clique })
          } else if (r.status === 'artificial') {
            session.current = null
          } else if (r.status === 'not_qualified' || r.status === 'expired' || final) {
            // The session is over without an award: a later play starts a new one.
            if (session.current === id) session.current = undefined
          }
        } catch {
          // A report that fails is lost; the server only counts what it received.
        }
      })
    },
    [api],
  )

  const onPlay = useCallback(() => {
    if (!active) return
    feed()
    if (session.current !== undefined) return
    session.current = 'starting'
    api.videoSessionStart(post.id).then(
      (s) => {
        session.current = s && s.eligible ? s.session : null
        lastReport.current = Date.now()
        // Counting starts here, from where the video is now.
        feed()
      },
      () => {
        // Rate limited or unavailable: try again on a later play.
        session.current = undefined
      },
    )
  }, [active, api, feed, post.id])

  const onTimeUpdate = useCallback(() => {
    if (!active) return
    feed()
    if (Date.now() - lastReport.current >= REPORT_EVERY_MS) report(false)
  }, [active, feed, report])

  const onPause = useCallback(() => {
    if (!active) return
    feed()
    report(false)
  }, [active, feed, report])

  const onEnded = useCallback(() => {
    if (!active) return
    feed()
    report(true)
  }, [active, feed, report])

  // Hiding the page stops counting (the tracker sees it), and what played so far is sent.
  useEffect(() => {
    if (!active) return
    const change = () => {
      feed()
      if (!pageVisible()) report(false)
    }
    document.addEventListener('visibilitychange', change)
    return () => document.removeEventListener('visibilitychange', change)
  }, [active, feed, report])

  // Leaving the screen: the final report.
  useEffect(() => () => report(true), [report])

  return { onPlay, onTimeUpdate, onPause, onSeeking: feed, onEnded }
}
