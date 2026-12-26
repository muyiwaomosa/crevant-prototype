import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { V8Sheet } from './v8Primitives'
import { COVER_ACCEPT, COVER_MAX_BYTES, COVER_SIZES, clockOf, coverGuide, coverOutputSize, cropFor, panCentre, ratioOf, type Crop } from './coverCrop'
import './v8/cover.css'

/**
 * v8.3: Thumbnail (a video's cover). Two ways, in one sheet:
 *   * From your video: a scrubber over the video; the frame shown is the cover.
 *   * From a photo: a photo from the device, in a crop frame of the video's own shape (drag, the arrow keys, or zoom).
 * The ideal sizes are shown as plain guidance (coverGuide). The chosen picture becomes a JPEG of the video's shape (long
 * edge 1280, as the automatic poster), which the composer sends to the video's poster slot, where it passes the same
 * photo checks as every poster and photo. Nothing is sent from here.
 */
export function CoverPicker({
  open,
  onClose,
  video,
  width,
  height,
  custom,
  onChoose,
  onAutomatic,
}: {
  open: boolean
  onClose: () => void
  /** The video: the chosen file (Create), or a signed link to the member's own published video (Edit). */
  video: Blob | string
  /** The video's size where already known (otherwise read from the video). */
  width?: number | null
  height?: number | null
  /** Whether a cover was chosen already (offers "Use automatic"). */
  custom: boolean
  onChoose: (jpeg: Blob) => void
  /** Back to the automatic frame. */
  onAutomatic?: () => void
}) {
  const [mode, setMode] = useState<'video' | 'photo'>('video')
  const [src, setSrc] = useState<string | null>(null)
  const [size, setSize] = useState<{ w: number; h: number } | null>(width && height ? { w: width, h: height } : null)
  const [duration, setDuration] = useState(0)
  const [at, setAt] = useState(1)
  const [photo, setPhoto] = useState<{ url: string; w: number; h: number } | null>(null)
  const [zoom, setZoom] = useState(1)
  const [centre, setCentre] = useState<{ cx: number; cy: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const imgRef = useRef<HTMLImageElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const drag = useRef<{ x: number; y: number; crop: Crop } | null>(null)

  useEffect(() => {
    if (!open) return
    if (typeof video === 'string') {
      setSrc(video)
      return
    }
    if (typeof URL.createObjectURL !== 'function') return
    const u = URL.createObjectURL(video)
    setSrc(u)
    return () => URL.revokeObjectURL(u)
  }, [open, video])
  useEffect(() => () => void (photo && URL.revokeObjectURL?.(photo.url)), [photo])

  const ratio = ratioOf(size?.w, size?.h)
  const guide = coverGuide(ratio)
  const crop = useMemo(() => (photo ? cropFor(photo.w, photo.h, ratio, zoom, centre?.cx, centre?.cy) : null), [photo, ratio, zoom, centre])

  function loaded() {
    const v = videoRef.current
    if (!v) return
    if (v.videoWidth && v.videoHeight) setSize({ w: v.videoWidth, h: v.videoHeight })
    const d = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0
    setDuration(d)
    const start = Math.min(1, d / 2)
    setAt(start)
    v.currentTime = start
  }
  function seek(t: number) {
    setAt(t)
    const v = videoRef.current
    if (v) v.currentTime = t
  }
  function pickPhoto(file: File | undefined) {
    if (fileRef.current) fileRef.current.value = ''
    if (!file) return
    setProblem(null)
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return setProblem('Choose a JPEG, PNG or WebP photo.')
    if (typeof URL.createObjectURL !== 'function') return
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      setPhoto({ url, w: img.naturalWidth, h: img.naturalHeight })
      setZoom(1)
      setCentre(null)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      setProblem("That photo couldn't be read. Please choose another one.")
    }
    img.src = url
  }
  function onDown(e: PointerEvent<HTMLDivElement>) {
    if (!crop || mode !== 'photo') return
    drag.current = { x: e.clientX, y: e.clientY, crop }
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }
  function onMove(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d) return
    const w = frameRef.current?.getBoundingClientRect().width ?? 1
    setCentre(panCentre(d.crop, w, e.clientX - d.x, e.clientY - d.y))
  }
  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (!crop || mode !== 'photo') return
    const step = 0.05
    const moves: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
    const m = moves[e.key]
    if (!m) return
    e.preventDefault()
    setCentre({ cx: crop.x + crop.width / 2 + m[0] * crop.width * step, cy: crop.y + crop.height / 2 + m[1] * crop.height * step })
  }

  async function use() {
    setBusy(true)
    setProblem(null)
    try {
      const out = coverOutputSize(ratio)
      const canvas = document.createElement('canvas')
      canvas.width = out.width
      canvas.height = out.height
      const g = canvas.getContext('2d')
      if (!g) throw new Error('no canvas')
      if (mode === 'photo') {
        if (!crop || !imgRef.current) return setProblem('Choose a photo first.')
        g.drawImage(imgRef.current, crop.x, crop.y, crop.width, crop.height, 0, 0, out.width, out.height)
      } else {
        const v = videoRef.current
        if (!v || !v.videoWidth) throw new Error('no frame')
        g.drawImage(v, 0, 0, out.width, out.height)
      }
      let jpeg = await toJpeg(canvas, 0.85)
      if (jpeg && jpeg.size > COVER_MAX_BYTES) jpeg = await toJpeg(canvas, 0.7)
      if (!jpeg || jpeg.size > COVER_MAX_BYTES) throw new Error('no jpeg')
      onChoose(jpeg)
      onClose()
    } catch {
      setProblem(mode === 'photo' ? "That photo couldn't be used. Please choose another one." : "That moment couldn't be used. Please choose another one.")
    } finally {
      setBusy(false)
    }
  }

  const tab = (m: 'video' | 'photo', label: string) => (
    <button type="button" role="tab" aria-selected={mode === m} onClick={() => setMode(m)} data-testid={`cover-mode-${m}`}>
      {label}
    </button>
  )
  // The photo inside the crop frame: the crop fills the frame, the rest overflows out of sight.
  const photoStyle =
    photo && crop
      ? {
          width: `${(photo.w / crop.width) * 100}%`,
          height: `${(photo.h / crop.height) * 100}%`,
          left: `${(-crop.x / crop.width) * 100}%`,
          top: `${(-crop.y / crop.height) * 100}%`,
        }
      : undefined

  return (
    <V8Sheet open={open} onClose={onClose} title="Thumbnail" sub="The picture people see before your video plays." testId="cover-sheet">
      <div className="v8cv" data-mode={mode}>
        <div role="tablist" aria-label="Where the thumbnail comes from" className="v8-seg v8cv-seg">
          {tab('video', 'From your video')}
          {tab('photo', 'From a photo')}
        </div>
        <div
          ref={frameRef}
          className="v8cv-stage"
          style={{ aspectRatio: String(ratio) }}
          data-testid="cover-frame"
          data-shape={guide.shape}
          tabIndex={mode === 'photo' && photo ? 0 : undefined}
          role={mode === 'photo' && photo ? 'group' : undefined}
          aria-label={mode === 'photo' && photo ? 'Thumbnail position. Drag the photo, or use the arrow keys, to move it.' : undefined}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
          onKeyDown={onKey}
        >
          {src && (
            <video
              ref={videoRef}
              src={src}
              muted
              playsInline
              preload="auto"
              crossOrigin={typeof video === 'string' ? 'anonymous' : undefined}
              onLoadedMetadata={loaded}
              hidden={mode !== 'video'}
              aria-label="Your video at the chosen moment"
              className="v8cv-video"
              data-testid="cover-video"
            />
          )}
          {guide.tile !== null && (mode === 'video' || photo) && (
            // v8.3: the part a post tile shows (Discover, profiles), centred, as tileShape.ts crops it.
            <span
              className="v8cv-tile"
              aria-hidden="true"
              style={guide.tile < ratio ? { height: '100%', width: `${(guide.tile / ratio) * 100}%` } : { width: '100%', height: `${(ratio / guide.tile) * 100}%` }}
              data-testid="cover-tile-area"
            />
          )}
          {mode === 'photo' &&
            (photo ? (
              <img ref={imgRef} src={photo.url} alt="Your photo in the thumbnail frame" className="v8cv-photo" style={photoStyle} draggable={false} data-testid="cover-photo" />
            ) : (
              <button type="button" className="v8cv-choose" onClick={() => fileRef.current?.click()} data-testid="cover-choose-photo">
                Choose a photo
              </button>
            ))}
          <span className="v8cv-edge" aria-hidden="true" />
        </div>
        {mode === 'video' ? (
          <label className="v8cv-range">
            <span className="v8cv-range-top">
              <b>Choose a moment</b>
              <span>
                {clockOf(at)} / {clockOf(duration)}
              </span>
            </span>
            <input
              type="range"
              min={0}
              max={Math.max(0.1, duration)}
              step={0.1}
              value={Math.min(at, Math.max(0.1, duration))}
              onChange={(e) => seek(Number(e.target.value))}
              aria-valuetext={`${clockOf(at)} of ${clockOf(duration)}`}
              data-testid="cover-scrubber"
            />
          </label>
        ) : (
          photo && (
            <div className="v8cv-photo-tools">
              <label className="v8cv-range">
                <span className="v8cv-range-top">
                  <b>Zoom</b>
                  <span>Drag the photo to position it</span>
                </span>
                <input type="range" min={1} max={4} step={0.05} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} aria-valuetext={`${Math.round(zoom * 100)}%`} data-testid="cover-zoom" />
              </label>
              <button type="button" className="v8cv-link" onClick={() => fileRef.current?.click()} data-testid="cover-change-photo">
                Choose another photo
              </button>
            </div>
          )
        )}
        <div className="v8cv-guide" data-testid="cover-guide">
          <p>
            <b>
              Best size for this video: {guide.ideal}
            </b>{' '}
            <span>
              {guide.label}.{guide.note ? ` ${guide.note}` : ''}
            </span>
          </p>
          <ul aria-label="Ideal thumbnail sizes">
            {COVER_SIZES.map((s) => (
              <li key={s.shape} data-on={s.shape === guide.shape ? '' : undefined}>
                <span>{s.label}</span>
                <b>{s.ideal}</b>
              </li>
            ))}
          </ul>
        </div>
        {problem && (
          <p className="v8cv-problem" role="alert" data-testid="cover-problem">
            {problem}
          </p>
        )}
        <div className="v8cv-actions">
          {custom && onAutomatic && (
            <button
              type="button"
              className="v8c-btn"
              data-tone="secondary"
              onClick={() => {
                onAutomatic()
                onClose()
              }}
              data-testid="cover-automatic"
            >
              Use automatic
            </button>
          )}
          <button type="button" className="v8c-btn" data-tone="primary" disabled={busy || (mode === 'photo' && !photo)} onClick={() => void use()} data-testid="cover-use">
            {busy ? 'Getting it ready…' : 'Use this thumbnail'}
          </button>
        </div>
        <input ref={fileRef} type="file" accept={COVER_ACCEPT} className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => pickPhoto(e.target.files?.[0])} data-testid="cover-file" />
      </div>
    </V8Sheet>
  )
}

function toJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
    } catch {
      resolve(null)
    }
  })
}
