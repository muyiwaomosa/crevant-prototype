import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { Camera, Circle, Square, Video, X } from 'lucide-react'
import { buttonClass } from '../components/ui'
import type { Post, ReactionOriginal } from './api'
import { PhotoThumb } from './media'
import { PostVideo } from './video'
import { MAX_SECONDS } from './videoPrep'

/**
 * SP-PRODUCT-004 3.2 (take_capture): record a take's photo or video with the device camera and microphone, with the
 * original playing in a small window while recording. The result is an ordinary file handed to the composer, which
 * prepares and checks it exactly as a chosen file (the same types, size, length and upload). Nothing of the original is
 * copied into the recording, and the original's video never counts towards a qualified completion here.
 *
 * Real cameras can't be exercised in CI; the tests use a fake stream and recorder. Real device checks on Staging are
 * still needed before this is called proven.
 */

type Kind = 'photo' | 'video'
type Problem = 'denied' | 'no_camera' | 'failed'

const PROBLEM_TEXT: Record<Problem, string> = {
  denied: "Splitpost can't use your camera. Allow camera access in your browser settings, or choose a file instead.",
  no_camera: "This device has no camera Splitpost can use. Choose a file instead.",
  failed: "The camera stopped unexpectedly. Try again, or choose a file instead.",
}

/** The first recording format the browser offers, MP4 first (the pipeline converts any it can read). */
export function recordingType(isSupported: (t: string) => boolean): { mime: string; ext: string } | null {
  for (const [mime, ext] of [
    ['video/mp4', 'mp4'],
    ['video/webm;codecs=vp9,opus', 'webm'],
    ['video/webm;codecs=vp8,opus', 'webm'],
    ['video/webm', 'webm'],
  ] as const) {
    try {
      if (isSupported(mime)) return { mime, ext }
    } catch {
      // A browser that throws for a type simply doesn't offer it.
    }
  }
  return null
}

function problemOf(e: unknown): Problem {
  const name = (e as { name?: string } | null)?.name
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied'
  if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'NotReadableError') return 'no_camera'
  return 'failed'
}

function stopAll(stream: MediaStream | null) {
  stream?.getTracks().forEach((t) => t.stop())
}

