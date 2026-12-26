import clsx from 'clsx'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Check, Move, Pause, Play, RefreshCw, Undo2, Upload, PenLine, X, Headphones, Link2 } from 'lucide-react'
import { buttonClass } from '../components/ui'
import type { Post, ReactionOriginal } from './api'
import { ConfirmSheet } from './confirm'
import {
  CAMERA_PROBLEM_TEXT,
  cameraProblemOf,
  deviceOf,
  enableSteps,
  recordingType,
  refusedPermission,
  type CameraProblem,
  type Device,
  type Facing,
} from './liveCamera'
import { PhotoThumb } from './media'
import {
  LOWERED_VOLUME,
  ORIGINAL_ON_RECORDING_PAUSE,
  ORIGINAL_SOUND_WHILE_RECORDING,
  UNDO_LAST_SEGMENT,
  type OriginalOnRecordingPause,
  type OriginalSoundWhileRecording,
} from './reactionQuestions'
import { CORNERS, CORNER_CLASS, CORNER_NAME, type Corner } from './reactionPlayer'
import { START_REFUSAL_TEXT, cannotStart, clock, minuteAnnouncement, spokenTime, type RecordedPiece, type StartRefusal } from './reactionTimeline'
import { MAX_TOTAL_CLIP_MS } from './takeSequence'
import { useVideoLinks } from './video'

/**
 * SP-PRODUCT-004B, Record a reaction (layout A, picture in picture): the camera fills the screen; the original floats
 * in a corner with its own play and pause (drag it, or move it from its menu); one 88 px button starts, pauses and
 * resumes the recording. Ready, Recording (a red pill with the time, a ring towards the 5-minute limit) and Paused
 * ("Carry on and it joins this same reaction", Resume, Done, Undo last segment).
 *
 * The original and the recording are independent: the original can be played or paused at any moment, recording or
 * not, and the reaction keeps recording. Each change starts a new piece (reactionTimeline.ts), so the published
 * reaction replays the original's pauses exactly. Joining segments needs take_sequencing (`joining`); without it the
 * button starts and stops one recording, published as an ordinary video reaction.
 *
 * Progressive controls (docs/sp-product-004/REACTIONS-004B.md): close, the record button and the original's own
 * play and pause are always shown. Flip, Move and the tips appear on a tap on the camera (or when a control gets
 * keyboard focus) and fade after a few seconds while Ready or Recording; when Paused they stay, with Undo last
 * segment and Done. Flip is never offered while recording.
 *
 * Nothing of the original is copied into the recording: only the member's camera and microphone are recorded.
 * Real cameras can't run in CI: the tests use a fake stream and recorder; real iPhone and Android checks are acceptance.
 */

export type RecordedClip = RecordedPiece & { file: File; url: string; segment: number }
export type RecorderPolicy = { onPause: OriginalOnRecordingPause; undo: boolean; sound: OriginalSoundWhileRecording }
export const DEFAULT_POLICY: RecorderPolicy = { onPause: ORIGINAL_ON_RECORDING_PAUSE, undo: UNDO_LAST_SEGMENT, sound: ORIGINAL_SOUND_WHILE_RECORDING }
/** The bottom controls' least height (the record button and its word, with the padding), before it is measured. */
const BOTTOM_MIN_PX = 172
/** The top of the bottom controls is a fade (pt-10) with no control in it; the original may sit over it. */
const BOTTOM_FADE_PX = 40
/** The gap between the original in a bottom corner and the bottom controls. */
const PIP_GAP_PX = 12
/** How long revealed controls stay while Ready or Recording. */
export const REVEAL_MS = 4000
const TIP_KEY = 'sp.reaction.headphonesTip'

/**
 * The original's window takes the original's own shape (founder report, Dec 26: a landscape video was cut to a portrait
 * window, so the reactor never saw the whole video). Held between 9:16 and 16:9; with no usable size (or a text post),
 * the 3:4 window as before. A landscape original gets a wider window so the whole picture stays readable, a square one
 * a little wider; a portrait one keeps today's size. The video inside is contained, so nothing is cut even when the
 * stored size is off.
 */
export type PipShape = { ratio: number; kind: 'portrait' | 'square' | 'landscape' }
export function pipShape(media: ReactionOriginal['media'] | null | undefined): PipShape {
  const w = media && (media.kind === 'video' || media.kind === 'photo') ? media.width : 0
  const h = media && (media.kind === 'video' || media.kind === 'photo') ? media.height : 0
  if (!(w > 0 && h > 0)) return { ratio: 3 / 4, kind: 'portrait' }
  const ratio = Math.min(16 / 9, Math.max(9 / 16, w / h))
  return { ratio, kind: ratio >= 1.2 ? 'landscape' : ratio > 0.84 ? 'square' : 'portrait' }
}
const PIP_WIDTH: Record<PipShape['kind'], string> = {
  portrait: 'w-[36%] max-w-[220px]',
  square: 'w-[44%] max-w-[260px]',
  landscape: 'w-[62%] max-w-[360px]',
}

