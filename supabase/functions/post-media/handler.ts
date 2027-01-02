// The post-media Edge Function's actions (Build 5.3: photos; IP-5: videos), with every
// outside call injected (database calls as the caller, database calls as the
// service role, Storage), so the safeguards can be tested.
//
// Authentication: the platform's gateway JWT check is OFF (staging signs
// sessions with ES256 keys). EVERY member action is checked here first, with
// Supabase Auth itself (verifyUser): signature, expiry, and that the session
// still exists. The one exception is the scheduled drain, which carries no
// member: it must present the drain key (a secret only the schedule and the
// function know), and all it can do is delete files the database has queued.
// A shared post (public-post) is the other: anyone may open one, and the database
// decides whether that post may be opened at all (svc_public_post).
//
// Authorization: every member action then asks the database, as the caller,
// whether they may: membership, the switch, limits and the cap (uploads);
// visibility (links); moderator (the reported photo, a moderator drain);
// founder (the processing check). The database chooses every path; this code
// never accepts a member id or a storage path from the browser. The service
// role is used only afterwards, for Storage and the svc_* steps.
import { checkHeader, ImageRejected, makeVariants, MAX_INPUT_BYTES, syntheticPhoto } from './image.ts'
import { MAX_VIDEO_BYTES, readVideoHeader, VideoRejected } from './video.ts'
import { AVATAR, COVER, ImageRejected as IdentityRejected, MAX_INPUT_BYTES as IDENTITY_MAX_INPUT_BYTES, reencode } from './identity.ts'

export type RpcResult = { ok: true; data: unknown } | { ok: false; status: number; code: string }

export interface Deps {
  verifyUser(token: string, key: string | null): Promise<boolean>
  userRpc(token: string, fn: string, body: Record<string, unknown>, key: string | null): Promise<RpcResult>
  serviceRpc(fn: string, body: Record<string, unknown>): Promise<RpcResult>
  /** Stores a file (never overwriting unless upsert). bucket defaults to post-photos, type to image/jpeg. */
  upload(path: string, bytes: Uint8Array, bucket?: Bucket, type?: string, upsert?: boolean): Promise<boolean>
  /** Deletes files. bucket defaults to post-photos; an unknown bucket deletes nothing and returns false. */
  remove(paths: string[], bucket?: DrainBucket): Promise<boolean>
  /** path -> link relative to /storage/v1, or null on failure. bucket defaults to post-photos. */
  sign(paths: string[], seconds: number, bucket?: Bucket): Promise<Record<string, string> | null>
  /** A signed upload token for exactly this path (Storage's own, valid 2 hours), or null. */
  signUpload(bucket: Bucket, path: string): Promise<string | null>
  /** Storage's signed upload token for one new file in the public ad-creatives bucket (never overwriting), or null. */
  signAdUpload(path: string): Promise<string | null>
  /** Reads `length` bytes from `start` of a stored file, with the file's total size; null if it can't. */
  readRange(bucket: Bucket, path: string, start: number, length: number): Promise<{ bytes: Uint8Array; size: number } | null>
  /** True only for the exact drain key (constant time); false if none is configured. */
  drainKeyMatches(presented: string): boolean
  /** True only for the exact sample media key (constant time); false if none is configured (the route then refuses). */
  sampleKeyMatches(presented: string): boolean
  /**
   * True only where the poster backfill route may run (SP-PRODUCT-007, 20270130700000): Staging and local Supabase,
   * never member Production. Set by the entry point from the project; missing means no.
   */
  posterBackfillAllowed?: boolean
  /**
   * Member Production only, and only while the founder's temporary PRODUCTION_POSTER_BACKFILL_KEY is set
   * (productionPosterBackfillFor in the entry point): the project reference and a constant-time check of that one key.
   * Missing (every other project, or no key) means the route refuses on member Production exactly as before.
   */
  productionPosterBackfill?: ProductionPosterBackfill | null
  /** Stores a sample creator's picture or cover in its own bucket (never overwriting). */
  uploadIdentity(bucket: IdentityBucket, path: string, bytes: Uint8Array): Promise<boolean>
  log(event: string, detail?: Record<string, string | number | boolean>): void
}

export type Bucket = 'post-photos' | 'post-videos'
/** Where sample creators' pictures and covers go: the members' own buckets (20270125000000). */
export type IdentityBucket = 'avatars' | 'profile-covers'
/** Every bucket the deletion queue may name (20261231500000 adds profile covers, deleted here only). */
export type DrainBucket = Bucket | 'profile-covers'
export const DRAIN_BUCKETS: readonly DrainBucket[] = ['post-photos', 'post-videos', 'profile-covers']
const LINK_SECONDS = 3600
// Videos: short-lived links, long enough to watch a five minute video with pauses (refetched on failure).
export const VIDEO_LINK_SECONDS = 1800
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const PHOTO_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}(-feed)?\.jpg$/
const VIDEO_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.mp4$/
const POSTER_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}-poster\.jpg$/
const VIDEO_FILE = /^[0-9a-f-]{36}\/[0-9a-f-]{36}(\.mp4|-poster\.jpg)$/
/** A profile cover: <member id>/<random id>.jpg (20261231500000). */
const COVER_FILE = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.jpg$/
/** The resumable upload's chunk size (Supabase Storage requires 6 MB chunks). */
export const VIDEO_CHUNK_BYTES = 6 * 1024 * 1024
const KNOWN = new Set([
  'not_signed_in', 'no_pilot_access', 'profile_incomplete', 'rate_limited', 'not_moderator', 'not_found',
  'photos_unavailable', 'photo_limit', 'storage_full', 'upload_expired', 'too_many', 'invalid_request',
  'videos_unavailable', 'not_tester', 'video_too_large', 'video_too_long', 'video_limit', 'video_quota',
  'video_codec', 'video_dimensions', 'video_size', 'video_missing', 'not_mp4', 'upload_not_ready',
  // Splitpost v8.3 photos in comments (20270131980000): 20 comment photos a day.
  'comment_photo_limit',
])
export const CHECK_PASS_MS = 1000
/** What the ad-creatives bucket takes (20261209000000: 8 MB at most). */
export const AD_FILE_TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'video/mp4': 'mp4' }

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
const refuse = (r: { status: number; code: string }) => {
  const code = KNOWN.has(r.code) ? r.code : 'unknown'
  const status =
    code === 'not_signed_in' ? 401
    : code === 'no_pilot_access' || code === 'not_moderator' || code === 'photos_unavailable' || code === 'videos_unavailable' || code === 'not_tester' ? 403
    : code === 'rate_limited' || code === 'photo_limit' || code === 'video_limit' || code === 'comment_photo_limit' ? 429
    : code === 'storage_full' || code === 'video_quota' ? 507
    : r.status >= 500 ? 502 : 400
  return json(status, { error: code })
}

export function bearer(req: Request): string | null {
  const m = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(req.headers.get('authorization') ?? '')
  return m && m[1].length <= 4096 ? m[1] : null
}
export function publishableKey(req: Request): string | null {
  const k = req.headers.get('apikey') ?? ''
  return /^sb_publishable_[A-Za-z0-9_-]{10,200}$/.test(k) ? k : null
}

