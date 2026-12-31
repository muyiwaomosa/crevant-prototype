import { AppApiError, type AppApi, type VideoPurpose, type VideoUploadTicket, type VideoVerified } from './api'

/**
 * Video posts in the browser (SP-VID-001, section 5): check, convert when
 * needed, upload, and have the server check the stored file.
 *
 *   1. Check (no upload): mediabunny reads the file's header. Over five
 *      minutes, over 2 GB, or no picture: refused with a clear message.
 *   2. Convert: unless the file is already an MP4 with H.264 at most
 *      1280 x 720 (either way round), at most about 3 Mbps and at most 110 MB,
 *      it is converted in the browser (WebCodecs) to 720p30 H.264 with AAC
 *      sound, with progress and Cancel. The picture's bitrate is chosen from the
 *      video's length and the size limit (planVideoBitrate, v8.3): at most about
 *      2.5 Mbps, lower only where a long video would otherwise not fit with
 *      headroom, and a result that still comes out too large is converted once
 *      more at a lower bitrate. HEVC from phones is converted where the browser
 *      can decode it; otherwise the member is told how to record in H.264.
 *   3. Upload: the server authorises the upload and gives a signed upload
 *      token for the one path the database chose; the file goes up with the
 *      resumable protocol in 6 MB chunks and resumes after a lost connection.
 *      If Storage itself turns the file away as too large (its project-wide
 *      upload limit is below the 110 MB the database allows: Supabase's default
 *      is 50 MB), the video is prepared once more to fit under 50 MB and sent
 *      again, so the post still goes out (v8.3).
 *   4. Verify: the server reads the stored file's header and refuses anything
 *      that isn't H.264 within 1280 x 720 and the length and size limits.
 *   5. Poster: one frame as a JPEG, through the same checks as a photo.
 *
 * Longer originals (docs/video-ads/LONG-VIDEO-COMPRESSION.md): where the server
 * lets a member post originals over five minutes (at most 20), those videos, and
 * only those, get their own lower bitrate and larger size limit (the
 * LONG_VIDEO_ constants), and their converted file is collected in pieces
 * instead of one block of memory. Videos up to five minutes are prepared
 * exactly as before, and reactions stay at five minutes.
 *
 * mediabunny (MPL-2.0) is loaded only when a video is chosen, so the app's
 * main bundle doesn't grow.
 */

/**
 * The longest video everyone can post, and the limit whenever the server doesn't say otherwise (app_video_status
 * max_seconds). Videos up to this length are prepared exactly as they always were.
 */
export const MAX_SECONDS = 300
/** Reactions (single takes and sequenced clips, in all): the existing limit, unchanged by longer originals. */
export const REACTION_MAX_SECONDS = 300
/** The most an original video may ever run, for the members the server allows it (20 minutes). */
export const ORIGINAL_MAX_SECONDS_CEILING = 1200

/**
 * The limit for an original video: what the server reports (app_video_status max_seconds), never more than the
 * 20-minute ceiling and never less than the existing limit. A missing or unreadable answer means the existing limit,
 * so the app only offers longer videos once the server says it takes them from this member.
 */
export function originalMaxSeconds(serverMaxSeconds: number | null | undefined): number {
  if (typeof serverMaxSeconds !== 'number' || !Number.isFinite(serverMaxSeconds)) return MAX_SECONDS
  return Math.min(ORIGINAL_MAX_SECONDS_CEILING, Math.max(MAX_SECONDS, Math.floor(serverMaxSeconds)))
}

/**
 * Whether a video of this length fits a limit. The five-minute limit keeps the half-second allowance the header check
 * has always given. A longer limit has none: the server counts to the millisecond, and a long video must not be
 * converted for many minutes only to be refused.
 */
export function withinLimit(seconds: number, maxSeconds: number): boolean {
  return Number.isFinite(seconds) && seconds > 0 && seconds <= maxSeconds + (maxSeconds > MAX_SECONDS ? 0 : 0.5)
}