const constraints = (f: Facing): MediaStreamConstraints => ({ video: { facingMode: { ideal: f } }, audio: true })
function stopAll(stream: MediaStream | null) {
  stream?.getTracks().forEach((t) => t.stop())
}

// The camera request made in React to this's own tap, picked up by the record screen as it opens.
let pending: Promise<MediaStream> | undefined
export function startCameraRequest(): void {
  if (typeof window !== 'undefined' && window.isSecureContext === false) return
  const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined
  if (!media?.getUserMedia) return
  const p = media.getUserMedia(constraints('user'))
  p.catch(() => undefined)
  pending = p
  // Never left on: if the record screen doesn't open to take it (the post can't be reacted to after all), it is released.
  setTimeout(() => {
    if (pending !== p) return
    pending = undefined
    p.then(stopAll, () => undefined)
  }, 15_000)
}
function takeCameraRequest(): Promise<MediaStream> | undefined {
  const p = pending
  pending = undefined
  return p
}

/** A piece being recorded: the original's state when it began, and (playingNow) its state since, e.g. after it ended. */
type Live = { recorder: MediaRecorder; chunks: Blob[]; mime: string; ext: string; startedAt: number; originalAtMs: number; originalPlaying: boolean; playingNow: boolean; segment: number }
type Phase = 'opening' | 'problem' | 'ready' | 'recording' | 'paused'

function makeUrl(file: File) {
  return typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : `blob:${file.name}`
}
function revoke(url: string) {
  if (typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url)
}

