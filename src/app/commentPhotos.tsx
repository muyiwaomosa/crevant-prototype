import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import clsx from 'clsx'
import { AlertCircle, Flag, Image as ImageIcon, ImageOff, ImagePlus, Link2, Maximize2, RefreshCw, Reply, X } from 'lucide-react'
import { AppApiError, messageFor, type ConversationComment, type PhotoLinks, type PhotoMedia } from './api'
import { useAppApi } from './AppApiContext'
import { useFeaturesState } from './onboarding'
import { MemberAvatar, When } from './components'
import { DESCRIPTION_MAX, PHOTO_ACCEPT, usePhotosEnabled } from './media'
import { preparePhoto } from './photoPrep'
import { mediaFrameRatio } from './mediaFrame'
import { useFullScreenLayer } from './memberChrome'

/**
 * Splitpost v8.3: photos in comments (20270131980000; founder approval Dec 27, 2026, with the recommended defaults).
 *
 * A member may add ONE photo to a comment or a reply, with or without words, while the comment_photos switch is on and
 * they may add photos (the photo switch, cap and audience: usePhotosEnabled). The photo is prepared in the browser
 * exactly like a post photo (preparePhoto: originals up to 25 MB, HEIC, rotation, at most 1600 px; a GIF becomes a still
 * of its first frame), uploaded only when Comment is pressed (post-media/comment-photo, which re-encodes it so no
 * metadata is kept), then the comment is written with app_add_comment_photo. In the thread the photo sits in the
 * bubble at its own shape (feed copy, lazy, signed links in batches) and opens full screen with Reply, Copy link and
 * Report. Photos already in comments keep showing when the switch is off (only adding stops). A photo never earns.
 */

/** The photo button shows only while comment photos are on, the member may add photos and the server has the routes. */
export function useCommentPhotosOn(): boolean {
  const api = useAppApi()
  const f = useFeaturesState()
  const photos = usePhotosEnabled()
  return f?.commentPhotos === true && f?.conversations === true && f?.conversationsAvailable === true && photos && !!api.uploadCommentPhoto && !!api.addCommentPhoto
}

// ---------------------------------------------------------------------------
// Links, by comment id: fetched in batches of 100, kept 50 minutes, refetched once when an image fails.

type Entry = { state: 'loading' | 'ok' | 'none'; links: PhotoLinks | null; until: number; refetched: boolean }
type LinkStore = {
  get(id: string): Entry | undefined
  request(id: string): void
  failed(id: string): void
  retry(id: string): void
  subscribe(fn: () => void): () => void
  version(): number
}
const LINK_MS = 50 * 60_000
const MISS_MS = 60_000
const linkStores = new WeakMap<object, LinkStore>()

export function commentPhotoLinkStore(api: ReturnType<typeof useAppApi>): LinkStore {
  const known = linkStores.get(api)
  if (known) return known
  const cache = new Map<string, Entry>()
  const queue = new Set<string>()
  const listeners = new Set<() => void>()
  let timer: ReturnType<typeof setTimeout> | null = null
  let v = 0
  const changed = () => {
    v += 1
    for (const fn of listeners) fn()
  }
  async function flush() {
    timer = null
    const ids = [...queue]
    queue.clear()
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100)
      let got: Record<string, PhotoLinks> = {}
      try {
        got = (await api.commentPhotoLinks?.(chunk)) ?? {}
      } catch {
        got = {}
      }
      const now = Date.now()
      for (const id of chunk) {
        const refetched = cache.get(id)?.refetched ?? false
        cache.set(id, got[id] ? { state: 'ok', links: got[id], until: now + LINK_MS, refetched } : { state: 'none', links: null, until: now + MISS_MS, refetched })
      }
    }
    changed()
  }
  const store: LinkStore = {
    get: (id) => cache.get(id),
    request(id) {
      const hit = cache.get(id)
      if (hit && (hit.state === 'loading' || hit.until > Date.now())) return
      cache.set(id, { state: 'loading', links: null, until: 0, refetched: hit?.refetched ?? false })
      queue.add(id)
      timer ??= setTimeout(() => void flush(), 25)
    },
    failed(id) {
      const hit = cache.get(id)
      if (hit?.state === 'loading') return
      if (hit?.refetched && hit.state === 'ok') {
        cache.set(id, { state: 'none', links: null, until: Date.now() + MISS_MS, refetched: false })
        changed()
        return
      }
      cache.set(id, { state: 'none', links: null, until: 0, refetched: true })
      store.request(id)
      changed()
    },
    retry(id) {
      cache.set(id, { state: 'none', links: null, until: 0, refetched: false })
      store.request(id)
      changed()
    },
    subscribe(fn) {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
    version: () => v,
  }
  linkStores.set(api, store)
  return store
}

