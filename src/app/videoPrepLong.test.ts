// Originals over five minutes (docs/video-ads/LONG-VIDEO-COMPRESSION.md): their own bitrate, size limit and file
// assembly, with everything up to five minutes as it was. The browser's encoder is replaced; mediabunny's reader isn't.
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AppApiError, messageFor } from './api'
import {
  BlobPieces,
  canPassThrough,
  convertVideo,
  expectedBytes,
  indexFirst,
  isLongVideo,
  LONG_VIDEO_AUDIO_BPS,
  LONG_VIDEO_KEYFRAME_SECONDS,
  LONG_VIDEO_MAX_OUTPUT_BYTES,
  LONG_VIDEO_PASS_THROUGH_BPS,
  LONG_VIDEO_TARGET_BPS,
  LONG_VIDEO_TARGET_BYTES,
  MAX_OUTPUT_BYTES,
  outputLimit,
  PASS_THROUGH_BPS,
  planAudio,
  planVideoBitrate,
  prepareAndUpload,
  SIZE_HEADROOM,
  TARGET_AUDIO_BPS,
  TARGET_VIDEO_BPS,
  type OriginalLimits,
  type Prepared,
  type VideoCheck,
} from './videoPrep'
import { VideoTask } from './publishing'

const enc = vi.hoisted(() => ({ aac: true, inits: [] as Array<Record<string, any>>, bytes: new Uint8Array() }))
vi.mock('mediabunny', async (importOriginal) => {
  const actual = await importOriginal<typeof import('mediabunny')>()
  return {
    ...actual,
    canEncodeVideo: async () => true,
    canEncodeAudio: async () => enc.aac,
    Conversion: {
      init: async (o: Record<string, any>) => {
        enc.inits.push(o)
        return {
          isValid: true,
          discardedTracks: [],
          cancel: async () => {},
          execute: async () => {
            const target = o.output.target
            if (target instanceof actual.BufferTarget) target.buffer = enc.bytes.slice().buffer
            else {
              const w = target._writable.getWriter()
              // The start is written again at the end, as the real writer does to fill in the media's length.
              await w.write({ type: 'write', data: new Uint8Array(100), position: 0 })
              await w.write({ type: 'write', data: enc.bytes.slice(100), position: 100 })
              await w.write({ type: 'write', data: enc.bytes.slice(0, 100), position: 0 })
              await w.close()
            }
          },
        }
      },
    },
  }
})

const FIXTURE = new Uint8Array(readFileSync('e2e/fixtures/video/h264-1080p-2s-moov-at-end.mp4'))
beforeEach(() => {
  enc.aac = true
  enc.inits = []
  enc.bytes = FIXTURE
})

const check = (c: Partial<VideoCheck> = {}): VideoCheck => ({
  container: 'mp4', codec: 'avc', audioCodec: 'aac', width: 1920, height: 1080, seconds: 1200, bytes: 900_000_000,
  bitsPerSecond: 6_000_000, canDecode: true, audioBitsPerSecond: 128_000, ...c,
})
const HD = { width: 1920, height: 1080 }