/** A video over five minutes (past the allowance above), which gets the LONG_VIDEO_ settings. */
export function isLongVideo(seconds: number): boolean {
  return Number.isFinite(seconds) && seconds > 0 && !withinLimit(seconds, MAX_SECONDS)
}
export const MAX_SOURCE_BYTES = 2 * 1024 * 1024 * 1024
/** The largest prepared file the server takes (110 MiB: the bucket, app_video_upload_begin and the Edge Function). */
export const MAX_OUTPUT_BYTES = 115_343_360
/** The most the picture gets at 1280 x 720 (bits per second); unchanged by v8.3, so no file is larger than before. */
export const TARGET_VIDEO_BPS = 2_500_000
export const TARGET_AUDIO_BPS = 128_000
/** Files already within the limits are sent as they are up to this total bitrate (bits per second). */
export const PASS_THROUGH_BPS = 3_000_000
/**
 * v8.3 (founder, Dec 26: "a video under 5 minutes says it's too large"): a prepared video aims at 90% of the limit, less
 * 1 MiB for the MP4's index, so an encoder that overshoots its target a little still fits.
 */
export const SIZE_HEADROOM = 0.9
export const CONTAINER_RESERVE_BYTES = 1_048_576
/** The least the picture gets, however long the video (a 15-minute video at 110 MB still gets more than this). */
export const MIN_VIDEO_BPS = 400_000

/**
 * Videos over five minutes only (measured in docs/video-ads/LONG-VIDEO-COMPRESSION.md). The server's limits for them
 * (bucket, app_video_upload_begin, svc_video_upload_stored, post-media/video.ts) must be LONG_VIDEO_MAX_OUTPUT_BYTES.
 */
/** The largest prepared file over five minutes (250 MiB). */
export const LONG_VIDEO_MAX_OUTPUT_BYTES = 262_144_000
/** The size a long video aims at or below: from about 14 minutes the picture's bitrate eases down to keep to it. */
export const LONG_VIDEO_TARGET_BYTES = 200_000_000
/** The most the picture gets at 1280 x 720 in a long video (bits per second). */
export const LONG_VIDEO_TARGET_BPS = 1_800_000
/** Sound converted for a long video (bits per second). */
export const LONG_VIDEO_AUDIO_BPS = 96_000
/** AAC sound up to this bitrate is copied into a long video as it is; above it, it is converted where the browser can. */
export const LONG_VIDEO_AUDIO_COPY_BPS = 144_000
/** Seconds between key frames in a long video (2 in a short one). */
export const LONG_VIDEO_KEYFRAME_SECONDS = 5
/** A long file already within every other limit is sent as it is up to this total bitrate and LONG_VIDEO_TARGET_BYTES. */
export const LONG_VIDEO_PASS_THROUGH_BPS = 2_000_000

/** The largest prepared file for a video of this length: the server's own limit too, where it says a smaller one. */
export function outputLimit(seconds: number, serverMaxBytes?: number | null): number {
  if (!isLongVideo(seconds)) return MAX_OUTPUT_BYTES
  const server = typeof serverMaxBytes === 'number' && Number.isFinite(serverMaxBytes) && serverMaxBytes > 0 ? serverMaxBytes : LONG_VIDEO_MAX_OUTPUT_BYTES
  return Math.min(LONG_VIDEO_MAX_OUTPUT_BYTES, server)
}

/** Sound copied as it is (AAC) whose bitrate the file doesn't say is counted at this, to be safe. */
export const COPIED_AUDIO_ASSUMED_BPS = 256_000
/**
 * Supabase Storage's default project-wide upload limit (50 MB). When Storage refuses a file the database allowed, the
 * video is prepared again to fit under this, so posting works even before the dashboard setting is raised.
 */
export const STORAGE_FALLBACK_BYTES = 52_428_800

/**
 * The picture's bitrate for a conversion: the most the output size deserves (2.5 Mbps at 1280 x 720, less for smaller
 * pictures, never below 40% of it), lowered only as far as needed for the whole video (picture and sound) to fit under
 * the limit with SIZE_HEADROOM and CONTAINER_RESERVE_BYTES to spare. Never below MIN_VIDEO_BPS. A video over five
 * minutes starts from LONG_VIDEO_TARGET_BPS instead, and also keeps to LONG_VIDEO_TARGET_BYTES.
 */
