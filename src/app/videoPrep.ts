import { AppApiError, type AppApi, type VideoPurpose, type VideoVerified } from './api'

/**
 * Video posts in the browser (SP-VID-001, section 5): check, convert when
 * needed, upload, and have the server check the stored file.
 *
 *   1. Check (no upload): mediabunny reads the file's header. Over five
 *      minutes, over 2 GB, or no picture: refused with a clear message.
 *   2. Convert: unless the file is already an MP4 with H.264 at most
 *      1280 x 720 (either way round), at most about 3 Mbps and at most 110 MB,
 *      it is converted in the browser (WebCodecs) to 720p30 H.264 at about
 *      2.5 Mbps with AAC sound, with progress and Cancel. HEVC from phones is
 *      converted where the browser can decode it; otherwise the member is told
 *      how to record in H.264.
 *   3. Upload: the server authorises the upload and gives a signed upload
 *      token for the one path the database chose; the file goes up with the
 *      resumable protocol in 6 MB chunks and resumes after a lost connection.
 *   4. Verify: the server reads the stored file's header and refuses anything
 *      that isn't H.264 within 1280 x 720, five minutes and 110 MB.
 *   5. Poster: one frame as a JPEG, through the same checks as a photo.
 *
 * mediabunny (MPL-2.0) is loaded only when a video is chosen, so the app's
 * main bundle doesn't grow.
 */

/**
 * The video limit before SP-PRODUCT-007 extended video, and the one the app falls back to: 300 s. Original posts follow
 * the server (app_video_status max_seconds: 300 until 20270130800000 is applied, then 900), so the app never promises
 * more than the server takes (docs/sp-product-007/EXTENDED-VIDEO.md).
 */
export const MAX_SECONDS = 300
/** Reactions (single takes and sequenced clips, in all): the existing limit, unchanged by the 15-minute amendment. */
export const REACTION_MAX_SECONDS = 300
/** The most an original video may ever run once the server allows it (SP-PRODUCT-007: 15 minutes). */
export const ORIGINAL_MAX_SECONDS_CEILING = 900

/**
 * The limit for an original video: what the server reports (app_video_status max_seconds), never more than the
 * 15-minute ceiling and never less than the existing limit. A missing or unreadable answer means the existing limit,
 * so the app only offers longer videos once the server says it takes them.
 */
export function originalMaxSeconds(serverMaxSeconds: number | null | undefined): number {
  // The server answers 300 (before 20270130800000) or 900 (after): exactly one of the two limits the app explains.
  if (typeof serverMaxSeconds !== 'number' || !Number.isFinite(serverMaxSeconds)) return MAX_SECONDS
  return serverMaxSeconds >= ORIGINAL_MAX_SECONDS_CEILING ? ORIGINAL_MAX_SECONDS_CEILING : MAX_SECONDS
}

/** The largest prepared original the server accepts (app_video_status max_bytes): 110 MB, or 300 MiB once allowed. */
export function originalMaxBytes(serverMaxBytes: number | null | undefined): number {
  if (typeof serverMaxBytes !== 'number' || !Number.isFinite(serverMaxBytes)) return MAX_OUTPUT_BYTES
  return Math.min(ORIGINAL_MAX_BYTES_CEILING, Math.max(MAX_OUTPUT_BYTES, Math.floor(serverMaxBytes)))
}

/** The limits for one upload: an original's follow the server, a reaction's never move. */
export type VideoLimits = { maxSeconds: number; maxBytes: number }
export const REACTION_LIMITS: VideoLimits = { maxSeconds: REACTION_MAX_SECONDS, maxBytes: 115_343_360 }
export function originalLimits(status: { maxSeconds?: number; maxBytes?: number } | null | undefined): VideoLimits {
  return { maxSeconds: originalMaxSeconds(status?.maxSeconds), maxBytes: originalMaxBytes(status?.maxBytes) }
}

/**
 * The video bitrate for a conversion: the usual 2.5 Mbps, lowered only when a video that long would otherwise end up
 * over the size limit (with 6% to spare for the container and the encoder's swings), so a long video always fits.
 */
export function videoBitrateFor(seconds: number, maxBytes: number): number {
  if (!Number.isFinite(seconds) || seconds <= 0) return TARGET_VIDEO_BPS
  const fits = Math.floor((maxBytes * 8 * 0.94) / seconds) - TARGET_AUDIO_BPS
  return Math.max(500_000, Math.min(TARGET_VIDEO_BPS, fits))
}

/** The longest a video may be for a limit, as a code the app explains (5 or 15 minutes). */
export function tooLongCode(maxSeconds: number): string {
  return maxSeconds >= ORIGINAL_MAX_SECONDS_CEILING ? 'video_too_long_15' : 'video_too_long'
}

