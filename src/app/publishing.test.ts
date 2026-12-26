import { describe, expect, it } from 'vitest'
import { AppApiError, messageFor, type AppApi } from './api'
import {
  POST_FAILED,
  POST_LIVE,
  PublishJob,
  SLOW_MS,
  TECHNICAL_TERMS,
  VideoTask,
  canRetry,
  publishingCopy,
  videoDraftCopy,
  type NewPost,
  type PublishEnv,
  type PublishKind,
  type PublishPhase,
} from './publishing'
import type { PipelineResult, Stage } from './videoPrep'

/** A clock, a connection and timers the test moves by hand. */
function fakeEnv() {
  let t = 0
  let online = true
  const ticks = new Set<() => void>()
  const conn = new Set<() => void>()
  const env: PublishEnv = {
    now: () => t,
    online: () => online,
    every(_ms, fn) {
      ticks.add(fn)
      return () => void ticks.delete(fn)
    },
    onConnection(fn) {
      conn.add(fn)
      return () => void conn.delete(fn)
    },
  }
  return {
    env,
    advance(ms: number) {
      t += ms
      for (const fn of [...ticks]) fn()
    },
    setOnline(v: boolean) {
      online = v
      for (const fn of [...conn]) fn()
    },
    timers: () => ticks.size + conn.size,
  }
}

function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((a, b) => {
    resolve = a
    reject = b
  })
  return { promise, resolve, reject }
}
const flush = () => new Promise((r) => setTimeout(r, 0))

/** The server, as far as publishing goes: request ids are stored once. */
function fakeServer() {
  const posts = new Map<string, string>()
  const calls: string[] = []
  let n = 0
  let failNext: unknown[] = []
  let hold: ReturnType<typeof deferred<void>> | null = null
  return {
    calls,
    posts,
    failCreate(...errors: unknown[]) {
      failNext = errors
    },
    holdCreate() {
      hold = deferred<void>()
      return hold
    },
    deps: {
      uploadPhoto: async () => {
        calls.push('photo')
        return { uploadId: `u${++n}` }
      },
      create: async (p: NewPost) => {
        calls.push(`create:${p.requestId}:${p.photo?.uploadId ?? p.video?.uploadId ?? ''}`)
        if (hold) await hold.promise
        if (failNext.length) throw failNext.shift()
        const prior = posts.get(p.requestId)
        if (prior) return prior
        const id = `p${++n}`
        posts.set(p.requestId, id)
        return id
      },
    },
  }
}

const RESULT = (uploadId: string): PipelineResult => ({
  uploadId,
  prepared: { file: new Blob(), check: {} as never, converted: true, output: { width: 1280, height: 720, bytes: 1 }, dropped: [] },
  verified: { width: 1280, height: 720, durationMs: 20_000, bytes: 1 },
  poster: true,
  ms: { check: 0, convert: 0, upload: 0, verify: 0 },
})

/** A video pipeline the test drives step by step. */
function scriptedPipeline() {
  let on: { stage(s: Stage): void; progress(f: number): void } | null = null
  let done = deferred<PipelineResult>()
  let runs = 0
  let signal: AbortSignal | undefined
  const pipeline = (_api: AppApi, _file: Blob, _purpose: string, cb: typeof on, sig?: AbortSignal) => {
    runs++
    on = cb
    signal = sig
    done = deferred<PipelineResult>()
    sig?.addEventListener('abort', () => done.reject(new AppApiError('video_canceled')))
    return done.promise
  }
  return {
    pipeline,
    stage: (s: Stage) => on!.stage(s),
    progress: (f: number) => on!.progress(f),
    finish: (id: string) => done.resolve(RESULT(id)),
    fail: (e: unknown) => done.reject(e),
    runs: () => runs,
    aborted: () => signal?.aborted === true,
  }
}

const file = new File([new Uint8Array(10)], 'clip.mov', { type: 'video/quicktime' })

