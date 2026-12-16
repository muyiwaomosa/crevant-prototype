import clsx from 'clsx'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Pause, Play, RotateCcw } from 'lucide-react'
import { buttonClass } from '../components/ui'
import type { ReactionOriginal, TakePiece, VideoLinks } from './api'
import { useAppApi } from './AppApiContext'
import { clock, originalAt, reactionTimeline, segmentAt, spokenTime, type Timeline } from './reactionTimeline'
import { useVideoLinks } from './video'
import { TEXT_SHOW_MS } from './takeSequence'

/**
 * SP-PRODUCT-004B: a recorded reaction played as one video. The member's clips play full frame one after another on
 * one timeline (the joins don't show); the original sits in a seafoam-ringed corner, credited, and plays, pauses and
 * jumps exactly as it did while they recorded. The same player is the preview before sharing and the reaction in
 * Home, so what the member previews is what others see.
 *
 * Plain video elements only: nothing here opens a viewing session or reports a completion, so neither the original
 * nor the clips earn anything from being watched inside a reaction (the reaction screen's rule).
 */

export type Corner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'
export const CORNERS: Corner[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right']
export const CORNER_CLASS: Record<Corner, string> = {
  'top-left': 'left-3 top-3',
  'top-right': 'right-3 top-3',
  'bottom-left': 'bottom-3 left-3',
  'bottom-right': 'bottom-3 right-3',
}
export const CORNER_NAME: Record<Corner, string> = { 'top-left': 'top left', 'top-right': 'top right', 'bottom-left': 'bottom left', 'bottom-right': 'bottom right' }

/**
 * The player's frame in Home is never taller than the screen leaves between the app's header and its floating bar,
 * with the player's own controls under it: the whole player can be seen at once, down to a 360 x 640 phone.
 */
const FRAME_MAX_H = 'max-h-[min(68dvh,calc(100dvh-240px-env(safe-area-inset-top)-env(safe-area-inset-bottom)))]'

export type PlayerOriginal004B =
  | { kind: 'video'; src: string | null; poster: string | null; durationMs: number }
  | { kind: 'still'; node: ReactNode }
  | { kind: 'gone' }

function play(el: HTMLMediaElement | null) {
  if (!el) return
  try {
    const p = el.play?.()
    if (p && typeof p.catch === 'function') p.catch(() => undefined)
  } catch {
    // Autoplay refused, or no media playback: the member can press play.
  }
}
function pause(el: HTMLMediaElement | null) {
  try {
    el?.pause?.()
  } catch {
    // Nothing to pause.
  }
}
function seek(el: HTMLMediaElement | null, ms: number) {
  if (!el) return
  try {
    el.currentTime = ms / 1000
  } catch {
    // Not seekable yet: it plays from where it is.
  }
}
const nowMs = (el: HTMLMediaElement | null) => {
  const t = el ? Number(el.currentTime) : 0
  return Number.isFinite(t) ? t * 1000 : 0
}

export function ReactionPlayer({
  clips,
  timeline,
  original,
  creditName,
  label,
  corner = 'top-right',
  autoStart = false,
  fill = false,
}: {
  /** One per segment of the timeline, in order: the clip's link (null when it can't be played now). */
  clips: Array<string | null>
  timeline: Timeline
  original: PlayerOriginal004B
  creditName: string
  /** The player's name, e.g. "Sam Moreau's reaction to Priya Nair's video". */
  label: string
  corner?: Corner
  autoStart?: boolean
  /** Fill the height it is given (the full-screen preview) instead of a 9:16 frame. */
  fill?: boolean
}) {
  const originalMs = original.kind === 'video' ? original.durationMs : null
  const [t, setT] = useState(0)
  const [playing, setPlaying] = useState(autoStart)
  const [started, setStarted] = useState(autoStart)
  const [ended, setEnded] = useState(false)
  const clipRefs = useRef<Array<HTMLVideoElement | null>>([])
  const origRef = useRef<HTMLVideoElement>(null)
  const tRef = useRef(0)
  tRef.current = t
  const { i } = segmentAt(timeline, t)
  const seg = timeline.segments[i]
  const src = clips[i] ?? null

  /** Puts the original where it should be at a moment of the reaction (and playing or paused as it was). */
  const syncOriginal = useCallback(
    (ms: number, run: boolean, force = false) => {
      const o = origRef.current
      if (!o || original.kind !== 'video') return
      const want = originalAt(timeline, ms, originalMs)
      if (force || Math.abs(nowMs(o) - want.atMs) > 400) seek(o, want.atMs)
      if (run && want.playing) play(o)
      else pause(o)
    },
    [timeline, original.kind, originalMs],
  )

  // The active clip plays (from where the reaction is), every other clip waits.
  useEffect(() => {
    clipRefs.current.forEach((el, k) => {
      if (k !== i) return pause(el)
      if (!el) return
      if (Math.abs(nowMs(el) - (tRef.current - (seg?.startMs ?? 0))) > 400) seek(el, tRef.current - (seg?.startMs ?? 0))
      if (playing) play(el)
      else pause(el)
    })
    syncOriginal(tRef.current, playing, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i, playing])

  const next = useCallback(() => {
    const s = timeline.segments[i]
    if (!s) return
    if (i >= timeline.segments.length - 1) {
      setT(timeline.totalMs)
      setPlaying(false)
      setEnded(true)
      pause(origRef.current)
      return
    }
    setT(timeline.segments[i + 1].startMs)
  }, [i, timeline])

  // A clip that can't be played now is shown as a line for its length, on the wall clock, so the reaction carries on.
  useEffect(() => {
    if (!playing || src || !seg) return
    const began = Date.now()
    const from = tRef.current
    const timer = setInterval(() => {
      const at = from + (Date.now() - began)
      if (at >= seg.startMs + seg.durationMs) {
        clearInterval(timer)
        next()
      } else setT(at)
    }, 200)
    return () => clearInterval(timer)
  }, [playing, src, seg, next])

  function onTime(k: number, el: HTMLVideoElement) {
    if (k !== i || !seg) return
    const at = seg.startMs + Math.min(nowMs(el), seg.durationMs)
    setT(at)
    syncOriginal(at, playing)
  }

  function start() {
    setEnded(false)
    setStarted(true)
    setT(0)
    clipRefs.current.forEach((el) => seek(el, 0))
    syncOriginal(0, true, true)
    setPlaying(true)
  }
  function scrub(ms: number) {
    const { i: k, offsetMs } = segmentAt(timeline, ms)
    setEnded(false)
    setStarted(true)
    setT(ms)
    seek(clipRefs.current[k], offsetMs)
    syncOriginal(ms, playing, true)
  }

  const totalLabel = spokenTime(timeline.totalMs)
  return (
    <section
      className={fill ? 'flex min-h-0 flex-1 flex-col gap-2' : 'grid gap-2'}
      aria-label={label}
      data-testid="reaction-player"
      data-state={ended ? 'ended' : playing ? 'playing' : started ? 'paused' : 'ready'}
      data-segment={i}
    >
      <div className={clsx('relative w-full overflow-hidden rounded-media bg-surface-media', fill ? 'min-h-[180px] flex-1' : clsx('aspect-[9/16]', FRAME_MAX_H))}>
        {clips.map((c, k) =>
          c ? (
            <video
              key={k}
              ref={(el) => {
                clipRefs.current[k] = el
              }}
              src={c}
              playsInline
              preload="auto"
              onTimeUpdate={(e) => onTime(k, e.currentTarget)}
              onEnded={() => k === i && next()}
              className={clsx('absolute inset-0 h-full w-full object-cover', k !== i && 'invisible')}
              data-testid="reaction-clip"
              data-active={k === i ? '' : undefined}
            />
          ) : (
            k === i && (
              <p key={k} className="absolute inset-0 grid place-items-center p-6 text-center text-body text-on-media" data-testid="reaction-clip-missing">
                This part isn&apos;t available right now.
              </p>
            )
          ),
        )}
        <div
          className={clsx('absolute w-[32%] overflow-hidden rounded-xl bg-surface-media shadow-lg ring-2 ring-sp-secondary', CORNER_CLASS[corner])}
          data-testid="reaction-original-corner"
          data-corner={corner}
        >
          {original.kind === 'video' ? (
            <video
              ref={origRef}
              src={original.src ?? undefined}
              poster={original.poster ?? undefined}
              playsInline
              preload="auto"
              aria-label={`Original by ${creditName}`}
              className="block aspect-[3/4] w-full object-cover"
              data-testid="reaction-original-video"
            />
          ) : original.kind === 'still' ? (
            <div className="aspect-[3/4] w-full overflow-hidden bg-surface-card p-2 text-caption text-text-primary">{original.node}</div>
          ) : (
            <p className="grid aspect-[3/4] w-full place-items-center bg-surface-card p-2 text-center text-caption text-text-secondary" data-testid="reaction-original-gone">
              The original is no longer available
            </p>
          )}
          <p className="absolute inset-x-0 top-0 truncate bg-scrim px-2 py-0.5 text-caption font-semibold text-on-media">Original · {creditName}</p>
        </div>
        {(!started || ended) && (
          <div className="absolute inset-0 grid place-items-center bg-scrim/40">
            <button type="button" onClick={start} className={clsx(buttonClass('primary', 'md'), 'h-12')} data-testid={ended ? 'reaction-replay' : 'reaction-play'}>
              {ended ? <RotateCcw className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
              {ended ? 'Watch again' : 'Play reaction'}
            </button>
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {/* Before the start and at the end, the big button over the video is the one Play. */}
        {started && !ended && (
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className="grid size-11 shrink-0 place-items-center rounded-full bg-surface-inset text-text-primary"
            aria-label={playing ? 'Pause reaction' : 'Resume reaction'}
            data-testid="reaction-toggle"
          >
            {playing ? <Pause className="size-5" aria-hidden="true" /> : <Play className="size-5" aria-hidden="true" />}
          </button>
        )}
        <input
          type="range"
          min={0}
          max={Math.max(1, timeline.totalMs)}
          step={1000}
          value={Math.min(t, timeline.totalMs)}
          onChange={(e) => scrub(Number(e.currentTarget.value))}
          aria-label="Reaction timeline"
          aria-valuetext={`${spokenTime(t)} of ${totalLabel}`}
          className="h-11 min-w-0 flex-1 accent-accent"
          data-testid="reaction-scrubber"
        />
        <span className="shrink-0 text-caption tabular-nums text-text-secondary" aria-hidden="true">
          {clock(t)} / {clock(timeline.totalMs)}
        </span>
      </div>
    </section>
  )
}

/**
 * SP-PRODUCT-004B: a recorded reaction in Home and on its post (take_v2 and take_sequencing on). The clips' links are
 * signed only when the member presses Play, so scrolling past costs nothing; "Watch <name>'s original" opens it.
 */
export function RecordedReaction({
  takeId,
  original,
  pieces,
  creditName,
  reactorName,
}: {
  takeId: string
  original: ReactionOriginal | null
  pieces: TakePiece[]
  creditName: string
  reactorName: string
}) {
  const api = useAppApi()
  const [open, setOpen] = useState(false)
  const [clips, setClips] = useState<Record<string, VideoLinks> | null>(null)
  const isVideo = original?.media?.kind === 'video'
  const links = useVideoLinks(open && isVideo ? original!.id : null)
  const originalMs = original?.media?.kind === 'video' ? original.media.durationMs : null
  const timeline = useMemo(() => reactionTimeline(pieces, originalMs), [pieces, originalMs])
  useEffect(() => {
    if (!open || clips) return
    let live = true
    ;(api.takeClipLinks?.([takeId]) ?? Promise.resolve({})).then(
      (l) => live && setClips(l),
      () => live && setClips({}),
    )
    return () => {
      live = false
    }
  }, [api, open, clips, takeId])
  const noun = original?.media?.kind === 'video' ? 'video' : original?.media?.kind === 'photo' ? 'photo' : 'post'
  const label = `${reactorName}'s reaction to ${creditName}'s ${noun}`
  const watch = original && (
    <Link to={`/app/post/${original.id}`} className="inline-flex min-h-11 items-center text-meta font-semibold text-sp-link hover:underline" data-testid="watch-original">
      Watch {creditName}&apos;s original
    </Link>
  )
  if (!open)
    return (
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center gap-2 rounded-media border border-card-edge bg-surface-card px-3.5 py-3" data-testid="recorded-reaction">
          <p className="min-w-0 flex-1 text-meta text-text-primary">
            A {clock(timeline.totalMs)} reaction with {creditName}&apos;s {noun} in sync
          </p>
          <button type="button" onClick={() => setOpen(true)} className={clsx(buttonClass('primary', 'sm'), 'h-11')} data-testid="recorded-reaction-play" aria-label={`Play ${label}`}>
            <Play className="size-4" aria-hidden="true" /> Play reaction
          </button>
        </div>
        {watch}
      </div>
    )
  if (clips === null)
    return (
      <p className="rounded-media border border-card-edge bg-surface-card px-3.5 py-3 text-meta text-text-secondary" data-testid="recorded-reaction">
        Loading the reaction…
      </p>
    )
  const playerOriginal: PlayerOriginal004B = !original
    ? { kind: 'gone' }
    : isVideo
      ? { kind: 'video', src: links?.src ?? null, poster: links?.poster ?? null, durationMs: originalMs ?? 0 }
      : { kind: 'still', node: <p className="line-clamp-6 whitespace-pre-wrap">{original.body}</p> }
  return (
    <div className="grid gap-1" data-testid="recorded-reaction" data-open="">
      <ReactionPlayer
        clips={timeline.segments.map((s) => clips[`${takeId}:${pieces[s.index].position}`]?.src ?? null)}
        timeline={timeline}
        original={playerOriginal}
        creditName={creditName}
        label={label}
        autoStart
      />
      {watch}
    </div>
  )
}

/**
 * SP-PRODUCT-004B: a written reaction shown at a moment of a video ("Show at" on the Write screen) in the same synced
 * player as a recorded one. There is no clip, so the original fills the frame, seafoam-ringed and credited, and the
 * member's words appear over it at their moment for TEXT_SHOW_MS, on the original's own clock: scrubbing, pausing or
 * the original buffering can never put them out of step. Stored unchanged: one text piece alongside the original at
 * that moment (app_create_sequenced_reaction), read with the take's other pieces.
 */
export function WrittenReactionPlayer({
  original,
  text,
  atMs,
  reactorName,
  creditName,
  label,
  autoStart = false,
}: {
  original: PlayerOriginal004B
  text: string
  /** The moment of the original the words belong to. */
  atMs: number
  reactorName: string
  creditName: string
  label: string
  autoStart?: boolean
}) {
  const ref = useRef<HTMLVideoElement>(null)
  const durationMs = original.kind === 'video' ? original.durationMs : 0
  // Within the original (when it is known; a gone original keeps the stored moment for its line).
  const at = durationMs > 0 ? Math.min(Math.max(0, atMs), durationMs) : Math.max(0, atMs)
  const [t, setT] = useState(0)
  const [playing, setPlaying] = useState(autoStart)
  const [started, setStarted] = useState(autoStart)
  const [ended, setEnded] = useState(false)
  const showing = started && t >= at && t < at + TEXT_SHOW_MS
  const src = original.kind === 'video' ? original.src : null

  // The video follows the player's state (also once its link arrives after Play).
  useEffect(() => {
    if (playing) play(ref.current)
    else pause(ref.current)
  }, [playing, src])

  function start() {
    setEnded(false)
    setStarted(true)
    setT(0)
    seek(ref.current, 0)
    setPlaying(true)
  }
  function scrub(ms: number) {
    setEnded(false)
    setStarted(true)
    setT(ms)
    seek(ref.current, ms)
  }

  if (original.kind !== 'video')
    return (
      <section className="grid gap-2 rounded-media bg-surface-inset p-3" aria-label={label} data-testid="written-reaction-player" data-state="gone">
        <p className="text-meta text-text-secondary" data-testid="reaction-original-gone">
          The original is no longer available
        </p>
        <p className="whitespace-pre-wrap break-words text-body font-semibold text-text-primary">
          {reactorName} at {clock(at)}: {text}
        </p>
      </section>
    )
  return (
    <section
      className="grid gap-2"
      aria-label={label}
      data-testid="written-reaction-player"
      data-state={ended ? 'ended' : playing ? 'playing' : started ? 'paused' : 'ready'}
      data-at-ms={at}
    >
      <div className={clsx('relative aspect-[9/16] w-full overflow-hidden rounded-media bg-surface-media ring-2 ring-inset ring-sp-secondary', FRAME_MAX_H)} data-testid="written-reaction-frame">
        <video
          ref={ref}
          src={src ?? undefined}
          poster={original.poster ?? undefined}
          playsInline
          preload="auto"
          aria-label={`Original by ${creditName}`}
          onTimeUpdate={(e) => setT(nowMs(e.currentTarget))}
          onEnded={() => {
            setPlaying(false)
            setEnded(true)
            setT(durationMs)
          }}
          className="absolute inset-0 h-full w-full object-contain"
          data-testid="written-reaction-original"
        />
        <p className="absolute left-2 top-2 max-w-[70%] truncate rounded-full bg-scrim px-2.5 py-0.5 text-caption font-semibold text-on-media">Original · {creditName}</p>
        {showing && (
          <div className="absolute inset-x-3 bottom-3 rounded-xl bg-surface-media/85 p-3 text-on-media" data-testid="written-reaction-words">
            <p className="text-caption font-semibold text-sp-secondary">
              {reactorName} at {clock(at)}
            </p>
            <p className="whitespace-pre-wrap break-words text-body font-semibold">{text}</p>
          </div>
        )}
        {(!started || ended) && (
          <div className="absolute inset-0 grid place-items-center bg-scrim/40">
            <button type="button" onClick={start} className={clsx(buttonClass('primary', 'md'), 'h-12')} data-testid={ended ? 'reaction-replay' : 'reaction-play'}>
              {ended ? <RotateCcw className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
              {ended ? 'Watch again' : 'Play reaction'}
            </button>
          </div>
        )}
      </div>
      {/* Said once as the words appear. */}
      <p className="sr-only" aria-live="polite" data-testid="written-reaction-announce">
        {showing ? `${reactorName} at ${spokenTime(at)}: ${text}` : ''}
      </p>
      <div className="flex items-center gap-2">
        {started && !ended && (
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className="grid size-11 shrink-0 place-items-center rounded-full bg-surface-inset text-text-primary"
            aria-label={playing ? 'Pause reaction' : 'Resume reaction'}
            data-testid="reaction-toggle"
          >
            {playing ? <Pause className="size-5" aria-hidden="true" /> : <Play className="size-5" aria-hidden="true" />}
          </button>
        )}
        <div className="relative min-w-0 flex-1">
          {/* Where the words are, on the timeline. */}
          {durationMs > 0 && (
            <span
              className="pointer-events-none absolute top-0.5 h-2 w-1 -translate-x-1/2 rounded-full bg-sp-secondary"
              style={{ left: `${(at / durationMs) * 100}%` }}
              aria-hidden="true"
              data-testid="written-reaction-mark"
            />
          )}
          <input
            type="range"
            min={0}
            max={Math.max(1, durationMs)}
            step={1000}
            value={Math.min(t, durationMs)}
            onChange={(e) => scrub(Number(e.currentTarget.value))}
            aria-label="Reaction timeline"
            aria-valuetext={`${spokenTime(t)} of ${spokenTime(durationMs)}, ${reactorName}'s words at ${spokenTime(at)}`}
            className="h-11 w-full accent-accent"
            data-testid="reaction-scrubber"
          />
        </div>
        <span className="shrink-0 text-caption tabular-nums text-text-secondary" aria-hidden="true">
          {clock(t)} / {clock(durationMs)}
        </span>
      </div>
    </section>
  )
}

/**
 * SP-PRODUCT-004B: a written reaction at a moment of a video, in Home and on its post (take_v2 and take_sequencing
 * on). The original's link is signed only when the member presses Play; "Watch <name>'s original" opens it.
 */
export function WrittenReaction({
  original,
  text,
  atMs,
  creditName,
  reactorName,
}: {
  original: ReactionOriginal | null
  text: string
  atMs: number
  creditName: string
  reactorName: string
}) {
  const [open, setOpen] = useState(false)
  const isVideo = original?.media?.kind === 'video'
  const links = useVideoLinks(open && isVideo ? original!.id : null)
  const label = `${reactorName}'s reaction to ${creditName}'s video`
  const watch = original && (
    <Link to={`/app/post/${original.id}`} className="inline-flex min-h-11 items-center text-meta font-semibold text-sp-link hover:underline" data-testid="watch-original">
      Watch {creditName}&apos;s original
    </Link>
  )
  if (!open)
    return (
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center gap-2 rounded-media border border-card-edge bg-surface-card px-3.5 py-3" data-testid="written-reaction">
          <p className="min-w-0 flex-1 text-meta text-text-primary">
            {reactorName}&apos;s words at {clock(atMs)} of {creditName}&apos;s video, in sync
          </p>
          <button type="button" onClick={() => setOpen(true)} className={clsx(buttonClass('primary', 'sm'), 'h-11')} data-testid="written-reaction-play" aria-label={`Play ${label}`}>
            <Play className="size-4" aria-hidden="true" /> Play reaction
          </button>
        </div>
        {watch}
      </div>
    )
  const playerOriginal: PlayerOriginal004B =
    original?.media?.kind === 'video' ? { kind: 'video', src: links?.src ?? null, poster: links?.poster ?? null, durationMs: original.media.durationMs } : { kind: 'gone' }
  return (
    <div className="grid gap-1" data-testid="written-reaction" data-open="">
      <WrittenReactionPlayer original={playerOriginal} text={text} atMs={atMs} reactorName={reactorName} creditName={creditName} label={label} autoStart />
      {watch}
    </div>
  )
}