/** Links for one comment's photo: undefined while loading, null when there are none (or they failed). */
export function useCommentPhotoLinks(commentId: string): { links: PhotoLinks | null | undefined; retry: () => void; failed: () => void } {
  const api = useAppApi()
  const store = commentPhotoLinkStore(api)
  useSyncExternalStore(store.subscribe, store.version, store.version)
  useEffect(() => {
    store.request(commentId)
  }, [store, commentId])
  const e = store.get(commentId)
  return {
    links: !e || e.state === 'loading' ? undefined : e.state === 'ok' ? e.links : null,
    retry: () => store.retry(commentId),
    failed: () => store.failed(commentId),
  }
}

// ---------------------------------------------------------------------------
// The photo in a comment.

/** The box a comment photo takes: its own shape (held to 4:5..1.91:1), landscape 200px wide, portrait 148px (replies 168 / 140). */
export function commentPhotoBox(media: Pick<PhotoMedia, 'width' | 'height'>, reply: boolean): { width: number; ratio: number; shape: 'landscape' | 'portrait' } {
  const { ratio } = mediaFrameRatio(media.width > 0 && media.height > 0 ? media.width / media.height : null)
  const shape = ratio > 1 ? 'landscape' : 'portrait'
  const width = shape === 'landscape' ? (reply ? 168 : 200) : reply ? 140 : 148
  return { width, ratio, shape }
}

export const commentPhotoAlt = (media: PhotoMedia, authorName: string) => media.description?.trim() || `Photo by ${authorName}`

export function CommentPhoto({
  comment,
  reply,
  onOpen,
}: {
  comment: ConversationComment
  reply: boolean
  onOpen: (links: PhotoLinks) => void
}) {
  const media = comment.media!
  const { links, retry, failed } = useCommentPhotoLinks(comment.id)
  const box = commentPhotoBox(media, reply)
  const alt = commentPhotoAlt(media, comment.author.displayName)
  return (
    <div
      className={clsx('v8o-cph relative mt-2 overflow-hidden rounded-[14px] bg-ink-100', comment.hidden && 'v8o-cph-dimmed', links === null && 'v8o-cph-fail')}
      style={{ width: box.width, maxWidth: '100%', aspectRatio: String(box.ratio) }}
      data-testid="comment-photo"
      data-shape={box.shape}
      data-ratio={box.ratio.toFixed(3)}
    >
      {links === undefined && <div className="absolute inset-0 animate-pulse bg-ink-100" aria-hidden="true" />}
      {links === null && (
        <div className="absolute inset-0 grid place-items-center p-2 text-center" data-testid="comment-photo-failed">
          <div>
            <ImageOff className="mx-auto mb-1 size-5 text-ink-500" aria-hidden="true" />
            <p className="text-caption font-semibold text-ink-600">This photo couldn't load</p>
            <button type="button" onClick={retry} className="mt-1.5 inline-flex min-h-8 items-center gap-1.5 rounded-full bg-card px-3 text-caption font-bold text-ink-900 ring-1 ring-hairline">
              <RefreshCw className="size-3.5" aria-hidden="true" /> Try again
            </button>
          </div>
        </div>
      )}
      {links && (
        <button
          type="button"
          className="absolute inset-0 block focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-300"
          onClick={() => onOpen(links)}
          aria-label={`Open the photo full screen: ${alt}`}
          data-testid="comment-photo-open"
        >
          <img
            src={links.feed}
            alt={alt}
            loading="lazy"
            decoding="async"
            onError={failed}
            width={media.width}
            height={media.height}
            className={clsx('h-full w-full object-cover', comment.hidden && 'opacity-45 saturate-50')}
          />
        </button>
      )}
      {links && (
        <>
          {media.description && (
            <span className="pointer-events-none absolute bottom-2 left-2 rounded-lg bg-[rgb(10_14_30/0.62)] px-[7px] py-1 text-micro font-extrabold leading-none tracking-wider text-white" aria-hidden="true" data-testid="comment-photo-alt">
              ALT
            </span>
          )}
          <span className="pointer-events-none absolute bottom-2 right-2 grid size-7 place-items-center rounded-full bg-[rgb(10_14_30/0.58)] text-white" aria-hidden="true">
            <Maximize2 className="size-3.5" />
          </span>
        </>
      )}
    </div>
  )
}