export function planVideoBitrate(o: { seconds: number; width: number; height: number; audioBps: number; maxBytes?: number }): number {
  const size = targetSize(o.width, o.height)
  const share = (size.width * size.height) / (1280 * 720)
  const long = isLongVideo(o.seconds)
  const cap = Math.round((long ? LONG_VIDEO_TARGET_BPS : TARGET_VIDEO_BPS) * Math.min(1, Math.max(0.4, share)))
  const seconds = Number.isFinite(o.seconds) && o.seconds > 1 ? o.seconds : 1
  const limitBytes = (o.maxBytes ?? outputLimit(o.seconds)) * SIZE_HEADROOM
  const usableBytes = (long ? Math.min(LONG_VIDEO_TARGET_BYTES, limitBytes) : limitBytes) - CONTAINER_RESERVE_BYTES
  const fit = Math.floor((usableBytes * 8) / seconds - Math.max(0, o.audioBps))
  return Math.max(MIN_VIDEO_BPS, Math.min(cap, fit))
}

/**
 * The picture's bitrate for the second try when the first came out at `gotBytes`, over `maxBytes`: the whole bitrate
 * scaled down by the overshoot and SIZE_HEADROOM, the sound kept, never below MIN_VIDEO_BPS.
 */
export function retryVideoBps(videoBps: number, audioBps: number, gotBytes: number, maxBytes: number): number {
  const total = ((videoBps + audioBps) * maxBytes * SIZE_HEADROOM) / Math.max(1, gotBytes)
  return Math.max(MIN_VIDEO_BPS, Math.floor(total - audioBps))
}

/** The sound's bitrate a conversion counts: copied AAC at what the file says (at most 512 kbps), or the AAC target. */
export function plannedAudioBps(c: Pick<VideoCheck, 'audioCodec' | 'audioBitsPerSecond'>): number {
  if (c.audioCodec === null) return 0
  if (c.audioCodec !== 'aac') return TARGET_AUDIO_BPS
  const known = c.audioBitsPerSecond
  return typeof known === 'number' && Number.isFinite(known) && known > 0 ? Math.min(512_000, Math.round(known)) : COPIED_AUDIO_ASSUMED_BPS
}

/**
 * What happens to a video's sound. Up to five minutes, as always: AAC is copied, anything else is converted at the AAC
 * target. Over five minutes, sound to convert gets LONG_VIDEO_AUDIO_BPS, and AAC above LONG_VIDEO_AUDIO_COPY_BPS (or
 * of unknown bitrate) is converted too, but only where the browser can encode AAC (`canEncodeAac`): several can't, and
 * there it is copied, never dropped.
 */
export function planAudio(c: Pick<VideoCheck, 'audioCodec' | 'audioBitsPerSecond' | 'seconds'>, canEncodeAac: boolean): { copy: boolean; bps: number } {
  const bps = plannedAudioBps(c)
  if (!isLongVideo(c.seconds) || c.audioCodec === null) return { copy: c.audioCodec === 'aac', bps }
  if (c.audioCodec === 'aac' && (bps <= LONG_VIDEO_AUDIO_COPY_BPS || !canEncodeAac)) return { copy: true, bps }
  return { copy: false, bps: LONG_VIDEO_AUDIO_BPS }
}

/** The size a conversion should come out at (picture, sound and the index): what the tests and the device page show. */
export function expectedBytes(seconds: number, videoBps: number, audioBps: number): number {
  return Math.round(((videoBps + audioBps) * Math.max(1, seconds)) / 8 + CONTAINER_RESERVE_BYTES / 4)
}

export type VideoCheck = {
  container: string
  codec: string | null
  audioCodec: string | null
  width: number
  height: number
  seconds: number
  bytes: number
  bitsPerSecond: number
  canDecode: boolean
  /** The sound's bitrate as the file states it (bits per second), when it says; absent or null otherwise. */
  audioBitsPerSecond?: number | null
  /**
   * A fragmented MP4 (movie fragments after an empty index): what a phone's browser records with the camera (Android
   * Chrome's H.264 with AAC, Safari's MP4). Its header gives no duration, so the server refuses it as it is; it is
   * rewritten as an ordinary MP4 first. Absent means not fragmented.
   */
  fragmented?: boolean
}

export type Prepared = {
  file: Blob
  check: VideoCheck
  converted: boolean
  output: { width: number; height: number; bytes: number }
  /** Tracks the conversion had to leave out (for example sound it couldn't read). */
  dropped: string[]
}

/** The output size for a source: the long edge at most 1280 and the short edge at most 720, even numbers, never larger. */
export function targetSize(width: number, height: number): { width: number; height: number } {
  const long = Math.max(width, height)
  const short = Math.min(width, height)
  const scale = Math.min(1, 1280 / long, 720 / short)
  const even = (n: number) => Math.max(2, Math.floor((n * scale) / 2) * 2)
  return { width: even(width), height: even(height) }
}