/** Whether a video of this length fits a limit (the half-second allowance the header check has always given). */
export function withinLimit(seconds: number, maxSeconds: number): boolean {
  return Number.isFinite(seconds) && seconds > 0 && seconds <= maxSeconds + 0.5
}
export const MAX_SOURCE_BYTES = 2 * 1024 * 1024 * 1024
export const MAX_OUTPUT_BYTES = 115_343_360
/** SP-PRODUCT-007: the most a prepared original may ever be once the server allows it (300 MiB, in actual bytes). */
export const ORIGINAL_MAX_BYTES_CEILING = 314_572_800
export const TARGET_VIDEO_BPS = 2_500_000
export const TARGET_AUDIO_BPS = 128_000
/** Files already within the limits are sent as they are up to this total bitrate (bits per second). */
export const PASS_THROUGH_BPS = 3_000_000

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

/** Whether a checked file can be sent as it is (no conversion). */
export function canPassThrough(c: VideoCheck, maxBytes: number = MAX_OUTPUT_BYTES): boolean {
  return (
    c.container === 'mp4' &&
    !c.fragmented &&
    c.codec === 'avc' &&
    (c.audioCodec === null || c.audioCodec === 'aac') &&
    Math.max(c.width, c.height) <= 1280 &&
    Math.min(c.width, c.height) <= 720 &&
    c.bytes <= maxBytes &&
    c.bitsPerSecond <= PASS_THROUGH_BPS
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
export async function checkVideo(file: Blob, maxSeconds: number = MAX_SECONDS): Promise<VideoCheck> {
  if (file.size > MAX_SOURCE_BYTES) throw new AppApiError('video_source_too_large')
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
    const seconds = await input.computeDuration()
    if (!Number.isFinite(seconds) || seconds <= 0) throw new AppApiError('video_not_readable')
    if (!withinLimit(seconds, maxSeconds)) throw new AppApiError(tooLongCode(maxSeconds))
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
      fragmented: format === mb.MP4 || format === mb.QTFF ? await isFragmentedMp4(file) : false,
    }
  } finally {
    input.dispose?.()
  }
}

/** Step 2: converts to 720p30 H.264 MP4 (or passes the file through). */
export async function convertVideo(
  file: Blob,
  check: VideoCheck,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
  maxBytes: number = MAX_OUTPUT_BYTES,
): Promise<Prepared> {
  if (canPassThrough(check, maxBytes)) {
    onProgress(1)
    return { file, check, converted: false, output: { width: check.width, height: check.height, bytes: file.size }, dropped: [] }
  }
  if (!check.canDecode) throw new AppApiError(check.codec === 'hevc' ? 'video_hevc' : 'video_not_readable')
  const mb = await load()
  if (!(await mb.canEncodeVideo('avc'))) throw new AppApiError('video_not_supported')
  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS })
  const target = new mb.BufferTarget()
  const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target })
  const size = targetSize(check.width, check.height)
  const conversion = await mb.Conversion.init({
    input,
    output,
    tracks: 'primary',
    // Rotation is baked into the frames (BL-003), so a phone's portrait video is stored
    // upright and its recorded size is the size people see.
    video: { codec: 'avc', width: size.width, height: size.height, fit: 'contain', frameRate: 30, bitrate: videoBitrateFor(check.seconds, maxBytes), keyFrameInterval: 2, allowTransformationMetadata: false },
    // AAC sound is copied as it is; other sound is converted to AAC where the browser can.
    audio: check.audioCodec === 'aac' ? { codec: 'aac' } : { codec: 'aac', bitrate: TARGET_AUDIO_BPS },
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
  const buffer = target.buffer
  if (!buffer) throw new AppApiError('video_not_readable')
  if (buffer.byteLength > maxBytes) throw new AppApiError('video_too_large')
  const blob = new Blob([buffer], { type: 'video/mp4' })
  onProgress(1)
  return { file: blob, check, converted: true, output: { width: size.width, height: size.height, bytes: blob.size }, dropped }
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
  /** An original's limits (originalLimits(status)); reactions and clips keep the defaults, 5 minutes and 110 MB. */
  limits: VideoLimits = { maxSeconds: MAX_SECONDS, maxBytes: MAX_OUTPUT_BYTES },
): Promise<PipelineResult> {
  const release = await keepAwake()
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())
  try {
    on.stage('checking')
    let t = now()
    const check = await steps.check(file, limits.maxSeconds)
    const checkMs = now() - t
    if (signal?.aborted) throw new AppApiError('video_canceled')
    on.stage('converting')
    on.progress(0)
    t = now()
    const prepared = await steps.convert(file, check, on.progress, signal, limits.maxBytes)
    const convertMs = prepared.converted ? now() - t : 0
    on.stage('uploading')
    on.progress(0)
    t = now()
    const ticket = await api.beginVideoUpload(prepared.file.size, Math.max(1, Math.round(check.seconds * 1000)), purpose)
    await api.uploadVideoFile(ticket, prepared.file, on.progress, signal)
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
