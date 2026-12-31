import { AppApiError, messageFor, type AppApi, type PostLabels, type VideoPurpose } from './api'
import type { TextStyle } from './textStyle'
import { formatDuration, prepareAndUpload, type OriginalLimits, type PipelineResult, type Stage } from './videoPrep'

/**
 * Publishing a post (SP-UX-002 publishing refinement, docs/sp-ux-002/PUBLISHING-REFINEMENT.md).
 *
 * The same steps as before, in the same order, with the same server calls:
 * a photo goes to the post-media function, a video is checked, prepared,
 * uploaded and checked by the server (videoPrep), and the post is created by
 * app_create_post with the browser's request id, so a retry is stored once.
 * What changes is who holds the work: a PublishJob is a plain object, not a
 * component, so the members area can keep it running while the member moves
 * to another page. It lives in this tab's memory only: a reload or a closed
 * tab ends it, and nothing here says otherwise.
 *
 * Progress is only ever what the browser measured (the video's preparation
 * and its upload, chunk by chunk). Everything else is shown as an
 * indeterminate line. "Live" is said only after the server has returned the
 * new post's id.
 */

/** What the composer hands over: the same shape onPost has always received. */
export type NewPost = {
  text: string
  requestId: string
  photo?: { uploadId: string; description: string }
  /** Video posts (20261213000000): a video the server has checked. */
  video?: { uploadId: string }
  /** Content (20261202000000): an optional topic from the approved list. */
  topic?: string
  /** Creator post labels (20270117000000): an optional subject, up to two topics and a purpose. */
  labels?: PostLabels
  /** SP-PRODUCT-003 Package C: the post this is a take on (published through app_create_reaction). */
  reactionTo?: string
  /** SP-PRODUCT-003 Package D: the comment on that post the take quotes (published through app_create_comment_reaction). */
  reactionComment?: string
  /** SP-PRODUCT-004 2.7 (creator_styling): how a text post looks; saved after the post, never blocks it. */
  style?: TextStyle
  /** Splitpost v8.1 (20270131600000): the post's colour skin (null: Auto) and long-form story; saved after the post. */
  extras?: { skin: string | null; story: string | null }
}

export type PublishKind = 'text' | 'photo' | 'video'
export type PublishPhase = 'preparing' | 'sending' | 'processing' | 'posting' | 'live' | 'failed'
export const ACTIVE_PHASES: readonly PublishPhase[] = ['preparing', 'sending', 'processing', 'posting']
export const isActive = (p: PublishPhase) => ACTIVE_PHASES.includes(p)

/** No measured progress for this long (sending or processing): say it is taking longer than usual. */
export const SLOW_MS = 20_000

/** Refusals the member fixes by changing the post (another file, shorter text, later): Try again would only repeat them. */
const NOT_RETRYABLE = new Set([
  'video_too_long',
  'video_hevc',
  'video_not_readable',
  'video_missing',
  'video_codec',
  'video_dimensions',
  'video_too_large',
  'video_storage_limit',
  'video_source_too_large',
  'video_not_supported',
  'video_limit',
  'video_quota',
  'videos_unavailable',
  'photo_not_usable',
  'photo_type',
  'photo_too_large',
  'photo_original_too_large',
  'photo_limit',
  'photos_unavailable',
  'storage_full',
  'media_unsupported',
  'too_long',
  'posts_body_valid',
  'invalid_description',
  'request_reused',
  'not_allowed',
  'suspended',
])
export function canRetry(error: unknown): boolean {
  return !(error instanceof AppApiError && NOT_RETRYABLE.has(error.code))
}
/** A stored upload the server will no longer take: the media is sent again on the next try. */
const isStale = (error: unknown) => error instanceof AppApiError && (error.code === 'upload_expired' || error.code === 'upload_not_ready')

// ---------------------------------------------------------------------------
// The clock, the connection and a timer, replaceable in tests.

export type PublishEnv = {
  now(): number
  online(): boolean
  /** Calls fn every ms until the returned stop is called. */
  every(ms: number, fn: () => void): () => void
  /** Calls fn when the connection drops or returns; returns a stop. */
  onConnection(fn: () => void): () => void
}
export const browserEnv: PublishEnv = {
  now: () => Date.now(),
  online: () => typeof navigator === 'undefined' || navigator.onLine !== false,
  every(ms, fn) {
    const t = setInterval(fn, ms)
    return () => clearInterval(t)
  },
  onConnection(fn) {
    if (typeof window === 'undefined') return () => {}
    window.addEventListener('online', fn)
    window.addEventListener('offline', fn)
    return () => {
      window.removeEventListener('online', fn)
      window.removeEventListener('offline', fn)
    }
  },
}