/**
 * Whether a checked file can be sent as it is (no conversion), within maxBytes (the server's limit by default). A file
 * over five minutes must also be about as small as a converted one would be: a long, high-bitrate file is converted.
 */
export function canPassThrough(c: VideoCheck, maxBytes: number = outputLimit(c.seconds)): boolean {
  const long = isLongVideo(c.seconds)
  return (
    c.container === 'mp4' &&
    !c.fragmented &&
    c.codec === 'avc' &&
    (c.audioCodec === null || c.audioCodec === 'aac') &&
    Math.max(c.width, c.height) <= 1280 &&
    Math.min(c.width, c.height) <= 720 &&
    c.bytes <= Math.min(long ? LONG_VIDEO_TARGET_BYTES : MAX_OUTPUT_BYTES, maxBytes) &&
    c.bitsPerSecond <= (long ? LONG_VIDEO_PASS_THROUGH_BPS : PASS_THROUGH_BPS)
  )
}

const load = () => import('mediabunny')

const boxType = (b: Uint8Array, at: number) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3])
const u32 = (b: Uint8Array, at: number) => ((b[at] << 24) >>> 0) + (b[at + 1] << 16) + (b[at + 2] << 8) + b[at + 3]
async function bytesOf(file: Blob, start: number, end: number): Promise<Uint8Array> {
  return new Uint8Array(await file.slice(start, end).arrayBuffer())
}
/**
 * Whether an MP4 is fragmented: a movie fragment ('moof') among its top-level boxes, or fragment defaults ('mvex') in
 * its index. Reads only box headers (and the index's child headers), never the media.
 */
export async function isFragmentedMp4(file: Blob): Promise<boolean> {
  let off = 0
  for (let n = 0; n < 256 && off + 8 <= file.size; n++) {
    const h = await bytesOf(file, off, Math.min(file.size, off + 16))
    if (h.length < 8) return false
    let len = u32(h, 0)
    const type = boxType(h, 4)
    let head = 8
    if (len === 1) {
      if (h.length < 16) return false
      len = u32(h, 8) * 2 ** 32 + u32(h, 12)
      head = 16
    } else if (len === 0) len = file.size - off
    if (len < head) return false
    if (type === 'moof' || type === 'mfra') return true
    if (type === 'moov') {
      let c = off + head
      const end = Math.min(file.size, off + len)
      for (let k = 0; k < 256 && c + 8 <= end; k++) {
        const ch = await bytesOf(file, c, c + 8)
        if (boxType(ch, 4) === 'mvex') return true
        const clen = u32(ch, 0)
        if (clen < 8) break
        c += clen
      }
    }
    off += len
  }
  return false
}

/** Step 1: reads the header only. Throws an AppApiError with the member's message. */
export async function checkVideo(file: Blob, maxSeconds: number = MAX_SECONDS, maxSourceBytes: number = MAX_SOURCE_BYTES): Promise<VideoCheck> {
  if (file.size > maxSourceBytes) throw new AppApiError('video_source_too_large')
  if (typeof VideoDecoder === 'undefined' || typeof VideoEncoder === 'undefined') throw new AppApiError('video_not_supported')
  const mb = await load()
  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS })
  try {
    let format
    try {
      format = await input.getFormat()
    } catch {
      throw new AppApiError('video_not_readable')
    }
    const video = await input.getPrimaryVideoTrack()
    if (!video) throw new AppApiError('video_missing')
    const audio = await input.getPrimaryAudioTrack()
    const audioBitsPerSecond = audio ? await audio.getAverageBitrate().then((b) => b ?? audio.getBitrate()).catch(() => null) : null
    const seconds = await input.computeDuration()
    if (!Number.isFinite(seconds) || seconds <= 0) throw new AppApiError('video_not_readable')
    if (!withinLimit(seconds, maxSeconds)) throw new AppApiError('video_too_long')
    return {
      container: format === mb.MP4 ? 'mp4' : format === mb.QTFF ? 'mov' : format.name.toLowerCase(),
      codec: video.codec,
      audioCodec: audio?.codec ?? null,
      width: video.displayWidth,
      height: video.displayHeight,
      seconds,
      bytes: file.size,
      bitsPerSecond: Math.round((file.size * 8) / seconds),
      canDecode: await video.canDecode(),
      audioBitsPerSecond: typeof audioBitsPerSecond === 'number' && Number.isFinite(audioBitsPerSecond) ? audioBitsPerSecond : null,
      fragmented: format === mb.MP4 || format === mb.QTFF ? await isFragmentedMp4(file) : false,
    }
  } finally {
    input.dispose?.()
  }
}

