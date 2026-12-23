// Video preparation and the resumable upload (IP-5): the parts that run without a real browser encoder.
import { describe, expect, it } from 'vitest'
import { AppApiError, tusUpload } from './api'
import {
  canPassThrough,
  isFragmentedMp4,
  MAX_OUTPUT_BYTES,
  MAX_SECONDS,
  ORIGINAL_MAX_BYTES_CEILING,
  ORIGINAL_MAX_SECONDS_CEILING,
  originalLimits,
  originalMaxBytes,
  originalMaxSeconds,
  REACTION_LIMITS,
  tooLongCode,
  TARGET_AUDIO_BPS,
  videoBitrateFor,
  prepareAndUpload,
  REACTION_MAX_SECONDS,
  targetSize,
  withinLimit,
  type VideoCheck,
} from './videoPrep'
import { MAX_TOTAL_CLIP_MS } from './takeSequence'

const check = (c: Partial<VideoCheck> = {}): VideoCheck => ({
  container: 'mp4',
  codec: 'avc',
  audioCodec: 'aac',
  width: 1280,
  height: 720,
  seconds: 60,
  bytes: 18_000_000,
  bitsPerSecond: 2_400_000,
  canDecode: true,
  ...c,
})

const box = (type: string, body: Uint8Array = new Uint8Array()) => {
  const b = new Uint8Array(8 + body.length)
  new DataView(b.buffer).setUint32(0, b.length)
  for (let i = 0; i < 4; i++) b[4 + i] = type.charCodeAt(i)
  b.set(body, 8)
  return b
}
const join = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) (out.set(p, o), (o += p.length))
  return out
}

describe('fragmented MP4 (what phone browsers record)', () => {
  const ftyp = box('ftyp', new Uint8Array(8))
  it('finds movie fragments or fragment defaults, and nothing in an ordinary MP4', async () => {
    // Android Chrome and Safari: an index with fragment defaults, then fragments.
    expect(await isFragmentedMp4(new Blob([join(ftyp, box('moov', join(box('mvhd', new Uint8Array(100)), box('mvex', box('trex', new Uint8Array(24))))), box('moof', box('mfhd', new Uint8Array(8))), box('mdat', new Uint8Array(32)))]))).toBe(true)
    // Fragments without fragment defaults in the index.
    expect(await isFragmentedMp4(new Blob([join(ftyp, box('moov', box('mvhd', new Uint8Array(100))), box('moof'), box('mdat'))]))).toBe(true)
    // Ordinary (fast start, or index at the end).
    expect(await isFragmentedMp4(new Blob([join(ftyp, box('moov', join(box('mvhd', new Uint8Array(100)), box('trak'))), box('mdat', new Uint8Array(64)))]))).toBe(false)
    expect(await isFragmentedMp4(new Blob([join(ftyp, box('mdat', new Uint8Array(64)), box('moov', box('mvhd', new Uint8Array(100))))]))).toBe(false)
    // Not a box structure at all: not fragmented (the reader decides whether it can be read).
    expect(await isFragmentedMp4(new Blob([new Uint8Array([0, 0, 0, 2, 1, 2])]))).toBe(false)
  })
})

describe('the output size and when a file is sent as it is', () => {
  it('fits within 1280 x 720 either way round, in even numbers, never enlarging', () => {
    expect(targetSize(1920, 1080)).toEqual({ width: 1280, height: 720 })
    expect(targetSize(1080, 1920)).toEqual({ width: 720, height: 1280 })
    expect(targetSize(3840, 2160)).toEqual({ width: 1280, height: 720 })
    expect(targetSize(1440, 1080)).toEqual({ width: 960, height: 720 })
    expect(targetSize(640, 360)).toEqual({ width: 640, height: 360 })
    expect(targetSize(1081, 1081)).toEqual({ width: 720, height: 720 })
  })
  it('passes through only MP4 H.264 within 720p, the bitrate and 110 MB', () => {
    expect(canPassThrough(check())).toBe(true)
    expect(canPassThrough(check({ width: 720, height: 1280 }))).toBe(true)
    expect(canPassThrough(check({ audioCodec: null }))).toBe(true)
    expect(canPassThrough(check({ container: 'mov' }))).toBe(false)
    expect(canPassThrough(check({ codec: 'hevc' }))).toBe(false)
    expect(canPassThrough(check({ width: 1920, height: 1080 }))).toBe(false)
    expect(canPassThrough(check({ bitsPerSecond: 17_000_000 }))).toBe(false)
    expect(canPassThrough(check({ bytes: 120_000_000 }))).toBe(false)
    expect(canPassThrough(check({ audioCodec: 'opus' }))).toBe(false)
    // A phone's camera recording (fragmented MP4) is rewritten: the server refuses one as it is (no duration).
    expect(canPassThrough(check({ fragmented: true }))).toBe(false)
  })
})