async function readBody(req: Request, limit: number): Promise<Uint8Array | null> {
  const declared = Number(req.headers.get('content-length') ?? '0')
  if (declared > limit) return null
  const reader = req.body?.getReader()
  if (!reader) return new Uint8Array()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.length
    if (total > limit) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const out = new Uint8Array(total)
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.length
  }
  return out
}
async function readJson(req: Request, limit = 16_384): Promise<Record<string, unknown> | null> {
  const bytes = await readBody(req, limit)
  if (!bytes) return null
  try {
    const v = JSON.parse(new TextDecoder().decode(bytes))
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null
  } catch {
    return null
  }
}

/** One pass over the deletion queue: claim, delete from Storage, record the outcome. */
export async function drain(deps: Deps, source: 'scheduled' | 'request' | 'moderator', limit: number): Promise<{ ok: boolean; deleted: number; failed: number }> {
  const claim = await deps.serviceRpc('svc_media_drain_claim', { p_limit: limit })
  if (!claim.ok) {
    deps.log('drain_claim_failed', { source })
    return { ok: false, deleted: 0, failed: 0 }
  }
  const rows = (Array.isArray(claim.data) ? claim.data : []) as Array<{ id?: unknown; bucket?: unknown; path?: unknown }>
  // Only known buckets with their own path shapes. Anything else (an unknown bucket, a malformed path) is
  // never deleted, and never treated as a photo: it is recorded as failed and stays in the queue.
  const valid = rows.filter(
    (r) =>
      typeof r.id === 'number' && typeof r.path === 'string' &&
      ((r.bucket === 'post-photos' && PHOTO_PATH.test(r.path)) || (r.bucket === 'post-videos' && VIDEO_FILE.test(r.path)) ||
        (r.bucket === 'profile-covers' && COVER_FILE.test(r.path))),
  )
  const deleted: number[] = []
  const failed: number[] = []
  for (const bucket of DRAIN_BUCKETS) {
    const mine = valid.filter((r) => r.bucket === bucket)
    for (let i = 0; i < mine.length; i += 100) {
      const batch = mine.slice(i, i + 100)
      const ok = await deps.remove(batch.map((r) => r.path as string), bucket)
      for (const r of batch) (ok ? deleted : failed).push(r.id as number)
    }
  }
  // Rows this code refused to act on (never expected) are recorded as failures, not lost.
  for (const r of rows) if (typeof r.id === 'number' && !valid.includes(r)) failed.push(r.id)
  const done = await deps.serviceRpc('svc_media_drain_done', {
    p_source: source, p_deleted: deleted, p_failed: failed, p_error: failed.length ? 'storage delete failed' : null,
  })
  if (!done.ok) deps.log('drain_record_failed', { source, deleted: deleted.length })
  if (failed.length) deps.log('drain_failures', { source, failed: failed.length })
  await reportDeletions(deps, source)
  return { ok: done.ok, deleted: deleted.length, failed: failed.length }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/**
 * The deletion register (20261216000000, docs/RECOVERY.md): completed
 * deletions and restores, written to this function's log, which Supabase keeps
 * outside the database, so a database restore cannot take them back. Ids and
 * times only. Rows are marked reported only after they are logged; a row that
 * fails to log is simply reported on the next pass.
 */
// The register's kinds and changes (20261216000000; focus_areas:changed from
// 20270104100000, creator_signals:changed from 20270108000000 and
// discover_settings:changed from 20270112000000, the member id only). A row of any other pair is left
// unreported, so this list grows with every kind the register takes.
export const REPORTED_CHANGES = new Set([
  'account:deleted', 'account:restored', 'post:deleted', 'post:restored', 'comment:deleted', 'comment:restored', 'focus_areas:changed',
  'creator_signals:changed', 'discover_settings:changed',
])

export async function reportDeletions(deps: Deps, source: string): Promise<number> {
  const r = await deps.serviceRpc('svc_deletion_register_unreported', { p_limit: 200 })
  if (!r.ok) {
    // Before 20261216000000 the function does not exist: nothing to report.
    if (r.status !== 404) deps.log('deletion_register_read_failed', { source })
    return 0
  }
  const rows = (Array.isArray(r.data) ? r.data : []) as Array<Record<string, unknown>>
  const ids: number[] = []
  for (const row of rows) {
    if (typeof row.id !== 'number' || typeof row.target_id !== 'string' || !UUID_RE.test(row.target_id)
        || !REPORTED_CHANGES.has(`${String(row.kind)}:${String(row.event)}`)
        || typeof row.occurred_at !== 'string') continue
    deps.log('deletion_register', { id: row.id, kind: String(row.kind), target_id: row.target_id, change: String(row.event), occurred_at: row.occurred_at })
    ids.push(row.id)
  }
  if (ids.length === 0) return 0
  const marked = await deps.serviceRpc('svc_deletion_register_reported', { p_ids: ids })
  if (!marked.ok) deps.log('deletion_register_mark_failed', { source, logged: ids.length })
  return ids.length
}

export async function handle(req: Request, route: string, deps: Deps): Promise<Response> {
  let action = route
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' })

  // The scheduled drain: no member, only the drain key.
  if (action === 'drain') {
    const presented = req.headers.get('x-media-drain-key') ?? ''
    if (!deps.drainKeyMatches(presented)) return json(401, { error: 'not_signed_in' })
    const r = await drain(deps, 'scheduled', 100)
    return json(r.ok ? 200 : 502, { deleted: r.deleted, failed: r.failed })
  }

  if (action === 'sample') {
    // SP-ACT-001 sample creators (20270125000000): the founder's batch upload stages one image for a sample
    // post, picture or cover. It carries no member: it must present the sample media key (a secret only the
    // upload workflow and this function know). All it can do is store server-encoded files at paths the
    // database chooses for sample creators; nothing becomes visible until the owner applies the batch.
    if (!deps.sampleKeyMatches(req.headers.get('x-sample-media-key') ?? '')) return json(401, { error: 'not_signed_in' })
    return await sampleUpload(req, deps)
  }

  if (action === 'poster-backfill') {
    // SP-PRODUCT-007 posters for existing videos (20270130700000): the founder's Staging poster workflow lists published
    // videos without a poster and stores one frame of each as its poster. Staging and local: keyed like the sample route
    // (no member; the sample media key). Member Production: refused unless the founder's one-off run is open (its own
    // temporary key, set and unset by the founder, plus the exact phrase; PRODUCTION-POSTER-BACKFILL.md).
    if (deps.posterBackfillAllowed !== true) {
      // Member Production: only the founder-authorised one-off run (productionPosterBackfillRefusal), else 404 as before.
      if (productionPosterBackfillRefusal(req, deps.productionPosterBackfill)) return json(404, { error: 'not_found' })
      return await posterBackfill(req, deps)
    }
    if (!deps.sampleKeyMatches(req.headers.get('x-sample-media-key') ?? '')) return json(401, { error: 'not_signed_in' })
    return await posterBackfill(req, deps)
  }

  // A shared post, for anyone with its link (20270206000000). No member: nothing of the caller is read but the post's id.
  if (action === 'public-post') return await publicPost(req, deps)

  const token = bearer(req)
  if (!token) return json(401, { error: 'not_signed_in' })
  const key = publishableKey(req)
  // Authentication first, for every member action, before reading the body or touching anything.
  if (!(await deps.verifyUser(token, key))) return json(401, { error: 'not_signed_in' })
  const asCaller = (fn: string, body: Record<string, unknown>) => deps.userRpc(token, fn, body, key)

  if (action === 'deletions') {
    // Right after a member, moderator or the founder deletes or restores an
    // account, post or comment: write the deletion register to the log now
    // instead of at the next scheduled drain (which still retries anything
    // left). It reads nothing from the request and returns only a count; the
    // rows are ids and times, and logging one twice is harmless.
    const n = await reportDeletions(deps, 'request')
    return json(200, { reported: n })
  }

  if (action === 'comment-photo') {
    // Splitpost v8.3 photos in comments (20270131980000): a photo for a comment is stored exactly like a post photo
    // (the photo steps below, unchanged: header check, app_photo_upload_begin with its shared limits, full decode, two
    // fresh encodes so no metadata is kept, the database's paths, the stored re-check). The database is asked first,
    // as the caller, whether they may add a comment photo now (both switches, the photo gate, 20 a day), so a refusal
    // comes before anything is read or stored. The comment itself is written later by app_add_comment_photo.
    const ready = await asCaller('app_comment_photo_ready', {})
    if (!ready.ok) return refuse(ready)
    action = 'photo'
  }

  if (action === 'photo') {
    const bytes = await readBody(req, MAX_INPUT_BYTES)
    if (!bytes) return json(413, { error: 'too_large' })
    try {
      checkHeader(bytes)
    } catch (e) {
      return json(422, { error: e instanceof ImageRejected ? e.code : 'not_jpeg' })
    }
    // 1. Authorization, as the caller: membership, the switch, limits and the cap. The database chooses both paths.
    const begin = await asCaller('app_photo_upload_begin', {})
    if (!begin.ok) return refuse(begin)
    const row = (Array.isArray(begin.data) ? begin.data[0] : null) as { upload_id?: unknown; full_path?: unknown; feed_path?: unknown } | null
    const id = typeof row?.upload_id === 'string' && UUID.test(row.upload_id) ? row.upload_id : null
    const fullPath = typeof row?.full_path === 'string' && PHOTO_PATH.test(row.full_path) ? row.full_path : null
    const feedPath = typeof row?.feed_path === 'string' && PHOTO_PATH.test(row.feed_path) ? row.feed_path : null
    if (!id || !fullPath || !feedPath || !fullPath.endsWith(`${id}.jpg`) || feedPath !== fullPath.replace(/\.jpg$/, '-feed.jpg')) {
      deps.log('unexpected_begin_reply')
      return json(502, { error: 'unknown' })
    }
    // 2. Full decode under limits, then two fresh encodes: the only bytes ever stored.
    let v
    try {
      v = makeVariants(bytes)
    } catch (e) {
      const code = e instanceof ImageRejected ? e.code : 'not_decodable'
      await deps.serviceRpc('svc_photo_upload_failed', { p_upload: id, p_reason: `rejected: ${code}` })
      return json(422, { error: code })
    }
    // 3. Store both (never overwriting); on any failure the database queues whatever was written.
    if (!(await deps.upload(fullPath, v.full)) || !(await deps.upload(feedPath, v.feed))) {
      await deps.serviceRpc('svc_photo_upload_failed', { p_upload: id, p_reason: 'storage upload failed' })
      deps.log('upload_failed')
      return json(502, { error: 'storage_unavailable' })
    }
    // 4. Mark it stored: the database re-checks membership at this moment.
    const stored = await deps.serviceRpc('svc_photo_upload_stored', {
      p_upload: id, p_width: v.width, p_height: v.height, p_full_bytes: v.full.length, p_feed_bytes: v.feed.length,
    })
    if (!stored.ok) {
      await deps.serviceRpc('svc_photo_upload_failed', { p_upload: id, p_reason: 'store refused' })
      return refuse(stored)
    }
    deps.log('photo_stored', { ms: v.ms, full_bytes: v.full.length, feed_bytes: v.feed.length })
    return json(200, { uploadId: id, width: v.width, height: v.height })
  }

  if (action === 'links') {
    const body = await readJson(req)
    const ids = Array.isArray(body?.ids) ? (body!.ids as unknown[]) : null
    if (!ids || ids.length > 100 || !ids.every((x) => typeof x === 'string' && UUID.test(x))) return json(400, { error: 'invalid_request' })
    if (ids.length === 0) return json(200, { photos: {} })
    // The database returns paths only for live posts by visible members, and only to members.
    const r = await asCaller('app_post_photos', { p_posts: [...new Set(ids)] })
    if (!r.ok) return refuse(r)
    const rows = (Array.isArray(r.data) ? r.data : []) as Array<{ post_id?: unknown; full_path?: unknown; feed_path?: unknown }>
    const valid = rows.filter((x) => typeof x.post_id === 'string' && typeof x.full_path === 'string' && typeof x.feed_path === 'string'
      && PHOTO_PATH.test(x.full_path) && PHOTO_PATH.test(x.feed_path))
    if (valid.length === 0) return json(200, { photos: {} })
    const links = await deps.sign(valid.flatMap((x) => [x.full_path as string, x.feed_path as string]), LINK_SECONDS)
    if (!links) return json(502, { error: 'storage_unavailable' })
    const photos: Record<string, { full: string; feed: string }> = {}
    for (const x of valid) {
      const full = links[x.full_path as string]
      const feed = links[x.feed_path as string]
      if (full && feed) photos[x.post_id as string] = { full, feed }
    }
    return json(200, { photos, expiresIn: LINK_SECONDS })
  }

  if (action === 'comment-links') {
    // Splitpost v8.3 photos in comments (20270131980000): links for comment photos, exactly as /links for posts. The
    // database returns paths only for comments the caller may see (app_comment_photos: app_conversation's visibility),
    // only to members; every path must match the photo pattern; links last an hour.
    const body = await readJson(req)
    const ids = Array.isArray(body?.ids) ? (body!.ids as unknown[]) : null
    if (!ids || ids.length > 100 || !ids.every((x) => typeof x === 'string' && UUID.test(x))) return json(400, { error: 'invalid_request' })
    if (ids.length === 0) return json(200, { photos: {} })
    const r = await asCaller('app_comment_photos', { p_comments: [...new Set(ids)] })
    if (!r.ok) return refuse(r)
    const rows = (Array.isArray(r.data) ? r.data : []) as Array<{ comment_id?: unknown; full_path?: unknown; feed_path?: unknown }>
    const valid = rows.filter((x) => typeof x.comment_id === 'string' && UUID.test(x.comment_id) && typeof x.full_path === 'string' && typeof x.feed_path === 'string'
      && PHOTO_PATH.test(x.full_path) && PHOTO_PATH.test(x.feed_path))
    if (valid.length === 0) return json(200, { photos: {} })
    const links = await deps.sign(valid.flatMap((x) => [x.full_path as string, x.feed_path as string]), LINK_SECONDS)
    if (!links) return json(502, { error: 'storage_unavailable' })
    const photos: Record<string, { full: string; feed: string }> = {}
    for (const x of valid) {
      const full = links[x.full_path as string]
      const feed = links[x.feed_path as string]
      if (full && feed) photos[x.comment_id as string] = { full, feed }
    }
    return json(200, { photos, expiresIn: LINK_SECONDS })
  }

  if (action === 'cleanup') {
    // After a member deletes a post: a small pass over the queue now. The
    // schedule guarantees it; this only makes it quicker.
    const me = await asCaller('app_photo_status', {})
    if (!me.ok) return refuse(me)
    const r = await drain(deps, 'request', 20)
    return json(r.ok ? 200 : 502, { deleted: r.deleted })
  }

  if (action === 'mod-photo') {
    const body = await readJson(req)
    const report = typeof body?.report === 'string' && UUID.test(body.report) ? body.report : null
    if (!report) return json(400, { error: 'invalid_request' })
    const r = await asCaller('app_mod_report_media', { p_report: report })
    if (!r.ok) return refuse(r)
    const row = (Array.isArray(r.data) ? r.data[0] : null) as { full_path?: unknown; feed_path?: unknown; description?: unknown } | null
    // A reported video (20261213000000): a link to the video and its poster, while they are kept.
    if (row && typeof row.full_path === 'string' && typeof row.feed_path === 'string' && VIDEO_PATH.test(row.full_path) && POSTER_PATH.test(row.feed_path)) {
      const links = await deps.sign([row.full_path, row.feed_path], VIDEO_LINK_SECONDS, 'post-videos')
      if (!links) return json(502, { error: 'storage_unavailable' })
      const src = links[row.full_path]
      return json(200, { photo: null, video: src ? { src, poster: links[row.feed_path] ?? null } : null })
    }
    if (!row || typeof row.full_path !== 'string' || typeof row.feed_path !== 'string' || !PHOTO_PATH.test(row.full_path) || !PHOTO_PATH.test(row.feed_path)) {
      return json(200, { photo: null })
    }
    const links = await deps.sign([row.full_path, row.feed_path], LINK_SECONDS)
    if (!links) return json(502, { error: 'storage_unavailable' })
    // The file may already be gone (report retention): then there is no link.
    const full = links[row.full_path]
    const feed = links[row.feed_path]
    return json(200, { photo: full && feed ? { full, feed, description: typeof row.description === 'string' ? row.description : null } : null })
  }

  if (action === 'mod-take') {
    // SP-PRODUCT-004 (20270128400000): the pieces of a reported sequenced take, in order, as the report kept them.
    // Moderators only (the database checks); clips are signed as reported videos are, while they are kept; lines of
    // text come back as written. Before the migration the function is missing and there are no pieces.
    const body = await readJson(req)
    const report = typeof body?.report === 'string' && UUID.test(body.report) ? body.report : null
    if (!report) return json(400, { error: 'invalid_request' })
    const r = await asCaller('app_mod_report_segments', { p_report: report })
    if (!r.ok) return r.status === 404 ? json(200, { pieces: [] }) : refuse(r)
    const rows = (Array.isArray(r.data) ? r.data : []) as Array<{ piece?: unknown; placement?: unknown; at_ms?: unknown; duration_ms?: unknown; body?: unknown; full_path?: unknown; feed_path?: unknown }>
    const ok = rows.filter((x) => Number.isInteger(x.piece) && (x.piece as number) >= 1 && (x.piece as number) <= 10 && typeof x.placement === 'string')
    const clip = (x: (typeof ok)[number]) => typeof x.full_path === 'string' && VIDEO_PATH.test(x.full_path)
    const poster = (x: (typeof ok)[number]) => typeof x.feed_path === 'string' && POSTER_PATH.test(x.feed_path)
    const paths = ok.flatMap((x) => (clip(x) ? [x.full_path as string, ...(poster(x) ? [x.feed_path as string] : [])] : []))
    const links: Record<string, string> | null = paths.length > 0 ? await deps.sign(paths, VIDEO_LINK_SECONDS, 'post-videos') : {}
    if (!links) return json(502, { error: 'storage_unavailable' })
    const pieces = ok.map((x) => ({
      piece: x.piece as number,
      placement: x.placement as string,
      atMs: typeof x.at_ms === 'number' ? x.at_ms : null,
      durationMs: typeof x.duration_ms === 'number' ? x.duration_ms : null,
      body: typeof x.body === 'string' ? x.body : null,
      // The file may already be gone (report retention): then there is no link.
      video: clip(x) && links[x.full_path as string] ? { src: links[x.full_path as string], poster: poster(x) ? (links[x.feed_path as string] ?? null) : null } : null,
    }))
    return json(200, { pieces })
  }

  if (action === 'mod-drain') {
    const st = await asCaller('app_mod_media_status', {})
    if (!st.ok) return refuse(st)
    const r = await drain(deps, 'moderator', 100)
    return json(r.ok ? 200 : 502, { deleted: r.deleted, failed: r.failed })
  }

  if (action === 'ad-file') {
    // A picture or video for a test ad (20270204000000), from Control Center. The founder only. The name is made here,
    // never sent by the browser, and never overwrites one; the bucket itself holds the kind and size to its limits.
    const f = await asCaller('app_is_founder', {})
    if (!f.ok) return refuse(f)
    if (f.data !== true) return json(403, { error: 'not_founder' })
    const body = await readJson(req)
    const ending = typeof body?.type === 'string' && Object.prototype.hasOwnProperty.call(AD_FILE_TYPES, body.type) ? AD_FILE_TYPES[body.type] : null
    if (!ending) return json(400, { error: 'invalid_request' })
    const path = `uploads/${crypto.randomUUID()}.${ending}`
    const token = await deps.signAdUpload(path)
    if (!token) return json(502, { error: 'storage_unavailable' })
    deps.log('ad_file_begun', { type: ending })
    return json(200, { path, token })
  }

  if (action === 'check') {
    // The founder's hosted processing check: one synthetic photo through the
    // same steps as an upload (nothing stored), timed and recorded.
    const f = await asCaller('app_is_founder', {})
    if (!f.ok) return refuse(f)
    if (f.data !== true) return json(403, { error: 'not_founder' })
    const body = await readJson(req)
    const seed = typeof body?.seed === 'number' && Number.isInteger(body.seed) && body.seed >= 1 && body.seed <= 6 ? body.seed : null
    if (!seed) return json(400, { error: 'invalid_request' })
    const input = syntheticPhoto(seed)
    let ms = 0
    let ok = false
    let detail = ''
    try {
      const v = makeVariants(input)
      ms = v.ms
      ok = v.ms < CHECK_PASS_MS
      detail = `seed ${seed}: ${v.width}x${v.height}, full ${v.full.length} B, feed ${v.feed.length} B`
    } catch (e) {
      detail = `seed ${seed}: ${e instanceof ImageRejected ? e.code : 'error'}`
    }
    const rec = await deps.serviceRpc('svc_photo_check_record', { p_actor: 'founder', p_ms: ms, p_ok: ok, p_detail: detail })
    if (!rec.ok) return json(502, { error: 'unknown' })
    deps.log('processing_check', { ms, ok })
    return json(200, { ms, ok, passBelowMs: CHECK_PASS_MS })
  }

  if (action.startsWith('video-')) return handleVideo(req, action, deps, asCaller)

  return json(404, { error: 'not_found' })
}

type Caller = (fn: string, body: Record<string, unknown>) => Promise<RpcResult>
type OwnUpload = { video_path: string; poster_path: string; status: unknown; purpose: unknown; has_poster: unknown }

/** The member's own open video upload (the database checks the caller): a row, a refusal, or null. */
async function ownUpload(asCaller: Caller, id: string): Promise<OwnUpload | Response | null> {
  const r = await asCaller('app_video_upload_paths', { p_upload: id })
  if (!r.ok) return refuse(r)
  const row = (Array.isArray(r.data) ? r.data[0] : null) as Record<string, unknown> | null
  if (!row || typeof row.video_path !== 'string' || typeof row.poster_path !== 'string' || !VIDEO_PATH.test(row.video_path)
    || !POSTER_PATH.test(row.poster_path) || !row.video_path.endsWith(`${id}.mp4`)) return null
  return row as OwnUpload
}

/**
 * Videos (20261213000000). The browser has already checked and, where needed,
 * converted the video to 720p H.264; nothing it says is trusted:
 *   video-begin      the database authorises the upload (switch, purpose,
 *                    limits, quota, cap) and chooses the path; this returns
 *                    Storage's signed upload token for exactly that path, so
 *                    the browser uploads with the resumable protocol and no
 *                    storage policy.
 *   video-verify     reads the stored file's header (codec, size, duration)
 *                    and asks the database to mark it stored, or refuses it
 *                    and queues the file for deletion.
 *   video-poster     the poster frame, through the same checks as a photo.
 *   video-links      short-lived links for posts the member can see.
 *   video-test-link  a link to the member's own device-test upload.
 */
async function handleVideo(req: Request, action: string, deps: Deps, asCaller: Caller): Promise<Response> {
  if (action === 'video-begin') {
    const body = await readJson(req)
    const bytes = body?.bytes
    const ms = body?.durationMs
    const purpose = body?.purpose === 'device_test' ? 'device_test' : body?.purpose === 'post' ? 'post' : null
    if (!purpose || typeof bytes !== 'number' || !Number.isInteger(bytes) || typeof ms !== 'number' || !Number.isInteger(ms)) {
      return json(400, { error: 'invalid_request' })
    }
    if (bytes < 1 || bytes > MAX_VIDEO_BYTES) return json(413, { error: 'video_too_large' })
    const begin = await asCaller('app_video_upload_begin', { p_bytes: bytes, p_duration_ms: ms, p_purpose: purpose })
    if (!begin.ok) return refuse(begin)
    const row = (Array.isArray(begin.data) ? begin.data[0] : null) as { upload_id?: unknown; video_path?: unknown } | null
    const id = typeof row?.upload_id === 'string' && UUID.test(row.upload_id) ? row.upload_id : null
    const path = typeof row?.video_path === 'string' && VIDEO_PATH.test(row.video_path) ? row.video_path : null
    if (!id || !path || !path.endsWith(`${id}.mp4`)) {
      deps.log('unexpected_video_begin_reply')
      return json(502, { error: 'unknown' })
    }
    const token = await deps.signUpload('post-videos', path)
    if (!token) {
      await deps.serviceRpc('svc_photo_upload_failed', { p_upload: id, p_reason: 'upload token failed' })
      return json(502, { error: 'storage_unavailable' })
    }
    deps.log('video_upload_begun', { purpose, bytes })
    return json(200, { uploadId: id, bucket: 'post-videos', path, token, chunkBytes: VIDEO_CHUNK_BYTES })
  }

  if (action === 'video-verify') {
    const body = await readJson(req)
    const id = typeof body?.uploadId === 'string' && UUID.test(body.uploadId) ? body.uploadId : null
    if (!id) return json(400, { error: 'invalid_request' })
    const own = await ownUpload(asCaller, id)
    if (own instanceof Response) return own
    if (!own) return json(404, { error: 'not_found' })
    if (own.status === 'stored') return json(200, { uploadId: id, stored: true })
    const path = own.video_path
    let size = -1
    const read = async (start: number, length: number) => {
      const r = await deps.readRange('post-videos', path, start, length)
      if (!r) return null
      size = r.size
      return r.bytes
    }
    // The first read tells the file's size (an upload that has not finished has no file yet).
    if (!(await read(0, 16))) return json(409, { error: 'upload_missing' })
    let info
    try {
      info = await readVideoHeader(read, size)
    } catch (e) {
      const code = e instanceof VideoRejected ? e.code : 'not_mp4'
      await deps.serviceRpc('svc_photo_upload_failed', { p_upload: id, p_reason: `rejected: ${code}` })
      deps.log('video_rejected', { code })
      return json(422, { error: code })
    }
    const stored = await deps.serviceRpc('svc_video_upload_stored', {
      p_upload: id, p_bytes: size, p_width: info.width, p_height: info.height, p_duration_ms: info.durationMs, p_codec: info.codec,
    })
    if (!stored.ok) {
      await deps.serviceRpc('svc_photo_upload_failed', { p_upload: id, p_reason: `store refused: ${KNOWN.has(stored.code) ? stored.code : 'unknown'}` })
      return refuse(stored)
    }
    deps.log('video_stored', { bytes: size, ms: info.durationMs, width: info.width, height: info.height })
    return json(200, { uploadId: id, stored: true, width: info.width, height: info.height, durationMs: info.durationMs, bytes: size })
  }

  if (action === 'video-poster') {
    const id = req.headers.get('x-upload-id') ?? ''
    if (!UUID.test(id)) return json(400, { error: 'invalid_request' })
    const bytes = await readBody(req, MAX_INPUT_BYTES)
    if (!bytes) return json(413, { error: 'too_large' })
    try {
      checkHeader(bytes)
    } catch (e) {
      return json(422, { error: e instanceof ImageRejected ? e.code : 'not_jpeg' })
    }
    const own = await ownUpload(asCaller, id)
    if (own instanceof Response) return own
    if (!own) return json(404, { error: 'not_found' })
    // The photo checks: a full decode under limits, then a fresh encode; only that copy (at most 800 px) is stored.
    let v
    try {
      v = makeVariants(bytes)
    } catch (e) {
      return json(422, { error: e instanceof ImageRejected ? e.code : 'not_decodable' })
    }
    if (!(await deps.upload(own.poster_path, v.feed, 'post-videos', 'image/jpeg', true))) return json(502, { error: 'storage_unavailable' })
    const done = await deps.serviceRpc('svc_video_poster_stored', { p_upload: id, p_bytes: v.feed.length })
    if (!done.ok) return refuse(done)
    return json(200, { ok: true })
  }

  if (action === 'video-links') {
    const body = await readJson(req)
    const ids = Array.isArray(body?.ids) ? (body!.ids as unknown[]) : null
    if (!ids || ids.length > 100 || !ids.every((x) => typeof x === 'string' && UUID.test(x))) return json(400, { error: 'invalid_request' })
    if (ids.length === 0) return json(200, { videos: {} })
    // The database returns paths only for live posts by visible members, only to members, and none while playback is switched off.
    const r = await asCaller('app_post_videos', { p_posts: [...new Set(ids)] })
    if (!r.ok) return refuse(r)
    const rows = (Array.isArray(r.data) ? r.data : []) as Array<{ post_id?: unknown; video_path?: unknown; poster_path?: unknown; has_poster?: unknown; video_bytes?: unknown }>
    const valid = rows.filter((x) => typeof x.post_id === 'string' && typeof x.video_path === 'string' && typeof x.poster_path === 'string'
      && VIDEO_PATH.test(x.video_path) && POSTER_PATH.test(x.poster_path))
    if (valid.length === 0) return json(200, { videos: {} })
    const paths = valid.flatMap((x) => (x.has_poster === true ? [x.video_path as string, x.poster_path as string] : [x.video_path as string]))
    const links = await deps.sign(paths, VIDEO_LINK_SECONDS, 'post-videos')
    if (!links) return json(502, { error: 'storage_unavailable' })
    const videos: Record<string, { src: string; poster: string | null }> = {}
    for (const x of valid) {
      const src = links[x.video_path as string]
      if (src) videos[x.post_id as string] = { src, poster: x.has_poster === true ? (links[x.poster_path as string] ?? null) : null }
    }
    // Best effort: today's delivery estimate for the founder (links and the bytes behind them).
    const issued = valid.filter((x) => videos[x.post_id as string])
    const bytes = issued.reduce((n, x) => n + (typeof x.video_bytes === 'number' ? x.video_bytes : 0), 0)
    if (issued.length > 0) await deps.serviceRpc('svc_video_links_issued', { p_links: issued.length, p_bytes: bytes }).catch(() => undefined)
    return json(200, { videos, expiresIn: VIDEO_LINK_SECONDS })
  }

  if (action === 'video-segment-links') {
    // SP-PRODUCT-004 3.3 (20270128300000): the clips of sequenced takes, signed exactly as post videos are. The
    // database returns paths only for live, visible takes, only to members, and none while video playback or
    // take_sequencing is off; before the migration the function is missing and nothing is returned.
    const body = await readJson(req)
    const ids = Array.isArray(body?.ids) ? (body!.ids as unknown[]) : null
    if (!ids || ids.length > 100 || !ids.every((x) => typeof x === 'string' && UUID.test(x))) return json(400, { error: 'invalid_request' })
    if (ids.length === 0) return json(200, { clips: {} })
    const r = await asCaller('app_take_segment_videos', { p_takes: [...new Set(ids)] })
    if (!r.ok) return r.status === 404 ? json(200, { clips: {} }) : refuse(r)
    const rows = (Array.isArray(r.data) ? r.data : []) as Array<{ take_id?: unknown; piece?: unknown; video_path?: unknown; poster_path?: unknown; has_poster?: unknown; video_bytes?: unknown }>
    const valid = rows.filter((x) => typeof x.take_id === 'string' && UUID.test(x.take_id) && Number.isInteger(x.piece) && (x.piece as number) >= 1 && (x.piece as number) <= 10
      && typeof x.video_path === 'string' && typeof x.poster_path === 'string' && VIDEO_PATH.test(x.video_path) && POSTER_PATH.test(x.poster_path))
    if (valid.length === 0) return json(200, { clips: {} })
    const paths = valid.flatMap((x) => (x.has_poster === true ? [x.video_path as string, x.poster_path as string] : [x.video_path as string]))
    const links = await deps.sign(paths, VIDEO_LINK_SECONDS, 'post-videos')
    if (!links) return json(502, { error: 'storage_unavailable' })
    const clips: Record<string, { src: string; poster: string | null }> = {}
    for (const x of valid) {
      const src = links[x.video_path as string]
      if (src) clips[`${x.take_id}:${x.piece}`] = { src, poster: x.has_poster === true ? (links[x.poster_path as string] ?? null) : null }
    }
    // Best effort, as for post videos: the founder's delivery estimate counts these links too.
    const issued = valid.filter((x) => clips[`${x.take_id}:${x.piece}`])
    const bytes = issued.reduce((n, x) => n + (typeof x.video_bytes === 'number' ? x.video_bytes : 0), 0)
    if (issued.length > 0) await deps.serviceRpc('svc_video_links_issued', { p_links: issued.length, p_bytes: bytes }).catch(() => undefined)
    return json(200, { clips, expiresIn: VIDEO_LINK_SECONDS })
  }

  if (action === 'video-test-link') {
    // The emergency stop covers device-test playback too.
    const features = await asCaller('app_features', {})
    if (!features.ok) return refuse(features)
    if ((features.data as Record<string, unknown> | null)?.video_playback === false) return json(403, { error: 'videos_unavailable' })
    const body = await readJson(req)
    const id = typeof body?.uploadId === 'string' && UUID.test(body.uploadId) ? body.uploadId : null
    if (!id) return json(400, { error: 'invalid_request' })
    const own = await ownUpload(asCaller, id)
    if (own instanceof Response) return own
    if (!own || own.purpose !== 'device_test' || own.status !== 'stored') return json(404, { error: 'not_found' })
    const paths = own.has_poster === true ? [own.video_path, own.poster_path] : [own.video_path]
    const links = await deps.sign(paths, VIDEO_LINK_SECONDS, 'post-videos')
    if (!links || !links[own.video_path]) return json(502, { error: 'storage_unavailable' })
    return json(200, { src: links[own.video_path], poster: links[own.poster_path] ?? null, expiresIn: VIDEO_LINK_SECONDS })
  }

  return json(404, { error: 'not_found' })
}

/** All a visitor may send: a post's id and a link's code. */
export const PUBLIC_POST_BODY_BYTES = 1024
const REF = /^[0-9a-f]{16}$/

/**
 * One shared post for someone without an account (20270206000000). The database decides alone whether it may be opened: previews on
 * project-wide, the creator's choice and accepted notice, a live, visible, unreported post, and the limits. What goes back is the
 * post's words, topic, time, the creator's name, and short-lived links to its own photo or video: never
 * a count, a comment or anything about another member. With `preview: true` (a chat app reading the link) only the small picture is signed and no visit is counted.
 */
export async function publicPost(req: Request, deps: Deps): Promise<Response> {
  const body = await readJson(req, PUBLIC_POST_BODY_BYTES)
  const id = typeof body?.id === 'string' && UUID.test(body.id) ? body.id : null
  if (!id) return json(400, { error: 'invalid_request' })
  const ref = typeof body?.ref === 'string' && REF.test(body.ref) ? body.ref : null
  const preview = body?.preview === true
  const r = await deps.serviceRpc('svc_public_post', { p_post: id, p_ref: ref, p_count: !preview })
  if (!r.ok) {
    // The same answer for every post that can't be opened, whatever the reason.
    if (r.code === 'not_found' || r.code === 'not_available') return json(404, { error: 'not_found' })
    // Before 20270206000000: the page then reads the words the older way.
    if (r.status === 404) return json(503, { error: 'unavailable' })
    return r.code === 'rate_limited' ? json(429, { error: 'rate_limited' }) : json(502, { error: 'unknown' })
  }
  const p = r.data as Record<string, unknown> | null
  if (!p || p.id !== id || typeof p.username !== 'string' || typeof p.display_name !== 'string' || typeof p.created_at !== 'string') {
    deps.log('public_post_unexpected')
    return json(502, { error: 'unknown' })
  }
  const m = (p.media && typeof p.media === 'object' ? p.media : null) as Record<string, unknown> | null
  let media: Record<string, unknown> | null = null
  if (m) {
    const video = m.kind === 'video'
    const full = typeof m.full_path === 'string' && (video ? VIDEO_PATH : PHOTO_PATH).test(m.full_path) ? m.full_path : null
    const small = typeof m.feed_path === 'string' && (video ? POSTER_PATH : PHOTO_PATH).test(m.feed_path) ? m.feed_path : null
    const paths = [preview ? null : full, small].filter((x): x is string => x !== null)
    const links = paths.length ? await deps.sign(paths, video ? VIDEO_LINK_SECONDS : LINK_SECONDS, video ? 'post-videos' : 'post-photos') : null
    const num = (v: unknown) => (typeof v === 'number' && v > 0 ? v : null)
    media = {
      kind: video ? 'video' : 'photo',
      src: (full && !preview && links?.[full]) || null,
      small: (small && links?.[small]) || null,
      width: num(m.width), height: num(m.height),
      description: typeof m.description === 'string' ? m.description : null,
    }
    // Best effort, as for members' links: the founder's delivery estimate counts this video too.
    if (video && media.src) await deps.serviceRpc('svc_video_links_issued', { p_links: 1, p_bytes: num(m.bytes) ?? 0 }).catch(() => undefined)
  }
  return json(200, {
    id, body: typeof p.body === 'string' ? p.body : '', createdAt: p.created_at, edited: p.edited === true,
    topic: typeof p.topic === 'string' ? p.topic : null, username: p.username, displayName: p.display_name, media,
  })
}

const SAMPLE_KEY = /^[a-z]{2,20}-[a-z0-9-]{2,20}$/
const SAMPLE_USERNAME = /^[a-z0-9_]{3,30}$/
const IDENTITY_FILE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/
const hex = async (b: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b as unknown as BufferSource)), (x) => x.toString(16).padStart(2, '0')).join('')
const sampleRefused = (r: { status: number; code: string }) =>
  r.code === 'not_found' ? json(404, { error: 'not_found' }) : r.code === 'already_approved' ? json(409, { error: 'already_approved' })
  : r.code === 'storage_full' ? json(507, { error: 'storage_full' })
  : r.code === 'invalid_request' ? json(400, { error: 'invalid_request' }) : json(r.status >= 500 ? 502 : 400, { error: 'unknown' })