/** "Photo", with an icon: what a photo-only comment shows where its words would be (Activity, Conversations, quotes). */
export function PhotoOnlyLabel({ className }: { className?: string }) {
  return (
    <span className={clsx('inline-flex items-center gap-1 align-middle', className)} data-testid="photo-only-label">
      <ImageIcon className="size-3.5 shrink-0" aria-hidden="true" /> Photo
    </span>
  )
}

/** A comment's words where it has some, else "Photo" for a photo-only comment (an empty body; client side only). */
export function commentText(body: string | null | undefined): ReactNode {
  return body && body.trim() !== '' ? body : <PhotoOnlyLabel />
}

// ---------------------------------------------------------------------------
// Full screen.

export function CommentPhotoViewer({
  comment,
  links,
  context,
  onClose,
  onReply,
  onCopyLink,
  onReport,
}: {
  comment: ConversationComment
  links: PhotoLinks
  /** The line under the name, after the time: "replying to Amara on Theo's post". */
  context: string
  onClose: () => void
  onReply?: () => void
  onCopyLink: () => void
  onReport?: () => void
}) {
  const media = comment.media!
  const alt = commentPhotoAlt(media, comment.author.displayName)
  const layer = useRef<HTMLDivElement>(null)
  const close = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const keys = useFullScreenLayer(layer, { onEscape: onClose, focus: close })
  // Swipe down closes (a downward drag of 80px or more that is mostly vertical).
  const start = useRef<{ x: number; y: number } | null>(null)
  const [drag, setDrag] = useState(0)
  const then = (fn?: () => void) => () => {
    onClose()
    fn?.()
  }
  return createPortal(
    <div
      ref={layer}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="v8o-cphv fixed inset-0 z-[80] flex flex-col bg-[rgb(5_7_15)] text-white outline-none"
      data-testid="comment-photo-viewer"
      {...keys}
      onPointerDown={(e) => {
        start.current = { x: e.clientX, y: e.clientY }
      }}
      onPointerMove={(e) => {
        if (!start.current) return
        const dy = e.clientY - start.current.y
        if (dy > 0 && Math.abs(dy) > Math.abs(e.clientX - start.current.x)) setDrag(dy)
      }}
      onPointerUp={(e) => {
        const s0 = start.current
        const dy = s0 ? e.clientY - s0.y : 0
        const far = Math.max(drag, s0 && dy > Math.abs(e.clientX - s0.x) ? dy : 0) >= 80
        start.current = null
        setDrag(0)
        if (far) onClose()
      }}
      onPointerCancel={() => {
        start.current = null
        setDrag(0)
      }}
    >
      <div className="flex items-center gap-2.5 bg-gradient-to-b from-[rgb(5_7_15/0.9)] to-transparent p-3">
        <button ref={close} type="button" onClick={onClose} aria-label="Close the photo" className="grid size-11 shrink-0 place-items-center rounded-full bg-white/15 text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white" data-testid="comment-photo-close">
          <X className="size-[22px]" aria-hidden="true" />
        </button>
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <MemberAvatar member={comment.author} size={32} />
          <div className="min-w-0">
            <p id={titleId} className="truncate text-body font-bold leading-[19px]">
              {comment.author.displayName}
            </p>
            <p className="text-caption text-white/80">
              <When iso={comment.createdAt} /> · {context}
            </p>
          </div>
        </div>
      </div>
      <div className="relative min-h-0 flex-1 touch-none" style={drag ? { transform: `translateY(${drag}px)`, opacity: Math.max(0.4, 1 - drag / 400) } : undefined}>
        <img src={links.full} alt={alt} width={media.width} height={media.height} draggable={false} className="absolute inset-0 h-full w-full select-none object-contain" data-testid="comment-photo-full" />
      </div>
      <div className="bg-gradient-to-t from-[rgb(5_7_15/0.96)] from-60% to-transparent px-5 pb-[calc(env(safe-area-inset-bottom)+24px)] pt-6">
        {comment.body.trim() !== '' && <p className="line-clamp-4 whitespace-pre-wrap break-words text-body leading-[22px]">{comment.body}</p>}
        {media.description && (
          <p className="mt-2.5 flex gap-2 text-meta text-white/80" data-testid="comment-photo-description">
            <span className="mt-px h-[17px] shrink-0 rounded-md bg-white/90 px-[5px] py-[3px] text-micro font-extrabold leading-[11px] tracking-wider text-[rgb(5_7_15)]" aria-hidden="true">
              ALT
            </span>
            <span>
              <span className="sr-only">Photo description: </span>
              {media.description}
            </span>
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          {onReply && (
            <button type="button" onClick={then(onReply)} className="inline-flex min-h-[42px] items-center gap-[7px] rounded-full bg-white px-4 text-sm font-bold text-[rgb(16_26_54)]" data-testid="comment-photo-reply">
              <Reply className="size-[17px]" aria-hidden="true" /> Reply
            </button>
          )}
          <button type="button" onClick={onCopyLink} className="inline-flex min-h-[42px] items-center gap-[7px] rounded-full bg-white/15 px-4 text-sm font-bold" data-testid="comment-photo-copy">
            <Link2 className="size-[17px]" aria-hidden="true" /> Copy link
          </button>
          {onReport && (
            <button type="button" onClick={then(onReport)} className="inline-flex min-h-[42px] items-center gap-[7px] rounded-full bg-white/15 px-4 text-sm font-bold" data-testid="comment-photo-report">
              <Flag className="size-[17px]" aria-hidden="true" /> Report
            </button>
          )}
        </div>
        <p className="mt-3.5 text-center text-caption text-white/60">Swipe down or press Esc to close</p>
      </div>
    </div>,
    document.body,
  )
}

// ---------------------------------------------------------------------------
// Adding a photo to a comment.

/** Raised by a composer's send when the photo tray already shows what went wrong (the words stay; no second message). */
export class PhotoTrayError extends Error {
  constructor(public code: string) {
    super(code)
    this.name = 'PhotoTrayError'
  }
}

type Picked = { key: string; blob: Blob; preview: string; width: number; height: number; gif: boolean }
type Problem = { code: string; stage: 'pick' | 'send' }
type Stage = 'idle' | 'preparing' | 'uploading' | 'posting'

const revoke = (url: string) => {
  if (url.startsWith('blob:')) URL.revokeObjectURL?.(url)
}

const TIP_KEY = 'splitpost.commentPhotoTip.v1'
function tipSeen(): boolean {
  try {
    return window.localStorage.getItem(TIP_KEY) === '1'
  } catch {
    return true
  }
}
function markTipSeen() {
  try {
    window.localStorage.setItem(TIP_KEY, '1')
  } catch {
    /* private mode: the tip may show again */
  }
}

const SERVER_TITLES: Record<string, string> = {
  comment_photo_limit: 'Photo not sent: daily limit reached',
  photo_limit: 'Photo not sent: daily photo limit reached',
  photos_unavailable: 'Photo not sent: photos are off right now',
  storage_full: 'Photo not sent: photo storage is full',
  restricted: 'Photo not sent: your account is restricted',
  suspended: 'Photo not sent: your account is suspended',
  upload_expired: 'Photo not sent: it took too long',
  upload_not_ready: 'Photo not sent',
}
const SERVER_BODIES: Record<string, string> = {
  comment_photo_limit: 'You can add 20 photos to comments a day. Try again tomorrow, or send just your words.',
  photo_limit: 'Your photo uploads for today are used up (30 a day, shared with photo posts, and none after 10 photo posts in a day). Try again tomorrow, or send just your words.',
  photos_unavailable: "Photos in comments aren't available right now. You can still send your words.",
  storage_full: "Photo storage is full for now, and we're on it. You can still send your words.",
  upload_expired: 'Please try again, or send just your words.',
  upload_not_ready: 'Something went wrong with that photo. Please add it again, or send just your words.',
}
// Refusals that keep the photo in the tray and offer "Send words only".
const REFUSED = new Set(Object.keys(SERVER_TITLES))
// Failures worth trying again with the same request (the first attempt may have been stored).
const RETRYABLE = new Set(['network', 'media_unreachable', 'photo_upload_failed', 'unknown', 'storage_unavailable'])

/**
 * The composer's photo: the button, the tray (preview, remove, description, progress with Cancel, errors) and the send.
 * `sendWords` submits the words alone (the tray's "Send words only"); `onPick` is told when a photo is attached or removed.
 */
export function useCommentPhotoDraft({ enabled, sendWords }: { enabled: boolean; sendWords: () => void }) {
  const api = useAppApi()
  const input = useRef<HTMLInputElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const [picked, setPicked] = useState<Picked | null>(null)
  const [description, setDescription] = useState('')
  const [describing, setDescribing] = useState(false)
  const [stage, setStage] = useState<Stage>('idle')
  const [problem, setProblem] = useState<Problem | null>(null)
  const [tip, setTip] = useState(() => enabled && !tipSeen())
  const abort = useRef<AbortController | null>(null)
  // The upload already stored for this photo (kept for a retry of the same comment; the server allows 30 minutes).
  const uploaded = useRef<{ key: string; uploadId: string } | null>(null)
  const descId = useId()

  useEffect(() => () => {
    if (picked) revoke(picked.preview)
  }, [picked])
  useEffect(() => {
    if (enabled && !tipSeen()) setTip(true)
  }, [enabled])

  const remove = useCallback(() => {
    abort.current?.abort()
    setPicked(null)
    setDescription('')
    setDescribing(false)
    setProblem(null)
    setStage('idle')
    uploaded.current = null
    requestAnimationFrame(() => button.current?.focus())
  }, [])

  async function choose(file: File | undefined) {
    if (!file) return
    // A photo chosen however (a drop, a test's file): the tip has done its job.
    markTipSeen()
    setTip(false)
    setProblem(null)
    setStage('preparing')
    try {
      const p = await preparePhoto(file)
      setPicked((old) => {
        if (old) revoke(old.preview)
        return { key: crypto.randomUUID?.() ?? String(Math.random()), ...p, gif: file.type === 'image/gif' || /\.gif$/i.test(file.name) }
      })
      uploaded.current = null
      setDescription('')
    } catch (e) {
      setPicked(null)
      setProblem({ code: e instanceof AppApiError ? e.code : 'photo_not_usable', stage: 'pick' })
    } finally {
      setStage('idle')
    }
  }
  function open() {
    if (tip) {
      markTipSeen()
      setTip(false)
    }
    input.current?.click()
  }

  /** Uploads the photo (once per photo) and writes the comment. Throws PhotoTrayError when the tray shows the problem. */
  async function send(postId: string, text: string, requestId: string, parentId: string | null): Promise<string> {
    if (!picked || !api.uploadCommentPhoto || !api.addCommentPhoto) throw new AppApiError('photos_unavailable')
    setProblem(null)
    let retriedExpired = false
    for (;;) {
      let uploadId = uploaded.current?.key === picked.key ? uploaded.current.uploadId : null
      try {
        if (!uploadId) {
          setStage('uploading')
          const controller = new AbortController()
          abort.current = controller
          const r = await api.uploadCommentPhoto(picked.blob, controller.signal)
          if (controller.signal.aborted) throw new AppApiError('cancelled')
          abort.current = null
          uploadId = r.uploadId
          uploaded.current = { key: picked.key, uploadId }
        }
        setStage('posting')
        const id = await api.addCommentPhoto(postId, text, requestId, uploadId, parentId, description.trim() || null)
        setStage('idle')
        setPicked(null)
        setDescription('')
        setDescribing(false)
        uploaded.current = null
        return id
      } catch (e) {
        abort.current = null
        const code = e instanceof AppApiError ? e.code : 'unknown'
        if ((code === 'upload_expired' || code === 'upload_not_ready') && !retriedExpired && uploaded.current) {
          // The stored upload went stale (or was used): upload it once more, automatically.
          retriedExpired = true
          uploaded.current = null
          continue
        }
        setStage('idle')
        if (code === 'cancelled') {
          setProblem(null)
          throw new PhotoTrayError('cancelled')
        }
        if (REFUSED.has(code) || RETRYABLE.has(code) || code === 'photo_not_usable') {
          setProblem({ code, stage: 'send' })
          throw new PhotoTrayError(code)
        }
        throw e
      }
    }
  }

  const busy = stage === 'uploading' || stage === 'posting'
  const photoButton = enabled ? (
    <div className="relative shrink-0">
      <input
        ref={input}
        type="file"
        accept={PHOTO_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="comment-photo-input"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          void choose(f)
        }}
      />
      <button
        ref={button}
        type="button"
        onClick={open}
        disabled={busy || stage === 'preparing'}
        aria-label={picked ? 'Change the photo' : 'Add a photo'}
        className={clsx(
          'v8o-pbtn grid size-[46px] place-items-center rounded-full bg-ink-100 text-ink-900 transition hover:bg-ink-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500 disabled:opacity-45',
          picked && 'v8o-pbtn-on',
        )}
        data-testid="comment-photo-button"
      >
        <ImagePlus className="size-[22px]" aria-hidden="true" />
      </button>
      {tip && !picked && (
        <div role="note" className="v8o-cph-tip absolute bottom-[56px] left-0 z-10 w-[230px] rounded-[14px] bg-[rgb(16_26_54)] px-3 py-2.5 text-meta text-white shadow-lg" data-testid="comment-photo-tip">
          <b className="block font-bold">New: add a photo</b>
          Show what you mean. One photo per comment.
          <button type="button" className="ml-1 font-bold underline" onClick={() => { markTipSeen(); setTip(false) }}>
            Got it
          </button>
        </div>
      )}
    </div>
  ) : null

  const thumb = picked && (
    <span className={clsx('relative shrink-0 overflow-visible rounded-xl', picked.width > picked.height ? 'h-[72px] w-24' : 'h-20 w-16')}>
      <img src={picked.preview} alt="The photo you added" className="h-full w-full rounded-xl object-cover" data-testid="comment-photo-preview" />
      {busy && (
        <span className="absolute inset-0 grid place-items-center rounded-xl bg-[rgb(10_14_30/0.5)]" aria-hidden="true">
          <span className="size-8 animate-spin rounded-full border-4 border-white/35 border-t-white motion-reduce:animate-none" />
        </span>
      )}
      {!busy && (
        <button
          type="button"
          onClick={remove}
          aria-label="Remove photo"
          className="absolute -right-[7px] -top-[7px] grid size-[26px] place-items-center rounded-full bg-[rgb(16_26_54)] text-white ring-2 ring-card"
          data-testid="comment-photo-remove"
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      )}
    </span>
  )

  let tray: ReactNode = null
  if (problem && problem.stage === 'pick') {
    const tooLarge = problem.code === 'photo_original_too_large'
    tray = (
      <div role="alert" className="v8o-cph-note mb-2.5 flex gap-2.5 rounded-2xl bg-[var(--sp-warn-bg,#fff4ec)] p-3 ring-1 ring-[var(--sp-warn-line,#f4c9a8)]" data-testid="comment-photo-error" data-code={problem.code}>
        <AlertCircle className="mt-px size-5 shrink-0 text-[rgb(194_65_12)]" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <b className="block text-sm font-bold text-ink-900">{tooLarge ? 'That photo is too large' : problem.code === 'photo_type' ? "That file isn't a photo" : "That photo couldn't be used"}</b>
          <p className="mt-0.5 text-meta text-ink-600">
            {tooLarge ? 'Please choose one under 25 MB. Your words are still here.' : problem.code === 'photo_type' ? 'Please choose a photo (JPEG, PNG, WebP, GIF or HEIC). Your words are still here.' : 'Please choose another one. Your words are still here.'}
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button type="button" className="inline-flex min-h-[34px] items-center rounded-full bg-brand-600 px-3 text-meta font-bold text-white" onClick={open}>
              Choose another photo
            </button>
            <button type="button" className="inline-flex min-h-[34px] items-center rounded-full bg-card px-3 text-meta font-bold text-ink-900 ring-1 ring-hairline" onClick={() => setProblem(null)}>
              Not now
            </button>
          </div>
        </div>
        <button type="button" aria-label="Close" className="size-5 shrink-0 text-ink-600" onClick={() => setProblem(null)}>
          <X className="size-5" aria-hidden="true" />
        </button>
      </div>
    )
  } else if (picked && problem && problem.stage === 'send') {
    const refused = REFUSED.has(problem.code)
    tray = (
      <div role="alert" className="v8o-cph-note mb-2.5 flex gap-3 rounded-2xl bg-[var(--sp-warn-bg,#fff4ec)] p-3 ring-1 ring-[var(--sp-warn-line,#f4c9a8)]" data-testid="comment-photo-error" data-code={problem.code}>
        {thumb}
        <div className="min-w-0 flex-1">
          <b className="block text-sm font-bold text-ink-900">{refused ? SERVER_TITLES[problem.code] : 'Photo not sent'}</b>
          <p className="mt-0.5 text-meta text-ink-600">
            {refused ? (SERVER_BODIES[problem.code] ?? messageFor(new AppApiError(problem.code))) : `${messageFor(new AppApiError(problem.code))} Your words and photo are still here.`}
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {refused ? (
              <button type="button" className="inline-flex min-h-[34px] items-center rounded-full bg-brand-600 px-3 text-meta font-bold text-white" onClick={() => { remove(); sendWords() }} data-testid="comment-photo-words-only">
                Send words only
              </button>
            ) : (
              <button type="button" className="inline-flex min-h-[34px] items-center rounded-full bg-brand-600 px-3 text-meta font-bold text-white" onClick={() => { setProblem(null); sendWords() }} data-testid="comment-photo-retry">
                Try again
              </button>
            )}
            <button type="button" className="inline-flex min-h-[34px] items-center rounded-full bg-card px-3 text-meta font-bold text-ink-900 ring-1 ring-hairline" onClick={remove}>
              Remove photo
            </button>
          </div>
        </div>
      </div>
    )
  } else if (picked && busy) {
    const value = stage === 'uploading' ? 50 : 90
    tray = (
      <div className="v8o-cph-tray mb-2.5 flex items-center gap-3 rounded-[18px] bg-card p-2 ring-1 ring-hairline" data-testid="comment-photo-sending">
        {thumb}
        <div className="min-w-0 flex-1">
          <b className="block text-sm font-bold text-ink-900" aria-live="polite">
            {stage === 'uploading' ? 'Sending photo…' : 'Posting your comment…'}
          </b>
          <span className="mt-0.5 block text-caption text-ink-600">Keep this screen open.</span>
          <div
            role="progressbar"
            aria-label="Sending photo"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={value}
            aria-valuetext={stage === 'uploading' ? 'Uploading the photo' : 'Posting the comment'}
            className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink-100"
          >
            <i className="block h-full rounded-full bg-brand-600 transition-[width] duration-700" style={{ width: `${value}%` }} />
          </div>
        </div>
        {stage === 'uploading' && (
          <button type="button" className="self-start px-1 py-1.5 text-meta font-bold text-brand-700" onClick={() => abort.current?.abort()} data-testid="comment-photo-cancel">
            Cancel
          </button>
        )}
      </div>
    )
  } else if (picked) {
    tray = (
      <div className="v8o-cph-tray mb-2.5 flex items-center gap-3 rounded-[18px] bg-card p-2 ring-1 ring-hairline" data-testid="comment-photo-tray">
        {thumb}
        <div className="min-w-0 flex-1">
          <b className="block text-sm font-bold text-ink-900">Photo added</b>
          <span className="mt-0.5 block text-caption text-ink-600">Everyone who can see this post can see it.</span>
          {picked.gif && <span className="mt-0.5 block text-caption text-ink-600">Animated GIFs post as a still of the first frame.</span>}
          {describing ? (
            <div className="mt-1.5">
              <label htmlFor={descId} className="sr-only">
                Describe this photo for people who use screen readers
              </label>
              <input
                id={descId}
                type="text"
                value={description}
                maxLength={DESCRIPTION_MAX}
                autoFocus
                onChange={(e) => setDescription(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    setDescribing(false)
                  }
                }}
                onBlur={() => setDescribing(false)}
                placeholder="Describe this photo"
                className="w-full rounded-xl border border-hairline bg-white px-3 py-1.5 text-meta text-ink-900"
                data-testid="comment-photo-description-input"
              />
            </div>
          ) : (
            <button type="button" onClick={() => setDescribing(true)} className="mt-[7px] inline-flex min-h-[30px] items-center gap-1.5 rounded-full bg-ink-100 px-[11px] text-caption font-bold text-ink-900" data-testid="comment-photo-describe">
              <i className="rounded-md bg-ink-900 px-[5px] py-0.5 text-micro font-extrabold not-italic tracking-wider text-card" aria-hidden="true">
                ALT
              </i>
              {description.trim() ? 'Edit description' : 'Describe this photo'}
            </button>
          )}
        </div>
      </div>
    )
  } else if (stage === 'preparing') {
    tray = (
      <p className="mb-2.5 text-meta text-ink-600" role="status">
        Preparing your photo…
      </p>
    )
  }

  return { photoButton, tray, attached: picked !== null, busy, preparing: stage === 'preparing', send, remove, requestKey: picked?.key ?? '' }
}