/** What a conversion may be given beyond the file: the size it must fit (the server's limit by default). */
export type ConvertOptions = { maxBytes?: number }

/**
 * Step 2: converts to 720p30 H.264 MP4 (or passes the file through). The picture's bitrate comes from the video's
 * length and the limit (planVideoBitrate); a result over the limit is converted once more, at a bitrate lowered by as
 * much as it overshot plus the headroom. Only then is it refused as too large.
 */
export async function convertVideo(file: Blob, check: VideoCheck, onProgress: (fraction: number) => void, signal?: AbortSignal, options: ConvertOptions = {}): Promise<Prepared> {
  const limit = outputLimit(check.seconds)
  const maxBytes = Math.min(limit, options.maxBytes ?? limit)
  if (canPassThrough(check, maxBytes)) {
    onProgress(1)
    return { file, check, converted: false, output: { width: check.width, height: check.height, bytes: file.size }, dropped: [] }
  }
  if (!check.canDecode) throw new AppApiError(check.codec === 'hevc' ? 'video_hevc' : 'video_not_readable')
  const mb = await load()
  if (!(await mb.canEncodeVideo('avc'))) throw new AppApiError('video_not_supported')
  const size = targetSize(check.width, check.height)
  const long = isLongVideo(check.seconds)
  const canEncodeAac = long && check.audioCodec === 'aac' ? await mb.canEncodeAudio('aac', { ...LONG_AUDIO_SHAPE, bitrate: LONG_VIDEO_AUDIO_BPS }).catch(() => false) : false
  const audio = planAudio(check, canEncodeAac)
  let videoBps = planVideoBitrate({ seconds: check.seconds, width: check.width, height: check.height, audioBps: audio.bps, maxBytes })
  for (let attempt = 0; attempt < 2; attempt++) {
    const out = await encodeOnce(mb, file, check, size, videoBps, audio, (p) => onProgress(attempt === 0 ? p * 0.999 : p), signal)
    if (out.blob.size <= maxBytes) {
      onProgress(1)
      return { file: out.blob, check, converted: true, output: { width: size.width, height: size.height, bytes: out.blob.size }, dropped: out.dropped }
    }
    // The encoder overshot: once more, lower by the overshoot and the headroom (never below the floor).
    videoBps = retryVideoBps(videoBps, audio.bps, out.blob.size, maxBytes)
    onProgress(0)
  }
  throw new AppApiError('video_too_large')
}

type Mediabunny = Awaited<ReturnType<typeof load>>

/** What a long video's sound is converted to: asked of the browser first, then used, so the two can't differ. */
const LONG_AUDIO_SHAPE = { numberOfChannels: 2, sampleRate: 48_000 }
/** A long video's file is handed on in pieces of this size. */
const PIECE_BYTES = 4 * 1024 * 1024

