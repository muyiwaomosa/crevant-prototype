import clsx from 'clsx'
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Camera, Crosshair, ImageOff, Minus, Move, Plus } from 'lucide-react'
import { Modal, buttonClass, useToast } from '../components/ui'
import { Message } from '../public/auth/AuthUi'
import { AppApiError, messageFor, type CoverLink, type CoverStatus } from './api'
import { useAppApi, useMyProfile } from './AppApiContext'
import { PHOTO_ACCEPT, mediaKindOf } from './media'
import { ProfileCover } from './tiles'
import { registerSessionCache } from './sessionCaches'

/**
 * Custom profile covers (SP-UX-001 UX-19, migration 20261231500000).
 *
 * The browser only crops: it sends a 1500 x 600 (2.5:1) JPEG to the avatar
 * Edge Function's cover-upload route, which checks the member with the
 * database, decodes and re-encodes it (no EXIF or GPS survives) and stores it
 * privately. Repositioning stores only a focal point (0 to 1 each way); the
 * cover is drawn with object-position from it, about 2.4:1 on phones and 3:1
 * on computers. Covers are shown through short-lived signed links, only for
 * visible members and only while the `profile_covers` switch is on. Otherwise
 * (and whenever anything fails) the branded default cover shows. While the
 * switch is off nothing about custom covers appears at all.
 */

export const COVER_WIDTH = 1500
export const COVER_HEIGHT = 600
export const COVER_RATIO = COVER_WIDTH / COVER_HEIGHT
/** Files larger than this are refused before reading (the photo picker's limit). */
export const COVER_MAX_FILE_BYTES = 15 * 1024 * 1024
/** The smallest photo that makes a sharp cover (half the stored size). */
export const COVER_MIN_WIDTH = 750
export const COVER_MIN_HEIGHT = 300
/** The Edge Function accepts at most 1 MB; the browser stays under it. */
export const COVER_MAX_UPLOAD_BYTES = 1_000_000

// ---------------------------------------------------------------------------
// Links: fetched per member, cached for a few minutes, refreshed after a change.

type Entry = { link: CoverLink | null; failed: boolean; until: number }
const cache = new Map<string, Entry>()
// UX-39: links fetched for one account are never shown to the next in this tab.
registerSessionCache(() => cache.clear())
const listeners = new Set<() => void>()
const LINK_MS = 4 * 60_000

/** Forgets a member's cover link (after an upload, a move or a removal), so every view fetches it again. */
export function refreshCover(id: string) {
  cache.delete(id)
  for (const l of listeners) l()
}
/** Test only: an empty cache. */
export function resetCoverCache() {
  cache.clear()
}

/** The member's cover link, null for the default cover, undefined while it loads. */
export function useCoverLink(id: string): CoverLink | null | undefined {
  const api = useAppApi()
  const [, setVersion] = useState(0)
  useEffect(() => {
    const l = () => setVersion((v) => v + 1)
    listeners.add(l)
    return () => {
      listeners.delete(l)
    }
  }, [])
  const hit = cache.get(id)
  const fresh = hit && hit.until > Date.now()
  useEffect(() => {
    if (fresh) return
    let live = true
    api.coverLinks([id]).then(
      (links) => {
        cache.set(id, { link: links?.[id] ?? null, failed: links === null, until: Date.now() + LINK_MS })
        if (live) setVersion((v) => v + 1)
      },
      () => {
        cache.set(id, { link: null, failed: true, until: Date.now() + LINK_MS })
        if (live) setVersion((v) => v + 1)
      },
    )
    return () => {
      live = false
    }
  }, [api, id, fresh])
  return hit ? hit.link : undefined
}

/** True when the last read of the member's cover link failed (as opposed to: no cover to show). */
export function coverLinkFailed(id: string): boolean {
  return cache.get(id)?.failed === true
}

export const objectPosition = (x: number, y: number) => `${(x * 100).toFixed(1)}% ${(y * 100).toFixed(1)}%`

/**
 * A member's cover in its band: the custom cover at its focal point, or the
 * branded default (always behind it, so a slow or failed link never leaves a gap).
 */
