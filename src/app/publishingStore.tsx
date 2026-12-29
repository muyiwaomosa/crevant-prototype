import clsx from 'clsx'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { CheckCircle2, Clapperboard, Image as ImageIcon, PenLine, RefreshCw, X } from 'lucide-react'
import { buttonClass } from '../components/ui'
import { NO_LABELS, type AppApi, type PostLabels } from './api'
import { useAppApi, useMaybeMyProfile } from './AppApiContext'
import { categorize } from './content'
import { usePublishedRecognition } from './recognition'
import { PublishJob, isActive, publishingCopy, type NewPost, type PublishDeps, type PublishInput, type PublishSnapshot, type VideoTask } from './publishing'
import { forgetPostLists } from './loadCache'
import { rememberPostStyle } from './postStyle'
import { rememberPostExtras } from './postExtras'
import { isPlain, type TextStyle } from './textStyle'
import { rememberPublished } from './recentPosts'
import { UploadBadge } from './uploadBadge'
import { notePublished } from '../push'

/**
 * Publishing that doesn't hold the member on the composer (SP-UX-002
 * publishing refinement). The members area keeps each publish here, outside
 * any page, so Create can be left while a post finishes. A compact line under
 * the header follows it on every page; it says "live" only once the server
 * has returned the post, and keeps the content for Try again if it fails.
 * Everything lives in this tab: while something is publishing, closing or
 * reloading the tab asks first, and nothing claims it carries on after that.
 */

/** A member's post, exactly as Create has always published it. */
export async function createMemberPost(api: AppApi, post: NewPost): Promise<string> {
  // SP-PRODUCT-003 Package C: a take is published in one step, with the same media the post would carry.
  if (post.reactionTo && api.createReaction) {
    const media = post.video ? { uploadId: post.video.uploadId } : post.photo ? { uploadId: post.photo.uploadId, description: post.photo.description } : null
    // SP-PRODUCT-003 Package D: a shared comment is a take on its post that quotes the comment.
    const id =
      post.reactionComment && api.createCommentReaction
        ? await api.createCommentReaction(post.reactionComment, post.text, post.requestId, media)
        : await api.createReaction(post.reactionTo, post.text, post.requestId, media)
    await categorize(api, id, post.topic, post.labels)
    return id
  }
  const id = await (post.video
    ? api.createVideoPost(post.text, post.requestId, post.video.uploadId)
    : post.photo
      ? api.createPhotoPost(post.text, post.requestId, post.photo.uploadId, post.photo.description)
      : api.createPost(post.text, post.requestId))
  await categorize(api, id, post.topic, post.labels)
  if (post.style && !post.video && !post.photo) await saveStyle(api, id, post.style)
  if (post.extras) await saveExtras(api, id, post.extras)
  return id
}

/**
 * Splitpost v8.1: the post's skin and story are saved once the post exists (app_set_post_extras), like the style. If
 * that call fails, the post stands as published: Auto, without its story.
 */
async function saveExtras(api: AppApi, postId: string, extras: { skin: string | null; story: string | null }) {
  const story = extras.story?.trim() || null
  if ((!extras.skin && !story) || !api.setPostExtras) return
  try {
    await api.setPostExtras(postId, extras.skin, story)
    rememberPostExtras(api, postId, { skin: extras.skin, story })
  } catch {
    // Auto with no story is always a correct way to show a post.
  }
}

/**
 * SP-PRODUCT-004 2.7: the creator's style is saved once the post exists. It is a look, not content: if it can't be
 * saved (switched off, an older server), the post stands as published and shows plain.
 */
async function saveStyle(api: AppApi, postId: string, style: TextStyle) {
  if (isPlain(style) || !api.setPostStyle) return
  try {
    await api.setPostStyle(postId, style)
    rememberPostStyle(api, postId, style)
  } catch {
    // Plain is always a correct way to show a post.
  }
}

/** What Edit post hands back to the composer. */
export type PublishDraft = {
  text: string
  topic: string
  labels: PostLabels
  photo: { blob: Blob; width: number; height: number } | null
  video: VideoTask | null
  /** v8.3: the video's chosen Thumbnail, kept when the post goes back to the composer. */
  cover?: Blob | null
}

type Entry = {
  job: PublishJob
  /** The composer that started it is still on screen (it shows the progress itself). */
  attached: boolean
  /** This entry's own preview of the photo or video (revoked when it goes). */
  preview: string | null
  photoSize: { width: number; height: number } | null
}

type Store = {
  deps: PublishDeps
  start(input: PublishInput, extra: { photoSize: { width: number; height: number } | null }): PublishJob
  attach(job: PublishJob, attached: boolean): void
  dismiss(job: PublishJob): void
  entries: Entry[]
  edit(job: PublishJob): void
  peekDraft(): PublishDraft | null
  clearDraft(): void
}