async function encodeOnce(
  mb: Mediabunny,
  file: Blob,
  check: VideoCheck,
  size: { width: number; height: number },
  videoBps: number,
  audio: { copy: boolean; bps: number },
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<{ blob: Blob; dropped: string[] }> {
  const long = isLongVideo(check.seconds)
  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS })
  // Up to five minutes: the whole file in memory, its index in front (as always). Longer: pieces the browser may keep
  // out of the page's memory, the index written last and then moved to the front.
  const memory = long ? null : new mb.BufferTarget()
  const pieces = long ? new BlobPieces() : null
  const target = memory ?? new mb.StreamTarget(new WritableStream({ write: (c) => pieces!.write(c.data, c.position) }), { chunked: true, chunkSize: PIECE_BYTES })
  const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: long ? false : 'in-memory' }), target })
  const conversion = await mb.Conversion.init({
    input,
    output,
    tracks: 'primary',
    // Rotation is baked into the frames (BL-003), so a phone's portrait video is stored
    // upright and its recorded size is the size people see.
    // mediabunny already asks for variable bitrate and quality over latency, and for High profile except in Safari,
    // whose encoder stalls on it, so nothing more is set here.
    video: { codec: 'avc', width: size.width, height: size.height, fit: 'contain', frameRate: 30, bitrate: videoBps, keyFrameInterval: long ? LONG_VIDEO_KEYFRAME_SECONDS : 2, allowTransformationMetadata: false },
    // AAC sound is copied as it is; other sound is converted to AAC where the browser can.
    audio: audio.copy ? { codec: 'aac' } : { codec: 'aac', bitrate: long ? LONG_VIDEO_AUDIO_BPS : TARGET_AUDIO_BPS, ...(long ? LONG_AUDIO_SHAPE : {}) },
  })
  const dropped = conversion.discardedTracks.map((d) => `${d.track.type}: ${d.reason}`)
  // Never publish sound without a picture.
  if (!conversion.isValid || conversion.discardedTracks.some((d) => d.track.type === 'video')) {
    input.dispose?.()
    throw new AppApiError(check.codec === 'hevc' ? 'video_hevc' : 'video_not_readable')
  }
  conversion.onProgress = (p) => onProgress(Math.max(0, Math.min(1, p)))
  const stop = () => void conversion.cancel()
  signal?.addEventListener('abort', stop, { once: true })
  try {
    await conversion.execute()
  } catch (e) {
    if (signal?.aborted) throw new AppApiError('video_canceled')
    throw e instanceof AppApiError ? e : new AppApiError('video_not_readable')
  } finally {
    signal?.removeEventListener('abort', stop)
    input.dispose?.()
  }
  if (signal?.aborted) throw new AppApiError('video_canceled')
  if (pieces) return { blob: await indexFirst(pieces.blob()), dropped }
  const buffer = memory?.buffer
  if (!buffer) throw new AppApiError('video_not_readable')
  return { blob: new Blob([buffer], { type: 'video/mp4' }), dropped }
}

/**
 * A file written piece by piece, each piece handed to the browser as a Blob straight away, so the page never holds the
 * whole file: where a Blob's bytes live is the browser's business (Chrome moves them to disk; see the document above
 * for iPhone). Writes go at the end, except the few that come back to fill in a length.
 */
export class BlobPieces {
  private parts: Blob[] = []
  private size = 0
  write(data: Uint8Array<ArrayBuffer>, position: number): void {
    if (position > this.size) throw new Error('gap in the file')
    if (position === this.size) this.parts.push(new Blob([data]))
    else {
      const all = new Blob(this.parts)
      this.parts = [all.slice(0, position), new Blob([data]), all.slice(position + data.byteLength)]
    }
    this.size = Math.max(this.size, position + data.byteLength)
  }
  blob(): Blob {
    return new Blob(this.parts, { type: 'video/mp4' })
  }
}

/**
 * Moves an MP4's index (moov) from the end to just before the media (mdat), so playback can start before the whole file
 * has arrived. Only the index is read into memory; the media stays where the browser keeps it. The index's chunk
 * offsets move by its own length. A file whose index is already in front comes back unchanged.
 */
export async function indexFirst(file: Blob): Promise<Blob> {
  let mdat = -1
  let off = 0
  while (off + 8 <= file.size) {
    const h = await bytesOf(file, off, Math.min(file.size, off + 16))
    const type = boxType(h, 4)
    let len = u32(h, 0)
    if (len === 1 && h.length >= 16) len = u32(h, 8) * 2 ** 32 + u32(h, 12)
    else if (len === 0) len = file.size - off
    if (len < 8 || off + len > file.size) break
    if (type === 'mdat' && mdat < 0) mdat = off
    if (type === 'moov') {
      if (mdat < 0) return file
      const moov = await bytesOf(file, off, off + len)
      shiftChunkOffsets(moov, 8, moov.length, len)
      return new Blob([file.slice(0, mdat), moov as Uint8Array<ArrayBuffer>, file.slice(mdat, off), file.slice(off + len)], { type: 'video/mp4' })
    }
    off += len
  }
  throw new AppApiError('video_not_readable')
}

/** Adds `by` to every chunk offset (stco, co64) in an index. */
function shiftChunkOffsets(b: Uint8Array, start: number, end: number, by: number): void {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  for (let o = start; o + 8 <= end; ) {
    const len = u32(b, o)
    if (len < 8 || o + len > end) throw new AppApiError('video_not_readable')
    const type = boxType(b, o + 4)
    if (type === 'trak' || type === 'mdia' || type === 'minf' || type === 'stbl') shiftChunkOffsets(b, o + 8, o + len, by)
    else if (type === 'stco' || type === 'co64') {
      const wide = type === 'co64'
      const n = u32(b, o + 12)
      for (let i = 0; i < n; i++) {
        const at = o + 16 + i * (wide ? 8 : 4)
        if (wide) view.setBigUint64(at, view.getBigUint64(at) + BigInt(by))
        else view.setUint32(at, view.getUint32(at) + by)
      }
    }
    o += len
  }
}