export function MemberCover({ id, name }: { id: string; name: string }) {
  const link = useCoverLink(id)
  const [failed, setFailed] = useState<string | null>(null)
  const show = link && failed !== link.url
  return (
    <div className="relative h-full w-full" data-testid="member-cover">
      <ProfileCover id={id} />
      {show && (
        <img
          src={link.url}
          alt={`Cover image for ${name}`}
          className="absolute inset-0 h-full w-full object-cover"
          style={{ objectPosition: objectPosition(link.focalX, link.focalY) }}
          onError={() => setFailed(link.url)}
          data-testid="custom-cover"
          draggable={false}
        />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Crop maths (pure, unit tested). A logical frame of 300 x 120 (2.5:1); the
// photo always covers it.

export const FRAME_W = 300
export const FRAME_H = FRAME_W / COVER_RATIO

/** The smallest scale at which the photo covers the frame. */
export function coverFrameScale(width: number, height: number): number {
  return Math.max(FRAME_W / width, FRAME_H / height)
}

/** Keeps the photo covering the frame: offsets between (frame - size) and 0. */
export function clampCoverOffset(x: number, y: number, scaledW: number, scaledH: number): { x: number; y: number } {
  return { x: Math.min(0, Math.max(FRAME_W - scaledW, x)), y: Math.min(0, Math.max(FRAME_H - scaledH, y)) }
}

/** The part of the photo inside the frame, in the photo's own pixels. */
export function coverSourceRect(o: { x: number; y: number; scale: number }) {
  return { sx: -o.x / o.scale, sy: -o.y / o.scale, sw: FRAME_W / o.scale, sh: FRAME_H / o.scale }
}

/** A focal point moved by (dx, dy), kept inside 0 to 1 and rounded to 3 places (as the server stores it). */
export function moveFocus(f: { x: number; y: number }, dx: number, dy: number): { x: number; y: number } {
  const c = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000
  return { x: c(f.x + dx), y: c(f.y + dy) }
}

function readPhoto(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new AppApiError('not_decodable'))
    }
    img.src = url
  })
}

/** Draws the chosen part at exactly 1500 x 600 and encodes a JPEG under the function's 1 MB input limit. */
export async function renderCover(img: HTMLImageElement, x: number, y: number, scale: number): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = COVER_WIDTH
  canvas.height = COVER_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new AppApiError('not_decodable')
  const { sx, sy, sw, sh } = coverSourceRect({ x, y, scale })
  ctx.fillStyle = '#ffffff' // transparent photos get white, not black
  ctx.fillRect(0, 0, COVER_WIDTH, COVER_HEIGHT)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, COVER_WIDTH, COVER_HEIGHT)
  for (const quality of [0.88, 0.78, 0.65]) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
    if (!blob || blob.type !== 'image/jpeg') throw new AppApiError('not_decodable')
    if (blob.size <= COVER_MAX_UPLOAD_BYTES) return blob
  }
  throw new AppApiError('photo_too_large')
}

/** Why a chosen file can't be a cover, in the member's words; null when it can be read. */
export function coverFileProblem(file: { type: string; name: string; size: number }): string | null {
  const kind = mediaKindOf(file)
  if (kind === 'video') return 'Covers are photos only. Choose a photo (JPEG, PNG, WebP or HEIC).'
  if (kind !== 'photo') return messageFor(new AppApiError('photo_type'))
  if (file.size > COVER_MAX_FILE_BYTES) return messageFor(new AppApiError('photo_too_large'))
  return null
}

// ---------------------------------------------------------------------------
// The editor's entry on your own profile: shown only while covers are on.

/** Whether covers are on, and the member's own cover; null while unknown, before the migration, or on a failed read. */
export function useCoverStatus(): [CoverStatus | null | undefined, () => void] {
  const api = useAppApi()
  const [status, setStatus] = useState<CoverStatus | null | undefined>(undefined)
  const load = useCallback(() => {
    api.coverStatus().then(setStatus, () => setStatus(null))
  }, [api])
  useEffect(load, [load])
  return [status, load]
}

/**
 * The small cobalt camera button at the top right of your own cover (founder
 * directive B4): it opens the cover editor directly (upload, reposition,
 * replace or remove). Named "Add cover" or "Edit cover" for screen readers.
 * Nothing at all for visitors, or while the switch is off.
 */
