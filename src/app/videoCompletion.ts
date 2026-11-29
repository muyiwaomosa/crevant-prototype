// Client side of qualified video completion (SP-GAM-003, migration
// 20261230000000; contract in docs/VIDEO-COMPLETION.md).
//
// The server decides: it issues a playback session (app_video_session_start),
// knows the video's real duration, merges the intervals this tracker reports
// (app_video_session_report), refuses more playback than real elapsed time,
// and awards once coverage reaches 90%. This tracker only records which parts
// of the video's own timeline actually played while the page was visible:
//
//   * only small forward steps between time updates count (a seek or a jump
//     is never playback);
//   * nothing counts while the video is paused, seeking, or the page is hidden
//     (document.visibilityState), so background playback never counts;
//   * repeated playback of the same part is reported, but the server counts
//     each part of the timeline once.
//
// Client-reported playback is not proof that anyone watched or paid attention.
// Never present it as such.

/** The largest forward step, in media milliseconds, that still counts as playback (1.5 s, as src/lib/watch.ts). */
export const MAX_STEP_MS = 1500

export type Interval = [number, number]

export interface CompletionTracker {
  /**
   * A time update from the player (milliseconds of the video's timeline).
   * `playing`: the video is playing (not paused or ended); `visible`: the page
   * is visible; `seeking`: the user is scrubbing.
   */
  onTime(currentMs: number, state: { playing: boolean; visible: boolean; seeking?: boolean }): void
  /** Intervals recorded since the last call (for app_video_session_report), then forgets them. */
  take(): Interval[]
}

export function createCompletionTracker(): CompletionTracker {
  let last: number | null = null
  let pending: Interval[] = []
  return {
    onTime(currentMs, { playing, visible, seeking }) {
      if (!playing || !visible || seeking || last === null) {
        last = playing && visible && !seeking ? currentMs : null
        return
      }
      const step = currentMs - last
      if (step > 0 && step <= MAX_STEP_MS) {
        const tail = pending[pending.length - 1]
        if (tail && tail[1] === last) tail[1] = currentMs
        else pending.push([last, currentMs])
      }
      last = currentMs
    },
    take() {
      const out = pending.map(([s, e]) => [Math.round(s), Math.round(e)] as Interval).filter(([s, e]) => e > s)
      pending = []
      return out
    },
  }
}

/** Whether the page is visible now (false outside a browser). */
export const pageVisible = (): boolean => typeof document !== 'undefined' && document.visibilityState === 'visible'
