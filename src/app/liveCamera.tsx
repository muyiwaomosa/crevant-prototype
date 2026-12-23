import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import clsx from 'clsx'
import { Camera, CameraOff, Circle, Images, RefreshCw, RotateCcw, Square, Check, Type, Video, X } from 'lucide-react'
import { buttonClass } from '../components/ui'
import type { Post, ReactionOriginal } from './api'
import { PhotoThumb } from './media'
import { PostVideo } from './video'
import { MAX_SECONDS } from './videoPrep'
import { useFullScreenLayer } from './memberChrome'

/**
 * SP-PRODUCT-004 (founder decision, Dec 14): the one live camera, used by Create Post and React to this alike.
 *
 * Camera and Library are separate: this only ever opens a live viewfinder (getUserMedia). It never falls back to a
 * file picker or the photo library; when the camera can't be used it says why, and the member chooses Library
 * themselves if they want media they already have.
 *
 * Photo and video modes, front and rear cameras where the device has both (rear by default for a post, front for a
 * take), a recording timer with the limit, and a review step (retake or use) before anything is handed over. What it
 * hands over is an ordinary file: the composer prepares and checks it exactly as a chosen file (the same types, size,
 * length, daily limits and upload), so no media safeguard is bypassed. Nothing of an original is copied into a take.
 *
 * Real cameras can't be exercised in CI (tests use a fake stream and recorder); real iPhone and Android checks on
 * Staging are part of acceptance.
 */

export type CameraKind = 'photo' | 'video'
export type Facing = 'user' | 'environment'
export type CameraProblem = 'denied' | 'mic_denied' | 'no_camera' | 'in_use' | 'insecure' | 'no_recording' | 'failed'

const OWN = 'To use a photo or video you already have, choose it from your library instead.'

export const CAMERA_PROBLEM_TEXT: Record<CameraProblem, string> = {
  denied: `Camera access is turned off for Splitpost. Allow the camera in your browser or device settings, then try again. ${OWN}`,
  mic_denied: 'Video needs the microphone so your recording has sound. Allow the microphone in your browser or device settings, or switch to Photo.',
  no_camera: `We couldn't find a camera Splitpost can use on this device. ${OWN}`,
  in_use: 'Another app is using the camera. Close it, then try again.',
  insecure: `The camera only works over a secure connection. ${OWN}`,
  no_recording: `This browser can't record video. Switch to Photo, or ${OWN.charAt(0).toLowerCase()}${OWN.slice(1)}`,
  failed: `The camera stopped unexpectedly. Try again. ${OWN}`,
}

/**
 * SP-PRODUCT-007 (founder decision, Dec 23): on Create, when the camera couldn't be reached and the browser's answer
 * is uncertain (a refusal, or a vague error the browser pairs with "denied"), a simple, friendly message, with the
 * device's steps below it and the member's own choices: Try again, Choose from library, Write a text post. The
 * permission logic itself is unchanged; this is wording only. A device with no camera keeps its own message.
 */
export const CREATE_CAMERA_UNCERTAIN_TITLE = "We couldn't access your camera."
export const CREATE_CAMERA_UNCERTAIN_TEXT = 'Check your camera permissions or choose another way to post.'
const createProblemTitle = (problem: CameraProblem | null) =>
  problem === 'mic_denied' ? 'Microphone access is off' : problem === 'denied' ? CREATE_CAMERA_UNCERTAIN_TITLE : "The camera isn't available"
const createProblemText = (problem: CameraProblem) => (problem === 'denied' ? CREATE_CAMERA_UNCERTAIN_TEXT : CAMERA_PROBLEM_TEXT[problem])

/**
 * The first recording format the browser offers that the publishing pipeline can read: H.264 in MP4 first (Safari's
 * own, and passed through when the sound is AAC), then VP9 or VP8 in WebM. A bare "video/mp4" comes only after those:
 * Chrome records it as VP9 in MP4 with a level of 0 in the file, which no video decoder accepts, so the video could be
 * recorded but never shared ("We couldn't read that video").
 */