export function OwnCoverButton() {
  const [status, reload] = useCoverStatus()
  const [open, setOpen] = useState(false)
  if (!status?.enabled) return null
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={status.cover ? 'Edit cover' : 'Add cover'}
        className="group absolute right-1.5 top-1.5 grid size-11 place-items-center rounded-full focus:outline-none"
        data-testid="cover-edit"
      >
        <span className="grid size-[34px] place-items-center rounded-full bg-brand-600 text-paper shadow-[0_2px_6px_rgb(18_37_90/0.28)] ring-2 ring-paper/80 transition-colors group-hover:bg-brand-500 group-focus-visible:ring-4 group-focus-visible:ring-brand-300">
          <Camera className="size-4" aria-hidden="true" strokeWidth={2.25} />
        </span>
      </button>
      {open && (
        <CoverEditor
          status={status}
          onClose={() => {
            setOpen(false)
            reload()
          }}
        />
      )}
    </>
  )
}

/** Edit profile, Appearance: your cover as it shows, with the same editor. Nothing while covers are off. */
export function CoverAppearanceField() {
  const [status, reload] = useCoverStatus()
  const { profile } = useMyProfile()
  const [open, setOpen] = useState(false)
  if (!status?.enabled) return null
  return (
    <div className="grid gap-2" data-testid="cover-field">
      <p className="text-sm font-semibold text-ink-800">Cover image</p>
      <div className="aspect-[5/2] w-full overflow-hidden rounded-media">
        <MemberCover id={profile.id} name={profile.displayName} />
      </div>
      <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" className={clsx(buttonClass('secondary', 'sm'), 'w-fit')}>
        <Camera className="h-4 w-4" aria-hidden="true" /> {status.cover ? 'Change cover image' : 'Add cover image'}
      </button>
      {open && (
        <CoverEditor
          status={status}
          onClose={() => {
            setOpen(false)
            reload()
          }}
        />
      )}
    </div>
  )
}

type Busy = 'reading' | 'preparing' | 'uploading' | 'saving' | 'removing' | null

/**
 * Upload, reposition, replace or remove your cover, in the signature sheet.
 * Choosing a photo opens the crop (drag, the arrow keys, or the zoom
 * buttons); an existing cover can be repositioned without a new upload
 * (drag the focal point, click, the arrow keys, or the four buttons).
 */