const Ctx = createContext<Store | null>(null)

export function usePublishing(): Store | null {
  return useContext(Ctx)
}

/** A job's current state, for React. */
export function useJob(job: PublishJob | null): PublishSnapshot | null {
  return useSyncExternalStore(
    useCallback((fn: () => void) => (job ? job.subscribe(fn) : () => {}), [job]),
    () => job?.snapshot ?? null,
    () => job?.snapshot ?? null,
  )
}

const objectUrl = (b: Blob) => (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(b) : null)
const revoke = (u: string | null) => {
  if (u && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(u)
}

export function PublishingProvider({ children }: { children: ReactNode }) {
  const api = useAppApi()
  const published = usePublishedRecognition()
  const publishedRef = useRef(published)
  publishedRef.current = published
  const memberRef = useRef<string | undefined>(undefined)
  memberRef.current = useMaybeMyProfile()?.profile.id
  const [entries, setEntries] = useState<Entry[]>([])
  const list = useRef<Entry[]>([])
  const draft = useRef<PublishDraft | null>(null)
  const sync = () => setEntries([...list.current])
  const deps = useMemo<PublishDeps>(() => ({ uploadPhoto: (b) => api.uploadPhoto(b), uploadCover: (id, jpeg) => api.uploadVideoPoster(id, jpeg), create: (p) => createMemberPost(api, p) }), [api])

  const dismiss = useCallback((job: PublishJob) => {
    const e = list.current.find((x) => x.job === job)
    if (!e) return
    revoke(e.preview)
    list.current = list.current.filter((x) => x !== e)
    sync()
  }, [])

  const start = useCallback<Store['start']>(
    (input, extra) => {
      const job = new PublishJob(input, deps)
      const preview = input.photo ? objectUrl(input.photo.blob) : input.video ? objectUrl(input.video.file) : null
      const entry: Entry = { job, attached: true, preview, photoSize: extra.photoSize }
      list.current = [...list.current, entry]
      let wasLive = false
      job.subscribe(() => {
        const s = job.snapshot
        if (s.phase === 'live' && !wasLive) {
          wasLive = true
          // SP-PRODUCT-004: confirmed by the server, so Home and the profile show it without a manual refresh,
          // even when the member left Create while it finished.
          if (s.postId && memberRef.current) rememberPublished(memberRef.current, s.postId)
          forgetPostLists()
          // Verified creator progress, read back from the server (as Create always did).
          publishedRef.current()
          // Phone notifications: the one moment they are offered (v8/pushV8.tsx).
          notePublished()
        }
        sync()
      })
      sync()
      void job.start()
      return job
    },
    [deps],
  )

  const attach = useCallback((job: PublishJob, attached: boolean) => {
    const e = list.current.find((x) => x.job === job)
    if (!e || e.attached === attached) return
    e.attached = attached
    sync()
  }, [])

  const edit = useCallback(
    (job: PublishJob) => {
      const e = list.current.find((x) => x.job === job)
      if (!e) return
      draft.current = {
        text: job.input.text,
        topic: job.input.topic ?? '',
        labels: job.input.labels ?? NO_LABELS,
        photo: job.input.photo && e.photoSize ? { blob: job.input.photo.blob, ...e.photoSize } : null,
        video: job.input.video ?? null,
        cover: job.input.video ? (job.input.cover ?? null) : null,
      }
      dismiss(job)
    },
    [dismiss],
  )
  const peekDraft = useCallback(() => draft.current, [])
  const clearDraft = useCallback(() => {
    draft.current = null
  }, [])

  // Closing or reloading the tab ends a publish that hasn't finished: the browser asks first.
  const busy = entries.some((e) => isActive(e.job.snapshot.phase))
  useEffect(() => {
    if (!busy || typeof window === 'undefined') return
    const stay = (ev: BeforeUnloadEvent) => {
      ev.preventDefault()
      ev.returnValue = ''
    }
    window.addEventListener('beforeunload', stay)
    return () => window.removeEventListener('beforeunload', stay)
  }, [busy])

  useEffect(
    () => () => {
      for (const e of list.current) revoke(e.preview)
    },
    [],
  )

  const store = useMemo<Store>(() => ({ deps, start, attach, dismiss, entries, edit, peekDraft, clearDraft }), [deps, start, attach, dismiss, entries, edit, peekDraft, clearDraft])
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>
}

// ---------------------------------------------------------------------------
// The compact line under the header, on every page, for a publish the member walked away from.

export function PublishingIndicator() {
  const store = usePublishing()
  const shown = store?.entries.filter((e) => !e.attached) ?? []
  if (!store || shown.length === 0) return null
  return (
    <div className="sticky top-[calc(env(safe-area-inset-top)+4.25rem)] z-30 mb-3 space-y-2" data-testid="publishing-indicator">
      {shown.slice(-2).map((e) => (
        <IndicatorRow key={e.job.input.requestId} entry={e} store={store} />
      ))}
    </div>
  )
}

const LIVE_FOR_MS = 6000

function IndicatorRow({ entry, store }: { entry: Entry; store: Store }) {
  const navigate = useNavigate()
  const s = useJob(entry.job)!
  const copy = publishingCopy(s)
  const live = s.phase === 'live'
  const failed = s.phase === 'failed'
  // The confirmation stays a few seconds, then goes by itself (it can be closed sooner).
  useEffect(() => {
    if (!live) return
    const t = setTimeout(() => store.dismiss(entry.job), LIVE_FOR_MS)
    return () => clearTimeout(t)
  }, [live, entry.job, store])
  const caption = entry.job.input.text.trim()
  return (
    <div
      className="flex items-center gap-3 rounded-2xl border border-hairline bg-card px-3 py-2.5 shadow-card motion-safe:animate-fade"
      data-testid="publishing-row"
      data-phase={s.phase}
    >
      <Thumb entry={entry} busy={!live && !failed} progress={s.progress} label={copy.title} />
      <div className="min-w-0 flex-1">
        <p role={failed ? 'alert' : 'status'} className="flex items-center gap-1.5 text-sm font-semibold text-ink-900">
          {live && <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />}
          <span className="min-w-0 truncate">{copy.title}</span>
        </p>
        {copy.detail && <p className="mt-0.5 text-meta leading-snug text-ink-600">{copy.detail}</p>}
        {!copy.detail && caption && !live && <p className="mt-0.5 truncate text-meta text-ink-600">{caption}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {live && s.postId && (
          <button
            type="button"
            className="inline-flex min-h-10 items-center rounded-full px-3 text-sm font-bold text-brand-700 hover:bg-brand-50"
            onClick={() => {
              store.dismiss(entry.job)
              navigate(`/app/post/${s.postId}`)
            }}
          >
            View post
          </button>
        )}
        {failed && s.retryable && (
          <button type="button" className={clsx(buttonClass('secondary', 'sm'), 'h-10')} onClick={() => void entry.job.retry()}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" /> Try again
          </button>
        )}
        {failed && (
          <button
            type="button"
            className="inline-flex min-h-10 items-center gap-1 rounded-full px-3 text-sm font-semibold text-ink-700 hover:bg-ink-50"
            onClick={() => {
              store.edit(entry.job)
              navigate('/app/new')
            }}
          >
            <PenLine className="h-4 w-4" aria-hidden="true" /> Edit
          </button>
        )}
        {(live || failed) && (
          <button type="button" aria-label="Dismiss" className="grid size-10 place-items-center rounded-full text-ink-500 hover:bg-ink-50" onClick={() => store.dismiss(entry.job)}>
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  )
}

/**
 * The post's thumbnail. While the post is publishing, the Splitpost badge sits on it
 * and shows the progress (founder decision, Dec 17: the logo shows uploads everywhere).
 */
function Thumb({ entry, busy, progress, label }: { entry: Entry; busy: boolean; progress: number | null; label: string }) {
  return (
    <span className="relative grid size-11 shrink-0 place-items-center">
      <ThumbImage entry={entry} />
      {busy && (
        <span className="absolute inset-0 grid place-items-center rounded-xl bg-ink-900/45" data-testid="publishing-badge">
          <UploadBadge value={progress} label={label} size={36} tone="dark" />
        </span>
      )}
    </span>
  )
}

function ThumbImage({ entry }: { entry: Entry }) {
  const kind = entry.job.snapshot.kind
  const box = 'relative grid size-11 shrink-0 place-items-center overflow-hidden rounded-xl'
  if (kind === 'photo' && entry.preview) return <img src={entry.preview} alt="" className={clsx(box, 'object-cover')} data-testid="publishing-thumb" />
  if (kind === 'video')
    return (
      <span className={clsx(box, 'bg-linear-to-br from-brand-600 to-brand-800 text-paper')} data-testid="publishing-thumb">
        {entry.preview && <video src={`${entry.preview}#t=0.1`} muted playsInline preload="metadata" tabIndex={-1} aria-hidden="true" className="absolute inset-0 h-full w-full object-cover" />}
        <Clapperboard className="relative h-4 w-4" aria-hidden="true" />
      </span>
    )
  return (
    <span className={clsx(box, 'bg-brand-50 text-brand-700')} data-testid="publishing-thumb">
      {kind === 'photo' ? <ImageIcon className="h-5 w-5" aria-hidden="true" /> : <PenLine className="h-5 w-5" aria-hidden="true" />}
    </span>
  )
}