describe('publishing: wording', () => {
  const kinds: PublishKind[] = ['text', 'photo', 'video']
  const active: PublishPhase[] = ['preparing', 'sending', 'processing', 'posting']

  it("uses the founder's words: publishing, getting your video ready, live, couldn't be published", () => {
    expect(publishingCopy({ kind: 'text', phase: 'posting', slow: false, offline: false, error: null }).title).toBe('Publishing your post…')
    expect(publishingCopy({ kind: 'video', phase: 'preparing', slow: false, offline: false, error: null }).title).toBe('Getting your video ready…')
    expect(publishingCopy({ kind: 'video', phase: 'processing', slow: false, offline: false, error: null }).title).toBe('Getting your video ready…')
    expect(publishingCopy({ kind: 'photo', phase: 'sending', slow: false, offline: false, error: null }).title).toBe('Publishing your post…')
    expect(publishingCopy({ kind: 'photo', phase: 'live', slow: false, offline: false, error: null })).toEqual({ title: 'Your post is live!', detail: null })
    expect(POST_LIVE).toBe('Your post is live!')
    expect(POST_FAILED).toBe("Your post couldn't be published.")
  })

  it('never uses technical terms (encoding, compression, storage, database, upload, percentages) in the normal flow', () => {
    for (const kind of kinds)
      for (const phase of [...active, 'live' as const])
        for (const slow of [false, true])
          for (const offline of [false, true]) {
            const c = publishingCopy({ kind, phase, slow, offline, error: null })
            expect(`${c.title} ${c.detail ?? ''}`).not.toMatch(TECHNICAL_TERMS)
          }
    for (const stage of ['checking', 'converting', 'uploading', 'verifying'] as const)
      expect(videoDraftCopy({ stage, progress: 0.4, error: null, result: null, at: 0 })).not.toMatch(TECHNICAL_TERMS)
    expect(videoDraftCopy({ stage: 'done', progress: 1, error: null, result: RESULT('v1'), at: 0 })).toBe('Ready to post · 0:20')
  })

  it('a failure keeps a real, member-facing reason', () => {
    const c = publishingCopy({ kind: 'photo', phase: 'failed', slow: false, offline: false, error: new AppApiError('photo_limit') })
    expect(c.title).toBe("Your post couldn't be published.")
    expect(c.detail).toBe('You can post 10 photos a day. Please try again tomorrow.')
    expect(publishingCopy({ kind: 'text', phase: 'failed', slow: false, offline: false, error: new AppApiError('network') }).detail).toMatch(/Check your connection/)
  })

  it('slow and offline say what is true: a video upload carries on when the connection returns; other steps ask to check it', () => {
    expect(publishingCopy({ kind: 'video', phase: 'sending', slow: false, offline: true, error: null }).detail).toBe("You're offline. We'll carry on when your connection is back.")
    expect(publishingCopy({ kind: 'photo', phase: 'sending', slow: false, offline: true, error: null }).detail).toBe("You're offline. Check your connection.")
    expect(publishingCopy({ kind: 'video', phase: 'processing', slow: true, offline: false, error: null }).detail).toBe('This is taking longer than usual. Keep Splitpost open.')
    // Never a promise that it carries on with the tab closed.
    expect(publishingCopy({ kind: 'video', phase: 'sending', slow: false, offline: false, error: null }).detail).toBe("Keep Splitpost open until it's live.")
  })

  it('retry is offered for passing problems, not for refusals the member must fix', () => {
    for (const code of ['network', 'media_unreachable', 'photo_upload_failed', 'video_upload_failed', 'upload_expired', 'video_canceled', 'unknown']) expect(canRetry(new AppApiError(code))).toBe(true)
    for (const code of ['video_too_long', 'video_hevc', 'video_codec', 'photo_limit', 'video_quota', 'too_long', 'storage_full']) expect(canRetry(new AppApiError(code))).toBe(false)
  })
})