/** One sample image: encoded here first (a bad image creates nothing), then staged where the database says. */
export async function sampleUpload(req: Request, deps: Deps): Promise<Response> {
  const kind = req.headers.get('x-sample-kind') ?? ''
  const target = req.headers.get('x-sample-target') ?? ''
  if (kind === 'photo' ? !SAMPLE_KEY.test(target) : !((kind === 'avatar' || kind === 'cover') && SAMPLE_USERNAME.test(target))) {
    return json(400, { error: 'invalid_request' })
  }
  const bytes = await readBody(req, kind === 'photo' ? MAX_INPUT_BYTES : IDENTITY_MAX_INPUT_BYTES)
  if (!bytes) return json(413, { error: 'too_large' })

  if (kind === 'photo') {
    let v: ReturnType<typeof makeVariants>
    try {
      v = makeVariants(bytes)
    } catch (e) {
      return json(400, { error: 'invalid_image', reason: e instanceof ImageRejected ? e.code : 'not_decodable' })
    }
    const begin = await deps.serviceRpc('svc_sample_photo_begin', { p_key: target })
    if (!begin.ok) return sampleRefused(begin)
    const row = (Array.isArray(begin.data) ? begin.data[0] : null) as { upload_id?: unknown; full_path?: unknown; feed_path?: unknown } | null
    if (!row || typeof row.upload_id !== 'string' || !UUID.test(row.upload_id) || typeof row.full_path !== 'string' || typeof row.feed_path !== 'string'
        || !PHOTO_PATH.test(row.full_path) || !PHOTO_PATH.test(row.feed_path)) {
      deps.log('sample_begin_unexpected')
      return json(502, { error: 'unknown' })
    }
    if (!(await deps.upload(row.full_path, v.full)) || !(await deps.upload(row.feed_path, v.feed))) {
      await deps.serviceRpc('svc_sample_media_failed', { p_id: row.upload_id })
      deps.log('sample_upload_failed', { kind })
      return json(502, { error: 'unknown' })
    }
    const sha256 = await hex(v.full)
    const stored = await deps.serviceRpc('svc_sample_photo_stored', {
      p_upload: row.upload_id, p_width: v.width, p_height: v.height, p_full_bytes: v.full.length, p_feed_bytes: v.feed.length, p_sha256: sha256,
    })
    if (!stored.ok) return sampleRefused(stored)
    deps.log('sample_staged', { kind, full_bytes: v.full.length, feed_bytes: v.feed.length })
    return json(200, { kind, target, width: v.width, height: v.height, full_bytes: v.full.length, feed_bytes: v.feed.length, sha256 })
  }

  const spec = kind === 'avatar' ? AVATAR : COVER
  let out: Uint8Array
  try {
    out = reencode(bytes, spec)
  } catch (e) {
    return json(400, { error: 'invalid_image', reason: e instanceof IdentityRejected ? e.code : 'not_decodable' })
  }
  const begin = await deps.serviceRpc('svc_sample_identity_begin', { p_username: target, p_kind: kind })
  if (!begin.ok) return sampleRefused(begin)
  const row = (Array.isArray(begin.data) ? begin.data[0] : null) as { id?: unknown; bucket?: unknown; path?: unknown } | null
  const bucket: IdentityBucket = kind === 'avatar' ? 'avatars' : 'profile-covers'
  if (!row || typeof row.id !== 'string' || !UUID.test(row.id) || row.bucket !== bucket || typeof row.path !== 'string' || !IDENTITY_FILE.test(row.path)) {
    deps.log('sample_begin_unexpected')
    return json(502, { error: 'unknown' })
  }
  if (!(await deps.uploadIdentity(bucket, row.path, out))) {
    await deps.serviceRpc('svc_sample_media_failed', { p_id: row.id })
    deps.log('sample_upload_failed', { kind })
    return json(502, { error: 'unknown' })
  }
  const sha256 = await hex(out)
  const stored = await deps.serviceRpc('svc_sample_identity_stored', { p_id: row.id, p_bytes: out.length, p_sha256: sha256 })
  if (!stored.ok) return sampleRefused(stored)
  deps.log('sample_staged', { kind, bytes: out.length })
  return json(200, { kind, target, width: spec.width, height: spec.height, bytes: out.length, sha256 })
}