type Listener = () => void
class Emitter {
  private listeners = new Set<Listener>()
  subscribe = (fn: Listener) => {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }
  protected emit() {
    for (const fn of [...this.listeners]) fn()
  }
}

// ---------------------------------------------------------------------------
// One video, from the moment it is chosen (the same pipeline as before).

export type VideoTaskState = {
  stage: Stage | 'failed'
  /** Measured progress of the current step (0..1), or null when the step has none. */
  progress: number | null
  error: unknown
  result: PipelineResult | null
  /** When anything last moved (for "taking longer than usual"). */
  at: number
}

type Pipeline = (api: AppApi, file: Blob, purpose: VideoPurpose, on: { stage(s: Stage): void; progress(f: number): void }, signal?: AbortSignal, steps?: undefined, limits?: OriginalLimits) => Promise<PipelineResult>

let videoSeq = 0

/**
 * Checks, prepares, uploads and has the server check one video, exactly as
 * prepareAndUpload always has, but held outside any component: the composer
 * starts it when the video is chosen, and a publish can carry on with it.
 */
export class VideoTask extends Emitter {
  readonly id = ++videoSeq
  private s: VideoTaskState
  private ctl: AbortController | null = null
  private running: Promise<PipelineResult> | null = null
  private stale = false
  constructor(
    private api: AppApi,
    readonly file: File,
    private purpose: VideoPurpose = 'post',
    private env: Pick<PublishEnv, 'now'> = browserEnv,
    private pipeline: Pipeline = prepareAndUpload,
    /** What the server allows this member's originals; left out (reactions), five minutes. */
    private limits?: OriginalLimits,
  ) {
    super()
    this.s = { stage: 'checking', progress: null, error: null, result: null, at: env.now() }
  }
  get state(): VideoTaskState {
    return this.s
  }
  get busy() {
    return this.s.stage !== 'done' && this.s.stage !== 'failed'
  }
  get ready() {
    return this.s.stage === 'done' && this.s.result !== null && !this.stale
  }
  private set(patch: Partial<VideoTaskState>) {
    this.s = { ...this.s, ...patch, at: this.env.now() }
    this.emit()
  }
  /** Runs the pipeline once; later calls share the run, or its result. A failed or stale video starts again from the file. */
  start(): Promise<PipelineResult> {
    if (this.running) return this.running
    if (this.s.stage === 'done' && this.s.result && !this.stale) return Promise.resolve(this.s.result)
    this.stale = false
    const ctl = new AbortController()
    this.ctl = ctl
    this.set({ stage: 'checking', progress: null, error: null, result: null })
    const run = this.pipeline(
      this.api,
      this.file,
      this.purpose,
      {
        stage: (stage) => {
          if (ctl.signal.aborted || stage === 'done') return
          // Checking and the server's check measure nothing: no number is shown for them.
          this.set({ stage, progress: stage === 'converting' || stage === 'uploading' ? 0 : null })
        },
        progress: (p) => {
          if (ctl.signal.aborted) return
          if (this.s.stage === 'converting' || this.s.stage === 'uploading') this.set({ progress: Math.max(0, Math.min(1, p)) })
        },
      },
      ctl.signal,
      undefined,
      this.limits,
    ).then(
      (result) => {
        if (ctl.signal.aborted) throw new AppApiError('video_canceled')
        this.set({ stage: 'done', progress: 1, result })
        return result
      },
      (e) => {
        const error = ctl.signal.aborted ? new AppApiError('video_canceled') : e
        if (this.ctl === ctl) this.set({ stage: 'failed', progress: null, error })
        throw error
      },
    )
    run.catch(() => undefined)
    this.running = run
    void run.finally(() => {
      if (this.running === run) this.running = null
    }).catch(() => undefined)
    return run
  }
  /** Stops a video on its way (Cancel, or the composer closing with it unposted). */
  abort() {
    if (!this.busy) return
    this.ctl?.abort()
    this.set({ stage: 'failed', progress: null, error: new AppApiError('video_canceled') })
  }
  /** The server would no longer take this upload: the next start sends the video again. */
  invalidate() {
    this.stale = true
  }
}