describe('which settings a video gets', () => {
  it('only a video past five minutes (and its half second) is long', () => {
    expect([1, 299, 300, 300.5].map(isLongVideo)).toEqual([false, false, false, false])
    expect([300.6, 360, 1200].map(isLongVideo)).toEqual([true, true, true])
    expect(isLongVideo(Number.NaN)).toBe(false)
  })
  it('the size limit is 110 MB to five minutes and 250 MB past it, never above what the server says for a long one', () => {
    expect(outputLimit(300)).toBe(115_343_360)
    expect(outputLimit(300, 1e9)).toBe(115_343_360)
    expect(outputLimit(301)).toBe(LONG_VIDEO_MAX_OUTPUT_BYTES)
    expect(LONG_VIDEO_MAX_OUTPUT_BYTES).toBe(262_144_000)
    expect(outputLimit(1200, 1e9)).toBe(LONG_VIDEO_MAX_OUTPUT_BYTES)
    expect(outputLimit(1200, 200_000_000)).toBe(200_000_000)
    for (const bad of [0, -1, Number.NaN, null]) expect(outputLimit(1200, bad)).toBe(LONG_VIDEO_MAX_OUTPUT_BYTES)
  })
  it('the picture: 2.5 Mbps to five minutes, 1.8 Mbps past it, easing down only to keep to the target size', () => {
    const bps = (seconds: number) => planVideoBitrate({ seconds, ...HD, audioBps: LONG_VIDEO_AUDIO_BPS })
    for (const s of [5, 60, 299, 300]) expect(bps(s)).toBe(TARGET_VIDEO_BPS)
    for (const s of [301, 360, 600, 800]) expect(bps(s)).toBe(LONG_VIDEO_TARGET_BPS)
    expect(bps(900)).toBeLessThan(LONG_VIDEO_TARGET_BPS)
    expect(bps(900)).toBeGreaterThan(1_600_000)
    expect(bps(1200)).toBeGreaterThan(1_220_000)
    expect(bps(1200)).toBeLessThan(1_250_000)
  })
  it('every length from 5 to 20 minutes comes out at or under the target size, well inside the limit', () => {
    for (let seconds = 301; seconds <= 1200; seconds += 29) {
      for (const audioBps of [0, 96_000, 256_000, 512_000]) {
        const size = expectedBytes(seconds, planVideoBitrate({ seconds, ...HD, audioBps }), audioBps)
        expect(size).toBeLessThanOrEqual(LONG_VIDEO_TARGET_BYTES)
        expect(size).toBeLessThan(LONG_VIDEO_MAX_OUTPUT_BYTES * SIZE_HEADROOM)
      }
    }
  })
})

describe('a long file sent as it is', () => {
  const small = { width: 1280, height: 720 }
  it('must be small in both bitrate and size', () => {
    expect(canPassThrough(check({ ...small, seconds: 600, bytes: 112_500_000, bitsPerSecond: 1_500_000 }))).toBe(true)
    // Fine for a short video, too much for a long one.
    expect(canPassThrough(check({ ...small, seconds: 300, bytes: 93_750_000, bitsPerSecond: 2_500_000 }))).toBe(true)
    expect(canPassThrough(check({ ...small, seconds: 310, bytes: 96_875_000, bitsPerSecond: 2_500_000 }))).toBe(false)
    expect(canPassThrough(check({ ...small, seconds: 1200, bytes: LONG_VIDEO_TARGET_BYTES + 1, bitsPerSecond: 1_333_334 }))).toBe(false)
    expect(LONG_VIDEO_PASS_THROUGH_BPS).toBeLessThan(PASS_THROUGH_BPS)
  })
  it('a short file over 110 MB still never passes', () => {
    expect(canPassThrough(check({ ...small, seconds: 300, bytes: MAX_OUTPUT_BYTES + 1, bitsPerSecond: 2_900_000 }))).toBe(false)
  })
})

describe('sound', () => {
  it('up to five minutes: AAC is copied whatever its bitrate, the rest is converted at 128 kbps', () => {
    expect(planAudio(check({ seconds: 300, audioBitsPerSecond: 320_000 }), true)).toEqual({ copy: true, bps: 320_000 })
    expect(planAudio(check({ seconds: 300, audioCodec: 'opus' }), true)).toEqual({ copy: false, bps: TARGET_AUDIO_BPS })
  })
  it('longer: only AAC of a high or unknown bitrate is converted, and only where the browser can', () => {
    expect(planAudio(check(), true)).toEqual({ copy: true, bps: 128_000 })
    expect(planAudio(check({ audioBitsPerSecond: 192_000 }), true)).toEqual({ copy: false, bps: 96_000 })
    expect(planAudio(check({ audioBitsPerSecond: null }), true)).toEqual({ copy: false, bps: 96_000 })
    expect(planAudio(check({ audioBitsPerSecond: 192_000 }), false)).toEqual({ copy: true, bps: 192_000 })
    expect(planAudio(check({ audioCodec: 'opus' }), true)).toEqual({ copy: false, bps: 96_000 })
    expect(planAudio(check({ audioCodec: null }), true)).toEqual({ copy: false, bps: 0 })
  })
})

const source = new Blob(['source'])
const codecOf = (o: Record<string, any>) => ({ video: o.video, audio: o.audio, fastStart: o.output.format._options.fastStart })