/** A pretend Storage TUS endpoint: records what arrived; can drop the connection once. */
function fakeTus(opts: { dropAfterFirstChunk?: boolean } = {}) {
  let received = 0
  let dropped = false
  const calls: string[] = []
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    const h = new Headers(init.headers)
    calls.push(`${init.method} ${h.get('x-signature')}`)
    if (init.method === 'POST') {
      expect(h.get('Tus-Resumable')).toBe('1.0.0')
      const md = Object.fromEntries((h.get('Upload-Metadata') ?? '').split(',').map((kv) => [kv.split(' ')[0], atob(kv.split(' ')[1])]))
      expect(md).toMatchObject({ bucketName: 'post-videos', objectName: 'u/v.mp4', contentType: 'video/mp4' })
      return new Response(null, { status: 201, headers: { Location: 'https://x.test/upload/resumable/sign/abc' } })
    }
    if (init.method === 'HEAD') return new Response(null, { status: 200, headers: { 'Upload-Offset': String(received) } })
    // PATCH
    expect(Number(h.get('Upload-Offset'))).toBe(received)
    if (opts.dropAfterFirstChunk && received > 0 && !dropped) {
      dropped = true
      throw new TypeError('Failed to fetch')
    }
    received += (init.body as Blob).size
    return new Response(null, { status: 204, headers: { 'Upload-Offset': String(received) } })
  }) as unknown as typeof fetch
  return { fetchImpl, calls, received: () => received }
}

describe('the resumable upload', () => {
  const file = new Blob([new Uint8Array(25)], { type: 'video/mp4' })
  it('sends the file in chunks with the signed token, reporting progress', async () => {
    const t = fakeTus()
    const progress: number[] = []
    await tusUpload({
      endpoint: 'https://x.test/upload/resumable/sign',
      token: 'tok',
      bucket: 'post-videos',
      path: 'u/v.mp4',
      file,
      chunkBytes: 10,
      onProgress: (p) => progress.push(p),
      fetchImpl: t.fetchImpl,
    })
    expect(t.received()).toBe(25)
    expect(t.calls).toEqual(['POST tok', 'PATCH tok', 'PATCH tok', 'PATCH tok'])
    expect(progress.at(-1)).toBe(1)
  })
  it('after a lost connection, asks how much arrived and carries on', async () => {
    const t = fakeTus({ dropAfterFirstChunk: true })
    await tusUpload({
      endpoint: 'https://x.test/upload/resumable/sign',
      token: 'tok',
      bucket: 'post-videos',
      path: 'u/v.mp4',
      file,
      chunkBytes: 10,
      onProgress: () => {},
      fetchImpl: t.fetchImpl,
    })
    expect(t.received()).toBe(25)
    expect(t.calls).toContain('HEAD tok')
  }, 10_000)
  it('stops when cancelled', async () => {
    const t = fakeTus()
    const ctl = new AbortController()
    ctl.abort()
    await expect(
      tusUpload({
        endpoint: 'https://x.test/u',
        token: 'tok',
        bucket: 'post-videos',
        path: 'u/v.mp4',
        file,
        chunkBytes: 10,
        onProgress: () => {},
        signal: ctl.signal,
        fetchImpl: t.fetchImpl,
      }),
    ).rejects.toMatchObject({ code: 'video_canceled' })
  })
})

