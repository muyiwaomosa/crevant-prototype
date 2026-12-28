// Video preparation and the resumable upload (IP-5): the parts that run without a real browser encoder.
import { describe, expect, it } from 'vitest'
import { AppApiError, messageFor, tusUpload } from './api'
import {
  canPassThrough,
  COPIED_AUDIO_ASSUMED_BPS,
  expectedBytes,
  MAX_OUTPUT_BYTES,
  MIN_VIDEO_BPS,
  planVideoBitrate,
  plannedAudioBps,
  retryVideoBps,
  SIZE_HEADROOM,
  STORAGE_FALLBACK_BYTES,
  TARGET_AUDIO_BPS,
  TARGET_VIDEO_BPS,
  isFragmentedMp4,
  MAX_SECONDS,
  ORIGINAL_MAX_SECONDS_CEILING,
  originalMaxSeconds,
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
    // Never below the existing limit, never above 15 minutes, whatever the answer says.
    expect(originalMaxSeconds(120)).toBe(300)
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

  it('refuses unreadable lengths', () => {
    expect(withinLimit(0, 900)).toBe(false)
    expect(withinLimit(Number.NaN, 900)).toBe(false)
    expect(withinLimit(-1, 900)).toBe(false)
  })
})

// v8.3 (founder, Dec 26): "I tried to post a video under 5 mins but it's saying the video is too large."
describe('v8.3: the bitrate is chosen from the length, so every video of up to 5 minutes fits with headroom', () => {
  const durations = [5, 15, 30, 60, 90, 120, 180, 240, 299, 300]
  const shapes = [
    { name: 'landscape 1080p', width: 1920, height: 1080 },
    { name: 'portrait 1080p', width: 1080, height: 1920 },
    { name: 'landscape 4K', width: 3840, height: 2160 },
    { name: 'portrait 720p', width: 720, height: 1280 },
    { name: 'square', width: 1080, height: 1080 },
  ]
  for (const shape of shapes) {
    it(`${shape.name}: 5 s to 5 min land under 90% of 110 MB, at the full 720p quality`, () => {
      for (const seconds of durations) {
        for (const audioBps of [0, TARGET_AUDIO_BPS, COPIED_AUDIO_ASSUMED_BPS, 320_000]) {
          const v = planVideoBitrate({ seconds, ...shape, audioBps })
          expect(v).toBeGreaterThanOrEqual(MIN_VIDEO_BPS)
          expect(v).toBeLessThanOrEqual(TARGET_VIDEO_BPS)
          expect(expectedBytes(seconds, v, audioBps)).toBeLessThanOrEqual(MAX_OUTPUT_BYTES * SIZE_HEADROOM)
        }
      }
    })
  }
  it('keeps the 2.5 Mbps picture at 1280 x 720 for every length up to 5 minutes (no file grows, none loses quality)', () => {
    for (const seconds of durations) {
      // With sound of unknown bitrate (counted at 256 kbps) a 5-minute video keeps over 99% of it.
      expect(planVideoBitrate({ seconds, width: 1920, height: 1080, audioBps: COPIED_AUDIO_ASSUMED_BPS })).toBeGreaterThan(TARGET_VIDEO_BPS * 0.99)
      expect(planVideoBitrate({ seconds, width: 1080, height: 1920, audioBps: TARGET_AUDIO_BPS })).toBe(TARGET_VIDEO_BPS)
    }
    // A 5-minute 720p video comes out at about 96 MB with 128 kbps sound.
    expect(Math.round(expectedBytes(300, TARGET_VIDEO_BPS, TARGET_AUDIO_BPS) / 1_048_576)).toBe(94)
  })
  it('gives smaller pictures less, never below 40% of the 720p bitrate', () => {
    expect(planVideoBitrate({ seconds: 60, width: 960, height: 720, audioBps: 0 })).toBe(Math.round(TARGET_VIDEO_BPS * 0.75))
    expect(planVideoBitrate({ seconds: 60, width: 640, height: 360, audioBps: 0 })).toBe(TARGET_VIDEO_BPS * 0.4)
  })
  it('under a 50 MB limit (Storage\'s default), still fits 5 s to 5 minutes, either way round', () => {
    for (const seconds of durations) {
      for (const shape of shapes) {
        const v = planVideoBitrate({ seconds, ...shape, audioBps: COPIED_AUDIO_ASSUMED_BPS, maxBytes: STORAGE_FALLBACK_BYTES })
        expect(expectedBytes(seconds, v, COPIED_AUDIO_ASSUMED_BPS)).toBeLessThanOrEqual(STORAGE_FALLBACK_BYTES * SIZE_HEADROOM)
        expect(v).toBeGreaterThanOrEqual(MIN_VIDEO_BPS)
      }
    }
    // 2 minutes still gets the full picture under 50 MB; 5 minutes gets about 1.1 Mbps.
    expect(planVideoBitrate({ seconds: 120, width: 1920, height: 1080, audioBps: TARGET_AUDIO_BPS, maxBytes: STORAGE_FALLBACK_BYTES })).toBe(TARGET_VIDEO_BPS)
    const five = planVideoBitrate({ seconds: 300, width: 1920, height: 1080, audioBps: TARGET_AUDIO_BPS, maxBytes: STORAGE_FALLBACK_BYTES })
    expect(five).toBeGreaterThan(1_000_000)
    expect(five).toBeLessThan(1_200_000)
  })
  it('a 15-minute original (once the server allows it) still fits 110 MB', () => {
    const v = planVideoBitrate({ seconds: 900, width: 1920, height: 1080, audioBps: TARGET_AUDIO_BPS })
    expect(expectedBytes(900, v, TARGET_AUDIO_BPS)).toBeLessThanOrEqual(MAX_OUTPUT_BYTES * SIZE_HEADROOM)
  })
  it('counts copied sound at its stated bitrate, unknown copied sound at 256 kbps, and no sound as nothing', () => {
    expect(plannedAudioBps({ audioCodec: 'aac', audioBitsPerSecond: 96_000 })).toBe(96_000)
    expect(plannedAudioBps({ audioCodec: 'aac', audioBitsPerSecond: null })).toBe(COPIED_AUDIO_ASSUMED_BPS)
    expect(plannedAudioBps({ audioCodec: 'aac', audioBitsPerSecond: 2_000_000 })).toBe(512_000)
    expect(plannedAudioBps({ audioCodec: 'opus', audioBitsPerSecond: 64_000 })).toBe(TARGET_AUDIO_BPS)
    expect(plannedAudioBps({ audioCodec: null, audioBitsPerSecond: null })).toBe(0)
  })
  it('after an encoder overshoot, the second try aims under the limit by the overshoot and the headroom', () => {
    // 2.5 Mbps came out at 130 MB: the retry lands at about 99 MB for the same length.
    const v = retryVideoBps(TARGET_VIDEO_BPS, TARGET_AUDIO_BPS, 130_000_000, MAX_OUTPUT_BYTES)
    expect(v).toBeLessThan(TARGET_VIDEO_BPS)
    expect(((v + TARGET_AUDIO_BPS) / (TARGET_VIDEO_BPS + TARGET_AUDIO_BPS)) * 130_000_000).toBeLessThanOrEqual(MAX_OUTPUT_BYTES * SIZE_HEADROOM + 1)
    expect(retryVideoBps(500_000, 0, 10 ** 12, MAX_OUTPUT_BYTES)).toBe(MIN_VIDEO_BPS)
  })
  it('passes a file through only within the size it must fit', () => {
    expect(canPassThrough(check({ bytes: 60_000_000, seconds: 200, bitsPerSecond: 2_400_000 }))).toBe(true)
    expect(canPassThrough(check({ bytes: 60_000_000, seconds: 200, bitsPerSecond: 2_400_000 }), STORAGE_FALLBACK_BYTES)).toBe(false)
  })
})