describe('what the browser is asked to make', () => {
  it('up to five minutes: exactly the settings it always had, in one block of memory', async () => {
    const mb = await import('mediabunny')
    const out = await convertVideo(source, check({ seconds: 300, audioBitsPerSecond: 192_000 }), () => {})
    expect(codecOf(enc.inits[0])).toEqual({
      video: { codec: 'avc', width: 1280, height: 720, fit: 'contain', frameRate: 30, bitrate: 2_500_000, keyFrameInterval: 2, allowTransformationMetadata: false },
      audio: { codec: 'aac' },
      fastStart: 'in-memory',
    })
    expect(enc.inits[0].output.target).toBeInstanceOf(mb.BufferTarget)
    expect(out.file.size).toBe(FIXTURE.length)
    await convertVideo(source, check({ seconds: 60, audioCodec: 'opus' }), () => {})
    expect(enc.inits[1].audio).toEqual({ codec: 'aac', bitrate: 128_000 })
  })
  it('longer: the long settings, written in pieces, with the index in front', async () => {
    const mb = await import('mediabunny')
    const out = await convertVideo(source, check({ seconds: 600, audioBitsPerSecond: 192_000 }), () => {})
    expect(codecOf(enc.inits[0])).toMatchObject({
      video: { width: 1280, height: 720, frameRate: 30, bitrate: LONG_VIDEO_TARGET_BPS, keyFrameInterval: LONG_VIDEO_KEYFRAME_SECONDS },
      audio: { codec: 'aac', bitrate: LONG_VIDEO_AUDIO_BPS, numberOfChannels: 2, sampleRate: 48_000 },
      fastStart: false,
    })
    expect(enc.inits[0].output.target).toBeInstanceOf(mb.StreamTarget)
    expect(out.file.type).toBe('video/mp4')
    expect(await topBoxes(out.file)).toEqual(['ftyp', 'free', 'moov', 'mdat'])
  })
  it('longer, where the browser can\'t encode AAC (Firefox, older iPhones): the sound is copied, not lost', async () => {
    enc.aac = false
    await convertVideo(source, check({ audioBitsPerSecond: 192_000 }), () => {})
    expect(enc.inits[0].audio).toEqual({ codec: 'aac' })
  })
  it('a long video without sound still gets settings mediabunny accepts (it refuses a bitrate of 0)', async () => {
    await convertVideo(source, check({ audioCodec: null, audioBitsPerSecond: null }), () => {})
    expect(enc.inits[0].audio.bitrate).toBeGreaterThan(0)
  })
  it('a result over the limit is made once more, smaller, then refused', async () => {
    await expect(convertVideo(source, check(), () => {}, undefined, { maxBytes: 1000 })).rejects.toMatchObject({ code: 'video_too_large' })
    expect(enc.inits).toHaveLength(2)
    expect(enc.inits[1].video.bitrate).toBeLessThanOrEqual(enc.inits[0].video.bitrate)
  })
})

async function topBoxes(file: Blob): Promise<string[]> {
  const b = new Uint8Array(await file.arrayBuffer())
  const v = new DataView(b.buffer)
  const out: string[] = []
  for (let o = 0; o + 8 <= b.length; o += v.getUint32(o)) out.push(String.fromCharCode(...b.slice(o + 4, o + 8)))
  return out
}
/** Every packet of both tracks, read back through the file's own index. */
async function packets(file: Blob): Promise<string[]> {
  const mb = await import('mediabunny')
  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS })
  const out: string[] = []
  for (const track of [await input.getPrimaryVideoTrack(), await input.getPrimaryAudioTrack()]) {
    for await (const p of new mb.EncodedPacketSink(track! as never).packets()) out.push(`${p.timestamp.toFixed(4)} ${p.data.length} ${p.data.slice(0, 16).join()} ${p.data.slice(-8).join()}`)
  }
  return out
}

describe('the file, without holding it in memory', () => {
  it('pieces join in order, and a later write fills in the earlier bytes', async () => {
    const p = new BlobPieces()
    p.write(new Uint8Array([0, 0, 0, 0]), 0)
    p.write(new Uint8Array([5, 6]), 4)
    p.write(new Uint8Array([2, 3]), 1)
    p.write(new Uint8Array([7]), 6)
    expect([...new Uint8Array(await p.blob().arrayBuffer())]).toEqual([0, 2, 3, 0, 5, 6, 7])
    expect(() => p.write(new Uint8Array([1]), 9)).toThrow()
  })
  it('moves the index to the front; every picture and sound packet still reads back the same', async () => {
    const before = new Blob([FIXTURE], { type: 'video/mp4' })
    expect(await topBoxes(before)).toEqual(['ftyp', 'free', 'mdat', 'moov'])
    const after = await indexFirst(before)
    expect(await topBoxes(after)).toEqual(['ftyp', 'free', 'moov', 'mdat'])
    expect(after.size).toBe(before.size)
    const read = await packets(after)
    expect(read.length).toBeGreaterThan(100)
    expect(read).toEqual(await packets(before))
    // Already in front: unchanged.
    expect(await indexFirst(after)).toBe(after)
  })
  it('refuses a file without an index', async () => {
    await expect(indexFirst(new Blob([FIXTURE.slice(0, 32)]))).rejects.toMatchObject({ code: 'video_not_readable' })
  })
})