describe('the whole pipeline', () => {
  it('checks, sends a file that needs no conversion, has the server check it, then adds the poster, with timings', async () => {
    const calls: string[] = []
    const api = {
      beginVideoUpload: async (bytes: number, ms: number, purpose: string) => (
        calls.push(`begin ${bytes} ${ms} ${purpose}`),
        { uploadId: 'v1', bucket: 'post-videos', path: 'u/v1.mp4', token: 't', chunkBytes: 6 }
      ),
      uploadVideoFile: async () => void calls.push('upload'),
      verifyVideo: async () => (calls.push('verify'), { width: 1280, height: 720, durationMs: 60000, bytes: 3 }),
      uploadVideoPoster: async () => void calls.push('poster'),
    }
    const stages: string[] = []
    const r = await prepareAndUpload(api as never, new Blob(['abc']), 'post', { stage: (s) => stages.push(s), progress: () => {} }, undefined, {
      check: async () => check({ bytes: 3 }),
      convert: async (file, c, onProgress) => (
        onProgress(1),
        { file, check: c, converted: false, output: { width: 1280, height: 720, bytes: 3 }, dropped: [] }
      ),
      poster: async () => new Blob(['jpeg'], { type: 'image/jpeg' }),
    })
    expect(calls).toEqual(['begin 3 60000 post', 'upload', 'verify', 'poster'])
    expect(stages).toEqual(['checking', 'converting', 'uploading', 'verifying', 'done'])
    expect(r).toMatchObject({ uploadId: 'v1', poster: true })
    expect(r.ms.convert).toBe(0)
  })
  it('SP-PRODUCT-007: a poster that fails once is tried again near the start, from the original file when converted', async () => {
    const calls: string[] = []
    let sends = 0
    const api = {
      beginVideoUpload: async () => ({ uploadId: 'v2', bucket: 'post-videos', path: 'u/v2.mp4', token: 't', chunkBytes: 6 }),
      uploadVideoFile: async () => void calls.push('upload'),
      verifyVideo: async () => ({ width: 1280, height: 720, durationMs: 60000, bytes: 3 }),
      uploadVideoPoster: async () => {
        sends += 1
        calls.push(`poster ${sends}`)
      },
    }
    const original = new Blob(['original'])
    const converted = new Blob(['converted'])
    const tries: Array<[Blob, number | undefined]> = []
    const r = await prepareAndUpload(api as never, original, 'post', { stage: () => {}, progress: () => {} }, undefined, {
      check: async () => check({ bytes: 8 }),
      convert: async (_f, c) => ({ file: converted, check: c, converted: true, output: { width: 1280, height: 720, bytes: 9 }, dropped: [] }),
      poster: async (f, at) => (tries.push([f, at]), tries.length === 1 ? null : new Blob(['jpeg'], { type: 'image/jpeg' })),
    })
    expect(tries).toEqual([[converted, undefined], [original, 0.1]])
    expect(calls).toEqual(['upload', 'poster 1'])
    expect(r.poster).toBe(true)
  })
  it('SP-PRODUCT-007: a refused poster upload is sent once more, never more; the post still publishes without one', async () => {
    let sends = 0
    const api = {
      beginVideoUpload: async () => ({ uploadId: 'v3', bucket: 'post-videos', path: 'u/v3.mp4', token: 't', chunkBytes: 6 }),
      uploadVideoFile: async () => {},
      verifyVideo: async () => ({ width: 1280, height: 720, durationMs: 60000, bytes: 3 }),
      uploadVideoPoster: async () => {
        sends += 1
        throw new AppApiError('storage_unavailable')
      },
    }
    const r = await prepareAndUpload(api as never, new Blob(['abc']), 'post', { stage: () => {}, progress: () => {} }, undefined, {
      check: async () => check({ bytes: 3 }),
      convert: async (file, c) => ({ file, check: c, converted: false, output: { width: 1280, height: 720, bytes: 3 }, dropped: [] }),
      poster: async () => new Blob(['jpeg'], { type: 'image/jpeg' }),
    })
    expect(sends).toBe(2)
    expect(r.poster).toBe(false)
  })
  it('a refusal at the check stops before anything is uploaded', async () => {
    const calls: string[] = []
    const api = { beginVideoUpload: async () => void calls.push('begin') }
    await expect(
      prepareAndUpload(api as never, new Blob(['abc']), 'post', { stage: () => {}, progress: () => {} }, undefined, {
        check: async () => {
          throw new AppApiError('video_too_long')
        },
        convert: async () => {
          throw new Error('not reached')
        },
        poster: async () => null,
      }),
    ).rejects.toMatchObject({ code: 'video_too_long' })
    expect(calls).toEqual([])
  })
})