export function TakeCapture({
  original,
  photos,
  videos,
  onFile,
  disabled = false,
  showOriginal = true,
  videoLabel = 'Record video',
}: {
  original: ReactionOriginal
  photos: boolean
  videos: boolean
  /** The recording, and for a video how long it ran (measured here; the server measures the stored file again). */
  onFile: (file: File, meta?: { durationMs: number }) => void
  disabled?: boolean
  /** SP-PRODUCT-004 3.3: false for a piece recorded before the original, so the original never has to play first. */
  showOriginal?: boolean
  videoLabel?: string
}) {
  const [kind, setKind] = useState<Kind | null>(null)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [recording, setRecording] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const preview = useRef<HTMLVideoElement>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[]>([])
  const recordStart = useRef(0)
  const live = useRef<MediaStream | null>(null)
  live.current = stream

  // The camera is always released when the panel closes or the screen is left.
  useEffect(() => () => stopAll(live.current), [])
  useEffect(() => {
    const el = preview.current
    if (el && stream) {
      el.srcObject = stream
      void el.play?.()?.catch?.(() => undefined)
    }
  }, [stream])
  useEffect(() => {
    if (!recording) return
    const started = Date.now()
    const t = setInterval(() => {
      const s = Math.floor((Date.now() - started) / 1000)
      setSeconds(s)
      // The pipeline refuses anything longer, so recording stops at the limit.
      if (s >= MAX_SECONDS) recorder.current?.stop()
    }, 250)
    return () => clearInterval(t)
  }, [recording])

  if (!photos && !videos) return null

  async function open(k: Kind) {
    setProblem(null)
    const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined
    if (!media?.getUserMedia) return setProblem('no_camera')
    try {
      const s = await media.getUserMedia({ video: { facingMode: 'user' }, audio: k === 'video' })
      setKind(k)
      setStream(s)
    } catch (e) {
      setProblem(problemOf(e))
    }
  }

  function close() {
    if (recorder.current && recorder.current.state !== 'inactive') {
      recorder.current.onstop = null
      recorder.current.stop()
    }
    recorder.current = null
    stopAll(stream)
    setStream(null)
    setKind(null)
    setRecording(false)
    setSeconds(0)
  }

  async function snap() {
    const el = preview.current
    if (!el) return
    const canvas = document.createElement('canvas')
    canvas.width = el.videoWidth || 1280
    canvas.height = el.videoHeight || 720
    const ctx = canvas.getContext('2d')
    if (!ctx) return setProblem('failed')
    ctx.drawImage(el, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob((b) => r(b), 'image/jpeg', 0.92))
    if (!blob) return setProblem('failed')
    close()
    onFile(new File([blob], 'take-photo.jpg', { type: 'image/jpeg' }))
  }

  function start() {
    if (!stream) return
    const type = typeof MediaRecorder === 'undefined' ? null : recordingType((t) => MediaRecorder.isTypeSupported(t))
    if (!type) return setProblem('no_camera')
    try {
      const r = new MediaRecorder(stream, { mimeType: type.mime })
      chunks.current = []
      r.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.current.push(e.data)
      }
      r.onstop = () => {
        const blob = new Blob(chunks.current, { type: type.mime.split(';')[0] })
        chunks.current = []
        close()
        if (blob.size > 0) onFile(new File([blob], `take-video.${type.ext}`, { type: blob.type }), { durationMs: Math.max(1, Date.now() - recordStart.current) })
        else setProblem('failed')
      }
      r.onerror = () => {
        close()
        setProblem('failed')
      }
      recorder.current = r
      recordStart.current = Date.now()
      r.start(1000)
      setSeconds(0)
      setRecording(true)
    } catch {
      setProblem('failed')
    }
  }

  const pipPost = { id: original.id, media: original.media, author: original.author, body: original.body } as Post
  const mmss = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

  if (!stream) {
    return (
      <div className="grid gap-2" data-testid="take-capture">
        <div className="flex flex-wrap gap-2">
          {photos && (
            <button type="button" disabled={disabled} onClick={() => void open('photo')} className={clsx(buttonClass('secondary', 'sm'), 'h-11')} data-testid="capture-open-photo">
              <Camera className="size-4" aria-hidden="true" /> Record photo
            </button>
          )}
          {videos && (
            <button type="button" disabled={disabled} onClick={() => void open('video')} className={clsx(buttonClass('secondary', 'sm'), 'h-11')} data-testid="capture-open-video">
              <Video className="size-4" aria-hidden="true" /> {videoLabel}
            </button>
          )}
        </div>
        {problem && (
          <p role="alert" className="text-meta text-danger" data-testid="capture-problem" data-problem={problem}>
            {PROBLEM_TEXT[problem]}
          </p>
        )}
      </div>
    )
  }

  return (
    <section className="grid gap-2" aria-label={kind === 'photo' ? 'Record a photo' : 'Record a video'} data-testid="take-capture" data-capturing={kind ?? undefined}>
      <div className="relative overflow-hidden rounded-media bg-ink-900">
        <video ref={preview} muted playsInline autoPlay className="block aspect-[4/5] max-h-[60vh] w-full -scale-x-100 object-cover" data-testid="capture-preview" />
        {showOriginal && original.media && (
          <div
            className="absolute right-2 top-2 w-[34%] overflow-hidden rounded-xl border-2 border-paper shadow-lg"
            aria-label={`Original by ${original.author.displayName}, playing while you record`}
            data-testid="capture-original-pip"
          >
            {original.media.kind === 'video' ? (
              <PostVideo post={pipPost} bleed counted={false} />
            ) : (
              <span className="relative block aspect-square">
                <PhotoThumb post={pipPost} />
              </span>
            )}
          </div>
        )}
        {recording && (
          <p className="absolute left-2 top-2 flex items-center gap-1.5 rounded-full bg-ink-900/70 px-2.5 py-1 text-caption font-semibold text-paper" aria-live="polite" data-testid="capture-timer">
            <Circle className="size-2.5 fill-danger text-danger" aria-hidden="true" /> {mmss}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {kind === 'photo' && (
          <button type="button" onClick={() => void snap()} className={clsx(buttonClass('primary', 'sm'), 'h-11')} data-testid="capture-snap">
            <Camera className="size-4" aria-hidden="true" /> Take photo
          </button>
        )}
        {kind === 'video' && !recording && (
          <button type="button" onClick={start} className={clsx(buttonClass('primary', 'sm'), 'h-11')} data-testid="capture-start">
            <Circle className="size-4" aria-hidden="true" /> Start recording
          </button>
        )}
        {kind === 'video' && recording && (
          <button type="button" onClick={() => recorder.current?.stop()} className={clsx(buttonClass('primary', 'sm'), 'h-11')} data-testid="capture-stop">
            <Square className="size-4" aria-hidden="true" /> Stop and use
          </button>
        )}
        <button type="button" onClick={close} className={clsx(buttonClass('secondary', 'sm'), 'h-11')} data-testid="capture-cancel">
          <X className="size-4" aria-hidden="true" /> Cancel
        </button>
      </div>
      <p className="text-caption text-sp-muted">
        Only your camera is recorded. The original stays credited to its creator and is never copied into your take.
      </p>
    </section>
  )
}