// ===================================================================================================================
// SP-PRODUCT-007 posters for existing videos (20270130700000): the founder's Staging poster workflow only.
// Kept in this one section (plus the keyed route in handle and posterBackfillAllowed in the entry point) so it stays
// apart from every other change to this function. Staging and local Supabase only: never member Production.
// ===================================================================================================================

/** Where the poster backfill route may run: Staging and local Supabase only. Member Production, or anything else, never. */
export const posterBackfillAllowedFor = (role: string | null): boolean => role === 'staging' || role === 'local'
// The founder-authorised one-off run on member Production (SP-PRODUCT-007, Dec 23; docs/sp-product-007/PRODUCTION-POSTER-BACKFILL.md).
// Off unless the founder sets a temporary function secret, PRODUCTION_POSTER_BACKFILL_KEY, which no other route reads and
// which must differ from every other key; the founder unsets it straight after the run, success or failure.
export type ProductionPosterBackfill = { ref: string; keyMatches: (presented: string) => boolean }
/** The phrase every member Production request must carry in x-poster-backfill-confirm, naming this very project. */
export const productionPosterPhrase = (ref: string): string => `BACKFILL POSTERS ON ${ref}`
export const PRODUCTION_POSTER_KEY_HEADER = 'x-production-poster-key'
/**
 * Whether member Production's poster backfill is open: only on member Production, only with a key of at least 32
 * characters that equals neither the sample media key nor the drain key (so it opens nothing else, and no other key
 * opens it). Anything else: null, and the route refuses.
 */