/**
 * Step 5: one frame (about a second in, or `at` seconds) as a JPEG of at most 1280 px, or null if the browser can't.
 * SP-PRODUCT-007: where the browser offers requestVideoFrameCallback, it waits for the frame to be presented before
 * drawing it, so a slow decoder (iPhone Safari) no longer gives a blank or missing poster.
 */
export async function posterFrom(file: Blob, at?: number): Promise<Blob | null> {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') return null
  const url = URL.createObjectURL(file)
  try {
    return await captureFrame(url, { at, remote: false })
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * SP-PRODUCT-007 (poster backfill): one frame of the member's own published video from its signed link, as a JPEG of
 * at most 1280 px, or null. Only the metadata and the bytes around the frame are fetched (preload="metadata" and one
 * seek, never the whole file), it never plays, and a link the browser can't read into a canvas gives null.
 */
export async function posterFromLink(src: string, at?: number): Promise<Blob | null> {
  if (typeof document === 'undefined') return null
  return captureFrame(src, { at, remote: true })
}

async function captureFrame(src: string, { at, remote }: { at?: number; remote: boolean }): Promise<Blob | null> {
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  // A signed link: anonymous CORS so the frame can be read back, and only the metadata until the one seek.
  if (remote) video.crossOrigin = 'anonymous'
  video.preload = remote ? 'metadata' : 'auto'
  video.src = src
  try {
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('timeout')), 15_000)
      const ready = () => (clearTimeout(t), clearTimeout(kick), resolve())
      if (remote) video.onloadedmetadata = ready
      else video.onloadeddata = ready
      video.onerror = () => (clearTimeout(t), clearTimeout(kick), reject(new Error('error')))
      // Some browsers (iPhone Safari) load no frame for a video that never plays, so the poster used
      // to be skipped there. A muted, inline, offscreen play (always allowed) makes it load one. A signed
      // link never plays: its frame comes from the seek below.
      const kick = remote
        ? undefined
        : setTimeout(() => {
            const p = video.play()
            if (p) p.then(() => video.pause(), () => undefined)
          }, 1_500)
      video.load()
    })
    video.pause()
    await new Promise<void>((resolve) => {
      const t = setTimeout(resolve, 5_000)
      video.onseeked = () => (clearTimeout(t), resolve())
      const d = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 2
      video.currentTime = Math.min(at ?? 1, d / 2)
    })
    const rvfc = (video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number }).requestVideoFrameCallback
    if (typeof rvfc === 'function') {
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, 1_500)
        rvfc.call(video, () => (clearTimeout(t), resolve()))
      })
    }
    const w = video.videoWidth
    const h = video.videoHeight
    if (!w || !h) return null
    const scale = Math.min(1, 1280 / Math.max(w, h))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(64, Math.round(w * scale))
    canvas.height = Math.max(64, Math.round(h * scale))
    const g = canvas.getContext('2d')
    if (!g) return null
    g.drawImage(video, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.85))
  } catch {
    return null
  } finally {
    video.removeAttribute('src')
    video.load()
  }
}