describe('v8.3: when Storage refuses a file the database allowed', () => {
  const file = new Blob([new Uint8Array(25)], { type: 'video/mp4' })
  it('the resumable upload says it is the storage limit, not the video limit', async () => {
    const fetchImpl = (async () => new Response(null, { status: 413 })) as unknown as typeof fetch
    await expect(
      tusUpload({ endpoint: 'https://x.test/u', token: 't', bucket: 'post-videos', path: 'u/v.mp4', file, chunkBytes: 10, onProgress: () => {}, fetchImpl }),
    ).rejects.toMatchObject({ code: 'video_storage_limit' })
  })
  const big = (n: number) => ({ size: n }) as Blob
  it('the video is prepared again to fit under 50 MB and sent again, once', async () => {
    const calls: string[] = []
    const sizes: number[] = []
    const limits: Array<number | undefined> = []
    const api = {
      beginVideoUpload: async (bytes: number) => (calls.push(`begin ${bytes}`), sizes.push(bytes), { uploadId: `v${sizes.length}`, bucket: 'post-videos', path: 'u/v.mp4', token: 't', chunkBytes: 6 }),
      uploadVideoFile: async () => {
        calls.push('upload')
        if (sizes.at(-1)! > STORAGE_FALLBACK_BYTES) throw new AppApiError('video_storage_limit')
      },
      verifyVideo: async () => (calls.push('verify'), { width: 1280, height: 720, durationMs: 240_000, bytes: 1 }),
      uploadVideoPoster: async () => void calls.push('poster'),
    }
    const stages: string[] = []
    const r = await prepareAndUpload(api as never, new Blob(['src']), 'post', { stage: (s) => stages.push(s), progress: () => {} }, undefined, {
      check: async () => check({ seconds: 240 }),
      convert: async (_f, c, _p, _s, o) => {
        limits.push(o?.maxBytes)
        const bytes = o?.maxBytes ? 45_000_000 : 80_000_000
        return { file: big(bytes), check: c, converted: true, output: { width: 1280, height: 720, bytes }, dropped: [] }
      },
      poster: async () => new Blob(['jpeg'], { type: 'image/jpeg' }),
    })
    expect(limits).toEqual([undefined, STORAGE_FALLBACK_BYTES])
    expect(calls).toEqual(['begin 80000000', 'upload', 'begin 45000000', 'upload', 'verify', 'poster'])
    expect(stages).toEqual(['checking', 'converting', 'uploading', 'converting', 'uploading', 'verifying', 'done'])
    expect(r.uploadId).toBe('v2')
  })
  it('a file already under 50 MB is not prepared again: the member gets the clear message with its code', async () => {
    let converts = 0
    const api = {
      beginVideoUpload: async () => ({ uploadId: 'v', bucket: 'post-videos', path: 'u/v.mp4', token: 't', chunkBytes: 6 }),
      uploadVideoFile: async () => {
        throw new AppApiError('video_storage_limit')
      },
    }
    await expect(
      prepareAndUpload(api as never, new Blob(['src']), 'post', { stage: () => {}, progress: () => {} }, undefined, {
        check: async () => check(),
        convert: async (_f, c) => (converts++, { file: big(30_000_000), check: c, converted: true, output: { width: 1280, height: 720, bytes: 30_000_000 }, dropped: [] }),
        poster: async () => null,
      }),
    ).rejects.toMatchObject({ code: 'video_storage_limit' })
    expect(converts).toBe(1)
  })
  it('other failures are not retried this way', async () => {
    let converts = 0
    const api = {
      beginVideoUpload: async () => {
        throw new AppApiError('video_quota')
      },
    }
    await expect(
      prepareAndUpload(api as never, new Blob(['src']), 'post', { stage: () => {}, progress: () => {} }, undefined, {
        check: async () => check(),
        convert: async (_f, c) => (converts++, { file: big(80_000_000), check: c, converted: true, output: { width: 1280, height: 720, bytes: 1 }, dropped: [] }),
        poster: async () => null,
      }),
    ).rejects.toMatchObject({ code: 'video_quota' })
    expect(converts).toBe(1)
  })
})

describe('v8.3: what members read about video size', () => {
  it('no message promises a size in MB for videos; each says what to do', () => {
    const tooLarge = messageFor(new AppApiError('video_too_large'))
    const storage = messageFor(new AppApiError('video_storage_limit'))
    for (const m of [tooLarge, storage]) {
      expect(m).not.toMatch(/\bMB\b|once prepared|upload|storage|server|compress|encod/i)
      expect(m).toMatch(/Please/)
    }
    expect(tooLarge).toMatch(/up to 5 minutes/)
    expect(storage).toMatch(/code VIDEO-SIZE-LIMIT/)
    // The source limit and the length limit are unchanged.
    expect(messageFor(new AppApiError('video_source_too_large'))).toMatch(/under 2 GB/)
    expect(messageFor(new AppApiError('video_too_long'))).toMatch(/five minutes/)
  })
})