describe('publishing: the state machine', () => {
  it('text: posting, then live only once the server has returned the post id', async () => {
    const f = fakeEnv()
    const server = fakeServer()
    const held = server.holdCreate()
    const job = new PublishJob({ text: 'Hello', requestId: 'r1' }, server.deps, f.env)
    const seen: string[] = []
    job.subscribe(() => seen.push(job.snapshot.phase))
    void job.start()
    await flush()
    expect(job.snapshot.phase).toBe('posting')
    expect(job.snapshot.progress).toBeNull()
    expect(seen).not.toContain('live')
    held.resolve()
    await flush()
    expect(job.snapshot.phase).toBe('live')
    expect(job.snapshot.postId).toBe('p1')
    expect(f.timers()).toBe(0)
  })

  it('photo: sending (indeterminate: no measured progress exists), then posting, then live', async () => {
    const f = fakeEnv()
    const server = fakeServer()
    const job = new PublishJob({ text: '', requestId: 'r1', photo: { blob: new Blob(['x']), uploadId: null } }, server.deps, f.env)
    const phases: [string, number | null][] = []
    job.subscribe(() => phases.push([job.snapshot.phase, job.snapshot.progress]))
    await job.start()
    expect(phases.map((p) => p[0])).toEqual(expect.arrayContaining(['sending', 'posting', 'live']))
    for (const [phase, progress] of phases) if (phase !== 'live') expect(progress).toBeNull()
    expect(server.calls).toEqual(['photo', 'create:r1:u1'])
  })

  it('video: preparing and sending follow the measured fractions only; the server check is indeterminate', async () => {
    const f = fakeEnv()
    const server = fakeServer()
    const p = scriptedPipeline()
    const task = new VideoTask({} as AppApi, file, 'post', f.env, p.pipeline)
    const job = new PublishJob({ text: 'Clip', requestId: 'r1', video: task }, server.deps, f.env)
    const run = job.start()
    await flush()
    expect(job.snapshot).toMatchObject({ phase: 'preparing', progress: null })
    p.stage('converting')
    p.progress(0.25)
    expect(job.snapshot).toMatchObject({ phase: 'preparing', progress: 0.25 })
    p.stage('uploading')
    expect(job.snapshot).toMatchObject({ phase: 'sending', progress: 0 })
    p.progress(0.6)
    expect(job.snapshot).toMatchObject({ phase: 'sending', progress: 0.6 })
    p.stage('verifying')
    expect(job.snapshot).toMatchObject({ phase: 'processing', progress: null })
    p.finish('v9')
    await run
    expect(job.snapshot.phase).toBe('live')
    expect(server.calls).toEqual(['create:r1:v9'])
  })

  it('slow connection: no measured progress for a while says so, and the next progress clears it', async () => {
    const f = fakeEnv()
    const server = fakeServer()
    const p = scriptedPipeline()
    const task = new VideoTask({} as AppApi, file, 'post', f.env, p.pipeline)
    const job = new PublishJob({ text: '', requestId: 'r1', video: task }, server.deps, f.env)
    void job.start()
    await flush()
    p.stage('uploading')
    p.progress(0.1)
    f.advance(SLOW_MS - 1000)
    expect(job.snapshot.slow).toBe(false)
    f.advance(1000)
    expect(job.snapshot.slow).toBe(true)
    expect(publishingCopy(job.snapshot).detail).toMatch(/taking longer than usual/)
    p.progress(0.2)
    expect(job.snapshot.slow).toBe(false)
    p.finish('v1')
  })

  it('interrupted: going offline is shown at once; the video upload keeps its place and finishes when the connection returns', async () => {
    const f = fakeEnv()
    const server = fakeServer()
    const p = scriptedPipeline()
    const task = new VideoTask({} as AppApi, file, 'post', f.env, p.pipeline)
    const job = new PublishJob({ text: '', requestId: 'r1', video: task }, server.deps, f.env)
    const run = job.start()
    await flush()
    p.stage('uploading')
    p.progress(0.4)
    f.setOnline(false)
    expect(job.snapshot).toMatchObject({ offline: true, phase: 'sending', progress: 0.4 })
    expect(publishingCopy(job.snapshot).detail).toBe("You're offline. We'll carry on when your connection is back.")
    f.setOnline(true)
    expect(job.snapshot.offline).toBe(false)
    p.progress(1)
    p.stage('verifying')
    p.finish('v1')
    await run
    expect(job.snapshot.phase).toBe('live')
    expect(p.runs()).toBe(1)
  })

  it('an upload that gives up fails with its reason; Try again starts the video again from the kept file, with the same request id', async () => {
    const f = fakeEnv()
    const server = fakeServer()
    const p = scriptedPipeline()
    const task = new VideoTask({} as AppApi, file, 'post', f.env, p.pipeline)
    const job = new PublishJob({ text: 'Caption kept', requestId: 'r1', video: task }, server.deps, f.env)
    const first = job.start()
    await flush()
    p.stage('uploading')
    p.fail(new AppApiError('video_upload_failed'))
    await first
    expect(job.snapshot).toMatchObject({ phase: 'failed', retryable: true })
    expect(publishingCopy(job.snapshot).detail).toBe("We couldn't upload your video right now. Please try again.")
    const again = job.retry()
    await flush()
    expect(p.runs()).toBe(2)
    p.finish('v2')
    await again
    expect(job.snapshot.phase).toBe('live')
    expect(job.input.text).toBe('Caption kept')
    expect(server.calls).toEqual(['create:r1:v2'])
  })

  it('failure then retry: the photo is sent once, the request id is kept, and the post is stored once', async () => {
    const f = fakeEnv()
    const server = fakeServer()
    server.failCreate(new AppApiError('network'))
    const job = new PublishJob({ text: 'Sunset', requestId: 'r1', photo: { blob: new Blob(['x']), uploadId: null } }, server.deps, f.env)
    await job.start()
    expect(job.snapshot.phase).toBe('failed')
    expect(job.snapshot.postId).toBeNull()
    await job.retry()
    expect(job.snapshot.phase).toBe('live')
    expect(server.calls).toEqual(['photo', 'create:r1:u1', 'create:r1:u1'])
    expect(server.posts.size).toBe(1)
  })

  it('a lost answer after the server stored the post: the retry returns the same post, never a second one', async () => {
    const f = fakeEnv()
    const server = fakeServer()
    const create = server.deps.create
    let lose = true
    const job = new PublishJob(
      { text: 'Once', requestId: 'r1' },
      {
        ...server.deps,
        create: async (p) => {
          const id = await create(p)
          if (lose) {
            lose = false
            throw new AppApiError('network')
          }
          return id
        },
      },
      f.env,
    )
    await job.start()
    expect(job.snapshot.phase).toBe('failed')
    await job.retry()
    expect(job.snapshot).toMatchObject({ phase: 'live', postId: 'p1' })
    expect(server.posts.size).toBe(1)
  })

  it('an expired photo upload is sent again on retry (the member keeps their photo)', async () => {
    const f = fakeEnv()
    const server = fakeServer()
    server.failCreate(new AppApiError('upload_expired'))
    const job = new PublishJob({ text: '', requestId: 'r1', photo: { blob: new Blob(['x']), uploadId: 'old' } }, server.deps, f.env)
    await job.start()
    expect(job.snapshot.phase).toBe('failed')
    expect(job.input.photo?.uploadId).toBeNull()
    await job.retry()
    expect(server.calls).toEqual(['create:r1:old', 'photo', 'create:r1:u1'])
    expect(job.snapshot.phase).toBe('live')
  })

  it('a refusal the member must fix is not retryable', async () => {
    const f = fakeEnv()
    const server = fakeServer()
    server.failCreate(new AppApiError('photo_limit'))
    const job = new PublishJob({ text: '', requestId: 'r1', photo: { blob: new Blob(['x']), uploadId: 'u0' } }, server.deps, f.env)
    await job.start()
    expect(job.snapshot).toMatchObject({ phase: 'failed', retryable: false })
  })

  it('start twice while running, or retry while running, does nothing (no duplicate)', async () => {
    const f = fakeEnv()
    const server = fakeServer()
    const held = server.holdCreate()
    const job = new PublishJob({ text: 'One', requestId: 'r1' }, server.deps, f.env)
    void job.start()
    void job.start()
    void job.retry()
    await flush()
    held.resolve()
    await flush()
    expect(server.calls).toEqual(['create:r1:'])
  })

  it('v8.3: a chosen Thumbnail goes to the video\'s poster slot after the video is ready and before the post is created', async () => {
    const f = fakeEnv()
    const p = scriptedPipeline()
    const server = fakeServer()
    const covers: string[] = []
    const deps = { ...server.deps, uploadCover: async (id: string, jpeg: Blob) => void (covers.push(`${id}:${jpeg.size}`), server.calls.push('cover')) }
    const task = new VideoTask({} as AppApi, file, 'post', f.env, p.pipeline)
    void task.start().catch(() => undefined)
    const job = new PublishJob({ text: '', requestId: 'r1', video: task, cover: new Blob([new Uint8Array(7)], { type: 'image/jpeg' }) }, deps, f.env)
    const run = job.start()
    await flush()
    expect(server.calls).toEqual([])
    p.finish('v9')
    await run
    expect(covers).toEqual(['v9:7'])
    expect(server.calls).toEqual(['cover', 'create:r1:v9'])
    expect(job.snapshot.phase).toBe('live')
  })
  it('v8.3: a refused Thumbnail stops the publish with the reason; Try again sends it again, and the post once', async () => {
    const f = fakeEnv()
    const p = scriptedPipeline()
    const server = fakeServer()
    let refuse = true
    let sends = 0
    const deps = {
      ...server.deps,
      uploadCover: async () => {
        sends++
        if (refuse) throw new AppApiError('photo_not_usable')
      },
    }
    const task = new VideoTask({} as AppApi, file, 'post', f.env, p.pipeline)
    void task.start().catch(() => undefined)
    p.finish('v10')
    const job = new PublishJob({ text: 'hi', requestId: 'r2', video: task, cover: new Blob(['x']) }, deps, f.env)
    await job.start()
    expect(job.snapshot.phase).toBe('failed')
    expect(publishingCopy(job.snapshot).detail).toBe(messageFor(new AppApiError('photo_not_usable')))
    expect(server.calls).toEqual([])
    refuse = false
    await job.retry()
    expect(sends).toBe(2)
    expect(server.calls).toEqual(['create:r2:v10'])
    expect(job.snapshot.phase).toBe('live')
  })
  it('v8.3: without a Thumbnail nothing extra is sent (the automatic poster stays)', async () => {
    const f = fakeEnv()
    const p = scriptedPipeline()
    const server = fakeServer()
    let sends = 0
    const task = new VideoTask({} as AppApi, file, 'post', f.env, p.pipeline)
    void task.start().catch(() => undefined)
    p.finish('v11')
    const job = new PublishJob({ text: '', requestId: 'r3', video: task }, { ...server.deps, uploadCover: async () => void sends++ }, f.env)
    await job.start()
    expect(sends).toBe(0)
    expect(server.calls).toEqual(['create:r3:v11'])
  })
  it('a video chosen in the composer keeps running when the publish takes it over, and Cancel stops it', async () => {
    const f = fakeEnv()
    const p = scriptedPipeline()
    const task = new VideoTask({} as AppApi, file, 'post', f.env, p.pipeline)
    void task.start().catch(() => undefined)
    p.stage('converting')
    p.progress(0.5)
    // Handing over shares the same run: nothing starts again.
    const job = new PublishJob({ text: '', requestId: 'r1', video: task }, fakeServer().deps, f.env)
    void job.start()
    await flush()
    expect(p.runs()).toBe(1)
    expect(job.snapshot).toMatchObject({ phase: 'preparing', progress: 0.5 })
    task.abort()
    await flush()
    expect(p.aborted()).toBe(true)
    expect(job.snapshot.phase).toBe('failed')
    expect(publishingCopy(job.snapshot).detail).toBe('Stopped. Your video was not uploaded.')
  })
})