export function productionPosterBackfillFor(role: string | null, ref: string, key: string, otherKeys: string[], keyMatches: (secret: string, presented: string) => boolean): ProductionPosterBackfill | null {
  if (role !== 'member-production' || !/^[a-z0-9]{20}$/.test(ref) || key.length < 32) return null
  if (otherKeys.some((k) => k !== '' && k === key)) return null
  return { ref, keyMatches: (presented) => keyMatches(key, presented) }
}
/**
 * True (refuse) unless all three hold: the run is open (the founder's temporary key is set), the request names this
 * project in the exact phrase, and it presents that key in its own header. A Staging-style call (the sample media key
 * in x-sample-media-key) never passes: that header is not read here.
 */
export function productionPosterBackfillRefusal(req: Request, open: ProductionPosterBackfill | null | undefined): boolean {
  if (!open) return true
  if ((req.headers.get('x-poster-backfill-confirm') ?? '') !== productionPosterPhrase(open.ref)) return true
  return !open.keyMatches(req.headers.get(PRODUCTION_POSTER_KEY_HEADER) ?? '')
}
// Long enough for the workflow to read one frame of each listed video, one after another.
export const POSTER_BACKFILL_LINK_SECONDS = 600
export const POSTER_BACKFILL_MAX_LIST = 10
type PosterTarget = { upload_id: string; video_path: string; poster_path: string }
const posterTargets = (data: unknown): PosterTarget[] =>
  (Array.isArray(data) ? data : []).filter((x): x is PosterTarget => !!x && typeof x === 'object'
    && typeof (x as PosterTarget).upload_id === 'string' && UUID.test((x as PosterTarget).upload_id)
    && typeof (x as PosterTarget).video_path === 'string' && VIDEO_PATH.test((x as PosterTarget).video_path)
    && typeof (x as PosterTarget).poster_path === 'string' && POSTER_PATH.test((x as PosterTarget).poster_path)
    && (x as PosterTarget).video_path.endsWith(`${(x as PosterTarget).upload_id}.mp4`)
    && (x as PosterTarget).poster_path.endsWith(`${(x as PosterTarget).upload_id}-poster.jpg`))