describe('the pipeline', () => {
  const run = async (seconds: number, limits: OriginalLimits | undefined, o: { bytes?: number; upload?: () => void } = {}) => {
    const seen = { checkMax: 0, converts: [] as unknown[] }
    const api = {
      beginVideoUpload: async () => ({ uploadId: 'v', bucket: 'post-videos', path: 'u/v.mp4', token: 't', chunkBytes: 6 }),
      uploadVideoFile: async () => o.upload?.(),
      verifyVideo: async () => ({ width: 1280, height: 720, durationMs: 1, bytes: 1 }),
      uploadVideoPoster: async () => {},
    }
    const bytes = o.bytes ?? 190_000_000
    const result = prepareAndUpload(api as never, source, 'post', { stage: () => {}, progress: () => {} }, undefined, {
      check: async (_f, max) => {
        seen.checkMax = max!
        if (seconds > max!) throw new AppApiError('video_too_long')
        return check({ seconds })
      },
      convert: async (_f, c, _p, _s, options): Promise<Prepared> => (seen.converts.push(options), { file: { size: bytes } as Blob, check: c, converted: true, output: { width: 1280, height: 720, bytes }, dropped: [] }),
      poster: async () => new Blob(['jpeg']),
    }, limits)
    return { seen, result }
  }
  it('five minutes unless the caller passes what the server allows (reactions never do)', async () => {
    const { seen, result } = await run(301, undefined)
    const e = await result.catch((x) => x)
    expect(seen.checkMax).toBe(300)
    expect(messageFor(e)).toBe('That video is longer than five minutes. Please trim it and try again.')
  })
  it('a member allowed 20 minutes: 20:00 goes through with the long limit, 20:01 is refused naming 20 minutes', async () => {
    const ok = await run(1200, { maxSeconds: 1200, maxBytes: 262_144_000 })
    await ok.result
    expect(ok.seen).toEqual({ checkMax: 1200, converts: [{ maxBytes: 262_144_000 }] })
    const no = await run(1201, { maxSeconds: 1200 })
    expect(messageFor(await no.result.catch((x) => x))).toBe('That video is longer than 20 minutes. Please trim it and try again.')
    expect(no.seen.converts).toEqual([])
  })
  it('that member\'s short videos are prepared as everyone\'s are', async () => {
    const { seen, result } = await run(300, { maxSeconds: 1200, maxBytes: 262_144_000 })
    await result
    expect(seen.converts).toEqual([undefined])
  })
  it('a long video Storage refuses is not squeezed under 50 MB', async () => {
    const { seen, result } = await run(1200, { maxSeconds: 1200 }, { upload: () => { throw new AppApiError('video_storage_limit') } })
    await expect(result).rejects.toMatchObject({ code: 'video_storage_limit' })
    expect(seen.converts).toHaveLength(1)
  })
  it('too large, for that member, names 20 minutes and no size', () => {
    const e = new AppApiError('video_too_large')
    expect(messageFor(e)).toMatch(/up to 5 minutes/)
    e.videoMaxSeconds = 1200
    expect(messageFor(e)).toMatch(/up to 20 minutes/)
    expect(messageFor(e)).not.toMatch(/MB/)
  })
  it('the composer\'s task passes the limits on, and none when it has none', async () => {
    const got: unknown[] = []
    const pipeline = async (...a: unknown[]) => (got.push(a[6]), {} as never)
    const limits = { maxSeconds: 1200, maxBytes: 262_144_000 }
    await new VideoTask({} as never, new File([], 'a.mp4'), 'post', undefined, pipeline, limits).start()
    await new VideoTask({} as never, new File([], 'a.mp4'), 'post', undefined, pipeline).start()
    expect(got).toEqual([limits, undefined])
  })
})