/** Keeps the screen awake where the browser allows it (conversion and upload need the page open). */
export async function keepAwake(): Promise<() => void> {
  try {
    const lock = await (navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen')
    return () => void lock?.release().catch(() => {})
  } catch {
    return () => {}
  }
}

export type Stage = 'checking' | 'converting' | 'uploading' | 'verifying' | 'done'
export type PipelineResult = {
  uploadId: string
  prepared: Prepared
  verified: VideoVerified
  poster: boolean
  ms: { check: number; convert: number; upload: number; verify: number }
}

/**
 * What the server allows this member's originals (app_video_status max_seconds and max_bytes). Left out, a video may run
 * five minutes, as reactions always may.
 */
export type OriginalLimits = { maxSeconds?: number | null; maxBytes?: number | null; maxSourceBytes?: number | null }

/** Steps 1 to 5 for one file, with timings (the device test page shows them). */
export async function prepareAndUpload(
  api: AppApi,
  file: Blob,
  purpose: VideoPurpose,
  on: { stage(s: Stage): void; progress(fraction: number): void },
  signal?: AbortSignal,
  steps: { check: typeof checkVideo; convert: typeof convertVideo; poster: typeof posterFrom } = {
    check: checkVideo,
    convert: convertVideo,
    poster: posterFrom,
  },
  limits: OriginalLimits = {},
): Promise<PipelineResult> {
  const maxSeconds = originalMaxSeconds(limits.maxSeconds)
  const release = await keepAwake()
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())
  try {
    on.stage('checking')
    let t = now()
    // A longer video may come from a larger file (20 minutes of 1080p from an iPhone is about 2.6 GB). It is read in pieces.
    const source = maxSeconds > MAX_SECONDS ? Math.max(MAX_SOURCE_BYTES, limits.maxSourceBytes ?? 0) : MAX_SOURCE_BYTES
    const check = await (source > MAX_SOURCE_BYTES ? steps.check(file, maxSeconds, source) : steps.check(file, maxSeconds))
    const checkMs = now() - t
    if (signal?.aborted) throw new AppApiError('video_canceled')
    on.stage('converting')
    on.progress(0)
    t = now()
    const long = isLongVideo(check.seconds)
    // Up to five minutes nothing is passed on, as always.
    let prepared = await (long ? steps.convert(file, check, on.progress, signal, { maxBytes: outputLimit(check.seconds, limits.maxBytes) }) : steps.convert(file, check, on.progress, signal))
    let convertMs = prepared.converted ? now() - t : 0
    on.stage('uploading')
    on.progress(0)
    t = now()
    const send = async (p: Prepared) => {
      const next = await api.beginVideoUpload(p.file.size, Math.max(1, Math.round(check.seconds * 1000)), purpose)
      await api.uploadVideoFile(next, p.file, on.progress, signal)
      return next
    }
    let ticket: VideoUploadTicket
    try {
      ticket = await send(prepared)
    } catch (e) {
      // Storage refused a file the database allowed: its project-wide limit is lower (Supabase's default is 50 MB).
      // Prepared once more to fit under that, and sent again; anything else, or a file already that small, stops here.
      // So does a video over five minutes: 50 MB would ruin its picture after a second long conversion.
      if (!(e instanceof AppApiError && e.code === 'video_storage_limit') || long || prepared.file.size <= STORAGE_FALLBACK_BYTES || signal?.aborted) throw e
      on.stage('converting')
      on.progress(0)
      const c = now()
      prepared = await steps.convert(file, check, on.progress, signal, { maxBytes: STORAGE_FALLBACK_BYTES })
      convertMs += now() - c
      if (prepared.file.size > STORAGE_FALLBACK_BYTES) throw new AppApiError('video_storage_limit')
      on.stage('uploading')
      on.progress(0)
      ticket = await send(prepared)
    }
    const uploadMs = now() - t
    on.stage('verifying')
    t = now()
    const verified = await api.verifyVideo(ticket.uploadId)
    const verifyMs = now() - t
    // A post without a poster still plays, but its tiles then show only the placeholder (SP-PRODUCT-007), so the poster
    // gets a second try: the first frame near the start, from the original file when it was converted (some browsers
    // decode the device's own file more readily), and the upload is sent again if it failed.
    let poster = false
    for (const [source, at] of [[prepared.file, undefined], [prepared.converted ? file : prepared.file, 0.1]] as const) {
      if (poster || signal?.aborted) break
      try {
        const jpeg = await steps.poster(source, at)
        if (jpeg) {
          await api.uploadVideoPoster(ticket.uploadId, jpeg)
          poster = true
        }
      } catch {
        poster = false
      }
    }
    on.stage('done')
    return { uploadId: ticket.uploadId, prepared, verified, poster, ms: { check: checkMs, convert: convertMs, upload: uploadMs, verify: verifyMs } }
  } catch (e) {
    // The message then names this member's own limit instead of five minutes.
    if (e instanceof AppApiError && maxSeconds > MAX_SECONDS) e.videoMaxSeconds = maxSeconds
    throw e
  } finally {
    release()
  }
}

export const formatDuration = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
export const formatMb = (bytes: number) => `${(bytes / 1_048_576).toFixed(1)} MB`
export const formatSeconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`