// SP-PRODUCT-007 Extended video support: originals follow the server's limit up to 15 minutes; reactions stay at 5.
describe('video duration limits', () => {
  it('keeps the existing limit until the server reports a longer one', () => {
    expect(MAX_SECONDS).toBe(300)
    expect(originalMaxSeconds(undefined)).toBe(300)
    expect(originalMaxSeconds(null)).toBe(300)
    expect(originalMaxSeconds(Number.NaN)).toBe(300)
    expect(originalMaxSeconds(300)).toBe(300)
    // Never below the existing limit, never above 15 minutes, whatever the answer says: 5 or 15, nothing between.
    expect(originalMaxSeconds(120)).toBe(300)
    expect(originalMaxSeconds(600)).toBe(300)
    expect(originalMaxSeconds(3600)).toBe(ORIGINAL_MAX_SECONDS_CEILING)
    expect(ORIGINAL_MAX_SECONDS_CEILING).toBe(900)
  })

  it('accepts 14:59 and 15:00 and refuses 15:01 once the server allows 15 minutes', () => {
    const max = originalMaxSeconds(900)
    expect(max).toBe(900)
    expect(withinLimit(899, max)).toBe(true)
    expect(withinLimit(900, max)).toBe(true)
    expect(withinLimit(901, max)).toBe(false)
  })

  it('refuses anything over 5 minutes while the server still says 300 seconds', () => {
    const max = originalMaxSeconds(300)
    expect(withinLimit(299, max)).toBe(true)
    expect(withinLimit(300, max)).toBe(true)
    expect(withinLimit(301, max)).toBe(false)
    expect(withinLimit(899, max)).toBe(false)
  })

  it('leaves reaction limits as they are, whatever the original limit becomes', () => {
    expect(REACTION_MAX_SECONDS).toBe(300)
    expect(MAX_TOTAL_CLIP_MS).toBe(300_000)
    expect(withinLimit(301, REACTION_MAX_SECONDS)).toBe(false)
  })

  it('follows the server size limit for originals, 110 MB or 300 MiB in actual bytes, and never more', () => {
    expect(ORIGINAL_MAX_BYTES_CEILING).toBe(314_572_800)
    expect(originalMaxBytes(undefined)).toBe(MAX_OUTPUT_BYTES)
    expect(originalMaxBytes(115_343_360)).toBe(115_343_360)
    expect(originalMaxBytes(314_572_800)).toBe(314_572_800)
    expect(originalMaxBytes(10_000_000_000)).toBe(314_572_800)
    expect(originalLimits({ maxSeconds: 900, maxBytes: 314_572_800 })).toEqual({ maxSeconds: 900, maxBytes: 314_572_800 })
    expect(originalLimits(null)).toEqual({ maxSeconds: 300, maxBytes: MAX_OUTPUT_BYTES })
    // Reactions never move, whatever the server allows originals.
    expect(REACTION_LIMITS).toEqual({ maxSeconds: 300, maxBytes: 115_343_360 })
  })

  it('a long video is always prepared to fit: 2.5 Mbps up to 15 minutes, lower only when it would not fit', () => {
    const size = (seconds: number, bps: number) => ((bps + TARGET_AUDIO_BPS) * seconds) / 8
    for (const seconds of [60, 299, 300, 600, 899, 900, 900.5]) {
      const bps = videoBitrateFor(seconds, 314_572_800)
      expect(bps).toBeLessThanOrEqual(2_500_000)
      expect(size(seconds, bps)).toBeLessThan(314_572_800 * 0.95)
    }
    expect(videoBitrateFor(900, 314_572_800)).toBe(2_500_000)
    // Today's 110 MB limit: five minutes keep 2.5 Mbps, as before.
    expect(videoBitrateFor(300, 115_343_360)).toBe(2_500_000)
  })

  it('a 15-minute file at 3 Mbps (about 352 MB) is converted, never sent as it is', () => {
    const long = check({ seconds: 900, bytes: 352_000_000, bitsPerSecond: 3_000_000 })
    expect(canPassThrough(long, 314_572_800)).toBe(false)
    expect(canPassThrough(check({ seconds: 900, bytes: 280_000_000, bitsPerSecond: 2_480_000 }), 314_572_800)).toBe(true)
    expect(canPassThrough(check({ seconds: 900, bytes: 280_000_000, bitsPerSecond: 2_480_000 }))).toBe(false)
  })

  it('names the limit in the refusal: 5 or 15 minutes', () => {
    expect(tooLongCode(300)).toBe('video_too_long')
    expect(tooLongCode(900)).toBe('video_too_long_15')
  })

  it('hands the limits to each step: an original 15 minutes and 300 MiB, a reaction (no limits given) 5 minutes and 110 MB', async () => {
    const seen: Array<[number | undefined, number | undefined]> = []
    const api = {
      beginVideoUpload: async () => ({ uploadId: 'u', token: 't', path: 'p', chunkBytes: 6 }),
      uploadVideoFile: async () => undefined,
      verifyVideo: async () => ({ durationMs: 1000, width: 1280, height: 720 }),
      uploadVideoPoster: async () => undefined,
    } as unknown as Parameters<typeof prepareAndUpload>[0]
    let maxSeconds: number | undefined
    const steps = {
      check: (async (_f: Blob, s?: number) => ((maxSeconds = s), check())) as never,
      convert: (async (f: Blob, c: VideoCheck, _p: unknown, _s: unknown, b?: number) => (
        seen.push([maxSeconds, b]), { file: f, check: c, converted: false, output: { width: 1280, height: 720, bytes: f.size }, dropped: [] }
      )) as never,
      poster: (async () => null) as never,
    }
    const on = { stage() {}, progress() {} }
    await prepareAndUpload(api, new Blob(['x']), 'post', on, undefined, steps, originalLimits({ maxSeconds: 900, maxBytes: 314_572_800 }))
    await prepareAndUpload(api, new Blob(['x']), 'post', on, undefined, steps)
    expect(seen).toEqual([[900, 314_572_800], [300, 115_343_360]])
  })

  it('refuses unreadable lengths', () => {
    expect(withinLimit(0, 900)).toBe(false)
    expect(withinLimit(Number.NaN, 900)).toBe(false)
    expect(withinLimit(-1, 900)).toBe(false)
  })
})