// ---------------------------------------------------------------------------
// One publish: text, a photo or a video, and the post itself.

export type PublishInput = {
  text: string
  topic?: string
  labels?: PostLabels
  /** The browser's id for this post: kept for every try, so the server stores it once. */
  requestId: string
  /** A prepared photo and, once sent, its stored upload (reused on a retry). */
  photo?: { blob: Blob; uploadId: string | null }
  video?: VideoTask
  /** v8.3: the video's chosen Thumbnail (a JPEG of the video's shape); sent to its poster slot before the post. */
  cover?: Blob
  /** SP-PRODUCT-003 Package C: the post this is a take on. */
  reactionTo?: string
  /** SP-PRODUCT-003 Package D: the comment the take quotes. */
  reactionComment?: string
  /** SP-PRODUCT-004 2.7: the creator's style for a text post. */
  style?: TextStyle
  /** Splitpost v8.1: the post's colour skin and long-form story (an original post only). */
  extras?: { skin: string | null; story: string | null }
}
export type PublishDeps = {
  uploadPhoto(jpeg: Blob): Promise<{ uploadId: string }>
  /**
   * v8.3: replaces the video's automatic poster with the chosen Thumbnail (post-media video-poster: the same photo
   * checks as every poster and photo). Optional: without it, the automatic poster stays.
   */
  uploadCover?(uploadId: string, jpeg: Blob): Promise<void>
  /** Creates the post; resolves with its id once the server has stored it. */
  create(post: NewPost): Promise<string | void>
}
export type PublishSnapshot = {
  kind: PublishKind
  phase: PublishPhase
  /** Measured progress (0..1) of the current step, or null: an indeterminate line, never a made-up number. */
  progress: number | null
  /** No measured progress for a while (sending or processing). */
  slow: boolean
  offline: boolean
  error: unknown
  /** The server's id for the new post, once it is live. */
  postId: string | null
  retryable: boolean
}

export const kindOf = (input: Pick<PublishInput, 'photo' | 'video'>): PublishKind => (input.video ? 'video' : input.photo ? 'photo' : 'text')