export function CoverEditor({ status, onClose }: { status: CoverStatus; onClose: () => void }) {
  const api = useAppApi()
  const toast = useToast()
  const { profile } = useMyProfile()
  const link = useCoverLink(profile.id)
  const inputId = useId()
  const helpId = useId()
  const [mode, setMode] = useState<'menu' | 'crop' | 'focus'>('menu')
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const [zoom, setZoom] = useState(1)
  const [pos, setPos] = useState({ x: 0, y: 0 })
  const [focus, setFocus] = useState({ x: status.cover?.focalX ?? 0.5, y: status.cover?.focalY ?? 0.5 })
  const [busy, setBusy] = useState<Busy>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const drag = useRef<{ px: number; py: number; x: number; y: number; w: number } | null>(null)
  const frame = useRef<HTMLDivElement>(null)
  const hasCover = status.cover !== null
  // Your cover exists but isn't shown: your profile is hidden while a moderator reviews it (a report holds it).
  const held = hasCover && link === null && !coverLinkFailed(profile.id)

  useEffect(
    () => () => {
      if (img) URL.revokeObjectURL(img.src)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  const base = img ? coverFrameScale(img.naturalWidth, img.naturalHeight) : 1
  const scale = base * zoom
  const place = (x: number, y: number, s = scale) => (img ? setPos(clampCoverOffset(x, y, img.naturalWidth * s, img.naturalHeight * s)) : undefined)

  function setZoomKeepingCentre(next: number) {
    if (!img) return
    const z = Math.round(Math.min(4, Math.max(1, next)) * 100) / 100
    const s = base * z
    const cx = (FRAME_W / 2 - pos.x) / scale
    const cy = (FRAME_H / 2 - pos.y) / scale
    setZoom(z)
    place(FRAME_W / 2 - cx * s, FRAME_H / 2 - cy * s, s)
  }

  async function choose(file: File | undefined) {
    setProblem(null)
    setConfirmRemove(false)
    if (!file) return
    const why = coverFileProblem(file)
    if (why) return setProblem(why)
    setBusy('reading')
    try {
      const next = await readPhoto(file)
      if (next.naturalWidth < COVER_MIN_WIDTH || next.naturalHeight < COVER_MIN_HEIGHT) {
        URL.revokeObjectURL(next.src)
        setProblem(`That photo is too small for a cover. Choose one at least ${COVER_MIN_WIDTH} × ${COVER_MIN_HEIGHT} pixels.`)
        return
      }
      if (img) URL.revokeObjectURL(img.src)
      const s = coverFrameScale(next.naturalWidth, next.naturalHeight)
      setImg(next)
      setZoom(1)
      setPos({ x: (FRAME_W - next.naturalWidth * s) / 2, y: (FRAME_H - next.naturalHeight * s) / 2 })
      setMode('crop')
    } catch (e) {
      setProblem(messageFor(e))
    } finally {
      setBusy(null)
    }
  }

  async function save() {
    if (!img || busy) return
    setProblem(null)
    setBusy('preparing')
    try {
      const jpeg = await renderCover(img, pos.x, pos.y, scale)
      setBusy('uploading')
      await api.uploadCover(jpeg)
      refreshCover(profile.id)
      toast({ tone: 'success', title: hasCover ? 'Cover replaced' : 'Cover added', body: 'Drag it into place any time with Reposition.' })
      onClose()
    } catch (e) {
      setProblem(messageFor(e))
      setBusy(null)
    }
  }

  async function saveFocus() {
    if (busy) return
    setProblem(null)
    setBusy('saving')
    try {
      const r = await api.setCoverFocus(focus.x, focus.y)
      if (r === null) throw new AppApiError('covers_unavailable')
      refreshCover(profile.id)
      toast({ tone: 'success', title: 'Cover repositioned' })
      onClose()
    } catch (e) {
      setProblem(messageFor(e))
      setBusy(null)
    }
  }

  async function remove() {
    if (busy) return
    setProblem(null)
    setBusy('removing')
    try {
      const r = await api.removeCover()
      if (r === null) throw new AppApiError('covers_unavailable')
      refreshCover(profile.id)
      toast({ tone: 'info', title: 'Cover removed', body: 'Your profile shows the Splitpost cover.' })
      onClose()
    } catch (e) {
      setProblem(messageFor(e))
      setBusy(null)
    }
  }

  function onCropKey(e: KeyboardEvent) {
    const step = e.shiftKey ? 30 : 8
    if (e.key === 'ArrowLeft') place(pos.x + step, pos.y)
    else if (e.key === 'ArrowRight') place(pos.x - step, pos.y)
    else if (e.key === 'ArrowUp') place(pos.x, pos.y + step)
    else if (e.key === 'ArrowDown') place(pos.x, pos.y - step)
    else if (e.key === '+' || e.key === '=') setZoomKeepingCentre(zoom + 0.2)
    else if (e.key === '-') setZoomKeepingCentre(zoom - 0.2)
    else return
    e.preventDefault()
  }

  const FOCUS_STEP = 0.05
  function onFocusKey(e: KeyboardEvent) {
    const step = e.shiftKey ? 0.2 : FOCUS_STEP
    if (e.key === 'ArrowLeft') setFocus((f) => moveFocus(f, -step, 0))
    else if (e.key === 'ArrowRight') setFocus((f) => moveFocus(f, step, 0))
    else if (e.key === 'ArrowUp') setFocus((f) => moveFocus(f, 0, -step))
    else if (e.key === 'ArrowDown') setFocus((f) => moveFocus(f, 0, step))
    else if (e.key === 'Home') setFocus({ x: 0.5, y: 0.5 })
    else return
    e.preventDefault()
  }
  const focusFromPointer = (clientX: number, clientY: number) => {
    const r = frame.current?.getBoundingClientRect()
    if (!r || r.width === 0 || r.height === 0) return
    setFocus(moveFocus({ x: (clientX - r.left) / r.width, y: (clientY - r.top) / r.height }, 0, 0))
  }
  const focusText = `${Math.round(focus.x * 100)}% across, ${Math.round(focus.y * 100)}% down`

  const progress = busy === 'preparing' ? 35 : busy === 'uploading' ? 75 : 0
  const working = busy !== null
  // The sheet takes focus only when it opens, so an inline close is fine here (ui.tsx Sheet).
  const dismiss = () => {
    if (!working) onClose()
  }

  return (
    <Modal open onClose={dismiss} title="Profile cover">
      <div className="space-y-4 pb-1" data-testid="cover-editor">
        {mode === 'crop' && img ? (
          <>
            <div
              role="application"
              aria-roledescription="cover cropper"
              aria-label="Your new cover. Drag, or use the arrow keys, to choose what shows. Plus and minus zoom."
              aria-describedby={helpId}
              tabIndex={0}
              onKeyDown={onCropKey}
              onPointerDown={(e: PointerEvent) => {
                ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
                drag.current = { px: e.clientX, py: e.clientY, x: pos.x, y: pos.y, w: (e.currentTarget as HTMLElement).clientWidth || FRAME_W }
              }}
              onPointerMove={(e: PointerEvent) => {
                const d = drag.current
                if (!d) return
                const k = FRAME_W / d.w
                place(d.x + (e.clientX - d.px) * k, d.y + (e.clientY - d.py) * k)
              }}
              onPointerUp={() => (drag.current = null)}
              onPointerCancel={() => (drag.current = null)}
              className="relative aspect-[5/2] w-full cursor-grab touch-none overflow-hidden rounded-media bg-ink-100 outline-none ring-offset-2 focus-visible:ring-2 focus-visible:ring-brand-500 active:cursor-grabbing"
              data-testid="cover-cropper"
            >
              <img
                src={img.src}
                alt="Your new cover, as it will be cropped"
                draggable={false}
                className="pointer-events-none absolute max-w-none select-none"
                style={{
                  left: `${(pos.x / FRAME_W) * 100}%`,
                  top: `${(pos.y / FRAME_H) * 100}%`,
                  width: `${((img.naturalWidth * scale) / FRAME_W) * 100}%`,
                  height: `${((img.naturalHeight * scale) / FRAME_H) * 100}%`,
                }}
              />
            </div>
            <p id={helpId} className="text-center text-sm text-ink-600">
              Drag to choose what shows. The cover is saved at 1500 × 600.
            </p>
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => setZoomKeepingCentre(zoom - 0.2)} disabled={working} className={buttonClass('ghost', 'sm')} aria-label="Zoom out">
                <Minus className="h-4 w-4" aria-hidden="true" />
              </button>
              <label className="flex flex-1 items-center gap-2 text-sm font-semibold text-ink-800">
                <span className="sr-only">Zoom</span>
                <input
                  type="range"
                  min={1}
                  max={4}
                  step={0.05}
                  value={zoom}
                  disabled={working}
                  onChange={(e) => setZoomKeepingCentre(Number(e.target.value))}
                  className="w-full accent-brand-600"
                  aria-valuetext={`${Math.round(zoom * 100)}%`}
                />
              </label>
              <button type="button" onClick={() => setZoomKeepingCentre(zoom + 0.2)} disabled={working} className={buttonClass('ghost', 'sm')} aria-label="Zoom in">
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </>
        ) : mode === 'focus' && link ? (
          <>
            <div
              ref={frame}
              role="application"
              aria-roledescription="focal point"
              aria-label={`What stays in view when the cover is cropped: ${focusText}. Drag, tap, or use the arrow keys to move it.`}
              aria-describedby={helpId}
              tabIndex={0}
              onKeyDown={onFocusKey}
              onPointerDown={(e: PointerEvent) => {
                ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
                drag.current = { px: e.clientX, py: e.clientY, x: 0, y: 0, w: 0 }
                focusFromPointer(e.clientX, e.clientY)
              }}
              onPointerMove={(e: PointerEvent) => {
                if (drag.current) focusFromPointer(e.clientX, e.clientY)
              }}
              onPointerUp={() => (drag.current = null)}
              onPointerCancel={() => (drag.current = null)}
              className="relative aspect-[5/2] w-full cursor-crosshair touch-none overflow-hidden rounded-media bg-ink-100 outline-none ring-offset-2 focus-visible:ring-2 focus-visible:ring-brand-500"
              data-testid="cover-focus"
              data-focus={`${focus.x},${focus.y}`}
            >
              <img src={link.url} alt="Your cover" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full select-none object-cover" />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute grid size-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white bg-brand-600/80 text-white shadow-md"
                style={{ left: `${focus.x * 100}%`, top: `${focus.y * 100}%` }}
              >
                <Crosshair className="size-5" />
              </span>
            </div>
            <p id={helpId} className="text-center text-sm text-ink-600">
              Move the point to what matters most. It stays in view on every screen.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2" role="group" aria-label="Move the focal point">
              <button type="button" onClick={() => setFocus((f) => moveFocus(f, -FOCUS_STEP, 0))} disabled={working} className={buttonClass('secondary', 'sm')} aria-label="Move left">
                <ArrowLeft className="size-4" aria-hidden="true" />
              </button>
              <button type="button" onClick={() => setFocus((f) => moveFocus(f, 0, -FOCUS_STEP))} disabled={working} className={buttonClass('secondary', 'sm')} aria-label="Move up">
                <ArrowUp className="size-4" aria-hidden="true" />
              </button>
              <button type="button" onClick={() => setFocus((f) => moveFocus(f, 0, FOCUS_STEP))} disabled={working} className={buttonClass('secondary', 'sm')} aria-label="Move down">
                <ArrowDown className="size-4" aria-hidden="true" />
              </button>
              <button type="button" onClick={() => setFocus((f) => moveFocus(f, FOCUS_STEP, 0))} disabled={working} className={buttonClass('secondary', 'sm')} aria-label="Move right">
                <ArrowRight className="size-4" aria-hidden="true" />
              </button>
              <button type="button" onClick={() => setFocus({ x: 0.5, y: 0.5 })} disabled={working} className={buttonClass('ghost', 'sm')}>
                Centre
              </button>
            </div>
            <p className="sr-only" aria-live="polite" data-testid="cover-focus-value">
              {focusText}
            </p>
            <div className="grid grid-cols-[1.2fr_1fr] gap-2" aria-hidden="true">
              <figure className="grid gap-1">
                <div className="aspect-[3/1] overflow-hidden rounded-[10px] bg-ink-100">
                  <img src={link.url} alt="" className="h-full w-full object-cover" style={{ objectPosition: objectPosition(focus.x, focus.y) }} />
                </div>
                <figcaption className="text-caption text-sp-muted">Computer</figcaption>
              </figure>
              <figure className="grid gap-1">
                <div className="aspect-[12/5] overflow-hidden rounded-[10px] bg-ink-100">
                  <img src={link.url} alt="" className="h-full w-full object-cover" style={{ objectPosition: objectPosition(focus.x, focus.y) }} />
                </div>
                <figcaption className="text-caption text-sp-muted">Phone</figcaption>
              </figure>
            </div>
          </>
        ) : (
          <>
            <div className="aspect-[5/2] w-full overflow-hidden rounded-media" data-testid="cover-current">
              <MemberCover id={profile.id} name={profile.displayName ?? 'you'} />
            </div>
            <p className="text-sm text-ink-600">
              {hasCover ? 'Your current cover.' : 'No cover yet. Your profile shows the Splitpost cover.'} A wide photo works best.
            </p>
            {held && (
              <p className="rounded-media bg-warning-tint px-3 py-2 text-sm text-ink-900" data-testid="cover-held">
                Your cover isn't showing right now: your profile is under review after a report. Check your notices.
              </p>
            )}
            {status.changesLeftToday <= 3 && (
              <p className="text-meta text-ink-600" data-testid="cover-changes-left">
                {status.changesLeftToday === 0
                  ? 'You can change your cover 10 times a day. Please try again tomorrow.'
                  : `You can change your cover ${status.changesLeftToday} more ${status.changesLeftToday === 1 ? 'time' : 'times'} today.`}
              </p>
            )}
          </>
        )}

        <div aria-live="polite" data-testid="cover-status">
          {busy === 'reading' && <ProgressLine label="Opening your photo…" />}
          {(busy === 'preparing' || busy === 'uploading') && <ProgressRing value={progress} label={busy === 'preparing' ? 'Preparing your cover…' : 'Uploading your cover…'} />}
          {busy === 'saving' && <ProgressLine label="Saving the new position…" />}
          {busy === 'removing' && <ProgressLine label="Removing your cover…" />}
        </div>
        {problem && <Message tone="error">{problem}</Message>}

        <div className="flex flex-col gap-2">
          {/* The same photo picker as Create: camera or gallery, HEIC included. */}
          <input
            id={inputId}
            type="file"
            accept={PHOTO_ACCEPT}
            aria-label={hasCover ? 'Replace your cover photo' : 'Choose a cover photo'}
            className="sr-only"
            disabled={working}
            data-testid="cover-file"
            onChange={(e) => {
              void choose(e.target.files?.[0])
              e.target.value = ''
            }}
          />
          {mode === 'crop' ? (
            <>
              <button type="button" onClick={() => void save()} disabled={working} className={`${buttonClass('primary')} w-full`}>
                {busy === 'preparing' || busy === 'uploading' ? 'Saving…' : 'Save cover'}
              </button>
              <label htmlFor={inputId} className={clsx(buttonClass('secondary'), 'w-full cursor-pointer', working && 'pointer-events-none opacity-60')}>
                <Camera className="h-4 w-4" aria-hidden="true" /> Choose a different photo
              </label>
              <button type="button" onClick={() => setMode('menu')} disabled={working} className={`${buttonClass('ghost')} w-full`}>
                Back
              </button>
            </>
          ) : mode === 'focus' ? (
            <>
              <button type="button" onClick={() => void saveFocus()} disabled={working} className={`${buttonClass('primary')} w-full`}>
                {busy === 'saving' ? 'Saving…' : 'Save position'}
              </button>
              <button type="button" onClick={() => setMode('menu')} disabled={working} className={`${buttonClass('ghost')} w-full`}>
                Back
              </button>
            </>
          ) : (
            <>
              <label htmlFor={inputId} className={clsx(buttonClass('primary'), 'w-full cursor-pointer', (working || status.changesLeftToday === 0) && 'pointer-events-none opacity-60')}>
                <Camera className="h-4 w-4" aria-hidden="true" /> {hasCover ? 'Replace photo' : 'Choose a photo'}
              </label>
              {hasCover && link && (
                <button
                  type="button"
                  onClick={() => {
                    setProblem(null)
                    setConfirmRemove(false)
                    setFocus({ x: link.focalX, y: link.focalY })
                    setMode('focus')
                  }}
                  disabled={working}
                  className={`${buttonClass('secondary')} w-full`}
                >
                  <Move className="h-4 w-4" aria-hidden="true" /> Reposition
                </button>
              )}
              {hasCover && !confirmRemove && (
                <button type="button" onClick={() => setConfirmRemove(true)} disabled={working} className={`${buttonClass('ghost')} w-full`}>
                  <ImageOff className="h-4 w-4" aria-hidden="true" /> Remove cover
                </button>
              )}
              {confirmRemove && (
                <div className="rounded-2xl bg-ink-100/70 p-3 text-sm" role="group" aria-label="Remove your cover?" data-testid="cover-remove-confirm">
                  <p className="mb-2 text-ink-800">Remove your cover? The Splitpost cover will show instead.</p>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => void remove()} disabled={working} className={buttonClass('danger', 'sm')}>
                      {busy === 'removing' ? 'Removing…' : 'Remove'}
                    </button>
                    <button type="button" onClick={() => setConfirmRemove(false)} disabled={working} className={buttonClass('secondary', 'sm')}>
                      Keep it
                    </button>
                  </div>
                </div>
              )}
              <button type="button" onClick={onClose} disabled={working} className={`${buttonClass('ghost')} w-full`}>
                Close
              </button>
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}

function ProgressLine({ label }: { label: string }) {
  return (
    <p className="flex items-center gap-2 text-sm font-semibold text-ink-800" role="status">
      <span className="size-4 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600 motion-reduce:animate-none" aria-hidden="true" />
      {label}
    </p>
  )
}

/** The progress ring (UX-19): preparing, then uploading. The upload itself reports no bytes, so the steps are the progress. */
function ProgressRing({ value, label }: { value: number; label: string }) {
  const r = 16
  const c = 2 * Math.PI * r
  return (
    <div className="flex items-center gap-3" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-label={label} data-testid="cover-progress">
      <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true">
        <circle cx="20" cy="20" r={r} fill="none" stroke="var(--color-brand-100)" strokeWidth="4" />
        <circle
          cx="20"
          cy="20"
          r={r}
          fill="none"
          stroke="var(--color-brand-600)"
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={`${((c * value) / 100).toFixed(1)} ${c.toFixed(1)}`}
          transform="rotate(-90 20 20)"
          className="transition-[stroke-dasharray] duration-300 motion-reduce:transition-none"
        />
      </svg>
      <span className="text-sm font-semibold text-ink-800">{label}</span>
    </div>
  )
}