export function recordingType(isSupported: (t: string) => boolean): { mime: string; ext: string } | null {
  for (const [mime, ext] of [
    ['video/mp4;codecs=avc1,mp4a.40.2', 'mp4'],
    ['video/mp4;codecs=avc1,opus', 'mp4'],
    ['video/mp4;codecs=avc1', 'mp4'],
    ['video/webm;codecs=vp9,opus', 'webm'],
    ['video/webm;codecs=vp8,opus', 'webm'],
    ['video/mp4', 'mp4'],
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

export function cameraProblemOf(e: unknown): CameraProblem {
  const name = (e as { name?: string } | null)?.name
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') return 'denied'
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') return 'in_use'
  if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'DevicesNotFoundError') return 'no_camera'
  return 'failed'
}

/** 'denied' or 'mic_denied' when the browser says the member refused the camera or the microphone; null when unknown. */
export async function refusedPermission(k: CameraKind): Promise<CameraProblem | null> {
  const perms = typeof navigator !== 'undefined' ? navigator.permissions : undefined
  if (!perms?.query) return null
  const state = async (name: string) => {
    try {
      return (await perms.query({ name } as unknown as PermissionDescriptor)).state
    } catch {
      return null
    }
  }
  if ((await state('camera')) === 'denied') return 'denied'
  if (k === 'video' && (await state('microphone')) === 'denied') return 'mic_denied'
  return null
}

/** The kind the camera opens in: the one asked for when it's allowed, else photo, else video. */
export function firstKind(photos: boolean, videos: boolean, startKind?: CameraKind): CameraKind {
  return startKind && (startKind === 'photo' ? photos : videos) ? startKind : photos ? 'photo' : 'video'
}

const constraints = (k: CameraKind, f: Facing): MediaStreamConstraints => ({ video: { facingMode: { ideal: f } }, audio: k === 'video' })

/**
 * Asks for the camera (and, for video, the microphone) right away. Call it inside the Capture tap itself: browsers,
 * iPhone Safari above all, show their own permission prompt most reliably when the request comes straight from the
 * member's tap. The camera screen then waits for this answer instead of asking again.
 */
export function requestCamera(k: CameraKind, f: Facing): Promise<MediaStream> | undefined {
  if (typeof window !== 'undefined' && window.isSecureContext === false) return undefined
  const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined
  if (!media?.getUserMedia) return undefined
  const p = media.getUserMedia(constraints(k, f))
  p.catch(() => undefined) // answered by the camera screen; never an unhandled rejection
  return p
}

export type Device = 'iphone' | 'android' | 'desktop'
export function deviceOf(ua: string, touchPoints = 0): Device {
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)) return 'iphone'
  if (/Android/.test(ua)) return 'android'
  return 'desktop'
}

/** How to turn access back on after it was refused, for the device in hand. */
export function enableSteps(device: Device, mic: boolean): string[] {
  const what = mic ? 'Camera and Microphone' : 'Camera'
  if (device === 'iphone')
    return [
      'Tap the aA button in the address bar, then Website Settings.',
      `Set ${what} to Allow.`,
      'Come back here and tap Try again.',
      `Still blocked? Open the Settings app, then Safari (under Apps on newer iPhones), then ${what}, and choose Ask or Allow.`,
    ]
  if (device === 'android')
    return [
      'Tap the settings icon to the left of the web address.',
      `Tap Permissions and turn on ${what}.`,
      'Come back here and tap Try again.',
      `Still blocked? Open your phone's Settings, then Apps, Chrome, Permissions, and allow ${what}.`,
    ]
  return [
    'Click the icon to the left of the web address.',
    `Allow ${what} for this site.`,
    'Come back here and click Try again.',
  ]
}