/**
 * Posters for existing videos (20270130700000), for the founder's Staging poster workflow only. Two steps, named by
 * x-poster-step; the database chooses every video and path (svc_videos_without_poster), nothing from the request is a path:
 *   list    at most ten published videos without a poster on live posts, newest first, each with a short signed link
 *           (10 minutes) so the workflow reads one frame. No view, session or award is recorded: links are not plays.
 *   store   one JPEG frame for one listed upload (x-upload-id): the database is asked again whether it still has no
 *           poster, then the photo checks (a full decode under limits, a fresh encode at most 800 px and 200 KB), then
 *           the poster path the database chose, then svc_video_poster_stored, which never replaces a poster.
 */
export async function posterBackfill(req: Request, deps: Deps): Promise<Response> {
  const step = req.headers.get('x-poster-step') ?? ''
  if (step === 'list') {
    const limit = Number(req.headers.get('x-poster-limit') ?? '')
    if (!Number.isInteger(limit) || limit < 1 || limit > POSTER_BACKFILL_MAX_LIST) return json(400, { error: 'invalid_request' })
    const r = await deps.serviceRpc('svc_videos_without_poster', { p_limit: limit })
    if (!r.ok) return refuse(r)
    const rows = posterTargets(r.data)
    if (rows.length === 0) return json(200, { videos: [] })
    const links = await deps.sign(rows.map((x) => x.video_path), POSTER_BACKFILL_LINK_SECONDS, 'post-videos')
    if (!links) return json(502, { error: 'storage_unavailable' })
    const videos = rows.flatMap((x) => (links[x.video_path] ? [{ uploadId: x.upload_id, src: links[x.video_path] }] : []))
    deps.log('poster_backfill_listed', { listed: videos.length })
    return json(200, { videos, expiresIn: POSTER_BACKFILL_LINK_SECONDS })
  }
  if (step === 'store') {
    const id = req.headers.get('x-upload-id') ?? ''
    if (!UUID.test(id)) return json(400, { error: 'invalid_request' })
    const bytes = await readBody(req, MAX_INPUT_BYTES)
    if (!bytes) return json(413, { error: 'too_large' })
    try {
      checkHeader(bytes)
    } catch (e) {
      return json(422, { error: e instanceof ImageRejected ? e.code : 'not_jpeg' })
    }
    const r = await deps.serviceRpc('svc_videos_without_poster', { p_limit: 1, p_upload: id })
    if (!r.ok) return refuse(r)
    const target = posterTargets(r.data).find((x) => x.upload_id === id)
    if (!target) return json(404, { error: 'not_found' })
    let v
    try {
      v = makeVariants(bytes)
    } catch (e) {
      return json(422, { error: e instanceof ImageRejected ? e.code : 'not_decodable' })
    }
    if (!(await deps.upload(target.poster_path, v.feed, 'post-videos', 'image/jpeg', true))) return json(502, { error: 'storage_unavailable' })
    const done = await deps.serviceRpc('svc_video_poster_stored', { p_upload: id, p_bytes: v.feed.length })
    if (!done.ok) return refuse(done)
    deps.log('poster_backfill_stored', { bytes: v.feed.length })
    return json(200, { ok: true, bytes: v.feed.length })
  }
  return json(400, { error: 'invalid_request' })
}