export class PublishJob extends Emitter {
  private s: PublishSnapshot
  private attempt = 0
  private at: number
  private stopTimers: (() => void) | null = null
  constructor(
    readonly input: PublishInput,
    private deps: PublishDeps,
    private env: PublishEnv = browserEnv,
  ) {
    super()
    this.at = env.now()
    this.s = { kind: kindOf(input), phase: 'posting', progress: null, slow: false, offline: !env.online(), error: null, postId: null, retryable: true }
  }
  get snapshot(): PublishSnapshot {
    return this.s
  }
  get active() {
    return isActive(this.s.phase)
  }
  private set(patch: Partial<PublishSnapshot>, moved = true) {
    if (moved) this.at = this.env.now()
    this.s = { ...this.s, ...patch }
    if (moved && this.s.slow) this.s = { ...this.s, slow: false }
    this.emit()
  }
  private watch() {
    this.stopTimers?.()
    const check = () => {
      if (!this.active) return
      const offline = !this.env.online()
      const waiting = this.s.phase === 'sending' || this.s.phase === 'processing' || this.s.phase === 'preparing'
      const slow = waiting && this.env.now() - this.at >= SLOW_MS
      if (offline !== this.s.offline || slow !== this.s.slow) this.set({ offline, slow }, false)
    }
    const a = this.env.every(1000, check)
    const b = this.env.onConnection(check)
    this.stopTimers = () => {
      a()
      b()
    }
  }
  private settle() {
    this.stopTimers?.()
    this.stopTimers = null
  }
  /** Runs the steps; a second call while running does nothing. */
  start(): Promise<void> {
    if (this.active && this.attempt > 0) return Promise.resolve()
    return this.run()
  }
  /** Tries again with everything kept: the text, the topic, the media and the request id. */
  retry(): Promise<void> {
    if (this.active) return Promise.resolve()
    return this.run()
  }
  private async run() {
    const attempt = ++this.attempt
    const mine = () => attempt === this.attempt
    const { input } = this
    this.watch()
    this.set({ error: null, postId: null, retryable: true, offline: !this.env.online(), slow: false })
    try {
      let photo: NewPost['photo']
      if (input.photo) {
        if (!input.photo.uploadId) {
          this.set({ phase: 'sending', progress: null })
          input.photo.uploadId = (await this.deps.uploadPhoto(input.photo.blob)).uploadId
          if (!mine()) return
        }
        // No description is asked for: the photo's alt text falls back to "Photo by <name>".
        photo = { uploadId: input.photo.uploadId, description: '' }
      }
      let video: NewPost['video']
      if (input.video) {
        const task = input.video
        const follow = () => mine() && this.fromVideo(task.state)
        const stop = task.subscribe(follow)
        this.fromVideo(task.state)
        try {
          const result = await task.start()
          video = { uploadId: result.uploadId }
        } finally {
          stop()
        }
        if (!mine()) return
        // The chosen Thumbnail goes to the video's poster slot before the post exists, so the post is never seen with
        // the automatic frame. Refused (not a usable picture): the publish stops with the reason; Try again sends it again.
        if (input.cover && this.deps.uploadCover) {
          this.set({ phase: 'processing', progress: null })
          await this.deps.uploadCover(video.uploadId, input.cover)
          if (!mine()) return
        }
      }
      this.set({ phase: 'posting', progress: null })
      const id = await this.deps.create({ text: input.text, requestId: input.requestId, photo, video, topic: input.topic || undefined, labels: input.labels, ...(input.reactionTo ? { reactionTo: input.reactionTo } : {}), ...(input.reactionTo && input.reactionComment ? { reactionComment: input.reactionComment } : {}), ...(input.style && !photo && !video ? { style: input.style } : {}), ...(input.extras && !input.reactionTo ? { extras: input.extras } : {}) })
      if (!mine()) return
      this.settle()
      this.set({ phase: 'live', progress: 1, postId: typeof id === 'string' ? id : null, slow: false, offline: false })
    } catch (error) {
      if (!mine()) return
      // An upload the server no longer takes is sent again next time (the member keeps their photo or video).
      if (isStale(error)) {
        if (input.photo) input.photo.uploadId = null
        input.video?.invalidate()
      }
      this.settle()
      this.set({ phase: 'failed', progress: null, error, retryable: canRetry(error), slow: false })
    }
  }
  private fromVideo(v: VideoTaskState) {
    if (v.stage === 'checking' || v.stage === 'converting') this.set({ phase: 'preparing', progress: v.progress })
    else if (v.stage === 'uploading') this.set({ phase: 'sending', progress: v.progress })
    else if (v.stage === 'verifying') this.set({ phase: 'processing', progress: null })
  }
}

// ---------------------------------------------------------------------------
// What the member reads. Plain words in the normal flow; a real reason when it fails.

export const POST_LIVE = 'Your post is live!'
export const POST_FAILED = "Your post couldn't be published."

export type PublishCopy = {
  title: string
  /** A second line: what is happening, or why it failed. Null when the title says it all. */
  detail: string | null
}

export function publishingCopy(s: Pick<PublishSnapshot, 'kind' | 'phase' | 'slow' | 'offline' | 'error'>): PublishCopy {
  switch (s.phase) {
    case 'live':
      return { title: POST_LIVE, detail: null }
    case 'failed':
      return { title: POST_FAILED, detail: messageFor(s.error) }
    default: {
      const title =
        s.phase === 'preparing' || s.phase === 'processing'
          ? s.kind === 'photo'
            ? 'Getting your photo ready…'
            : 'Getting your video ready…'
          : 'Publishing your post…'
      let detail: string | null = null
      if (s.offline)
        detail =
          s.kind === 'video' && s.phase === 'sending'
            ? "You're offline. We'll carry on when your connection is back."
            : "You're offline. Check your connection."
      else if (s.slow) detail = 'This is taking longer than usual. Keep Splitpost open.'
      else if (s.kind !== 'text') detail = "Keep Splitpost open until it's live."
      return { title, detail }
    }
  }
}

/** The video's own line in the composer, before Post is pressed. */
export function videoDraftCopy(v: VideoTaskState): string {
  if (v.stage === 'done' && v.result) return `Ready to post · ${formatDuration(v.result.verified.durationMs)}`
  if (v.stage === 'failed') return messageFor(v.error)
  return 'Getting your video ready…'
}

/** Words the normal publishing flow never uses (tests check every state against them). */
export const TECHNICAL_TERMS = /encod|compress|transcod|convert|storage|database|server|upload|verif|chunk|bitrate|codec|h\.?264|hevc|pipeline|bucket|function|\d+\s?%/i