function stopAll(stream: MediaStream | null) {
  stream?.getTracks().forEach((t) => t.stop())
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

type Review = { file: File; url: string; kind: CameraKind; durationMs?: number }
/** What the camera hands over the moment a photo is taken or a recording stops (the camera is already released). */
export type Captured = { file: File; kind: CameraKind; durationMs?: number }

/**
 * The live camera itself, shared by the camera in the composer (LiveCamera) and the full-screen camera on Create
 * (FullScreenCamera): opening (with the request made in the member's tap), the problems, switching cameras, taking a
 * photo, recording to the existing limit (MAX_SECONDS) and always releasing the camera.
 */
function useLiveCamera({
  first,
  initialFacing,
  request,
  name,
  onCaptured,
}: {
  first: CameraKind
  initialFacing: Facing
  request?: Promise<MediaStream>
  name: string
  onCaptured: (c: Captured) => void
}) {
  const [kind, setKind] = useState<CameraKind>(first)
  const [facing, setFacing] = useState<Facing>(initialFacing)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [opening, setOpening] = useState(true)
  const [problem, setProblem] = useState<CameraProblem | null>(null)
  const [canSwitch, setCanSwitch] = useState(false)
  const [recording, setRecording] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const preview = useRef<HTMLVideoElement>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[]>([])
  const recordStart = useRef(0)
  const live = useRef<MediaStream | null>(null)
  const attempt = useRef(0)
  const captured = useRef(onCaptured)
  live.current = stream
  captured.current = onCaptured

  // The camera is always released when the camera closes or the screen is left.
  useEffect(
    () => () => {
      attempt.current++
      if (recorder.current && recorder.current.state !== 'inactive') {
        recorder.current.onstop = null
        recorder.current.stop()
      }
      stopAll(live.current)
    },
    [],
  )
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

  async function open(k: CameraKind, f: Facing, pending?: Promise<MediaStream>) {
    const mine = ++attempt.current
    stopAll(live.current)
    setStream(null)
    setProblem(null)
    setOpening(true)
    setKind(k)
    setFacing(f)
    const fail = (p: CameraProblem) => {
      if (mine !== attempt.current) return
      setOpening(false)
      setProblem(p)
    }
    if (typeof window !== 'undefined' && window.isSecureContext === false) return fail('insecure')
    const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined
    if (!media?.getUserMedia) return fail('no_camera')
    const video = { facingMode: { ideal: f } }
    let s: MediaStream
    try {
      s = await (pending ?? media.getUserMedia(constraints(k, f)))
    } catch (e) {
      let p = cameraProblemOf(e)
      // Refused with the microphone: find out whether it was the microphone alone, so the member is told the right thing.
      if (p === 'denied' && k === 'video') {
        try {
          stopAll(await media.getUserMedia({ video, audio: false }))
          p = 'mic_denied'
        } catch {
          // The camera itself is refused.
        }
      }
      // Some browsers and in-app views report a refusal vaguely: ask the permission itself before saying anything.
      if (p === 'failed' || p === 'no_camera') p = (await refusedPermission(k)) ?? p
      return fail(p)
    }
    if (mine !== attempt.current) return stopAll(s)
    setStream(s)
    setOpening(false)
    try {
      const devices = (await media.enumerateDevices?.()) ?? []
      if (mine === attempt.current) setCanSwitch(devices.filter((d) => d.kind === 'videoinput').length > 1)
    } catch {
      // Without a device list we don't offer switching.
    }
  }

  useEffect(() => {
    void open(first, initialFacing, request)
    // Opened once, as the camera appears; later changes come from the member's own choices.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function stopRecorder() {
    if (recorder.current && recorder.current.state !== 'inactive') {
      recorder.current.onstop = null
      recorder.current.stop()
    }
    recorder.current = null
    setRecording(false)
    setSeconds(0)
  }

  /** Stops any recording (nothing is handed over) and releases the camera. */
  function release() {
    attempt.current++
    stopRecorder()
    stopAll(live.current)
    setStream(null)
  }

  function done(c: Captured) {
    attempt.current++
    stopAll(live.current)
    setStream(null)
    captured.current(c)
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
    done({ file: new File([blob], `${name}-photo.jpg`, { type: 'image/jpeg' }), kind: 'photo' })
  }

  function start() {
    if (!stream) return
    const type = typeof MediaRecorder === 'undefined' ? null : recordingType((t) => MediaRecorder.isTypeSupported(t))
    if (!type) return setProblem('no_recording')
    try {
      const r = new MediaRecorder(stream, { mimeType: type.mime })
      chunks.current = []
      r.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.current.push(e.data)
      }
      r.onstop = () => {
        const blob = new Blob(chunks.current, { type: type.mime.split(';')[0] })
        chunks.current = []
        const durationMs = Math.max(1, Date.now() - recordStart.current)
        recorder.current = null
        setRecording(false)
        setSeconds(0)
        if (blob.size === 0) return setProblem('failed')
        done({ file: new File([blob], `${name}-video.${type.ext}`, { type: blob.type }), kind: 'video', durationMs })
      }
      r.onerror = () => {
        stopRecorder()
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

  function stop() {
    recorder.current?.stop()
  }

  return { kind, facing, stream, opening, problem, canSwitch, recording, seconds, preview, open, release, snap, start, stop }
}

export function LiveCamera({
  photos,
  videos,
  facing: initialFacing,
  startKind,
  original,
  showOriginal = true,
  onFile,
  onClose,
  name = 'capture',
  request,
}: {
  photos: boolean
  videos: boolean
  /** Which camera opens first: the rear one for a post, the front one for a take. The member can switch either way. */
  facing: Facing
  startKind?: CameraKind
  /** On the take screen: the original, shown small while recording (never recorded). */
  original?: ReactionOriginal
  showOriginal?: boolean
  /** The confirmed photo or recording, and for a video how long it ran (the server measures the stored file again). */
  onFile: (file: File, meta?: { durationMs: number }) => void
  onClose: () => void
  /** File name stem: take-photo.jpg, post-video.webm and so on. */
  name?: string
  /** The request made in the Capture tap (requestCamera), answered here; without it the camera asks as it opens. */
  request?: Promise<MediaStream>
}) {
  const first: CameraKind = firstKind(photos, videos, startKind)
  const [review, setReview] = useState<Review | null>(null)
  const reviewUrl = useRef<string | null>(null)
  reviewUrl.current = review?.url ?? null
  const cam = useLiveCamera({
    first,
    initialFacing,
    request,
    name,
    onCaptured: (c) => setReview({ ...c, url: URL.createObjectURL?.(c.file) ?? '' }),
  })
  const { kind, facing, stream, opening, problem, canSwitch, recording, seconds, preview, open } = cam
  // Any review copy is freed when the camera closes or the screen is left.
  useEffect(
    () => () => {
      if (reviewUrl.current) URL.revokeObjectURL?.(reviewUrl.current)
    },
    [],
  )

  function close() {
    cam.release()
    if (review) URL.revokeObjectURL?.(review.url)
    setReview(null)
    onClose()
  }

  function retake() {
    if (review) URL.revokeObjectURL?.(review.url)
    setReview(null)
    void open(kind, facing)
  }

  function use() {
    if (!review) return
    const { file, durationMs, url } = review
    setReview(null)
    URL.revokeObjectURL?.(url)
    onFile(file, durationMs ? { durationMs } : undefined)
    onClose()
  }
  const pipPost = original ? ({ id: original.id, media: original.media, author: original.author, body: original.body } as Post) : null
  const front = facing === 'user'

  return (
    <section
      className="grid gap-2"
      aria-label={kind === 'photo' ? 'Camera, photo' : 'Camera, video'}
      data-testid="live-camera"
      data-kind={kind}
      data-facing={facing}
      data-phase={review ? 'review' : recording ? 'recording' : stream ? 'live' : problem ? 'problem' : 'opening'}
    >
      {photos && videos && !review && (
        <div role="radiogroup" aria-label="Camera mode" className="flex gap-1 self-start rounded-full bg-ink-100 p-1">
          {(['photo', 'video'] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              disabled={recording}
              onClick={() => kind !== k && void open(k, facing)}
              className={clsx('min-h-9 rounded-full px-4 text-meta font-semibold', kind === k ? 'bg-card text-ink-900 shadow-sm' : 'text-ink-600')}
              data-testid={`capture-mode-${k}`}
            >
              {k === 'photo' ? 'Photo' : 'Video'}
            </button>
          ))}
        </div>
      )}
      <div className={clsx('relative overflow-hidden rounded-media', stream || review ? 'bg-surface-media' : 'bg-ink-50')}>
        {review ? (
          review.kind === 'photo' ? (
            <img src={review.url} alt="Your photo, ready to use or retake" className="block aspect-[4/5] max-h-[60vh] w-full object-cover" data-testid="capture-review-photo" />
          ) : (
            <video src={review.url} controls playsInline className="block aspect-[4/5] max-h-[60vh] w-full bg-surface-media object-contain" data-testid="capture-review-video" />
          )
        ) : (
          <video
            ref={preview}
            muted
            playsInline
            autoPlay
            className={clsx('block aspect-[4/5] max-h-[60vh] w-full object-cover', front && '-scale-x-100', !stream && 'hidden')}
            data-testid="capture-preview"
          />
        )}
        {!review && !stream && <PermissionPanel kind={kind} opening={opening} problem={problem} />}
        {!review && stream && showOriginal && pipPost?.media && (
          <div
            className="absolute right-2 top-2 w-[34%] overflow-hidden rounded-xl border-2 border-on-media shadow-lg"
            aria-label={`Original by ${pipPost.author.displayName}, playing while you record`}
            data-testid="capture-original-pip"
          >
            {pipPost.media.kind === 'video' ? (
              <PostVideo post={pipPost} bleed counted={false} />
            ) : (
              <span className="relative block aspect-square">
                <PhotoThumb post={pipPost} />
              </span>
            )}
          </div>
        )}
        {recording && (
          <p className="absolute bottom-2 left-2 flex items-center gap-1.5 rounded-full bg-scrim px-2.5 py-1 text-caption font-semibold tabular-nums text-on-media" aria-live="polite" data-testid="capture-timer">
            <Circle className="size-2.5 fill-danger text-danger" aria-hidden="true" /> {clock(seconds)} / {clock(MAX_SECONDS)}
          </p>
        )}
        {!review && canSwitch && (
          <button
            type="button"
            onClick={() => void open(kind, front ? 'environment' : 'user')}
            disabled={recording || opening}
            className="absolute bottom-2 right-2 grid size-11 place-items-center rounded-full bg-scrim text-on-media disabled:opacity-50"
            aria-label={front ? 'Switch to the rear camera' : 'Switch to the front camera'}
            data-testid="capture-switch"
          >
            <RefreshCw className="size-5" aria-hidden="true" />
          </button>
        )}
      </div>
      {problem && (
        <p role="alert" className="text-meta text-danger" data-testid="capture-problem" data-problem={problem}>
          {CAMERA_PROBLEM_TEXT[problem]}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {review ? (
          <>
            <button type="button" onClick={use} className={clsx(buttonClass('primary', 'sm'), 'h-11')} data-testid="capture-use">
              <Check className="size-4" aria-hidden="true" /> {review.kind === 'photo' ? 'Use photo' : 'Use video'}
            </button>
            <button type="button" onClick={retake} className={clsx(buttonClass('secondary', 'sm'), 'h-11')} data-testid="capture-retake">
              <RotateCcw className="size-4" aria-hidden="true" /> Retake
            </button>
          </>
        ) : (
          <>
            {kind === 'photo' && stream && (
              <button type="button" onClick={() => void cam.snap()} className={clsx(buttonClass('primary', 'sm'), 'h-11')} data-testid="capture-snap">
                <Camera className="size-4" aria-hidden="true" /> Take photo
              </button>
            )}
            {kind === 'video' && stream && !recording && (
              <button type="button" onClick={cam.start} className={clsx(buttonClass('primary', 'sm'), 'h-11')} data-testid="capture-start">
                <Video className="size-4" aria-hidden="true" /> Start recording
              </button>
            )}
            {kind === 'video' && recording && (
              <button type="button" onClick={cam.stop} className={clsx(buttonClass('primary', 'sm'), 'h-11')} data-testid="capture-stop">
                <Square className="size-4" aria-hidden="true" /> Stop
              </button>
            )}
            {problem && !stream && problem !== 'insecure' && problem !== 'no_camera' && (
              <button type="button" onClick={() => void open(kind, facing)} className={clsx(buttonClass('secondary', 'sm'), 'h-11')} data-testid="capture-try-again">
                <RefreshCw className="size-4" aria-hidden="true" /> Try again
              </button>
            )}
          </>
        )}
        <button type="button" onClick={close} className={clsx(buttonClass('secondary', 'sm'), 'h-11')} data-testid="capture-cancel">
          <X className="size-4" aria-hidden="true" /> {review ? 'Discard' : 'Cancel'}
        </button>
      </div>
      {original && (
        <p className="text-caption text-sp-muted">
          Only your camera is recorded. The original stays credited to its creator and is never copied into your reaction.
        </p>
      )}
    </section>
  )
}

/**
 * SP-PRODUCT-007F (Porcelain Create): the camera on Create, full screen. The header and navigation are hidden while it
 * is up; Close, the timer against the existing limit (MAX_SECONDS, never a duration choice), Photo, Video and Text,
 * Choose from library, the shutter (or record and stop) and the camera switch are all on screen at once, at any size.
 *
 * There is no review step here: the photo or recording goes straight to Create's preview (Retake, an optional caption,
 * Publish), which hands it to the same media pipeline, checks and publish as a chosen file. Choose from library and
 * Write a text post are only ever the member's own taps (founder decision, Dec 14 and Dec 23): the camera never opens
 * the file picker by itself, also not when it can't be used; it says why, with the steps for this device.
 */
export function FullScreenCamera({
  photos,
  videos,
  startKind,
  facing: initialFacing = 'environment',
  request,
  name = 'post',
  onFile,
  onClose,
  onLibrary,
  onText,
  onUnavailable,
}: {
  photos: boolean
  videos: boolean
  startKind?: CameraKind
  facing?: Facing
  /**
   * Opened straight from a tap on Create: when the camera can't be used as it first opens (refused, no camera), this
   * is called instead of showing the problem here, and Create shows its choices with the same help and actions.
   */
  onUnavailable?: (problem: CameraProblem) => void
  /** The request made in the member's tap (requestCamera), answered here; without it the camera asks as it opens. */
  request?: Promise<MediaStream>
  name?: string
  /** The photo, or the recording and how long it ran, the moment it is taken; the camera is released by then. */
  onFile: (file: File, meta?: { durationMs: number }) => void
  onClose: () => void
  /** Choose from library: the member's own tap, never automatic. */
  onLibrary?: () => void
  /** Write a text post instead. */
  onText?: () => void
}) {
  const layer = useRef<HTMLElement>(null)
  const cam = useLiveCamera({
    first: firstKind(photos, videos, startKind),
    initialFacing,
    request,
    name,
    onCaptured: (c) => onFile(c.file, c.durationMs ? { durationMs: c.durationMs } : undefined),
  })
  const { kind, facing, stream, opening, problem, canSwitch, recording, seconds, preview, open } = cam
  function close() {
    cam.release()
    onClose()
  }
  const keys = useFullScreenLayer(layer, { onEscape: close })
  // Only the first opening hands a problem back; later ones (a mode or camera switch, Try again) explain it here.
  const firstOpen = useRef(true)
  useEffect(() => {
    if (!firstOpen.current) return
    if (stream) firstOpen.current = false
    else if (problem && onUnavailable) {
      firstOpen.current = false
      cam.release()
      onUnavailable(problem)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stream, problem])
  const front = facing === 'user'
  const phase = recording ? 'recording' : stream ? 'live' : problem ? 'problem' : 'opening'
  const canRetry = problem !== null && !stream && problem !== 'insecure' && problem !== 'no_camera'
  const blocked = problem !== null && !stream
  const modes: Array<{ id: CameraKind | 'text'; label: string }> = [
    ...(photos ? [{ id: 'photo' as const, label: 'Photo' }] : []),
    ...(videos ? [{ id: 'video' as const, label: 'Video' }] : []),
    ...(onText ? [{ id: 'text' as const, label: 'Text' }] : []),
  ]
  // Said once as recording starts (not every second); the timer itself can be read at any time.
  const said = recording ? `Recording. Videos can be up to ${clock(MAX_SECONDS)}.` : ''
  return createPortal(
    <section
      ref={layer}
      role="dialog"
      aria-modal="true"
      aria-label={kind === 'photo' ? 'Camera, photo' : 'Camera, video'}
      {...keys}
      className="fixed inset-0 z-[60] flex h-dvh w-full flex-col overflow-hidden bg-surface-media text-on-media outline-none"
      data-testid="live-camera"
      data-layout="fullscreen"
      data-kind={kind}
      data-facing={facing}
      data-phase={phase}
    >
      {/* The camera, edge to edge, behind the controls. */}
      <video
        ref={preview}
        muted
        playsInline
        autoPlay
        aria-hidden="true"
        className={clsx('absolute inset-0 h-full w-full object-cover', front && '-scale-x-100', !stream && 'hidden')}
        data-testid="capture-preview"
      />
      <p className="sr-only" aria-live="polite">
        {said}
      </p>

      {/* Top: Close, and in Video the time against the limit. */}
      <div className="relative z-10 flex items-center justify-between gap-2 bg-gradient-to-b from-scrim to-transparent px-3 pb-6 pt-[max(12px,env(safe-area-inset-top))]">
        <button type="button" onClick={close} className="grid size-12 place-items-center rounded-full bg-scrim" aria-label="Close camera" data-testid="capture-cancel">
          <X className="size-6" aria-hidden="true" />
        </button>
        {kind === 'video' && stream && (
          <p
            role="timer"
            className={clsx('flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-meta font-bold tabular-nums', recording ? 'bg-danger text-on-media' : 'bg-scrim')}
            data-testid="capture-timer"
            aria-label={recording ? `Recording, ${clock(seconds)} of ${clock(MAX_SECONDS)}` : `Videos up to ${clock(MAX_SECONDS)}`}
          >
            {recording && <Circle className="size-2.5 fill-on-media text-on-media motion-safe:animate-pulse" aria-hidden="true" />}
            <span aria-hidden="true">
              {recording ? `${clock(seconds)} / ${clock(MAX_SECONDS)}` : `Up to ${clock(MAX_SECONDS)}`}
            </span>
          </p>
        )}
        <span className="size-12" aria-hidden="true" />
      </div>

      {/* The middle: the camera shows through; until it does (or when it can't), what to do. */}
      <div className="relative z-10 flex min-h-0 flex-1 flex-col overflow-y-auto">
        {!stream && (
          <FullScreenPanel kind={kind} opening={opening} problem={problem} />
        )}
        {/* A problem while the camera is on (a browser that can't record, a photo that couldn't be made). */}
        {stream && problem && (
          <div className="mx-4 mt-auto grid gap-2 rounded-2xl bg-scrim p-3 text-center">
            <p role="alert" className="text-meta" data-testid="capture-problem" data-problem={problem}>
              {CAMERA_PROBLEM_TEXT[problem]}
            </p>
            {photos && kind === 'video' && (
              <button type="button" onClick={() => void open('photo', facing)} className="min-h-11 rounded-full bg-on-media px-4 text-meta font-semibold text-ink-900" data-testid="capture-use-photo">
                Switch to Photo
              </button>
            )}
          </div>
        )}
      </div>

      {/* Bottom: the modes, then Choose from library, the shutter and the camera switch, always in reach. */}
      <div className="relative z-10 grid gap-3 bg-gradient-to-t from-scrim to-transparent px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-6">
        {/* When the camera can't be used: the member's choices, in reach at the bottom (the steps above may scroll). */}
        {blocked && (
          <ProblemActions
            onRetry={canRetry ? () => void open(kind, facing) : undefined}
            onPhoto={photos && kind === 'video' && (problem === 'mic_denied' || problem === 'no_recording') ? () => void open('photo', facing) : undefined}
            onLibrary={
              onLibrary
                ? () => {
                    cam.release()
                    onLibrary()
                  }
                : undefined
            }
            onText={
              onText
                ? () => {
                    cam.release()
                    onText()
                  }
                : undefined
            }
          />
        )}
        {!blocked && modes.length > 1 && (
          <div role="group" aria-label="What to make" className="flex justify-center gap-1" data-testid="capture-modes">
            {modes.map((m) => {
              const on = m.id === kind
              return (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={on}
                  disabled={recording}
                  onClick={() => {
                    if (m.id === 'text') {
                      cam.release()
                      onText?.()
                    } else if (!on) void open(m.id, facing)
                  }}
                  className={clsx('min-h-11 min-w-16 rounded-full px-4 text-meta font-semibold disabled:opacity-50', on ? 'bg-on-media text-ink-900' : 'bg-scrim text-on-media')}
                  data-testid={`capture-mode-${m.id}`}
                >
                  {m.label}
                </button>
              )
            })}
          </div>
        )}
        {!blocked && (
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
          <div className="justify-self-start">
            {onLibrary && !recording && (
              <button
                type="button"
                onClick={() => {
                  cam.release()
                  onLibrary()
                }}
                className="flex min-h-12 items-center gap-1.5 rounded-full bg-scrim px-3 text-meta font-semibold"
                data-testid="capture-library"
              >
                <Images className="size-5" aria-hidden="true" />
                <span>Library</span>
                <span className="sr-only">: choose a photo or video you already have</span>
              </button>
            )}
          </div>
          {stream && kind === 'photo' && (
            <button
              type="button"
              onClick={() => void cam.snap()}
              className="grid size-[76px] place-items-center rounded-full border-4 border-on-media"
              aria-label="Take photo"
              data-testid="capture-snap"
            >
              <span className="size-[60px] rounded-full bg-on-media" aria-hidden="true" />
            </button>
          )}
          {stream && kind === 'video' && !recording && (
            <button
              type="button"
              onClick={cam.start}
              className="grid size-[76px] place-items-center rounded-full border-4 border-on-media"
              aria-label="Start recording"
              data-testid="capture-start"
            >
              <span className="size-[60px] rounded-full bg-danger" aria-hidden="true" />
            </button>
          )}
          {stream && kind === 'video' && recording && (
            <button
              type="button"
              onClick={cam.stop}
              className="grid size-[76px] place-items-center rounded-full border-4 border-on-media"
              aria-label="Stop recording"
              data-testid="capture-stop"
            >
              <Square className="size-8 fill-danger text-danger" aria-hidden="true" />
            </button>
          )}
          {!stream && <span className="size-[76px]" aria-hidden="true" />}
          <div className="justify-self-end">
            {canSwitch && stream && (
              <button
                type="button"
                onClick={() => void open(kind, front ? 'environment' : 'user')}
                disabled={recording || opening}
                className="grid size-12 place-items-center rounded-full bg-scrim disabled:opacity-50"
                aria-label={front ? 'Switch to the rear camera' : 'Switch to the front camera'}
                data-testid="capture-switch"
              >
                <RefreshCw className="size-5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
        )}
      </div>
    </section>,
    document.body,
  )
}

/** The full-screen camera's message while it asks, or when it can't be used: why, and the steps for this device. */
function FullScreenPanel({ kind, opening, problem }: { kind: CameraKind; opening: boolean; problem: CameraProblem | null }) {
  const mic = kind === 'video'
  const refused = problem === 'denied' || problem === 'mic_denied'
  const device = typeof navigator === 'undefined' ? 'desktop' : deviceOf(navigator.userAgent, navigator.maxTouchPoints ?? 0)
  return (
    <div
      className="m-auto grid w-full max-w-sm justify-items-center gap-3 px-6 py-2 text-center"
      data-testid="capture-permission"
      data-state={opening ? 'asking' : refused ? 'refused' : 'unavailable'}
    >
      <span className="grid size-12 place-items-center rounded-full bg-scrim" aria-hidden="true">
        {opening ? <Camera className="size-6" /> : <CameraOff className="size-6" />}
      </span>
      {opening ? (
        <>
          <p className="font-display text-lg font-bold" data-testid="capture-opening">
            {mic ? 'Allow camera and microphone' : 'Allow camera access'}
          </p>
          <p className="text-meta opacity-90">
            {mic
              ? 'Choose Allow when your browser asks, so Splitpost can record video with sound.'
              : 'Choose Allow when your browser asks, so Splitpost can take your photo.'}
          </p>
        </>
      ) : (
        <>
          <h2 className="font-display text-lg font-bold">
            {createProblemTitle(problem)}
          </h2>
          {problem && (
            <p role="alert" className="text-meta opacity-90" data-testid="capture-problem" data-problem={problem}>
              {createProblemText(problem)}
            </p>
          )}
          {refused && (
            <ol className="grid list-decimal gap-1 pl-5 text-left text-meta" data-testid="capture-enable-steps" data-device={device}>
              {enableSteps(device, problem === 'mic_denied' || mic).map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          )}
        </>
      )}
    </div>
  )
}

/** When the camera can't be used: Try again (where it can help), Photo for a refused microphone, the library, text. */
function ProblemActions({ onRetry, onPhoto, onLibrary, onText }: { onRetry?: () => void; onPhoto?: () => void; onLibrary?: () => void; onText?: () => void }) {
  const pill = 'flex min-h-12 items-center justify-center gap-2 rounded-full px-3 text-meta font-semibold'
  const primary = onRetry ? 'retry' : onPhoto ? 'photo' : 'library'
  return (
    <div className="grid gap-2" data-testid="capture-problem-actions">
      {onRetry && (
        <button type="button" onClick={onRetry} className={clsx(pill, 'bg-on-media text-ink-900')} data-testid="capture-try-again">
          <RefreshCw className="size-4" aria-hidden="true" /> Try again
        </button>
      )}
      {onPhoto && (
        <button type="button" onClick={onPhoto} className={clsx(pill, primary === 'photo' ? 'bg-on-media text-ink-900' : 'bg-scrim')} data-testid="capture-use-photo">
          <Camera className="size-4" aria-hidden="true" /> Switch to Photo
        </button>
      )}
      <div className={clsx('grid gap-2', onLibrary && onText && 'grid-cols-2')}>
        {onLibrary && (
          <button type="button" onClick={onLibrary} className={clsx(pill, primary === 'library' ? 'bg-on-media text-ink-900' : 'bg-scrim')} data-testid="capture-problem-library">
            <Images className="size-4 shrink-0" aria-hidden="true" /> Choose from library
          </button>
        )}
        {onText && (
          <button type="button" onClick={onText} className={clsx(pill, 'bg-scrim')} data-testid="capture-write">
            <Type className="size-4 shrink-0" aria-hidden="true" /> Write a text post
          </button>
        )}
      </div>
    </div>
  )
}

/**
 * SP-PRODUCT-007F: on Create's choices, when the camera opened from the Create tap couldn't be used (refused, no
 * camera, an insecure page or a browser without camera support): why, the steps for this device, and the member's own
 * choices: Try again where it can help, Choose from library and Write a text post. Nothing opens by itself.
 */
export function CameraNotice({
  problem,
  kind = 'photo',
  onRetry,
  onLibrary,
  onText,
}: {
  problem: CameraProblem
  kind?: CameraKind
  onRetry?: () => void
  onLibrary?: () => void
  onText?: () => void
}) {
  const refused = problem === 'denied' || problem === 'mic_denied'
  const device = typeof navigator === 'undefined' ? 'desktop' : deviceOf(navigator.userAgent, navigator.maxTouchPoints ?? 0)
  const retry = onRetry && problem !== 'insecure' && problem !== 'no_camera'
  const pill = 'flex min-h-11 items-center justify-center gap-2 rounded-full px-3 text-meta font-semibold'
  return (
    <section className="grid gap-2 rounded-2xl border border-hairline bg-ink-50 p-3" aria-labelledby="camera-notice-title" data-testid="camera-notice" data-problem={problem}>
      <h2 id="camera-notice-title" className="flex items-center gap-2 text-body font-bold text-ink-900">
        <CameraOff className="size-5 shrink-0" aria-hidden="true" />
        {createProblemTitle(problem)}
      </h2>
      <p role="alert" className="text-meta text-ink-700" data-testid="camera-notice-text">
        {createProblemText(problem)}
      </p>
      {refused && (
        <ol className="grid list-decimal gap-1 pl-5 text-meta text-ink-700" data-testid="capture-enable-steps" data-device={device}>
          {enableSteps(device, problem === 'mic_denied' || kind === 'video').map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      )}
      <div className="flex flex-wrap gap-2">
        {retry && (
          <button type="button" onClick={onRetry} className={clsx(pill, 'bg-brand-600 text-paper')} data-testid="camera-notice-retry">
            <RefreshCw className="size-4" aria-hidden="true" /> Try again
          </button>
        )}
        {onLibrary && (
          <button type="button" onClick={onLibrary} className={clsx(pill, 'border border-brand-200 text-brand-700')} data-testid="camera-notice-library">
            <Images className="size-4" aria-hidden="true" /> Choose from library
          </button>
        )}
        {onText && (
          <button type="button" onClick={onText} className={clsx(pill, 'border border-brand-200 text-brand-700')} data-testid="camera-notice-write">
            <Type className="size-4" aria-hidden="true" /> Write a text post
          </button>
        )}
      </div>
    </section>
  )
}

/**
 * What shows in place of the viewfinder until there is one: never an empty black frame. While the browser's own
 * prompt is up it says what to choose; once access was refused it gives the steps for this device.
 */
function PermissionPanel({ kind, opening, problem }: { kind: CameraKind; opening: boolean; problem: CameraProblem | null }) {
  const mic = kind === 'video'
  const refused = problem === 'denied' || problem === 'mic_denied'
  const device = typeof navigator === 'undefined' ? 'desktop' : deviceOf(navigator.userAgent, navigator.maxTouchPoints ?? 0)
  return (
    <div
      className="grid aspect-[4/5] max-h-[60vh] w-full content-center justify-items-center gap-3 px-6 text-center"
      data-testid="capture-permission"
      data-state={opening ? 'asking' : refused ? 'refused' : 'unavailable'}
    >
      <span className="grid size-14 place-items-center rounded-full bg-card text-ink-700 shadow-sm" aria-hidden="true">
        {opening ? <Camera className="size-7" /> : <CameraOff className="size-7" />}
      </span>
      {opening ? (
        <>
          <p className="font-display text-lg font-bold text-ink-900" data-testid="capture-opening">
            {mic ? 'Allow camera and microphone' : 'Allow camera access'}
          </p>
          <p className="max-w-xs text-meta text-ink-600">
            {mic
              ? 'Choose Allow when your browser asks, so Splitpost can record video with sound.'
              : 'Choose Allow when your browser asks, so Splitpost can take your photo.'}
          </p>
        </>
      ) : refused ? (
        <>
          <p className="font-display text-lg font-bold text-ink-900">
            {problem === 'mic_denied' ? 'Microphone access is off' : 'Camera access is off'}
          </p>
          <ol className="grid max-w-xs list-decimal gap-1 pl-5 text-left text-meta text-ink-700" data-testid="capture-enable-steps" data-device={device}>
            {enableSteps(device, problem === 'mic_denied' || mic).map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </>
      ) : (
        <p className="font-display text-lg font-bold text-ink-900">The camera isn&apos;t available</p>
      )}
    </div>
  )
}