export function RecordReaction({
  original,
  joining,
  clips,
  onClips,
  corner,
  onCorner,
  resumeAtMs = 0,
  onDone,
  onClose,
  onUpload,
  onWrite,
  modes,
  policy = DEFAULT_POLICY,
}: {
  original: ReactionOriginal
  /** take_sequencing: segments join into one reaction (pause and resume); off, one recording, start and stop. */
  joining: boolean
  /** The recorded pieces so far (kept by the screen around this one, so Back from the preview keeps them). */
  clips: RecordedClip[]
  onClips: (next: RecordedClip[]) => void
  corner: Corner
  onCorner: (c: Corner) => void
  /** Where the original stands when coming back from the preview. */
  resumeAtMs?: number
  onDone: (clips: RecordedClip[], originalAtMs: number) => void
  onClose: () => void
  onUpload?: () => void
  onWrite?: () => void
  /** Record, Upload and Write (founder decision, Dec 16): under the record button until recording starts. */
  modes?: ReactNode
  policy?: RecorderPolicy
}) {
  const name = original.author.displayName.trim().split(/\s+/)[0] || original.author.displayName
  const isVideo = original.media?.kind === 'video'
  const originalMs = original.media?.kind === 'video' ? original.media.durationMs : null
  const links = useVideoLinks(isVideo ? original.id : null)
  const [phase, setPhase] = useState<Phase>('opening')
  const [problem, setProblem] = useState<CameraProblem | null>(null)
  const [facing, setFacing] = useState<Facing>('user')
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [canFlip, setCanFlip] = useState(false)
  const [origPlaying, setOrigPlaying] = useState(false)
  const [origAt, setOrigAt] = useState(resumeAtMs)
  const [now, setNow] = useState(Date.now())
  const [revealed, setRevealed] = useState(false)
  const [menu, setMenu] = useState(false)
  const [confirm, setConfirm] = useState<'discard' | 'undo' | null>(null)
  const [refusal, setRefusal] = useState<StartRefusal | null>(null)
  const [said, setSaid] = useState('')
  const [tip, setTip] = useState(false)
  const [drag, setDrag] = useState<{ x: number; y: number; dx: number; dy: number } | null>(null)
  // The height of the bottom controls, so the original in a bottom corner always sits clear above them.
  const bottomRef = useRef<HTMLDivElement>(null)
  const [bottomH, setBottomH] = useState(BOTTOM_MIN_PX)
  const preview = useRef<HTMLVideoElement>(null)
  const origRef = useRef<HTMLVideoElement>(null)
  const live = useRef<Live | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const attempt = useRef(0)
  const segment = useRef(clips.reduce((m, c) => Math.max(m, c.segment), 0))
  const clipsRef = useRef(clips)
  clipsRef.current = clips
  const origState = useRef({ playing: false })
  const wasPlayingAtPause = useRef(false)
  const hide = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastAnnounced = useRef(0)
  streamRef.current = stream

  const finishedMs = clips.reduce((s, c) => s + c.durationMs, 0)
  const runningMs = phase === 'recording' && live.current ? Math.max(0, now - live.current.startedAt) : 0
  const recordedMs = finishedMs + runningMs

  // ---- the camera ---------------------------------------------------------------------------------------------
  const open = useCallback(async (f: Facing, given?: Promise<MediaStream>) => {
    const mine = ++attempt.current
    stopAll(streamRef.current)
    setStream(null)
    setProblem(null)
    setPhase('opening')
    setFacing(f)
    const fail = (p: CameraProblem) => {
      if (mine !== attempt.current) return
      setProblem(p)
      setPhase('problem')
    }
    if (typeof window !== 'undefined' && window.isSecureContext === false) return fail('insecure')
    const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined
    if (!media?.getUserMedia) return fail('no_camera')
    if (typeof MediaRecorder === 'undefined' || !recordingType((t) => MediaRecorder.isTypeSupported(t))) return fail('no_recording')
    let s: MediaStream
    try {
      s = await (given ?? media.getUserMedia(constraints(f)))
    } catch (e) {
      let p = cameraProblemOf(e)
      if (p === 'denied') {
        try {
          stopAll(await media.getUserMedia({ video: { facingMode: { ideal: f } }, audio: false }))
          p = 'mic_denied'
        } catch {
          // The camera itself is refused.
        }
      }
      if (p === 'failed' || p === 'no_camera') p = (await refusedPermission('video')) ?? p
      return fail(p)
    }
    if (mine !== attempt.current) return stopAll(s)
    setStream(s)
    setPhase(clipsRef.current.length > 0 ? 'paused' : 'ready')
    try {
      const devices = (await media.enumerateDevices?.()) ?? []
      if (mine === attempt.current) setCanFlip(devices.filter((d) => d.kind === 'videoinput').length > 1)
    } catch {
      // Without a device list we don't offer flipping.
    }
  }, [])

  useEffect(() => {
    void open('user', takeCameraRequest())
    return () => {
      // Leaving the screen: the camera is released and nothing keeps recording.
      attempt.current++
      const l = live.current
      live.current = null
      if (l && l.recorder.state !== 'inactive') {
        l.recorder.onstop = null
        try {
          l.recorder.stop()
        } catch {
          // Already stopped.
        }
      }
      stopAll(streamRef.current)
      if (hide.current) clearTimeout(hide.current)
    }
  }, [open])

  useEffect(() => {
    const el = preview.current
    if (el && stream) {
      el.srcObject = stream
      void el.play?.()?.catch?.(() => undefined)
    }
  }, [stream])

  // The original starts where the member left it (paused at 0:00 the first time).
  useEffect(() => {
    const o = origRef.current
    if (!o || !links?.src) return
    try {
      o.currentTime = resumeAtMs / 1000
    } catch {
      // Not loaded yet.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [links?.src])

  // Question 3: the original's sound while the camera records.
  useEffect(() => {
    const o = origRef.current
    if (o) o.volume = policy.sound === 'lowered' && phase === 'recording' ? LOWERED_VOLUME : 1
  }, [phase, policy.sound])

  // The clock, and a whole minute announced (never every second); the 5-minute limit pauses (or stops) recording.
  useEffect(() => {
    if (phase !== 'recording') return
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [phase])
  useEffect(() => {
    if (phase !== 'recording') return
    const msg = minuteAnnouncement(lastAnnounced.current, recordedMs)
    lastAnnounced.current = recordedMs
    if (msg) setSaid(msg)
    if (recordedMs >= MAX_TOTAL_CLIP_MS) void (joining ? pauseRecording() : finish())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now])

  // ---- progressive controls -----------------------------------------------------------------------------------
  const reveal = useCallback(() => {
    setRevealed(true)
    if (hide.current) clearTimeout(hide.current)
    hide.current = setTimeout(() => setRevealed(false), REVEAL_MS)
  }, [])
  const holdRevealed = () => {
    setRevealed(true)
    if (hide.current) clearTimeout(hide.current)
  }
  const secondary = phase === 'paused' || revealed
  // The headphones tip shows once, the first time the controls are revealed while Ready (question 3).
  useEffect(() => {
    if (!revealed || phase !== 'ready' || policy.sound !== 'member' || !isVideo) return
    try {
      if (window.localStorage.getItem(TIP_KEY)) return
      window.localStorage.setItem(TIP_KEY, '1')
    } catch {
      // Private browsing: show it this once.
    }
    setTip(true)
  }, [revealed, phase, policy.sound, isVideo])
  useEffect(() => {
    if (!secondary) setTip(false)
  }, [secondary])

  // ---- recording ----------------------------------------------------------------------------------------------
  const originalNow = (): { originalAtMs: number; originalPlaying: boolean } => {
    const o = origRef.current
    const t = o ? Number(o.currentTime) : 0
    return { originalAtMs: isVideo && Number.isFinite(t) ? Math.round(t * 1000) : 0, originalPlaying: isVideo && origState.current.playing }
  }

  function begin(state: { originalAtMs: number; originalPlaying: boolean }, seg: number): boolean {
    const s = streamRef.current
    const type = typeof MediaRecorder === 'undefined' ? null : recordingType((t) => MediaRecorder.isTypeSupported(t))
    if (!s || !type) {
      setProblem('no_recording')
      setPhase('problem')
      return false
    }
    try {
      const r = new MediaRecorder(s, { mimeType: type.mime })
      const l: Live = { recorder: r, chunks: [], mime: type.mime, ext: type.ext, startedAt: Date.now(), segment: seg, playingNow: state.originalPlaying, ...state }
      r.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) l.chunks.push(e.data)
      }
      r.onerror = () => {
        live.current = null
        setProblem('failed')
        setPhase('problem')
      }
      live.current = l
      r.start(1000)
      setNow(Date.now())
      return true
    } catch {
      setProblem('failed')
      setPhase('problem')
      return false
    }
  }

  /** Ends the piece being recorded and adds it to the reaction. */
  function end(): Promise<RecordedClip[]> {
    const l = live.current
    live.current = null
    if (!l) return Promise.resolve(clipsRef.current)
    const durationMs = Math.max(1, Date.now() - l.startedAt)
    return new Promise((resolve) => {
      l.recorder.onstop = () => {
        const blob = new Blob(l.chunks, { type: l.mime.split(';')[0] })
        if (blob.size === 0) return resolve(clipsRef.current)
        const n = clipsRef.current.length + 1
        const file = new File([blob], `reaction-${n}.${l.ext}`, { type: blob.type })
        const next = [...clipsRef.current, { file, url: makeUrl(file), durationMs, originalAtMs: l.originalAtMs, originalPlaying: l.originalPlaying, segment: l.segment }]
        clipsRef.current = next
        onClips(next)
        resolve(next)
      }
      try {
        l.recorder.stop()
      } catch {
        resolve(clipsRef.current)
      }
    })
  }

  function startRecording() {
    if (phase !== 'ready' && phase !== 'paused') return
    let state = originalNow()
    // Question 1, alternative: resuming the recording plays the original again if pausing had paused it.
    if (phase === 'paused' && policy.onPause === 'pauses_too' && wasPlayingAtPause.current && isVideo) {
      setOriginal(true)
      state = { ...state, originalPlaying: true }
    }
    if (joining) {
      const no = cannotStart(clipsRef.current, state, originalMs, recordedMs)
      if (no) {
        setRefusal(no)
        setSaid(START_REFUSAL_TEXT[no])
        return
      }
    }
    setRefusal(null)
    segment.current += 1
    if (!begin(state, segment.current)) return
    lastAnnounced.current = recordedMs
    setSaid('Recording')
    setRevealed(false)
    setPhase('recording')
  }

  async function pauseRecording() {
    if (phase !== 'recording') return
    setPhase('paused')
    const next = await end()
    // Question 1: by default the original carries on; the alternative pauses it with the recording.
    wasPlayingAtPause.current = origState.current.playing
    if (policy.onPause === 'pauses_too' && origState.current.playing) setOriginal(false)
    setSaid(`Paused at ${spokenTime(next.reduce((s, c) => s + c.durationMs, 0))}`)
  }

  async function finish() {
    const next = await end()
    if (next.length === 0) return setPhase('ready')
    stopAll(streamRef.current)
    onDone(next, originalNow().originalAtMs)
  }

  function setOriginal(play: boolean) {
    const o = origRef.current
    origState.current.playing = play
    setOrigPlaying(play)
    if (!o) return
    try {
      if (play) {
        const p = o.play?.()
        if (p && typeof p.catch === 'function') p.catch(() => undefined)
      } else o.pause?.()
    } catch {
      // No media playback here.
    }
  }

  /**
   * The original's own play and pause, at any moment. While recording (joining on), the piece being recorded ends and
   * a new one begins at once with the original's new state, so the recording carries on and the published reaction
   * replays the change. When the reaction can't hold another piece, the original keeps its state and the member is told.
   */
  async function toggleOriginal(play = !origState.current.playing, fromElement = false) {
    if (!isVideo) return
    // The original reaching its end pauses it by itself: playback stops there too, so no new piece is needed.
    const endedByItself = fromElement && !play && origRef.current?.ended === true
    if (phase === 'recording' && joining && live.current && endedByItself) live.current.playingNow = false
    else if (phase === 'recording' && joining && live.current) {
      if (live.current.playingNow === play) return void (!fromElement && setOriginal(play))
      const at = originalNow().originalAtMs
      const finished: RecordedPiece = { durationMs: Math.max(1, Date.now() - live.current.startedAt), originalAtMs: live.current.originalAtMs, originalPlaying: live.current.originalPlaying }
      const no = cannotStart([...clipsRef.current, finished], { originalAtMs: at, originalPlaying: play }, originalMs, recordedMs)
      if (no) {
        // Changed by the device itself (not the member): it stands, and the recording carries on as one piece.
        if (!fromElement) {
          setRefusal(no)
          setSaid(START_REFUSAL_TEXT[no])
        }
        return
      }
      const seg = live.current.segment
      if (!fromElement) setOriginal(play)
      else origState.current.playing = play
      await end()
      begin({ originalAtMs: at, originalPlaying: play }, seg)
      setSaid(play ? `${name}'s video playing` : `${name}'s video paused`)
      return
    }
    if (!fromElement) setOriginal(play)
    else {
      origState.current.playing = play
      setOrigPlaying(play)
    }
    setRefusal(null)
  }

  function undoLast() {
    const list = clipsRef.current
    if (list.length === 0) return
    const last = list[list.length - 1].segment
    const removed = list.filter((c) => c.segment === last)
    removed.forEach((c) => revoke(c.url))
    const next = list.filter((c) => c.segment !== last)
    clipsRef.current = next
    onClips(next)
    // The original goes back to where that segment began, paused, so the member can record it again.
    if (isVideo && removed[0]) {
      setOriginal(false)
      try {
        if (origRef.current) origRef.current.currentTime = removed[0].originalAtMs / 1000
      } catch {
        // Not seekable.
      }
      setOrigAt(removed[0].originalAtMs)
    }
    setRefusal(null)
    setSaid(`Last segment removed, ${clock(next.reduce((s, c) => s + c.durationMs, 0))} recorded`)
    if (next.length === 0) setPhase('ready')
  }

  function close() {
    if (clipsRef.current.length > 0 || phase === 'recording') return setConfirm('discard')
    onClose()
  }

  // ---- the original's corner: drag it anywhere, it settles in the nearest corner ------------------------------------
  function onDragStart(e: ReactPointerEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest('button')) return
    e.currentTarget.setPointerCapture?.(e.pointerId)
    setDrag({ x: e.clientX, y: e.clientY, dx: 0, dy: 0 })
  }
  function onDragMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (drag) setDrag({ ...drag, dx: e.clientX - drag.x, dy: e.clientY - drag.y })
  }
  function onDragEnd(e: ReactPointerEvent<HTMLDivElement>) {
    if (!drag) return
    setDrag(null)
    if (Math.abs(drag.dx) < 8 && Math.abs(drag.dy) < 8) return
    const w = typeof window !== 'undefined' ? window.innerWidth : 390
    const h = typeof window !== 'undefined' ? window.innerHeight : 844
    const top = e.clientY < h / 2
    const left = e.clientX < w / 2
    onCorner(`${top ? 'top' : 'bottom'}-${left ? 'left' : 'right'}` as Corner)
  }

  // The bottom controls' height, read after every render (they grow when paused, with a refusal or a tip) and on
  // resize, so the original in a bottom corner never covers them.
  const readBottom = useCallback(() => {
    const h = bottomRef.current?.offsetHeight ?? 0
    if (h > 0) setBottomH((prev) => (Math.abs(prev - h) > 1 ? h : prev))
  }, [])
  useLayoutEffect(readBottom)
  const showingCamera = !(phase === 'problem' && problem)
  useEffect(() => {
    const el = bottomRef.current
    if (!showingCamera || !el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(readBottom)
    ro.observe(el)
    return () => ro.disconnect()
  }, [showingCamera, readBottom])

  // ---- what shows ----------------------------------------------------------------------------------------------
  if (phase === 'problem' && problem)
    return createPortal(
      <CameraHelp
        problem={problem}
        onRetry={() => void open(facing)}
        onUpload={onUpload}
        onWrite={onWrite}
        onClose={onClose}
      />,
      document.body,
    )

  const front = facing === 'user'
  const pipPost = { id: original.id, media: original.media, author: original.author, body: original.body } as Post
  const shape = pipShape(original.media)
  const ring = Math.min(1, recordedMs / MAX_TOTAL_CLIP_MS)
  const C = 2 * Math.PI * 42
  const recording = phase === 'recording'
  const paused = phase === 'paused'
  const ready = phase === 'ready'
  // Nothing recorded yet and not recording: the moment to switch to Upload or Write.
  const startable = (ready || phase === 'opening') && clips.length === 0
  const bigLabel = recording ? (joining ? 'Pause recording' : 'Stop recording') : paused ? 'Resume recording' : 'Start recording'
  const bigWord = recording ? (joining ? 'Pause' : 'Stop') : paused ? 'Resume' : 'Record'
  const canResume = paused && refusal === null
  const fade = (on: boolean) => clsx('transition-opacity duration-300', on ? 'opacity-100' : 'pointer-events-none opacity-0')

  return createPortal(
    <section
      role="dialog"
      aria-modal="true"
      aria-label={`Record a reaction to ${name}'s ${isVideo ? 'video' : original.media?.kind === 'photo' ? 'photo' : 'post'}`}
      className="fixed inset-0 z-50 h-dvh w-full overflow-hidden bg-surface-media text-on-media"
      data-testid="reaction-recorder"
      data-phase={phase}
      data-revealed={secondary ? '' : undefined}
    >
      {/* The camera, edge to edge. A tap on it reveals the secondary controls. */}
      <video
        ref={preview}
        muted
        playsInline
        autoPlay
        aria-hidden="true"
        onClick={reveal}
        className={clsx('absolute inset-0 h-full w-full object-cover', front && '-scale-x-100')}
        data-testid="reaction-camera"
      />
      <button type="button" className="absolute inset-0 h-full w-full cursor-default" onClick={reveal} aria-hidden="true" tabIndex={-1} data-testid="reaction-reveal" />
      <p className="sr-only" aria-live="polite" data-testid="reaction-announce">
        {said}
      </p>

      {/* Top: close, the status, flip. */}
      <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-2 px-3 pt-[max(12px,env(safe-area-inset-top))]">
        <button type="button" onClick={close} className="grid size-12 place-items-center rounded-full bg-scrim" aria-label="Close" data-testid="reaction-close">
          <X className="size-6" aria-hidden="true" />
        </button>
        <p
          className={clsx('mt-1.5 flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-meta font-bold tabular-nums', recording ? 'bg-danger text-on-media' : 'bg-scrim')}
          data-testid="reaction-status"
        >
          {recording ? (
            <>
              <span className="size-2 rounded-full bg-on-media" aria-hidden="true" /> Recording {clock(recordedMs)}
            </>
          ) : paused ? (
            <>
              <Pause className="size-4" aria-hidden="true" /> Paused {clock(recordedMs)}
            </>
          ) : phase === 'opening' ? (
            'Opening the camera…'
          ) : (
            `Reacting to ${name}`
          )}
        </p>
        <div className="size-12">
          {canFlip && !recording && (
            <button
              type="button"
              onClick={() => void open(front ? 'environment' : 'user')}
              onFocus={holdRevealed}
              onBlur={reveal}
              className={clsx('grid size-12 place-items-center rounded-full bg-scrim', fade(secondary))}
              aria-label={front ? 'Switch to the rear camera' : 'Switch to the front camera'}
              data-testid="reaction-flip"
            >
              <RefreshCw className="size-5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* The original, in its corner, with its own play and pause. */}
      <div
        className={clsx('absolute z-10 touch-none select-none overflow-hidden rounded-2xl border-2 border-on-media bg-surface-media shadow-lg', PIP_WIDTH[shape.kind], CORNER_CLASS[corner], corner.startsWith('top') && 'mt-[calc(64px+env(safe-area-inset-top))]')}
        style={{
          // In a bottom corner: just above the bottom controls (their gradient's top part holds no control).
          ...(corner.startsWith('bottom') ? { marginBottom: Math.max(0, bottomH - BOTTOM_FADE_PX) + PIP_GAP_PX } : {}),
          ...(drag ? { transform: `translate(${drag.dx}px, ${drag.dy}px)` } : {}),
        }}
        onPointerDown={onDragStart}
        onPointerMove={onDragMove}
        onPointerUp={onDragEnd}
        onPointerCancel={() => setDrag(null)}
        role="group"
        aria-label={`${name}'s ${isVideo ? 'video' : 'post'}, ${CORNER_NAME[corner]}`}
        data-testid="reaction-pip"
        data-corner={corner}
        data-shape={shape.kind}
      >
        {isVideo ? (
          <video
            ref={origRef}
            src={links?.src ?? undefined}
            poster={links?.poster ?? undefined}
            playsInline
            preload="auto"
            onPlay={() => void toggleOriginal(true, true)}
            onPause={() => void toggleOriginal(false, true)}
            onTimeUpdate={(e) => setOrigAt(Math.round(Number(e.currentTarget.currentTime) * 1000) || 0)}
            className="block w-full bg-surface-media object-contain"
            style={{ aspectRatio: String(shape.ratio) }}
            data-testid="reaction-pip-video"
          />
        ) : original.media?.kind === 'photo' ? (
          <span className="relative block" style={{ aspectRatio: String(shape.ratio) }} data-testid="reaction-pip-photo">
            <PhotoThumb post={pipPost} />
          </span>
        ) : (
          <p className="aspect-[3/4] overflow-hidden bg-surface-card p-2 text-caption text-text-primary">{original.body}</p>
        )}
        <p className="absolute inset-x-0 top-0 truncate px-2 pt-1 text-caption font-bold [text-shadow:0_1px_2px_rgb(0_0_0/0.6)]">{name}</p>
        {isVideo && (
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 p-1.5">
            <button
              type="button"
              onClick={() => void toggleOriginal()}
              className="grid size-11 place-items-center rounded-full bg-scrim"
              aria-label={origPlaying ? `Pause ${name}'s video` : `Play ${name}'s video`}
              aria-pressed={origPlaying}
              data-testid="reaction-pip-toggle"
            >
              {origPlaying ? <Pause className="size-5" aria-hidden="true" /> : <Play className="size-5" aria-hidden="true" />}
            </button>
            <span className="text-caption font-semibold tabular-nums [text-shadow:0_1px_2px_rgb(0_0_0/0.6)]" aria-hidden="true">
              {clock(origAt)}
            </span>
          </div>
        )}
        <button
          type="button"
          onClick={() => setMenu((m) => !m)}
          onFocus={holdRevealed}
          onBlur={reveal}
          aria-haspopup="menu"
          aria-expanded={menu}
          className={clsx('absolute right-1 top-5 grid size-11 place-items-center rounded-full bg-scrim', fade(secondary || menu))}
          aria-label={`Move ${name}'s video`}
          data-testid="reaction-pip-move"
        >
          <Move className="size-4" aria-hidden="true" />
        </button>
      </div>
      {menu && (
        <div role="menu" aria-label={`Move ${name}'s video`} className="absolute inset-x-6 top-1/3 z-20 grid gap-1 rounded-media bg-surface-elevated p-1.5 text-text-primary shadow-sheet" data-testid="reaction-pip-menu">
          {CORNERS.filter((c) => c !== corner).map((c) => (
            <button
              key={c}
              type="button"
              role="menuitem"
              onClick={() => {
                onCorner(c)
                setMenu(false)
                setSaid(`${name}'s video moved to the ${CORNER_NAME[c]}`)
              }}
              className="min-h-11 rounded-xl px-3 text-left text-body font-semibold hover:bg-surface-inset"
              data-testid={`reaction-move-${c}`}
            >
              Move to {CORNER_NAME[c]}
            </button>
          ))}
        </div>
      )}

      {/* Bottom: hints, the segments so far, the one big button, and (paused) Undo and Done. */}
      <div ref={bottomRef} className="absolute inset-x-0 bottom-0 grid gap-3 bg-gradient-to-t from-surface-media/80 to-transparent px-4 pb-[max(20px,env(safe-area-inset-bottom))] pt-10" data-testid="reaction-bottom">
        {refusal && (
          <p className="mx-auto max-w-sm rounded-xl bg-scrim px-3 py-2 text-center text-meta font-semibold" data-testid="reaction-refusal">
            {START_REFUSAL_TEXT[refusal]}
          </p>
        )}
        {tip && (
          <p className={clsx('mx-auto flex items-center gap-2 rounded-full bg-scrim px-3.5 py-2 text-meta', fade(secondary))} data-testid="reaction-tip">
            <Headphones className="size-4" aria-hidden="true" /> Tip: headphones keep {name}&apos;s sound out of your recording
          </p>
        )}
        {ready && isVideo && (
          <p className={clsx('text-center text-meta', fade(secondary))} data-testid="reaction-drag-hint">
            Drag {name}&apos;s video to any corner
          </p>
        )}
        {recording && joining && (
          <p className={clsx('text-center text-meta', fade(secondary))}>Tap Pause to pause. You can carry on afterwards.</p>
        )}
        {paused && (
          <div className="grid gap-2" data-testid="reaction-segments">
            {/* The segments so far, with Undo last segment beside them: one line, well away from Resume. */}
            <div className="flex min-h-12 items-center gap-3">
              <div className="flex h-1.5 min-w-0 flex-1 gap-1" aria-hidden="true">
                {groupSegments(clips).map((ms, k) => (
                  <span key={k} className="rounded-full bg-sp-secondary" style={{ flexGrow: ms }} />
                ))}
                <span className="rounded-full bg-on-media/30" style={{ flexGrow: Math.max(0, MAX_TOTAL_CLIP_MS - recordedMs) }} />
              </div>
              {policy.undo && (
                <button
                  type="button"
                  onClick={() => setConfirm('undo')}
                  disabled={clips.length === 0}
                  className="flex min-h-12 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-scrim px-3.5 text-meta font-bold disabled:opacity-50"
                  data-testid="reaction-undo"
                >
                  <Undo2 className="size-4" aria-hidden="true" /> Undo last segment
                </button>
              )}
            </div>
            <p className="flex items-center justify-center gap-2 text-meta font-semibold">
              <Link2 className="size-4 text-sp-secondary" aria-hidden="true" /> Carry on and it joins this same reaction
            </p>
          </div>
        )}
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3" data-testid="reaction-controls">
          <div aria-hidden="true" />
          <div className="grid justify-items-center gap-1">
            <button
              type="button"
              onClick={() => (recording ? void (joining ? pauseRecording() : finish()) : startRecording())}
              disabled={phase === 'opening' || (paused && !canResume)}
              className="relative grid size-[88px] place-items-center rounded-full disabled:opacity-50"
              aria-label={bigLabel}
              data-testid="reaction-record"
            >
              <svg viewBox="0 0 88 88" className="absolute inset-0 size-full -rotate-90" aria-hidden="true">
                <circle cx="44" cy="44" r="42" fill="none" strokeWidth="4" className="stroke-on-media/40" />
                <circle cx="44" cy="44" r="42" fill="none" strokeWidth="4" strokeDasharray={C} strokeDashoffset={C * (1 - ring)} className="stroke-on-media" />
              </svg>
              <span className={clsx('grid place-items-center bg-danger transition-all', recording ? 'size-9 rounded-lg' : 'size-[68px] rounded-full')} aria-hidden="true" />
            </button>
            {/* Before recording, the modes below name it (Record is selected there), so the button needs no word. */}
            {!(startable && modes) && (
              <span className="text-meta font-bold" aria-hidden="true">
                {bigWord}
              </span>
            )}
          </div>
          <div className="justify-self-end">
            {paused && (
              <button
                type="button"
                onClick={() => void finish()}
                className="flex min-h-[52px] items-center gap-2 rounded-full bg-surface-card px-5 text-subhead font-bold text-text-primary"
                aria-label="Done, preview your reaction"
                data-testid="reaction-done"
              >
                <Check className="size-5" aria-hidden="true" /> Done
              </button>
            )}
          </div>
        </div>
        {startable && modes}
      </div>

      <ConfirmSheet
        open={confirm === 'discard'}
        title="Discard this reaction?"
        description="What you've recorded so far will be removed."
        confirmLabel="Discard"
        busyLabel="Discarding…"
        onConfirm={async () => {
          await end()
          clipsRef.current.forEach((c) => revoke(c.url))
          clipsRef.current = []
          onClips([])
          onClose()
        }}
        onClose={() => setConfirm(null)}
        testId="reaction-discard"
      />
      <ConfirmSheet
        open={confirm === 'undo'}
        title="Remove the last segment?"
        description="Only what you recorded since you last pressed Record or Resume is removed."
        confirmLabel="Remove"
        busyLabel="Removing…"
        onConfirm={async () => undoLast()}
        onClose={() => setConfirm(null)}
        testId="reaction-undo-confirm"
      />
    </section>,
    document.body,
  )
}

/** The recorded time of each segment, in order (a segment may hold several pieces). */
export function groupSegments(clips: Array<{ segment: number; durationMs: number }>): number[] {
  const out: number[] = []
  let last: number | null = null
  for (const c of clips) {
    if (c.segment === last) out[out.length - 1] += c.durationMs
    else out.push(c.durationMs)
    last = c.segment
  }
  return out
}

const TAB_NAME: Record<Device, string> = { android: 'Android (Chrome)', iphone: 'iPhone (Safari)', desktop: 'Computer' }

/**
 * The camera can't be used: a light screen (never a black box) with a way forward. Refused access gives the steps for
 * the member's own device, the other phone a tab away; Try again asks again without leaving; Upload and Write keep
 * the reaction going.
 */
export function CameraHelp({
  problem,
  onRetry,
  onUpload,
  onWrite,
  onClose,
  device: given,
}: {
  problem: CameraProblem
  onRetry: () => void
  onUpload?: () => void
  onWrite?: () => void
  onClose: () => void
  device?: Device
}) {
  const own = given ?? (typeof navigator === 'undefined' ? 'desktop' : deviceOf(navigator.userAgent, navigator.maxTouchPoints ?? 0))
  const [device, setDevice] = useState<Device>(own)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  const refused = problem === 'denied' || problem === 'mic_denied'
  const title =
    problem === 'denied' ? 'Camera access is off' : problem === 'mic_denied' ? 'The microphone is off' : problem === 'in_use' ? 'Your camera is in use by another app' : "The camera can't be used here"
  const body =
    problem === 'denied'
      ? 'To record a reaction, Splitpost needs your camera and microphone. You can turn them on in a few taps.'
      : problem === 'mic_denied'
        ? 'A recorded reaction needs sound, so Splitpost needs your microphone as well. You can turn it on in a few taps.'
        : CAMERA_PROBLEM_TEXT[problem].replace(/ To use a photo or video you already have.*$/, '')
  const tabs: Device[] = own === 'desktop' ? ['desktop', 'android', 'iphone'] : own === 'iphone' ? ['iphone', 'android'] : ['android', 'iphone']
  const retry = problem !== 'insecure' && problem !== 'no_camera' && problem !== 'no_recording'
  return (
    <section
      role="dialog"
      aria-modal="true"
      aria-labelledby="camera-help-title"
      className="fixed inset-0 z-50 h-dvh overflow-y-auto bg-surface-page text-text-primary"
      data-testid="camera-help"
      data-problem={problem}
    >
      <div className="mx-auto grid max-w-md gap-4 px-5 pb-[max(24px,env(safe-area-inset-bottom))] pt-[max(16px,env(safe-area-inset-top))]">
        <button type="button" onClick={onClose} className="grid size-12 place-items-center rounded-full bg-surface-inset" aria-label="Close" data-testid="camera-help-close">
          <X className="size-6" aria-hidden="true" />
        </button>
        <h1 id="camera-help-title" ref={heading} tabIndex={-1} className="font-display text-title font-extrabold outline-none">
          {title}
        </h1>
        <p className="text-body text-text-secondary">{body}</p>
        {refused && (
          <>
            <div role="tablist" aria-label="Your device" className="flex gap-1 rounded-full bg-surface-inset p-1">
              {tabs.map((d) => (
                <button
                  key={d}
                  type="button"
                  role="tab"
                  aria-selected={device === d}
                  onClick={() => setDevice(d)}
                  className={clsx('min-h-11 flex-1 rounded-full px-3 text-meta font-semibold', device === d ? 'bg-surface-card text-text-primary shadow-sm' : 'text-text-secondary')}
                  data-testid={`camera-help-tab-${d}`}
                >
                  {TAB_NAME[d]}
                </button>
              ))}
            </div>
            <ol role="tabpanel" className="grid list-decimal gap-2 pl-5 text-body" data-testid="camera-help-steps" data-device={device}>
              {enableSteps(device, true).map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          </>
        )}
        <div className="grid gap-2.5">
          {retry && (
            <button type="button" onClick={onRetry} className={clsx(buttonClass('primary', 'lg'), 'min-h-[52px] w-full')} data-testid="camera-help-retry">
              <RefreshCw className="size-4" aria-hidden="true" /> Try again
            </button>
          )}
          {onUpload && (
            <button type="button" onClick={onUpload} className={clsx(buttonClass('secondary', 'lg'), 'min-h-[52px] w-full')} data-testid="camera-help-upload">
              <Upload className="size-4" aria-hidden="true" /> Upload instead
            </button>
          )}
          {onWrite && (
            <button type="button" onClick={onWrite} className={clsx(buttonClass('secondary', 'lg'), 'min-h-[52px] w-full')} data-testid="camera-help-write">
              <PenLine className="size-4" aria-hidden="true" /> Write instead
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
